package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Properties;
import java.util.TreeSet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.DeleteRecordsResult;
import org.apache.kafka.clients.admin.ListOffsetsResult;
import org.apache.kafka.clients.admin.OffsetSpec;
import org.apache.kafka.clients.admin.RecordsToDelete;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.ConsumerRecords;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.consumer.OffsetOutOfRangeException;
import org.apache.kafka.clients.consumer.OffsetAndMetadata;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class KafkaEventProducerService {

    private static final Logger log = LoggerFactory.getLogger(KafkaEventProducerService.class);

    public static final String MONITOR_GROUP_ID = "adminka-events-ui-monitor";

    /** Стабильный group.id для peek: без UUID, иначе каждый запрос — новая группа и лишние секунды на координацию. */
    private static final String PEEK_GROUP_ID = "adminka-topic-peek";

    private final EventRandomRowRepository eventRandomRowRepository;
    private final AdminkaKafkaProfilesService kafkaProfilesService;
    private final ObjectMapper objectMapper;

    private final AtomicBoolean producerRunning = new AtomicBoolean(false);
    private final AtomicBoolean monitorRunning = new AtomicBoolean(false);
    private final AtomicLong producedTotal = new AtomicLong(0);
    private final AtomicLong consumedByMonitor = new AtomicLong(0);

    private volatile String bootstrapServers;
    private volatile String topic;
    private volatile int intervalSeconds;
    private volatile String eventsSchema;
    private volatile String eventsTable;
    private volatile Map<String, String> clientProperties = new LinkedHashMap<>();

    private volatile String lastError;

    private final ScheduledExecutorService scheduler =
        Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "kafka-events-producer");
            t.setDaemon(true);
            return t;
        });
    private volatile ScheduledFuture<?> scheduledFuture;
    private volatile KafkaProducer<String, String> producer;
    private volatile Thread monitorThread;
    private volatile KafkaConsumer<String, String> monitorConsumer;

    private final Object peekReaderLock = new Object();
    private KafkaConsumer<String, String> peekReaderConsumer;
    private String peekReaderBootstrap;
    private String peekReaderTopic;

    public KafkaEventProducerService(
        EventRandomRowRepository eventRandomRowRepository,
        AdminkaKafkaProfilesService kafkaProfilesService,
        ObjectMapper objectMapper
    ) {
        this.eventRandomRowRepository = eventRandomRowRepository;
        this.kafkaProfilesService = kafkaProfilesService;
        this.objectMapper = objectMapper;
    }

    @PostConstruct
    public void initFromKafkaProfiles() {
        loadFromKafkaProfiles();
    }

    /** Подтянуть поля из активного профиля (после смены профиля на странице подключений). */
    public synchronized void syncAfterKafkaConnectionSettingsChanged() {
        stop();
        loadFromKafkaProfiles();
    }

    private synchronized void loadFromKafkaProfiles() {
        AdminkaKafkaProfile c = kafkaProfilesService.getActiveProfileCopy();
        this.bootstrapServers = c.getBootstrapServers() == null ? "" : c.getBootstrapServers().trim();
        this.topic = c.getTopic() == null ? "" : c.getTopic().trim();
        this.intervalSeconds = Math.max(1, c.getIntervalSeconds());
        this.eventsSchema = c.getEventsSchema() == null ? "" : c.getEventsSchema().trim();
        this.eventsTable = c.getEventsTable() == null ? "" : c.getEventsTable().trim();
        this.clientProperties = new LinkedHashMap<>(c.getClientProperties());
        synchronized (peekReaderLock) {
            closePeekReaderLocked();
        }
    }

    private void applyKafkaClientExtras(Properties props) {
        AdminkaKafkaProfilesService.mergeClientProperties(props, clientProperties);
    }

    private void applyIntervalFromBodyAndPersist(Map<String, Object> body) {
        if (body == null) {
            return;
        }
        Integer interval = null;
        if (body.get("intervalSeconds") instanceof Number n) {
            interval = Math.max(1, n.intValue());
        } else if (body.get("intervalSeconds") instanceof String s && !s.isBlank()) {
            interval = Math.max(1, Integer.parseInt(s.trim()));
        }
        if (interval == null) {
            return;
        }
        try {
            kafkaProfilesService.updateActiveIntervalSeconds(interval);
        } catch (IOException e) {
            log.warn("Не удалось сохранить интервал в профиль Kafka", e);
        }
    }

    private void rescheduleIfRunning() {
        if (!producerRunning.get()) {
            return;
        }
        if (scheduledFuture != null) {
            scheduledFuture.cancel(false);
            scheduledFuture = null;
        }
        scheduledFuture =
            scheduler.scheduleAtFixedRate(this::tick, 0, intervalSeconds, TimeUnit.SECONDS);
    }

    public synchronized Map<String, Object> status() {
        Map<String, Object> m = new HashMap<>();
        m.put("running", producerRunning.get());
        m.put("monitorRunning", monitorRunning.get());
        m.put("bootstrapServers", bootstrapServers);
        m.put("topic", topic);
        m.put("localKafkaTopic", isLocalKafkaBootstrap(bootstrapServers));
        m.put("intervalSeconds", intervalSeconds);
        m.put("eventsSchema", eventsSchema);
        m.put("eventsTable", eventsTable);
        m.put("clientProperties", new LinkedHashMap<>(clientProperties));
        m.putAll(kafkaProfilesService.statusFragment());
        m.put("producedTotal", producedTotal.get());
        m.put("consumedByMonitor", consumedByMonitor.get());
        m.put("lastError", lastError);
        try {
            m.put("topicEndOffsetTotal", fetchTopicEndOffsetTotal());
            m.put("monitorGroupCommittedTotal", fetchMonitorGroupCommittedTotal());
        } catch (Exception e) {
            m.put("topicEndOffsetTotal", null);
            m.put("monitorGroupCommittedTotal", null);
            m.put("kafkaStatsError", e.getMessage());
        }
        return m;
    }

    private Long fetchTopicEndOffsetTotal() {
        Properties props = new Properties();
        props.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        props.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, "5000");
        applyKafkaClientExtras(props);
        try (AdminClient admin = AdminClient.create(props)) {
            var descFuture = admin.describeTopics(Collections.singleton(topic)).topicNameValues().get(topic);
            var desc = descFuture.get(5, TimeUnit.SECONDS);
            var tps = desc.partitions().stream().map(p -> new TopicPartition(topic, p.partition())).toList();
            if (tps.isEmpty()) {
                return 0L;
            }
            Map<TopicPartition, OffsetSpec> req = new HashMap<>();
            for (TopicPartition tp : tps) {
                req.put(tp, OffsetSpec.latest());
            }
            ListOffsetsResult lor = admin.listOffsets(req);
            long sum = 0;
            for (TopicPartition tp : tps) {
                var info = lor.partitionResult(tp).get(5, TimeUnit.SECONDS);
                sum += info.offset();
            }
            return sum;
        } catch (Exception e) {
            log.debug("topic offsets: {}", e.toString());
            return null;
        }
    }

    private Long fetchMonitorGroupCommittedTotal() {
        Properties props = new Properties();
        props.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        props.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, "5000");
        applyKafkaClientExtras(props);
        try (AdminClient admin = AdminClient.create(props)) {
            var result = admin.listConsumerGroupOffsets(MONITOR_GROUP_ID);
            Map<TopicPartition, OffsetAndMetadata> offsets =
                result.partitionsToOffsetAndMetadata().get(5, TimeUnit.SECONDS);
            long sum = 0;
            for (var e : offsets.entrySet()) {
                if (topic.equals(e.getKey().topic())) {
                    sum += e.getValue().offset();
                }
            }
            return sum;
        } catch (Exception e) {
            log.debug("group offsets: {}", e.toString());
            return null;
        }
    }

    /** Сохраняет только интервал публикации в активный профиль и перепланирует тик, если продюсер запущен. */
    public synchronized void applyConfig(Map<String, Object> body) {
        if (body == null || body.isEmpty()) {
            return;
        }
        applyIntervalFromBodyAndPersist(body);
        loadFromKafkaProfiles();
        rescheduleIfRunning();
    }

    public synchronized void start(Map<String, Object> body) {
        applyIntervalFromBodyAndPersist(body);
        loadFromKafkaProfiles();
        if (producerRunning.get()) {
            return;
        }
        lastError = null;
        closeProducer();
        closeMonitor();
        producer = createProducer();
        monitorRunning.set(true);
        startMonitorThread();
        producerRunning.set(true);
        scheduledFuture =
            scheduler.scheduleAtFixedRate(
                this::tick,
                0,
                intervalSeconds,
                TimeUnit.SECONDS
            );
    }

    public synchronized void stop() {
        producerRunning.set(false);
        if (scheduledFuture != null) {
            scheduledFuture.cancel(false);
            scheduledFuture = null;
        }
        closeMonitor();
        closeProducer();
    }

    /**
     * Одна отправка значения в топик из активного Kafka-профиля (bootstrap + topic + clientProperties).
     * Не требует включённого циклического продюсера; создаёт отдельный producer на время вызова.
     */
    public synchronized void publishOnce(String value, String key)
        throws ExecutionException, InterruptedException, TimeoutException {
        if (value == null || value.isBlank()) {
            throw new IllegalArgumentException("Пустое тело сообщения (value).");
        }
        loadFromKafkaProfiles();
        String bs = bootstrapServers == null ? "" : bootstrapServers.trim();
        String topicName = topic == null ? "" : topic.trim();
        if (bs.isEmpty()) {
            throw new IllegalArgumentException("Не заданы bootstrap-серверы Kafka (сохраните настройки продюсера).");
        }
        if (topicName.isEmpty()) {
            throw new IllegalArgumentException("Не задан топик (сохраните настройки продюсера).");
        }
        KafkaProducer<String, String> oneShot = createProducer();
        try {
            String k =
                key != null && !key.isBlank() ? key.trim() : Long.toHexString(System.nanoTime());
            var metadata =
                oneShot
                    .send(new ProducerRecord<>(topicName, k, value))
                    .get(30, TimeUnit.SECONDS);
            lastError = null;
            producedTotal.incrementAndGet();
            log.debug(
                "kafka publish-once ok topic={} partition={} offset={}",
                topicName,
                metadata.partition(),
                metadata.offset());
        } catch (Exception e) {
            lastError = e.getMessage();
            throw e;
        } finally {
            try {
                oneShot.flush();
                oneShot.close(Duration.ofSeconds(5));
            } catch (Exception e) {
                log.debug("publish-once close producer", e);
            }
        }
    }

    private void tick() {
        if (!producerRunning.get() || producer == null) {
            return;
        }
        try {
            Optional<String> payload =
                eventRandomRowRepository.loadRandomEventRowJson(eventsSchema, eventsTable);
            if (payload.isEmpty()) {
                lastError = "Таблица пуста или нет строк: " + eventsSchema + "." + eventsTable;
                return;
            }
            String key = Long.toHexString(System.nanoTime());
            producer.send(
                new ProducerRecord<>(topic, key, payload.get()),
                (metadata, exception) -> {
                    if (exception != null) {
                        lastError = exception.getMessage();
                        log.warn("kafka send failed", exception);
                    } else {
                        lastError = null;
                        producedTotal.incrementAndGet();
                    }
                }
            );
        } catch (JsonProcessingException e) {
            lastError = e.getMessage();
            log.warn("json", e);
        } catch (Exception e) {
            lastError = e.getMessage();
            log.warn("tick", e);
        }
    }

    private KafkaProducer<String, String> createProducer() {
        Properties p = new Properties();
        p.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        p.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class.getName());
        p.put(ProducerConfig.ACKS_CONFIG, "1");
        p.put(ProducerConfig.LINGER_MS_CONFIG, "0");
        applyKafkaClientExtras(p);
        return new KafkaProducer<>(p);
    }

    private void startMonitorThread() {
        consumedByMonitor.set(0);
        Properties p = new Properties();
        p.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, bootstrapServers);
        applyKafkaClientExtras(p);
        p.put(ConsumerConfig.GROUP_ID_CONFIG, MONITOR_GROUP_ID);
        p.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        p.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, "true");
        p.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "latest");
        KafkaConsumer<String, String> c = new KafkaConsumer<>(p);
        c.subscribe(Collections.singletonList(topic));
        monitorConsumer = c;
        monitorThread = new Thread(this::monitorLoop, "kafka-events-monitor");
        monitorThread.setDaemon(true);
        monitorThread.start();
    }

    private void monitorLoop() {
        KafkaConsumer<String, String> c = monitorConsumer;
        if (c == null) {
            return;
        }
        try {
            while (monitorRunning.get() && !Thread.currentThread().isInterrupted()) {
                ConsumerRecords<String, String> records;
                try {
                    records = c.poll(Duration.ofMillis(1000));
                } catch (org.apache.kafka.common.errors.WakeupException we) {
                    if (!monitorRunning.get()) {
                        break;
                    }
                    throw we;
                }
                for (var r : records) {
                    consumedByMonitor.incrementAndGet();
                }
            }
        } catch (Exception e) {
            log.debug("monitor end: {}", e.toString());
        } finally {
            try {
                c.close(Duration.ofSeconds(5));
            } catch (Exception ignored) {
                //
            }
        }
    }

    private void closeProducer() {
        KafkaProducer<String, String> p = producer;
        producer = null;
        if (p != null) {
            try {
                p.flush();
                p.close(Duration.ofSeconds(5));
            } catch (Exception e) {
                log.debug("close producer", e);
            }
        }
    }

    private void closeMonitor() {
        monitorRunning.set(false);
        KafkaConsumer<String, String> c = monitorConsumer;
        monitorConsumer = null;
        if (c != null) {
            try {
                c.wakeup();
            } catch (Exception ignored) {
                //
            }
        }
        Thread t = monitorThread;
        monitorThread = null;
        if (t != null) {
            try {
                t.join(8000);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
        }
    }

    /**
     * Последние сообщения в текущем топике (снимок по latest offset, без смещения группы монитора).
     * Переиспользуем один consumer и фиксированный group.id — иначе каждый HTTP-запрос создаёт новую группу (~секунды на брокере).
     * Earliest+latest через Admin API: после deleteRecords начало лога сдвигается, seek на 0 даёт OffsetOutOfRange.
     */
    private record PartitionLogBounds(long earliest, long latest) {}

    private Map<TopicPartition, PartitionLogBounds> adminFetchPartitionLogBounds(String bs, List<TopicPartition> tps)
        throws Exception {
        if (tps.isEmpty()) {
            return Map.of();
        }
        Properties adminProps = new Properties();
        adminProps.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, bs);
        adminProps.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, "60000");
        adminProps.put(AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, "60000");
        applyKafkaClientExtras(adminProps);
        try (AdminClient admin = AdminClient.create(adminProps)) {
            Map<TopicPartition, OffsetSpec> earliestSpecs = new HashMap<>();
            Map<TopicPartition, OffsetSpec> latestSpecs = new HashMap<>();
            for (TopicPartition tp : tps) {
                earliestSpecs.put(tp, OffsetSpec.earliest());
                latestSpecs.put(tp, OffsetSpec.latest());
            }
            ListOffsetsResult lorEarliest = admin.listOffsets(earliestSpecs);
            ListOffsetsResult lorLatest = admin.listOffsets(latestSpecs);
            Map<TopicPartition, PartitionLogBounds> out = new HashMap<>();
            for (TopicPartition tp : tps) {
                long earliest = lorEarliest.partitionResult(tp).get(45, TimeUnit.SECONDS).offset();
                long latest = lorLatest.partitionResult(tp).get(45, TimeUnit.SECONDS).offset();
                out.put(tp, new PartitionLogBounds(earliest, latest));
            }
            return out;
        }
    }

    public List<Map<String, Object>> peekRecentMessages(int limit) throws Exception {
        int safeLimit = Math.min(200, Math.max(1, limit));
        String bs = bootstrapServers == null ? "" : bootstrapServers.trim();
        String topicName = topic == null ? "" : topic.trim();
        if (bs.isEmpty()) {
            throw new IllegalArgumentException("Не заданы bootstrap-серверы Kafka (сохраните настройки продюсера).");
        }
        if (topicName.isEmpty()) {
            throw new IllegalArgumentException("Не задан топик (сохраните настройки продюсера).");
        }

        OffsetOutOfRangeException lastOor = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            List<ConsumerRecord<String, String>> buffer = new ArrayList<>();
            try {
                synchronized (peekReaderLock) {
                    KafkaConsumer<String, String> consumer = acquirePeekReader(bs, topicName);
                    var pinfos = consumer.partitionsFor(topicName);
                    if (pinfos == null || pinfos.isEmpty()) {
                        return List.of();
                    }
                    List<TopicPartition> tps =
                        pinfos.stream().map(pi -> new TopicPartition(topicName, pi.partition())).toList();
                    Map<TopicPartition, PartitionLogBounds> logBounds = adminFetchPartitionLogBounds(bs, tps);
                    int perPartition = (int) Math.max(1, Math.ceil((double) safeLimit / tps.size()));
                    List<TopicPartition> tpsReadable = new ArrayList<>();
                    Map<TopicPartition, Long> seekToByTp = new HashMap<>();
                    long spanTotal = 0;
                    for (TopicPartition partition : tps) {
                        PartitionLogBounds b = logBounds.get(partition);
                        if (b == null) {
                            continue;
                        }
                        long earliest = b.earliest();
                        long latest = b.latest();
                        if (latest <= earliest) {
                            continue;
                        }
                        long idealSeek = latest - perPartition;
                        long seekTo = Math.max(earliest, idealSeek);
                        if (seekTo >= latest) {
                            continue;
                        }
                        tpsReadable.add(partition);
                        seekToByTp.put(partition, seekTo);
                        spanTotal += latest - seekTo;
                    }
                    if (tpsReadable.isEmpty()) {
                        return List.of();
                    }
                    consumer.assign(tpsReadable);
                    for (TopicPartition partition : tpsReadable) {
                        consumer.seek(partition, seekToByTp.get(partition));
                    }
                    long deadline = System.nanoTime() + Duration.ofSeconds(3).toNanos();
                    int emptyStreak = 0;
                    while (System.nanoTime() < deadline) {
                        if (spanTotal > 0 && buffer.size() >= spanTotal) {
                            break;
                        }
                        if (buffer.isEmpty() && emptyStreak >= 12) {
                            break;
                        }
                        if (!buffer.isEmpty() && emptyStreak >= 3) {
                            break;
                        }
                        ConsumerRecords<String, String> polled = consumer.poll(Duration.ofMillis(80));
                        if (polled.isEmpty()) {
                            emptyStreak++;
                        } else {
                            emptyStreak = 0;
                            for (ConsumerRecord<String, String> r : polled) {
                                buffer.add(r);
                            }
                        }
                    }
                }
                buffer.sort(
                    Comparator.<ConsumerRecord<String, String>>comparingLong(ConsumerRecord::timestamp).reversed());
                List<Map<String, Object>> out = new ArrayList<>();
                for (ConsumerRecord<String, String> r : buffer) {
                    if (out.size() >= safeLimit) {
                        break;
                    }
                    out.add(recordToMessageMap(r));
                }
                return out;
            } catch (OffsetOutOfRangeException e) {
                lastOor = e;
                synchronized (peekReaderLock) {
                    closePeekReaderLocked();
                }
            } catch (Exception e) {
                synchronized (peekReaderLock) {
                    closePeekReaderLocked();
                }
                throw e;
            }
        }
        throw lastOor != null ? lastOor : new IllegalStateException("peekRecentMessages retry exhausted");
    }

    /**
     * Уникальные пути полей из value сообщений (JSON-объекты и вложенные объекты; массивы объектов обходятся по элементам).
     */
    public List<String> collectUniqueJsonValueKeysFromRecentMessages(int limit) throws Exception {
        int safeLimit = Math.min(200, Math.max(1, limit));
        List<Map<String, Object>> msgs = peekRecentMessages(safeLimit);
        TreeSet<String> keys = new TreeSet<>();
        for (Map<String, Object> m : msgs) {
            Object val = m == null ? null : m.get("value");
            if (val == null) {
                continue;
            }
            String text = String.valueOf(val).trim();
            if (text.isEmpty()) {
                continue;
            }
            try {
                JsonNode root = objectMapper.readTree(text);
                collectKafkaSyncDotPaths(root, "", keys, 0, objectMapper);
            } catch (JsonProcessingException ignored) {
                //
            }
        }
        return new ArrayList<>(filterOutPathsWithStrictDescendants(keys));
    }

    /**
     * Все dot-пути из сообщений (включая узлы-предки) — для проверки «поле есть в топике» и префиксных исключений.
     */
    public List<String> collectAllKafkaDotPathsFromRecentMessagesUnfiltered(int limit) throws Exception {
        int safeLimit = Math.min(200, Math.max(1, limit));
        List<Map<String, Object>> msgs = peekRecentMessages(safeLimit);
        TreeSet<String> keys = new TreeSet<>();
        for (Map<String, Object> m : msgs) {
            Object val = m == null ? null : m.get("value");
            if (val == null) {
                continue;
            }
            String text = String.valueOf(val).trim();
            if (text.isEmpty()) {
                continue;
            }
            try {
                JsonNode root = objectMapper.readTree(text);
                collectKafkaSyncDotPaths(root, "", keys, 0, objectMapper);
            } catch (JsonProcessingException ignored) {
                //
            }
        }
        return new ArrayList<>(keys);
    }

    /**
     * Текст похож на JSON-объект/массив — для развёртки строковых полей (например {@code eventAttributes}) внутри value.
     */
    public static boolean looksLikeJsonText(String t) {
        if (t == null) {
            return false;
        }
        String s = t.stripLeading();
        return s.startsWith("{") || s.startsWith("[");
    }

    /**
     * Сбор dot-путей из тела сообщения Kafka (как при синхронизации прямых параметров): объекты, массивы объектов,
     * вложенный JSON в строковых полях.
     */
    public static void collectKafkaSyncDotPaths(
        JsonNode node, String prefix, TreeSet<String> keys, int depth, ObjectMapper objectMapper) {
        if (node == null || node.isNull() || node.isBinary() || depth > 12) {
            return;
        }
        if (node.isObject()) {
            node.fields().forEachRemaining(e -> {
                String path = prefix.isEmpty() ? e.getKey() : prefix + "." + e.getKey();
                keys.add(path);
                JsonNode v = e.getValue();
                if (v.isObject()) {
                    collectKafkaSyncDotPaths(v, path, keys, depth + 1, objectMapper);
                } else if (v.isArray()) {
                    for (JsonNode el : v) {
                        if (el.isObject()) {
                            collectKafkaSyncDotPaths(el, path, keys, depth + 1, objectMapper);
                        }
                    }
                } else if (v.isTextual()) {
                    JsonNode inner = drillStringJsonLayers(v, objectMapper);
                    if (inner != null && (inner.isObject() || inner.isArray())) {
                        collectKafkaSyncDotPaths(inner, path, keys, depth + 1, objectMapper);
                    }
                }
            });
        } else if (node.isArray()) {
            for (JsonNode el : node) {
                collectKafkaSyncDotPaths(el, prefix, keys, depth + 1, objectMapper);
            }
        }
    }

    /**
     * Убирает пути к «внутренним узлам»: если есть {@code a.b.c}, не оставляем {@code a} и {@code a.b} как параметры.
     */
    public static List<String> filterOutPathsWithStrictDescendants(Collection<String> paths) {
        TreeSet<String> all = new TreeSet<>(paths);
        List<String> out = new ArrayList<>();
        for (String p : all) {
            String pref = p + ".";
            boolean hasDescendant = false;
            for (String q : all) {
                if (!q.equals(p) && q.startsWith(pref)) {
                    hasDescendant = true;
                    break;
                }
            }
            if (!hasDescendant) {
                out.add(p);
            }
        }
        return out;
    }

    public static JsonNode drillStringJsonLayers(JsonNode cur, ObjectMapper objectMapper) {
        JsonNode c = cur;
        while (c != null && c.isTextual()) {
            String t = c.asText();
            if (t == null || !looksLikeJsonText(t)) {
                break;
            }
            try {
                c = objectMapper.readTree(t);
            } catch (JsonProcessingException e) {
                break;
            }
        }
        return c;
    }

    /** Доступ к значению по dot-пути: JSON в строках + объекты; массивы обходятся (первое непустое вхождение). */
    public static JsonNode resolveKafkaSyncPath(JsonNode root, String dotPath, ObjectMapper objectMapper) {
        if (root == null || dotPath == null || dotPath.isBlank()) {
            return null;
        }
        List<String> parts = new ArrayList<>();
        for (String s : dotPath.split("\\.")) {
            if (s != null && !s.isEmpty()) {
                parts.add(s);
            }
        }
        if (parts.isEmpty()) {
            return null;
        }
        return resolveKafkaSyncPathParts(root, parts, 0, objectMapper);
    }

    private static JsonNode resolveKafkaSyncPathParts(
        JsonNode cur, List<String> parts, int idx, ObjectMapper objectMapper) {
        if (idx >= parts.size()) {
            return drillStringJsonLayers(cur, objectMapper);
        }
        cur = drillStringJsonLayers(cur, objectMapper);
        if (cur == null || cur.isNull()) {
            return null;
        }
        if (cur.isObject()) {
            return resolveKafkaSyncPathParts(cur.get(parts.get(idx)), parts, idx + 1, objectMapper);
        }
        if (cur.isArray()) {
            for (JsonNode el : cur) {
                JsonNode hit = resolveKafkaSyncPathParts(el, parts, idx, objectMapper);
                if (hit != null && !hit.isNull()) {
                    return hit;
                }
            }
            return null;
        }
        return null;
    }

    public static boolean kafkaSyncPathHasNonNullValue(
        JsonNode root, String dotPath, ObjectMapper objectMapper) {
        JsonNode n = resolveKafkaSyncPath(root, dotPath, objectMapper);
        return n != null && !n.isNull();
    }

    /**
     * Узел по пути существует в JSON (цепочка ключей валидна). Явный {@code null} в теле сообщения считается
     * заданным полем — для синхронизации прямых параметров такие пути не отбрасываем (в отличие от
     * {@link #kafkaSyncPathHasNonNullValue}). Если ключ отсутствует, {@link #resolveKafkaSyncPath} даёт {@code null}.
     */
    public static boolean kafkaSyncPathPresentForParameterSync(
        JsonNode root, String dotPath, ObjectMapper objectMapper) {
        return resolveKafkaSyncPath(root, dotPath, objectMapper) != null;
    }

    /**
     * Удаляет все записи в текущем топике (Admin API deleteRecords до latest offset по каждой партиции).
     * Committed offset групп консьюмеров не сбрасываются — при необходимости их нужно поправить отдельно.
     */
    public void clearCurrentTopicRecords() throws Exception {
        synchronized (peekReaderLock) {
            closePeekReaderLocked();
        }
        String bs = bootstrapServers;
        String topicName = topic;
        Properties adminProps = new Properties();
        adminProps.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, bs);
        adminProps.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, "120000");
        adminProps.put(AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, "120000");
        applyKafkaClientExtras(adminProps);
        try (AdminClient admin = AdminClient.create(adminProps)) {
            var desc = admin
                .describeTopics(Collections.singleton(topicName))
                .topicNameValues()
                .get(topicName)
                .get(60, TimeUnit.SECONDS);
            List<TopicPartition> tps =
                desc.partitions().stream().map(p -> new TopicPartition(topicName, p.partition())).toList();
            if (tps.isEmpty()) {
                return;
            }
            Map<TopicPartition, OffsetSpec> latestSpecs = new HashMap<>();
            for (TopicPartition tp : tps) {
                latestSpecs.put(tp, OffsetSpec.latest());
            }
            ListOffsetsResult lor = admin.listOffsets(latestSpecs);
            Map<TopicPartition, RecordsToDelete> toDelete = new HashMap<>();
            for (TopicPartition tp : tps) {
                long end = lor.partitionResult(tp).get(60, TimeUnit.SECONDS).offset();
                if (end > 0) {
                    toDelete.put(tp, RecordsToDelete.beforeOffset(end));
                }
            }
            if (toDelete.isEmpty()) {
                return;
            }
            DeleteRecordsResult del = admin.deleteRecords(toDelete);
            for (var future : del.lowWatermarks().values()) {
                future.get(120, TimeUnit.SECONDS);
            }
        }
        log.info("Kafka topic records deleted (deleteRecords): {}", topicName);
    }

    private KafkaConsumer<String, String> acquirePeekReader(String bs, String topicName) {
        if (peekReaderConsumer != null
            && Objects.equals(bs, peekReaderBootstrap)
            && Objects.equals(topicName, peekReaderTopic)) {
            return peekReaderConsumer;
        }
        closePeekReaderLocked();
        Properties cProps = new Properties();
        cProps.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, bs);
        cProps.put(ConsumerConfig.GROUP_ID_CONFIG, PEEK_GROUP_ID);
        cProps.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        cProps.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class.getName());
        cProps.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, "false");
        cProps.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "none");
        cProps.put(ConsumerConfig.ISOLATION_LEVEL_CONFIG, "read_uncommitted");
        cProps.put(ConsumerConfig.FETCH_MAX_WAIT_MS_CONFIG, 50);
        cProps.put(ConsumerConfig.MAX_POLL_RECORDS_CONFIG, 500);
        cProps.put(ConsumerConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, 2_500);
        cProps.put(ConsumerConfig.REQUEST_TIMEOUT_MS_CONFIG, 2_500);
        cProps.put("max.block.ms", 2_500);
        applyKafkaClientExtras(cProps);
        peekReaderConsumer = new KafkaConsumer<>(cProps);
        peekReaderBootstrap = bs;
        peekReaderTopic = topicName;
        return peekReaderConsumer;
    }

    private void closePeekReaderLocked() {
        if (peekReaderConsumer != null) {
            try {
                peekReaderConsumer.close(Duration.ofSeconds(2));
            } catch (Exception e) {
                log.debug("peek reader close", e);
            }
            peekReaderConsumer = null;
            peekReaderBootstrap = null;
            peekReaderTopic = null;
        }
    }

    private static Map<String, Object> recordToMessageMap(ConsumerRecord<String, String> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("partition", r.partition());
        m.put("offset", r.offset());
        m.put("timestamp", r.timestamp());
        m.put("timestampType", r.timestampType().name());
        m.put("key", r.key());
        m.put("value", r.value());
        return m;
    }

    /**
     * UI: форма запуска продюсера событий только для локального брокера (localhost / loopback).
     * Все перечисленные узлы bootstrap должны указывать на локальный хост.
     */
    static boolean isLocalKafkaBootstrap(String bootstrapServers) {
        if (bootstrapServers == null || bootstrapServers.isBlank()) {
            return false;
        }
        boolean any = false;
        for (String part : bootstrapServers.split(",")) {
            String s = part.trim();
            if (s.isEmpty()) {
                continue;
            }
            int scheme = s.indexOf("://");
            if (scheme >= 0) {
                s = s.substring(scheme + 3).trim();
            }
            String host;
            if (s.startsWith("[")) {
                int close = s.indexOf(']');
                host = close > 1 ? s.substring(1, close).trim() : s;
            } else {
                int colon = s.lastIndexOf(':');
                if (colon > 0) {
                    host = s.substring(0, colon).trim();
                } else {
                    host = s.trim();
                }
            }
            if (host.isEmpty()) {
                continue;
            }
            any = true;
            if (!isLocalKafkaHost(host)) {
                return false;
            }
        }
        return any;
    }

    private static boolean isLocalKafkaHost(String host) {
        String h = host.trim().toLowerCase(Locale.ROOT);
        if (h.isEmpty()) {
            return false;
        }
        if ("localhost".equals(h)
            || "127.0.0.1".equals(h)
            || "::1".equals(h)
            || "0:0:0:0:0:0:0:1".equals(h)) {
            return true;
        }
        /* Docker Desktop и типичные dev-имена «локального» брокера */
        if ("host.docker.internal".equals(h) || "kubernetes.docker.internal".equals(h)) {
            return true;
        }
        return h.endsWith(".localhost");
    }

    @PreDestroy
    public void shutdown() {
        stop();
        scheduler.shutdownNow();
        synchronized (peekReaderLock) {
            closePeekReaderLocked();
        }
    }
}
