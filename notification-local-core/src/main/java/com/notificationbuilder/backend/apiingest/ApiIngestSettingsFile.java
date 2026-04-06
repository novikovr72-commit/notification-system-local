package com.notificationbuilder.backend.apiingest;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Настройки приёма событий по HTTP (файл JSON рядом с рабочим каталогом NB).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class ApiIngestSettingsFile {

    private int version = 1;
    /** {@code null} или {@code false} — приём по API выключен. */
    private Boolean apiIngestEnabled;
    /** Путь относительно контекста приложения, начинается с {@code /}. */
    private String relativePath = "/integration/incoming-events";
    /** Общий секрет для заголовка {@code X-Api-Key} (опционально). */
    private String apiKey;

    public int getVersion() {
        return version;
    }

    public void setVersion(int version) {
        this.version = version;
    }

    public Boolean getApiIngestEnabled() {
        return apiIngestEnabled;
    }

    public void setApiIngestEnabled(Boolean apiIngestEnabled) {
        this.apiIngestEnabled = apiIngestEnabled;
    }

    public String getRelativePath() {
        return relativePath;
    }

    public void setRelativePath(String relativePath) {
        this.relativePath = relativePath;
    }

    public String getApiKey() {
        return apiKey;
    }

    public void setApiKey(String apiKey) {
        this.apiKey = apiKey;
    }
}
