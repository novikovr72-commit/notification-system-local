package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.admin.AdminClient;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;

/**
 * Профили Kafka (JSON): активный профиль используется продюсером событий.
 */
@Service
public class AdminkaKafkaProfilesService {

    private final Path profilesPath;
    private final KafkaEventProducerProperties defaultProperties;
    private final KafkaEventProducerConfigFileStore legacyConfigStore;
    private final Environment environment;
    private final ObjectMapper objectMapper = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

    private final Object lock = new Object();
    private AdminkaKafkaProfilesFile state;

    public AdminkaKafkaProfilesService(
        @Value("${app.kafka-profiles-file:config/adminka-kafka-profiles.json}") String profilesFileRelative,
        KafkaEventProducerProperties defaultProperties,
        KafkaEventProducerConfigFileStore legacyConfigStore,
        Environment environment
    ) {
        this.profilesPath = resolvePath(profilesFileRelative);
        this.defaultProperties = defaultProperties;
        this.legacyConfigStore = legacyConfigStore;
        this.environment = environment;
        this.state = loadOrCreate();
    }

    /**
     * Текущее состояние «Обработка событий» из памяти сервиса (после сохранения формы в NB без перезапуска).
     * Если в секции {@code notificationWorker} нет явного {@code enabled}, используется {@code app.notification.worker.enabled}.
     */
    public boolean isNotificationWorkerProcessingEnabled() {
        synchronized (lock) {
            NotificationWorkerFileSection nw = state.getNotificationWorker();
            if (nw != null && nw.getEnabled() != null) {
                return Boolean.TRUE.equals(nw.getEnabled());
            }
            return Boolean.TRUE.equals(environment.getProperty("app.notification.worker.enabled", Boolean.class, false));
        }
    }

    private static Path resolvePath(String relative) {
        Path path = Path.of(relative);
        if (!path.isAbsolute()) {
            path = Path.of(System.getProperty("user.dir", ".")).resolve(path).normalize();
        }
        return path;
    }

    private AdminkaKafkaProfilesFile loadOrCreate() {
        try {
            if (Files.isRegularFile(profilesPath)) {
                try (Reader reader = Files.newBufferedReader(profilesPath, StandardCharsets.UTF_8)) {
                    AdminkaKafkaProfilesFile loaded = objectMapper.readValue(reader, AdminkaKafkaProfilesFile.class);
                    if (loaded.getProfiles() == null) {
                        loaded.setProfiles(new ArrayList<>());
                    }
                    ensureActiveProfile(loaded);
                    return loaded;
                }
            }
            Optional<KafkaEventProducerExternalConfig> legacy = legacyConfigStore.load();
            if (legacy.isPresent()) {
                AdminkaKafkaProfile p = fromLegacyExternal(legacy.get(), "По умолчанию");
                AdminkaKafkaProfilesFile f = new AdminkaKafkaProfilesFile();
                f.setProfiles(new ArrayList<>(List.of(p)));
                f.setActiveProfileId(p.getId());
                persistLocked(f);
                return f;
            }
        } catch (IOException exception) {
            throw new IllegalStateException("Не удалось загрузить профили Kafka: " + profilesPath, exception);
        }
        AdminkaKafkaProfile def = fromDefaults("По умолчанию");
        AdminkaKafkaProfilesFile f = new AdminkaKafkaProfilesFile();
        f.setProfiles(new ArrayList<>(List.of(def)));
        f.setActiveProfileId(def.getId());
        try {
            persistLocked(f);
        } catch (IOException exception) {
            throw new IllegalStateException("Не удалось создать файл профилей Kafka: " + profilesPath, exception);
        }
        return f;
    }

    private AdminkaKafkaProfile fromDefaults(String displayName) {
        AdminkaKafkaProfile p = new AdminkaKafkaProfile();
        p.setId(UUID.randomUUID().toString());
        p.setName(displayName);
        p.setBootstrapServers(trimOrEmpty(defaultProperties.getBootstrapServers()));
        p.setTopic(trimOrEmpty(defaultProperties.getTopic()));
        p.setIntervalSeconds(Math.max(1, defaultProperties.getIntervalSeconds()));
        p.setEventsSchema(trimOrEmpty(defaultProperties.getEventsSchema()));
        p.setEventsTable(trimOrEmpty(defaultProperties.getEventsTable()));
        p.setClientProperties(new LinkedHashMap<>());
        return p;
    }

    private static AdminkaKafkaProfile fromLegacyExternal(KafkaEventProducerExternalConfig c, String displayName) {
        AdminkaKafkaProfile p = new AdminkaKafkaProfile();
        p.setId(UUID.randomUUID().toString());
        p.setName(displayName);
        p.setBootstrapServers(trimOrEmpty(c.getBootstrapServers()));
        p.setTopic(trimOrEmpty(c.getTopic()));
        p.setIntervalSeconds(c.getIntervalSeconds() != null ? Math.max(1, c.getIntervalSeconds()) : 10);
        p.setEventsSchema(trimOrEmpty(c.getEventsSchema()));
        p.setEventsTable(trimOrEmpty(c.getEventsTable()));
        p.setClientProperties(new LinkedHashMap<>());
        if (c.getClientProperties() != null) {
            p.setClientProperties(c.getClientProperties());
        }
        return p;
    }

    private static String trimOrEmpty(String s) {
        return s == null ? "" : s.trim();
    }

    private static void ensureActiveProfile(AdminkaKafkaProfilesFile f) {
        List<AdminkaKafkaProfile> list = f.getProfiles();
        if (list.isEmpty()) {
            throw new IllegalStateException("Файл профилей Kafka пуст");
        }
        String active = f.getActiveProfileId();
        if (active == null || active.isBlank()) {
            f.setActiveProfileId(list.get(0).getId());
            return;
        }
        boolean found = list.stream().anyMatch(x -> active.equals(x.getId()));
        if (!found) {
            f.setActiveProfileId(list.get(0).getId());
        }
    }

    public Map<String, Object> getPublicState() {
        synchronized (lock) {
            Map<String, Object> map = new LinkedHashMap<>();
            List<Map<String, Object>> list = new ArrayList<>();
            for (AdminkaKafkaProfile p : state.getProfiles()) {
                list.add(profileToPublicRow(p));
            }
            map.put("profiles", list);
            map.put("activeProfileId", state.getActiveProfileId());
            map.put("profilesFile", profilesPath.toAbsolutePath().normalize().toString());
            map.putAll(profileToFormFields(requireActiveProfile()));
            map.put("notificationWorker", notificationWorkerToPublicMap(state.getNotificationWorker()));
            map.put("eventsViaMessageBrokerEnabled", isEventsViaMessageBrokerEnabled(state));
            return map;
        }
    }

    private static boolean isEventsViaMessageBrokerEnabled(AdminkaKafkaProfilesFile f) {
        Boolean v = f.getEventsViaMessageBrokerEnabled();
        return v == null || Boolean.TRUE.equals(v);
    }

    private static Map<String, Object> notificationWorkerToPublicMap(NotificationWorkerFileSection nw) {
        Map<String, Object> nwm = new LinkedHashMap<>();
        if (nw != null) {
            nwm.put("enabled", Boolean.TRUE.equals(nw.getEnabled()));
            nwm.put("consumerGroupId", nw.getConsumerGroupId() == null ? "" : nw.getConsumerGroupId());
            nwm.put("eventTypeJsonPath", nw.getEventTypeJsonPath() == null ? "" : nw.getEventTypeJsonPath());
        } else {
            nwm.put("enabled", false);
            nwm.put("consumerGroupId", "");
            nwm.put("eventTypeJsonPath", "");
        }
        return nwm;
    }

    /** Фрагмент для {@link KafkaEventProducerService#status()}: список профилей и активный id. */
    public Map<String, Object> statusFragment() {
        synchronized (lock) {
            Map<String, Object> m = new LinkedHashMap<>();
            List<Map<String, Object>> list = new ArrayList<>();
            for (AdminkaKafkaProfile p : state.getProfiles()) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", p.getId());
                row.put("name", p.getName());
                list.add(row);
            }
            m.put("kafkaProfiles", list);
            m.put("activeKafkaProfileId", state.getActiveProfileId());
            return m;
        }
    }

    public AdminkaKafkaProfile getActiveProfileCopy() {
        synchronized (lock) {
            return requireActiveProfile().copy();
        }
    }

    public void updateActiveIntervalSeconds(int intervalSeconds) throws IOException {
        synchronized (lock) {
            AdminkaKafkaProfile p = requireActiveProfile();
            p.setIntervalSeconds(intervalSeconds);
            persistLocked(state);
        }
    }

    public void saveCurrentProfile(Map<String, Object> body) throws IOException {
        synchronized (lock) {
            applyEventsViaMessageBrokerFromBody(body);
            applyNotificationWorkerFromBody(body);
            AdminkaKafkaProfile p = requireActiveProfile();
            applyBodyToProfile(p, body);
            validateProfile(p);
            persistLocked(state);
        }
    }

    private void applyEventsViaMessageBrokerFromBody(Map<String, Object> body) {
        if (body == null) {
            return;
        }
        Object raw = body.get("eventsViaMessageBrokerEnabled");
        if (raw == null) {
            raw = body.get("events_via_message_broker_enabled");
        }
        if (raw instanceof Boolean b) {
            state.setEventsViaMessageBrokerEnabled(b);
        } else if (raw instanceof String s && !s.isBlank()) {
            state.setEventsViaMessageBrokerEnabled(Boolean.parseBoolean(s.trim()));
        }
    }

    private void applyNotificationWorkerFromBody(Map<String, Object> body) {
        if (body == null) {
            return;
        }
        Object raw = body.get("notificationWorker");
        if (!(raw instanceof Map<?, ?> m)) {
            return;
        }
        NotificationWorkerFileSection sec = state.getNotificationWorker();
        if (sec == null) {
            sec = new NotificationWorkerFileSection();
        }
        Object en = m.get("enabled");
        if (en instanceof Boolean b) {
            sec.setEnabled(b);
        } else if (en instanceof String s && !s.isBlank()) {
            sec.setEnabled(Boolean.parseBoolean(s.trim()));
        }
        if (m.containsKey("consumerGroupId")) {
            sec.setConsumerGroupId(stringOrEmpty(m.get("consumerGroupId")));
        }
        if (m.containsKey("eventTypeJsonPath")) {
            sec.setEventTypeJsonPath(stringOrEmpty(m.get("eventTypeJsonPath")));
        }
        state.setNotificationWorker(sec);
    }

    public void saveAsNewProfile(Map<String, Object> body) throws IOException {
        synchronized (lock) {
            applyEventsViaMessageBrokerFromBody(body);
            String name = stringOrEmpty(body.get("profileName"));
            if (name.isEmpty()) {
                name = stringOrEmpty(body.get("name"));
            }
            if (name.isEmpty()) {
                throw new IllegalArgumentException("Укажите наименование нового профиля");
            }
            AdminkaKafkaProfile p = new AdminkaKafkaProfile();
            p.setId(UUID.randomUUID().toString());
            p.setName(name);
            applyBodyToProfile(p, body);
            validateProfile(p);
            state.getProfiles().add(p);
            state.setActiveProfileId(p.getId());
            persistLocked(state);
        }
    }

    public void activateProfile(String profileId) throws IOException {
        synchronized (lock) {
            AdminkaKafkaProfile p = findProfile(profileId).orElseThrow(
                () -> new IllegalArgumentException("Профиль не найден")
            );
            state.setActiveProfileId(p.getId());
            persistLocked(state);
        }
    }

    public void deleteProfile(String profileId) throws IOException {
        synchronized (lock) {
            List<AdminkaKafkaProfile> list = state.getProfiles();
            if (list.size() <= 1) {
                throw new IllegalArgumentException("Нельзя удалить единственный профиль");
            }
            AdminkaKafkaProfile p = findProfile(profileId).orElseThrow(
                () -> new IllegalArgumentException("Профиль не найден")
            );
            list.removeIf(x -> x.getId().equals(p.getId()));
            if (Objects.equals(state.getActiveProfileId(), profileId)) {
                state.setActiveProfileId(list.get(0).getId());
            }
            ensureActiveProfile(state);
            persistLocked(state);
        }
    }

    /**
     * Проверка доступа к топику (metadata). Тело может содержать {@code profileId} и переопределения полей.
     */
    public void testTopicAccess(Map<String, Object> body) throws Exception {
        AdminkaKafkaProfile probe;
        synchronized (lock) {
            String id = stringOrEmpty(body != null ? body.get("profileId") : null);
            if (!id.isEmpty()) {
                probe = findProfile(id).orElseThrow(() -> new IllegalArgumentException("Профиль не найден")).copy();
            } else {
                probe = requireActiveProfile().copy();
            }
        }
        if (body != null) {
            applyBodyToProfile(probe, body);
        }
        validateProfile(probe);
        runDescribeTopic(probe);
    }

    private static void runDescribeTopic(AdminkaKafkaProfile p) throws Exception {
        Properties props = new Properties();
        props.put(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, p.getBootstrapServers().trim());
        props.put(AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG, "10000");
        props.put(AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG, "15000");
        mergeClientProperties(props, p.getClientProperties());
        String[] topics = p.resolveConsumerSubscriptionTopics();
        if (topics.length == 0) {
            throw new IllegalArgumentException("Нет топиков для проверки доступа");
        }
        String topic = topics[0];
        try (AdminClient admin = AdminClient.create(props)) {
            admin.describeTopics(Collections.singleton(topic)).topicNameValues().get(topic).get(15, TimeUnit.SECONDS);
        }
    }

    public static void mergeClientProperties(Properties target, Map<String, String> extra) {
        if (extra == null) {
            return;
        }
        for (Map.Entry<String, String> e : extra.entrySet()) {
            if (e.getKey() != null && !e.getKey().isBlank() && e.getValue() != null) {
                target.put(e.getKey().trim(), e.getValue());
            }
        }
    }

    private static Map<String, Object> profileToPublicRow(AdminkaKafkaProfile p) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", p.getId());
        row.put("name", p.getName());
        row.put("bootstrapServers", p.getBootstrapServers());
        row.put("topic", p.getTopic());
        row.put("topics", new ArrayList<>(p.getTopics()));
        row.put("intervalSeconds", p.getIntervalSeconds());
        row.put("eventsSchema", p.getEventsSchema());
        row.put("eventsTable", p.getEventsTable());
        row.put("clientProperties", new LinkedHashMap<>(p.getClientProperties()));
        return row;
    }

    private static Map<String, Object> profileToFormFields(AdminkaKafkaProfile p) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("profileName", p.getName());
        map.put("bootstrapServers", p.getBootstrapServers());
        map.put("topic", p.getTopic());
        map.put("topics", new ArrayList<>(p.getTopics()));
        map.put("intervalSeconds", p.getIntervalSeconds());
        map.put("eventsSchema", p.getEventsSchema());
        map.put("eventsTable", p.getEventsTable());
        map.put("clientProperties", new LinkedHashMap<>(p.getClientProperties()));
        map.put("clientPropertiesText", clientPropertiesToText(p.getClientProperties()));
        return map;
    }

    private static String clientPropertiesToText(Map<String, String> m) {
        if (m == null || m.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : m.entrySet()) {
            if (e.getKey() == null || e.getKey().isBlank()) {
                continue;
            }
            sb.append(e.getKey().trim()).append("=").append(e.getValue() == null ? "" : e.getValue()).append('\n');
        }
        return sb.toString().trim();
    }

    private void applyBodyToProfile(AdminkaKafkaProfile p, Map<String, Object> body) {
        if (body == null) {
            return;
        }
        String pn = stringOrEmpty(body.get("profileName"));
        if (!pn.isEmpty()) {
            p.setName(pn);
        }
        String bs = stringOrEmpty(body.get("bootstrapServers"));
        if (!bs.isEmpty() || body.containsKey("bootstrapServers")) {
            p.setBootstrapServers(bs);
        }
        String topic = stringOrEmpty(body.get("topic"));
        if (!topic.isEmpty() || body.containsKey("topic")) {
            p.setTopic(topic);
        }
        if (body.containsKey("topics")) {
            Object topicsObj = body.get("topics");
            if (topicsObj instanceof List<?> rawList) {
                List<String> tl = new ArrayList<>();
                for (Object o : rawList) {
                    if (o == null) {
                        continue;
                    }
                    String ts = String.valueOf(o).trim();
                    if (!ts.isEmpty()) {
                        tl.add(ts);
                    }
                }
                p.setTopics(tl);
            } else {
                p.setTopics(new ArrayList<>());
            }
        }
        Object intervalObj = body.get("intervalSeconds");
        if (intervalObj instanceof Number n) {
            p.setIntervalSeconds(Math.max(1, n.intValue()));
        } else if (intervalObj instanceof String s && !s.isBlank()) {
            p.setIntervalSeconds(Math.max(1, Integer.parseInt(s.trim())));
        }
        String schema = stringOrEmpty(body.get("eventsSchema"));
        if (!schema.isEmpty() || body.containsKey("eventsSchema")) {
            p.setEventsSchema(schema);
        }
        String table = stringOrEmpty(body.get("eventsTable"));
        if (!table.isEmpty() || body.containsKey("eventsTable")) {
            p.setEventsTable(table);
        }
        Object mapObj = body.get("clientProperties");
        if (mapObj instanceof Map<?, ?> raw) {
            Map<String, String> out = new LinkedHashMap<>();
            for (Map.Entry<?, ?> e : raw.entrySet()) {
                if (e.getKey() != null && e.getValue() != null) {
                    out.put(String.valueOf(e.getKey()).trim(), String.valueOf(e.getValue()));
                }
            }
            p.setClientProperties(out);
        }
        String text = stringOrEmpty(body.get("clientPropertiesText"));
        if (body.containsKey("clientPropertiesText")) {
            p.setClientProperties(parseClientPropertiesText(text));
        }
    }

    private static Map<String, String> parseClientPropertiesText(String text) {
        Map<String, String> out = new LinkedHashMap<>();
        if (text == null || text.isBlank()) {
            return out;
        }
        for (String line : text.split("\\R")) {
            String t = line.trim();
            if (t.isEmpty() || t.startsWith("#")) {
                continue;
            }
            int eq = t.indexOf('=');
            if (eq <= 0) {
                continue;
            }
            String k = t.substring(0, eq).trim();
            String v = t.substring(eq + 1).trim();
            if (!k.isEmpty()) {
                out.put(k, v);
            }
        }
        return out;
    }

    private static void validateProfile(AdminkaKafkaProfile p) {
        if (p.getBootstrapServers() == null || p.getBootstrapServers().isBlank()) {
            throw new IllegalArgumentException("Укажите bootstrap-серверы Kafka");
        }
        if (!p.hasConsumerTopicsConfigured()) {
            throw new IllegalArgumentException("Укажите топик или непустой список topics");
        }
        if (p.getEventsSchema() == null || p.getEventsSchema().isBlank()) {
            throw new IllegalArgumentException("Укажите схему БД");
        }
        if (p.getEventsTable() == null || p.getEventsTable().isBlank()) {
            throw new IllegalArgumentException("Укажите таблицу событий");
        }
        if (p.getIntervalSeconds() < 1) {
            throw new IllegalArgumentException("Интервал публикации должен быть не меньше 1 с");
        }
    }

    private AdminkaKafkaProfile requireActiveProfile() {
        AdminkaKafkaProfile p = findProfile(state.getActiveProfileId()).orElse(null);
        if (p == null && !state.getProfiles().isEmpty()) {
            p = state.getProfiles().get(0);
            state.setActiveProfileId(p.getId());
        }
        if (p == null) {
            throw new IllegalStateException("Нет профилей Kafka");
        }
        return p;
    }

    private Optional<AdminkaKafkaProfile> findProfile(String id) {
        if (id == null || id.isBlank()) {
            return Optional.empty();
        }
        return state.getProfiles().stream().filter(x -> id.equals(x.getId())).findFirst();
    }

    private static String stringOrEmpty(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private void persistLocked(AdminkaKafkaProfilesFile f) throws IOException {
        Path parent = profilesPath.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        objectMapper.writeValue(profilesPath.toFile(), f);
    }
}
