package com.notificationbuilder.backend.notification;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Квалифицированные имена таблиц конструктора: {@code schema + "." + tablePrefix + имя_без_префикса}.
 * По умолчанию — только {@code sp_notification.sp_*} (standalone Notification Builder). Monolith adminka
 * задаёт в {@code application.yml} {@code notification} / {@code ai_}.
 */
@Component
@ConfigurationProperties(prefix = "app.notification.data")
public class NotificationDataSchemaProperties {

    /** PostgreSQL schema (NB по умолчанию — только {@code sp_notification}). */
    private String schema = "sp_notification";

    /** Префикс таблиц (NB — {@code sp_}). */
    private String tablePrefix = "sp_";

    public String qualify(String tableWithoutPrefix) {
        return schema + "." + tablePrefix + tableWithoutPrefix;
    }

    public String getSchema() {
        return schema;
    }

    public void setSchema(String schema) {
        this.schema = schema;
    }

    public String getTablePrefix() {
        return tablePrefix;
    }

    public void setTablePrefix(String tablePrefix) {
        this.tablePrefix = tablePrefix;
    }
}
