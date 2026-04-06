package com.notificationbuilder.backend.kafka;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Component
@ConfigurationProperties(prefix = "app.kafka-event-producer")
public class KafkaEventProducerProperties {

    /**
     * Список брокеров Kafka.
     */
    private String bootstrapServers = "localhost:9092";

    private String topic = "events-topic";

    private int intervalSeconds = 10;

    private String eventsSchema = "public";

    private String eventsTable = "events";

    /**
     * JSON-файл с сохранёнными настройками. Пусто = {@code ~/.config/adminka/kafka-event-producer.json}.
     */
    private String configFile = "";

    public String getBootstrapServers() {
        return bootstrapServers;
    }

    public void setBootstrapServers(String bootstrapServers) {
        this.bootstrapServers = bootstrapServers;
    }

    public String getTopic() {
        return topic;
    }

    public void setTopic(String topic) {
        this.topic = topic;
    }

    public int getIntervalSeconds() {
        return intervalSeconds;
    }

    public void setIntervalSeconds(int intervalSeconds) {
        this.intervalSeconds = intervalSeconds;
    }

    public String getEventsSchema() {
        return eventsSchema;
    }

    public void setEventsSchema(String eventsSchema) {
        this.eventsSchema = eventsSchema;
    }

    public String getEventsTable() {
        return eventsTable;
    }

    public void setEventsTable(String eventsTable) {
        this.eventsTable = eventsTable;
    }

    public String getConfigFile() {
        return configFile;
    }

    public void setConfigFile(String configFile) {
        this.configFile = configFile != null ? configFile : "";
    }
}
