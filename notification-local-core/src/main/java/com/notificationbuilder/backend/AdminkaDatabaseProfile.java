package com.notificationbuilder.backend;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * Профиль подключения к PostgreSQL (имя, параметры; пароль хранится в файле профилей на сервере).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public class AdminkaDatabaseProfile {

    private String id;
    private String name = "";
    private String host = "";
    private int port = PostgresJdbcUrlUtils.DEFAULT_PORT;
    private String database = "";
    private String username = "";
    private String password = "";
    /** Query без ведущего {@code ?} */
    private String urlQuery = "";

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

    public String getHost() {
        return host;
    }

    public void setHost(String host) {
        this.host = host == null ? "" : host;
    }

    public int getPort() {
        return port;
    }

    public void setPort(int port) {
        this.port = port;
    }

    public String getDatabase() {
        return database;
    }

    public void setDatabase(String database) {
        this.database = database == null ? "" : database;
    }

    public String getUsername() {
        return username;
    }

    public void setUsername(String username) {
        this.username = username == null ? "" : username;
    }

    public String getPassword() {
        return password;
    }

    public void setPassword(String password) {
        this.password = password == null ? "" : password;
    }

    public String getUrlQuery() {
        return urlQuery;
    }

    public void setUrlQuery(String urlQuery) {
        this.urlQuery = urlQuery == null ? "" : urlQuery;
    }

    public AdminkaDatabaseProfile copy() {
        AdminkaDatabaseProfile c = new AdminkaDatabaseProfile();
        c.id = this.id;
        c.name = this.name;
        c.host = this.host;
        c.port = this.port;
        c.database = this.database;
        c.username = this.username;
        c.password = this.password;
        c.urlQuery = this.urlQuery;
        return c;
    }
}
