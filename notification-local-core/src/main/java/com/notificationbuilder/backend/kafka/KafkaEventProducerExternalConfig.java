package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Сериализация настроек продюсера во внешний JSON-файл (legacy, миграция в профили).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public class KafkaEventProducerExternalConfig {

    private String bootstrapServers;
    private String topic;
    private Integer intervalSeconds;
    private String eventsSchema;
    private String eventsTable;
    private Map<String, String> clientProperties;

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

    public Integer getIntervalSeconds() {
        return intervalSeconds;
    }

    public void setIntervalSeconds(Integer intervalSeconds) {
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

    public Map<String, String> getClientProperties() {
        return clientProperties;
    }

    public void setClientProperties(Map<String, String> clientProperties) {
        this.clientProperties = clientProperties != null ? new LinkedHashMap<>(clientProperties) : null;
    }
}
