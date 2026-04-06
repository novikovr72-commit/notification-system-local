package com.notification.worker;

import com.notificationbuilder.backend.kafka.AdminkaKafkaProfile;
import com.notificationbuilder.backend.kafka.AdminkaKafkaProfilesService;
import com.notificationbuilder.backend.notification.NotificationDataSchemaProperties;
import com.notificationbuilder.backend.notification.NotificationIncomingEventLogProperties;
import com.notificationbuilder.backend.notification.NotificationSchemaRepository;
import com.notificationbuilder.backend.notification.runtime.NotificationIncomingEventRuntimeService;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashMap;
import java.util.Map;
import java.util.Properties;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Conditional;
import org.springframework.core.env.Environment;
import org.springframework.kafka.annotation.EnableKafka;
import org.springframework.kafka.config.ConcurrentKafkaListenerContainerFactory;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.kafka.core.ConsumerFactory;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.listener.MessageListenerContainer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@AutoConfiguration
@Conditional(NotificationWorkerActivationCondition.class)
@EnableKafka
@EnableConfigurationProperties(NotificationWorkerBootProperties.class)
public class NotificationWorkerAutoConfiguration {

    private static final Logger log = LoggerFactory.getLogger(NotificationWorkerAutoConfiguration.class);

    @Bean
    public ApplicationRunner notificationWorkerStartupLog(
        Environment environment,
        AdminkaKafkaProfilesService kafkaProfiles,
        NotificationWorkerBootProperties props,
        NotificationDataSchemaProperties dataSchemaProperties
    ) {
        return args -> {
            log.info(
                "notification-worker: свойства enabled={} effective-enabled={} kafka-listener-effective-active={}",
                environment.getProperty("app.notification.worker.enabled"),
                environment.getProperty("app.notification.worker.effective-enabled"),
                environment.getProperty("app.notification.worker.kafka-listener-effective-active"));
            if (!kafkaProfiles.isNotificationWorkerProcessingEnabled()) {
                log.warn(
                    "notification-worker: пайплайн уведомлений выключен — сообщения Kafka пишутся в журнал со статусом FAILED "
                        + "и без формирования уведомлений");
            }
            log.info(
                "notification-worker: целевая таблица журнала в БД — {} (проверяйте запросы в этой схеме)",
                dataSchemaProperties.qualify("incoming_event_log"));
            AdminkaKafkaProfile p = kafkaProfiles.getActiveProfileCopy();
            String gid = props.getConsumerGroupId();
            if (gid == null || gid.isBlank()) {
                gid = "notification-local-event-worker";
            }
            String[] subTopics = p.resolveConsumerSubscriptionTopics();
            log.info(
                "notification-worker: consumer запущен; topics={}; group=\"{}\"; bootstrap=\"{}\"",
                subTopics.length == 0 ? "(пусто)" : java.util.List.of(subTopics),
                gid,
                p.getBootstrapServers());
            String etPath = props.getEventTypeJsonPath();
            if (etPath == null || etPath.isBlank()) {
                log.info(
                    "notification-worker: путь к типу уведомления в JSON не задан в настройках Kafka — используется {}",
                    "eventType");
            } else {
                log.info("notification-worker: путь к типу уведомления в JSON=\"{}\"", etPath.trim());
            }
            if (subTopics.length == 0) {
                log.error(
                    "notification-worker: в активном профиле Kafka нет топиков для подписки — записей в журнал не будет");
            }
        };
    }

    @Bean
    public ApplicationRunner notificationWorkerKafkaDiagnostics(KafkaListenerEndpointRegistry registry) {
        return args -> {
            if (registry.getListenerContainerIds().isEmpty()) {
                log.warn("notification-worker: KafkaListenerEndpointRegistry пуст — слушатели Kafka не зарегистрированы");
                return;
            }
            for (MessageListenerContainer c : registry.getListenerContainers()) {
                log.info(
                    "notification-worker: kafka listener-container id={} groupId={} isRunning={}",
                    c.getListenerId(),
                    c.getGroupId(),
                    c.isRunning());
            }
            var scheduler =
                Executors.newSingleThreadScheduledExecutor(
                    r -> {
                        Thread t = new Thread(r, "notification-worker-kafka-diag");
                        t.setDaemon(true);
                        return t;
                    });
            scheduler.schedule(
                () -> {
                    try {
                        for (MessageListenerContainer c : registry.getListenerContainers()) {
                            log.info(
                                "notification-worker: через ~5 с после старта: listenerId={} assignedPartitions={}",
                                c.getListenerId(),
                                c.getAssignedPartitions());
                        }
                    } catch (Exception e) {
                        log.warn("notification-worker: диагностика партиций: {}", e.toString());
                    } finally {
                        scheduler.shutdown();
                    }
                },
                5,
                TimeUnit.SECONDS);
        };
    }

    @Bean
    public NotificationWorkerTopicHolder notificationWorkerTopicHolder(AdminkaKafkaProfilesService profiles) {
        return new NotificationWorkerTopicHolder(profiles);
    }

    @Bean
    public ConsumerFactory<String, String> notificationWorkerConsumerFactory(
        AdminkaKafkaProfilesService kafkaProfiles,
        NotificationWorkerBootProperties props
    ) {
        AdminkaKafkaProfile p = kafkaProfiles.getActiveProfileCopy();
        Map<String, Object> cfg = new HashMap<>();
        cfg.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, p.getBootstrapServers().trim());
        cfg.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        cfg.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        Properties cp = new Properties();
        AdminkaKafkaProfilesService.mergeClientProperties(cp, p.getClientProperties());
        for (String name : cp.stringPropertyNames()) {
            cfg.put(name, cp.getProperty(name));
        }
        String gid = props.getConsumerGroupId();
        if (gid == null || gid.isBlank()) {
            gid = "notification-local-event-worker";
        }
        /*
         * clientProperties профиля нередко содержат auto.offset.reset=latest / group.id — если мержить их последним,
         * воркер не читает уже существующие сообщения и журнал остаётся пустым без нового трафика.
         */
        cfg.put(ConsumerConfig.GROUP_ID_CONFIG, gid.trim());
        cfg.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        cfg.put(ConsumerConfig.ENABLE_AUTO_COMMIT_CONFIG, true);
        return new DefaultKafkaConsumerFactory<>(cfg);
    }

    @Bean
    public ConcurrentKafkaListenerContainerFactory<String, String> notificationWorkerKafkaListenerContainerFactory(
        ConsumerFactory<String, String> notificationWorkerConsumerFactory
    ) {
        ConcurrentKafkaListenerContainerFactory<String, String> f = new ConcurrentKafkaListenerContainerFactory<>();
        f.setConsumerFactory(notificationWorkerConsumerFactory);
        return f;
    }

    @Bean
    public NotificationWorkerEventTypePathResolver notificationWorkerEventTypePathResolver(
        NotificationWorkerBootProperties props
    ) {
        return new NotificationWorkerEventTypePathResolver(props);
    }

    @Bean
    public NotificationEventKafkaListener notificationEventKafkaListener(
        NotificationSchemaRepository schemaRepository,
        ObjectMapper objectMapper,
        NotificationWorkerEventTypePathResolver eventTypePathResolver,
        NotificationIncomingEventRuntimeService incomingEventRuntimeService,
        NotificationIncomingEventLogProperties incomingEventLogUrlProperties,
        AdminkaKafkaProfilesService kafkaProfilesService,
        NotificationWorkerBootProperties workerBootProperties
    ) {
        return new NotificationEventKafkaListener(
            schemaRepository,
            objectMapper,
            eventTypePathResolver,
            incomingEventRuntimeService,
            incomingEventLogUrlProperties,
            kafkaProfilesService,
            workerBootProperties);
    }
}
