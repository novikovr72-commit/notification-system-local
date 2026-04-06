package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class KafkaEventProducerConfigFileStore {

    private static final Logger log = LoggerFactory.getLogger(KafkaEventProducerConfigFileStore.class);

    private final KafkaEventProducerProperties properties;
    private final ObjectMapper objectMapper;

    public KafkaEventProducerConfigFileStore(
        KafkaEventProducerProperties properties,
        ObjectMapper objectMapper
    ) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public Path resolvedPath() {
        String cf = properties.getConfigFile();
        if (cf == null || cf.isBlank()) {
            return Path.of(System.getProperty("user.home", "."), ".config", "adminka", "kafka-event-producer.json")
                .toAbsolutePath()
                .normalize();
        }
        return Path.of(cf.trim()).toAbsolutePath().normalize();
    }

    public Optional<KafkaEventProducerExternalConfig> load() {
        Path path = resolvedPath();
        if (!Files.isRegularFile(path)) {
            return Optional.empty();
        }
        try {
            return Optional.of(objectMapper.readValue(path.toFile(), KafkaEventProducerExternalConfig.class));
        } catch (Exception e) {
            log.warn("Не удалось прочитать внешний конфиг продюсера Kafka: {}", path, e);
            return Optional.empty();
        }
    }

    public void save(KafkaEventProducerExternalConfig config) throws Exception {
        Path path = resolvedPath();
        Path parent = path.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        objectMapper.writerWithDefaultPrettyPrinter().writeValue(path.toFile(), config);
        log.info("Сохранены настройки продюсера Kafka: {}", path);
    }
}
