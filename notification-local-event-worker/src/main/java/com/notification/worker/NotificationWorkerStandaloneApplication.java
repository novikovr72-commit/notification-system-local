package com.notification.worker;

import com.notificationbuilder.backend.AdminkaDatabaseConfiguration;
import com.notificationbuilder.backend.AdminkaDatabaseProfilesDbLoader;
import com.notificationbuilder.backend.AdminkaDatabaseProfilesJdbcStore;
import com.notificationbuilder.backend.AdminkaDatabaseProfilesService;
import com.notificationbuilder.backend.CamelCaseResponseAdvice;
import com.notificationbuilder.backend.DatabaseSettingsController;
import com.notificationbuilder.backend.NbStandaloneDataSourceConfiguration;
import com.notificationbuilder.backend.kafka.AdminkaKafkaProfilesService;
import com.notificationbuilder.backend.kafka.EventRandomRowRepository;
import com.notificationbuilder.backend.kafka.KafkaConnectionSettingsController;
import com.notificationbuilder.backend.kafka.KafkaEventProducerConfigFileStore;
import com.notificationbuilder.backend.kafka.KafkaEventProducerController;
import com.notificationbuilder.backend.kafka.KafkaEventProducerProperties;
import com.notificationbuilder.backend.kafka.KafkaEventProducerService;
import com.notificationbuilder.backend.notification.NotificationAppExtraController;
import com.notificationbuilder.backend.notification.NotificationAppSettingsService;
import com.notificationbuilder.backend.notification.NotificationAuditProperties;
import com.notificationbuilder.backend.notification.NotificationConstructorController;
import com.notificationbuilder.backend.notification.NotificationConstructorPublicController;
import com.notificationbuilder.backend.notification.NotificationConstructorService;
import com.notificationbuilder.backend.notification.NotificationDataSchemaProperties;
import com.notificationbuilder.backend.notification.NotificationDirectEventParameterSourceService;
import com.notificationbuilder.backend.notification.NotificationIncomingEventLogProperties;
import com.notificationbuilder.backend.notification.NotificationPreparedNotificationProperties;
import com.notificationbuilder.backend.notification.NotificationSchemaRepository;
import com.notificationbuilder.backend.notification.NotificationSpSettingsRepository;
import com.notificationbuilder.backend.notification.NotificationUserAuditService;
import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.ComponentScans;
import org.springframework.context.annotation.FilterType;
import org.springframework.kafka.annotation.EnableKafka;

/**
 * Отдельный процесс без HTTP: только Spring + JDBC + Kafka consumer воркера.
 * Запуск: {@code java -jar notification-event-worker-*-exec.jar}. Должен совпадать набор бинов с NB
 * (см. {@code com.notificationbuilder.NotificationBuilderApplication}).
 */
@SpringBootApplication
@EnableKafka
@ComponentScans({
    @ComponentScan(basePackages = "com.notificationbuilder.backend.notification.runtime", useDefaultFilters = true),
    @ComponentScan(basePackageClasses = NotificationWorkerStandaloneApplication.class),
    @ComponentScan(
        basePackages = "com.notificationbuilder.backend.notification",
        useDefaultFilters = false,
        includeFilters = {
            @ComponentScan.Filter(
                type = FilterType.ASSIGNABLE_TYPE,
                classes = {
                    NotificationAppExtraController.class,
                    NotificationAppSettingsService.class,
                    NotificationAuditProperties.class,
                    NotificationConstructorController.class,
                    NotificationConstructorPublicController.class,
                    NotificationConstructorService.class,
                    NotificationDirectEventParameterSourceService.class,
                    NotificationIncomingEventLogProperties.class,
                    NotificationPreparedNotificationProperties.class,
                    NotificationSchemaRepository.class,
                    NotificationDataSchemaProperties.class,
                    NotificationSpSettingsRepository.class,
                    NotificationUserAuditService.class
                }
            )
        }
    ),
    @ComponentScan(
        basePackages = "com.notificationbuilder.backend",
        useDefaultFilters = false,
        includeFilters = @ComponentScan.Filter(
            type = FilterType.ASSIGNABLE_TYPE,
            classes = {
                CamelCaseResponseAdvice.class,
                AdminkaDatabaseProfilesService.class,
                AdminkaDatabaseProfilesJdbcStore.class,
                AdminkaDatabaseProfilesDbLoader.class,
                NbStandaloneDataSourceConfiguration.class,
                AdminkaDatabaseConfiguration.class,
                DatabaseSettingsController.class,
                AdminkaKafkaProfilesService.class,
                KafkaEventProducerProperties.class,
                KafkaEventProducerConfigFileStore.class,
                EventRandomRowRepository.class,
                KafkaEventProducerService.class,
                KafkaConnectionSettingsController.class,
                KafkaEventProducerController.class
            }
        )
    )
})
public class NotificationWorkerStandaloneApplication {

    public static void main(String[] args) {
        SpringApplication app = new SpringApplication(NotificationWorkerStandaloneApplication.class);
        app.setWebApplicationType(WebApplicationType.NONE);
        app.setDefaultProperties(
            Map.of(
                "app.notification.worker.enabled",
                "true",
                "app.nb.standalone-datasource",
                "true",
                "spring.main.banner-mode",
                "off"));
        app.run(args);
    }
}
