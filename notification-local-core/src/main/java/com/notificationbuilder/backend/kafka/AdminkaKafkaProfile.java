package com.notificationbuilder.backend.kafka;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Профиль подключения Kafka (топик, источник строк из БД, доп. свойства клиента).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class AdminkaKafkaProfile {

    private String id;
    private String name = "";
    private String bootstrapServers = "";
    private String topic = "";
    /**
     * Несколько топиков для consumer одного профиля (единый NB / несколько потоков событий).
     * Если список непустой, воркер подписывается на него; иначе используется {@link #topic}.
     */
    private List<String> topics = new ArrayList<>();
    private int intervalSeconds = 10;
    private String eventsSchema = "public";
    private String eventsTable = "events";
    /** Дополнительные ключи {@link org.apache.kafka.clients.producer.ProducerConfig} и общие для producer/consumer/admin. */
    private Map<String, String> clientProperties = new LinkedHashMap<>();

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name == null ? "" : name;
    }

    public String getBootstrapServers() {
        return bootstrapServers;
    }

    public void setBootstrapServers(String bootstrapServers) {
        this.bootstrapServers = bootstrapServers == null ? "" : bootstrapServers;
    }

    public String getTopic() {
        return topic;
    }

    public void setTopic(String topic) {
        this.topic = topic == null ? "" : topic;
    }

    public List<String> getTopics() {
        return topics;
    }

    public void setTopics(List<String> topics) {
        this.topics = topics != null ? new ArrayList<>(topics) : new ArrayList<>();
    }

    /** Есть ли хотя бы один непустой топик для consumer (поле {@code topic} или {@code topics}). */
    public boolean hasConsumerTopicsConfigured() {
        if (topics != null) {
            for (String t : topics) {
                if (t != null && !t.isBlank()) {
                    return true;
                }
            }
        }
        return topic != null && !topic.isBlank();
    }

    /** Топики для подписки consumer: непустые элементы {@code topics}, иначе один {@code topic}. */
    public String[] resolveConsumerSubscriptionTopics() {
        List<String> out = new ArrayList<>();
        if (topics != null) {
            for (String t : topics) {
                if (t != null && !t.trim().isEmpty()) {
                    out.add(t.trim());
                }
            }
        }
        if (out.isEmpty() && topic != null && !topic.isBlank()) {
            out.add(topic.trim());
        }
        return out.toArray(new String[0]);
    }

    public int getIntervalSeconds() {
        return intervalSeconds;
    }

    public void setIntervalSeconds(int intervalSeconds) {
        this.intervalSeconds = Math.max(1, intervalSeconds);
    }

    public String getEventsSchema() {
        return eventsSchema;
    }

    public void setEventsSchema(String eventsSchema) {
        this.eventsSchema = eventsSchema == null ? "" : eventsSchema;
    }

    public String getEventsTable() {
        return eventsTable;
    }

    public void setEventsTable(String eventsTable) {
        this.eventsTable = eventsTable == null ? "" : eventsTable;
    }

    public Map<String, String> getClientProperties() {
        return clientProperties;
    }

    public void setClientProperties(Map<String, String> clientProperties) {
        this.clientProperties = clientProperties != null ? new LinkedHashMap<>(clientProperties) : new LinkedHashMap<>();
    }

    public AdminkaKafkaProfile copy() {
        AdminkaKafkaProfile c = new AdminkaKafkaProfile();
        c.id = this.id;
        c.name = this.name;
        c.bootstrapServers = this.bootstrapServers;
        c.topic = this.topic;
        c.topics = new ArrayList<>(this.topics);
        c.intervalSeconds = this.intervalSeconds;
        c.eventsSchema = this.eventsSchema;
        c.eventsTable = this.eventsTable;
        c.clientProperties = new LinkedHashMap<>(this.clientProperties);
        return c;
    }
}
