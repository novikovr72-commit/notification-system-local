package com.notificationbuilder.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Properties;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.stereotype.Service;

/**
 * Профили подключения к БД: JSON на диске, дублирование в таблицу
 * {@code <app.notification.data.schema>.adminka_database_profiles_store} активной СУБД;
 * активный профиль применяется к {@link DriverManagerDataSource} без перезапуска.
 */
@Service
public class AdminkaDatabaseProfilesService {

    private static final Logger log = LoggerFactory.getLogger(AdminkaDatabaseProfilesService.class);

    /** Данные для JDBC к активному профилю БД (интроспекция схем через отдельное соединение). */
    public record ActiveDatabaseJdbc(String jdbcUrl, String username, String password) {}

    private static final String LEGACY_KEY_URL = "spring.datasource.url";
    private static final String LEGACY_KEY_USER = "spring.datasource.username";
    private static final String LEGACY_KEY_PASS = "spring.datasource.password";

    private final Path profilesPath;
    private final Path legacyPropertiesPath;
    private final ObjectMapper objectMapper = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

    private final Object lock = new Object();
    private AdminkaDatabaseProfilesFile state;
    private volatile DriverManagerDataSource mutableDataSource;

    private final ObjectProvider<AdminkaDatabaseProfilesJdbcStore> profilesJdbcStore;

    private final boolean standaloneDatasource;

    /** Активная строка подключения (резолв Spring при старте), для {@link #getActiveDatabaseJdbc()} в режиме standalone. */
    private final String springDatasourceUrl;

    private final String springDatasourceUsername;

    private final String springDatasourcePassword;

    public AdminkaDatabaseProfilesService(
        @Value("${app.database-profiles-file:config/adminka-database-profiles.json}") String profilesFileRelative,
        @Value("${app.database-config-file:config/adminka-database.properties}") String legacyPropertiesRelative,
        @Value("${spring.datasource.url:jdbc:postgresql://localhost:5432/employees}") String defaultJdbcUrl,
        @Value("${spring.datasource.username:roman}") String defaultUsername,
        @Value("${spring.datasource.password:}") String defaultPassword,
        @Value("${app.nb.standalone-datasource:false}") boolean standaloneDatasource,
        ObjectProvider<AdminkaDatabaseProfilesJdbcStore> profilesJdbcStore
    ) {
        this.profilesPath = resolvePath(profilesFileRelative);
        this.legacyPropertiesPath = resolvePath(legacyPropertiesRelative);
        this.profilesJdbcStore = profilesJdbcStore;
        this.standaloneDatasource = standaloneDatasource;
        this.springDatasourceUrl = defaultJdbcUrl;
        this.springDatasourceUsername = defaultUsername == null ? "" : defaultUsername;
        this.springDatasourcePassword = defaultPassword == null ? "" : defaultPassword;
        this.state =
            standaloneDatasource
                ? loadStandaloneInMemoryOnly(defaultJdbcUrl, defaultUsername, defaultPassword)
                : loadOrCreate(defaultJdbcUrl, defaultUsername, defaultPassword);
    }

    public boolean isStandaloneDatasource() {
        return standaloneDatasource;
    }

    private static AdminkaDatabaseProfilesFile loadStandaloneInMemoryOnly(
        String defaultJdbcUrl,
        String defaultUsername,
        String defaultPassword
    ) {
        AdminkaDatabaseProfile def = fromEnvDefaults(defaultJdbcUrl, defaultUsername, defaultPassword, "spring.datasource");
        AdminkaDatabaseProfilesFile f = new AdminkaDatabaseProfilesFile();
        f.setProfiles(new ArrayList<>(List.of(def)));
        f.setActiveProfileId(def.getId());
        return f;
    }

    private static Path resolvePath(String relative) {
        Path path = Path.of(relative);
        if (!path.isAbsolute()) {
            path = Path.of(System.getProperty("user.dir", ".")).resolve(path).normalize();
        }
        return path;
    }

    private AdminkaDatabaseProfilesFile loadOrCreate(String defaultJdbcUrl, String defaultUsername, String defaultPassword) {
        try {
            if (Files.isRegularFile(profilesPath)) {
                try (Reader reader = Files.newBufferedReader(profilesPath, StandardCharsets.UTF_8)) {
                    AdminkaDatabaseProfilesFile loaded = objectMapper.readValue(reader, AdminkaDatabaseProfilesFile.class);
                    if (loaded.getProfiles() == null) {
                        loaded.setProfiles(new ArrayList<>());
                    }
                    ensureActiveProfile(loaded);
                    return loaded;
                }
            }
            if (Files.isRegularFile(legacyPropertiesPath)) {
                AdminkaDatabaseProfile p = migrateFromLegacyProperties(defaultJdbcUrl, defaultUsername, defaultPassword);
                AdminkaDatabaseProfilesFile f = new AdminkaDatabaseProfilesFile();
                f.setProfiles(new ArrayList<>(List.of(p)));
                f.setActiveProfileId(p.getId());
                persistLocked(f);
                return f;
            }
        } catch (IOException exception) {
            throw new IllegalStateException("Не удалось загрузить профили БД: " + profilesPath, exception);
        }
        AdminkaDatabaseProfile def = fromEnvDefaults(defaultJdbcUrl, defaultUsername, defaultPassword, "По умолчанию");
        AdminkaDatabaseProfilesFile f = new AdminkaDatabaseProfilesFile();
        f.setProfiles(new ArrayList<>(List.of(def)));
        f.setActiveProfileId(def.getId());
        try {
            persistLocked(f);
        } catch (IOException exception) {
            throw new IllegalStateException("Не удалось создать файл профилей БД: " + profilesPath, exception);
        }
        return f;
    }

    private AdminkaDatabaseProfile migrateFromLegacyProperties(
        String defaultJdbcUrl,
        String defaultUsername,
        String defaultPassword
    ) throws IOException {
        Properties props = new Properties();
        try (Reader reader = Files.newBufferedReader(legacyPropertiesPath, StandardCharsets.UTF_8)) {
            props.load(reader);
        }
        String jdbcUrl = Optional.ofNullable(props.getProperty(LEGACY_KEY_URL)).map(String::trim).filter(s -> !s.isEmpty()).orElse(defaultJdbcUrl);
        String user = Optional.ofNullable(props.getProperty(LEGACY_KEY_USER)).map(String::trim).filter(s -> !s.isEmpty()).orElse(defaultUsername);
        String pass = props.containsKey(LEGACY_KEY_PASS) ? props.getProperty(LEGACY_KEY_PASS, "") : defaultPassword;
        AdminkaDatabaseProfile p = new AdminkaDatabaseProfile();
        p.setId(UUID.randomUUID().toString());
        p.setName("Импорт из adminka-database.properties");
        PostgresJdbcUrlUtils.Parsed parsed = PostgresJdbcUrlUtils.parse(jdbcUrl);
        if (parsed != null) {
            p.setHost(parsed.host());
            p.setPort(parsed.port());
            p.setDatabase(parsed.database());
            String q = parsed.querySuffix();
            p.setUrlQuery(q != null && q.startsWith("?") ? q.substring(1) : "");
        } else {
            p.setHost("localhost");
            p.setPort(PostgresJdbcUrlUtils.DEFAULT_PORT);
            p.setDatabase("");
        }
        p.setUsername(user);
        p.setPassword(pass == null ? "" : pass);
        return p;
    }

    private static AdminkaDatabaseProfile fromEnvDefaults(String jdbcUrl, String username, String password, String name) {
        AdminkaDatabaseProfile p = new AdminkaDatabaseProfile();
        p.setId(UUID.randomUUID().toString());
        p.setName(name);
        PostgresJdbcUrlUtils.Parsed parsed = PostgresJdbcUrlUtils.parse(jdbcUrl);
        if (parsed != null) {
            p.setHost(parsed.host());
            p.setPort(parsed.port());
            p.setDatabase(parsed.database());
            String q = parsed.querySuffix();
            p.setUrlQuery(q != null && q.startsWith("?") ? q.substring(1) : "");
        } else {
            p.setHost("localhost");
            p.setPort(PostgresJdbcUrlUtils.DEFAULT_PORT);
            p.setDatabase("");
        }
        p.setUsername(username == null ? "" : username);
        p.setPassword(password == null ? "" : password);
        return p;
    }

    private void ensureActiveProfile(AdminkaDatabaseProfilesFile f) {
        List<AdminkaDatabaseProfile> list = f.getProfiles();
        if (list.isEmpty()) {
            AdminkaDatabaseProfile p = fromEnvDefaults(
                "jdbc:postgresql://localhost:5432/employees",
                "roman",
                "",
                "По умолчанию"
            );
            list.add(p);
            f.setActiveProfileId(p.getId());
            return;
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

    public void attachMutableDataSource(DriverManagerDataSource dataSource) {
        synchronized (lock) {
            this.mutableDataSource = dataSource;
            applyActiveToDataSourceLocked();
        }
    }

    private void applyActiveToDataSourceLocked() {
        AdminkaDatabaseProfile p = requireActiveProfile();
        String jdbcUrl = buildJdbcUrl(p);
        if (mutableDataSource != null) {
            mutableDataSource.setUrl(jdbcUrl);
            mutableDataSource.setUsername(p.getUsername());
            mutableDataSource.setPassword(p.getPassword() == null ? "" : p.getPassword());
        }
    }

    private static String buildJdbcUrl(AdminkaDatabaseProfile p) {
        String q = p.getUrlQuery() == null ? "" : p.getUrlQuery().trim();
        String querySuffix = q.isEmpty() ? "" : (q.startsWith("?") ? q : "?" + q);
        return PostgresJdbcUrlUtils.build(p.getHost(), p.getPort(), p.getDatabase(), querySuffix);
    }

    private AdminkaDatabaseProfile requireActiveProfile() {
        AdminkaDatabaseProfile p = findProfile(state.getActiveProfileId()).orElse(null);
        if (p == null && !state.getProfiles().isEmpty()) {
            p = state.getProfiles().get(0);
            state.setActiveProfileId(p.getId());
        }
        if (p == null) {
            throw new IllegalStateException("Нет профилей подключения к БД");
        }
        return p;
    }

    private Optional<AdminkaDatabaseProfile> findProfile(String id) {
        if (id == null || id.isBlank()) {
            return Optional.empty();
        }
        return state.getProfiles().stream().filter(x -> id.equals(x.getId())).findFirst();
    }

    /**
     * Для UI: активный профиль указывает на локальный хост СУБД (localhost / 127.0.0.1 / ::1).
     */
    public boolean isActiveDatabaseHostLocal() {
        if (standaloneDatasource) {
            PostgresJdbcUrlUtils.Parsed parsed = PostgresJdbcUrlUtils.parse(springDatasourceUrl);
            if (parsed == null) {
                return true;
            }
            return isLocalDatabaseHost(parsed.host());
        }
        synchronized (lock) {
            try {
                String host = requireActiveProfile().getHost();
                return isLocalDatabaseHost(host);
            } catch (Exception ignored) {
                return true;
            }
        }
    }

    private static boolean isLocalDatabaseHost(String host) {
        if (host == null || host.isBlank()) {
            return true;
        }
        String h = host.trim().toLowerCase(Locale.ROOT);
        return "localhost".equals(h)
            || "127.0.0.1".equals(h)
            || "::1".equals(h)
            || "[::1]".equals(h);
    }

    public ActiveDatabaseJdbc getActiveDatabaseJdbc() {
        if (standaloneDatasource) {
            return new ActiveDatabaseJdbc(
                springDatasourceUrl,
                springDatasourceUsername,
                springDatasourcePassword
            );
        }
        synchronized (lock) {
            AdminkaDatabaseProfile p = requireActiveProfile();
            return new ActiveDatabaseJdbc(
                buildJdbcUrl(p),
                p.getUsername() == null ? "" : p.getUsername(),
                p.getPassword() == null ? "" : p.getPassword()
            );
        }
    }

    /**
     * Применить снимок профилей (из строки БД при старте). Синхронизирует файл на диске и {@link DriverManagerDataSource}.
     */
    public void importLoadedProfilesFile(AdminkaDatabaseProfilesFile file) throws IOException {
        if (standaloneDatasource) {
            return;
        }
        synchronized (lock) {
            if (file.getProfiles() == null) {
                file.setProfiles(new ArrayList<>());
            }
            ensureActiveProfile(file);
            this.state = file;
            applyActiveToDataSourceLocked();
            persistLocked(state);
        }
    }

    public Map<String, Object> getPublicState() {
        synchronized (lock) {
            Map<String, Object> map = new LinkedHashMap<>();
            List<Map<String, Object>> list = new ArrayList<>();
            for (AdminkaDatabaseProfile p : state.getProfiles()) {
                Map<String, Object> row = profileToPublicRow(p);
                list.add(row);
            }
            map.put("profiles", list);
            map.put("activeProfileId", state.getActiveProfileId());
            map.put("profilesFile", profilesPath.toAbsolutePath().normalize().toString());
            AdminkaDatabaseProfile active = requireActiveProfile();
            map.putAll(profileToFormFields(active));
            return map;
        }
    }

    private static Map<String, Object> profileToPublicRow(AdminkaDatabaseProfile p) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", p.getId());
        row.put("name", p.getName());
        row.put("host", p.getHost());
        row.put("port", p.getPort());
        row.put("database", p.getDatabase());
        row.put("username", p.getUsername());
        row.put("passwordSet", p.getPassword() != null && !p.getPassword().isEmpty());
        row.put("urlQuery", p.getUrlQuery());
        return row;
    }

    private static Map<String, Object> profileToFormFields(AdminkaDatabaseProfile p) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("profileName", p.getName());
        map.put("host", p.getHost());
        map.put("port", p.getPort());
        map.put("database", p.getDatabase());
        map.put("username", p.getUsername());
        map.put("passwordSet", p.getPassword() != null && !p.getPassword().isEmpty());
        map.put("urlQuery", p.getUrlQuery() == null ? "" : p.getUrlQuery());
        PostgresJdbcUrlUtils.Parsed parsed = PostgresJdbcUrlUtils.parse(buildJdbcUrl(p));
        if (parsed == null) {
            map.put("jdbcUrl", buildJdbcUrl(p));
        }
        return map;
    }

    /**
     * Сохранить поля формы в активный профиль (имя профиля можно сменить через {@code profileName}).
     */
    public void saveCurrentProfile(Map<String, Object> body) throws IOException {
        ensureWritableProfilesFile();
        synchronized (lock) {
            AdminkaDatabaseProfile p = requireActiveProfile();
            applyBodyToProfile(p, body, true);
            validateProfileForConnection(p);
            persistLocked(state);
            applyActiveToDataSourceLocked();
        }
    }

    /**
     * Новый профиль с текущими полями формы, активировать и применить.
     */
    public void saveAsNewProfile(Map<String, Object> body) throws IOException {
        ensureWritableProfilesFile();
        synchronized (lock) {
            String name = stringOrEmpty(body.get("profileName"));
            if (name.isEmpty()) {
                name = stringOrEmpty(body.get("name"));
            }
            if (name.isEmpty()) {
                throw new IllegalArgumentException("Укажите наименование нового профиля");
            }
            AdminkaDatabaseProfile p = new AdminkaDatabaseProfile();
            p.setId(UUID.randomUUID().toString());
            p.setName(name);
            applyBodyToProfile(p, body, false);
            validateProfileForConnection(p);
            state.getProfiles().add(p);
            state.setActiveProfileId(p.getId());
            persistLocked(state);
            applyActiveToDataSourceLocked();
        }
    }

    public void activateProfile(String profileId) throws IOException {
        ensureWritableProfilesFile();
        synchronized (lock) {
            AdminkaDatabaseProfile p = findProfile(profileId).orElseThrow(
                () -> new IllegalArgumentException("Профиль не найден")
            );
            state.setActiveProfileId(p.getId());
            persistLocked(state);
            applyActiveToDataSourceLocked();
        }
    }

    public void deleteProfile(String profileId) throws IOException {
        ensureWritableProfilesFile();
        synchronized (lock) {
            List<AdminkaDatabaseProfile> list = state.getProfiles();
            if (list.size() <= 1) {
                throw new IllegalArgumentException("Нельзя удалить единственный профиль");
            }
            AdminkaDatabaseProfile p = findProfile(profileId).orElseThrow(
                () -> new IllegalArgumentException("Профиль не найден")
            );
            list.removeIf(x -> x.getId().equals(p.getId()));
            if (Objects.equals(state.getActiveProfileId(), profileId)) {
                state.setActiveProfileId(list.get(0).getId());
            }
            ensureActiveProfile(state);
            persistLocked(state);
            applyActiveToDataSourceLocked();
        }
    }

    private void applyBodyToProfile(AdminkaDatabaseProfile p, Map<String, Object> body, boolean mergePassword) {
        String pn = stringOrEmpty(body.get("profileName"));
        if (!pn.isEmpty()) {
            p.setName(pn);
        }
        String host = stringOrEmpty(body.get("host"));
        if (!host.isEmpty()) {
            p.setHost(host);
        }
        Object portObj = body.get("port");
        if (portObj != null) {
            p.setPort(DatabaseSettingsBodyParser.parsePort(portObj));
        }
        String database = stringOrEmpty(body.get("database"));
        if (database.isEmpty()) {
            database = stringOrEmpty(body.get("databaseName"));
        }
        if (!database.isEmpty()) {
            p.setDatabase(database);
        }
        String user = stringOrEmpty(body.get("username"));
        if (!user.isEmpty() || body.containsKey("username")) {
            p.setUsername(user);
        }
        String urlQuery = stringOrEmpty(body.get("urlQuery"));
        if (body.containsKey("urlQuery")) {
            p.setUrlQuery(urlQuery);
        }
        Object passObj = body.get("password");
        String newPassword = passObj != null ? String.valueOf(passObj) : null;
        if (newPassword != null && !newPassword.isEmpty()) {
            p.setPassword(newPassword);
        } else if (!mergePassword) {
            p.setPassword("");
        }
    }

    private static void validateProfileForConnection(AdminkaDatabaseProfile p) {
        if (p.getHost() == null || p.getHost().isBlank()) {
            throw new IllegalArgumentException("Укажите хост");
        }
        if (p.getDatabase() == null || p.getDatabase().isBlank()) {
            throw new IllegalArgumentException("Укажите имя базы данных");
        }
    }

    /** Пароль сохранённого профиля для проверки подключения без ввода пароля в форме. */
    public String getStoredPasswordForProfileOrActive(String profileIdFromRequest) {
        synchronized (lock) {
            String id = profileIdFromRequest != null ? profileIdFromRequest.trim() : "";
            AdminkaDatabaseProfile p =
                !id.isEmpty()
                    ? findProfile(id).orElse(null)
                    : findProfile(state.getActiveProfileId()).orElse(null);
            if (p == null) {
                return "";
            }
            return p.getPassword() != null ? p.getPassword() : "";
        }
    }

    private static String stringOrEmpty(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }

    private void ensureWritableProfilesFile() {
        if (standaloneDatasource) {
            throw new UnsupportedOperationException(
                "Режим app.nb.standalone-datasource: БД задаётся только spring.datasource (переменные окружения процесса), файлы профилей adminka не используются"
            );
        }
    }

    private void persistLocked(AdminkaDatabaseProfilesFile f) throws IOException {
        ensureWritableProfilesFile();
        Path parent = profilesPath.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        objectMapper.writeValue(profilesPath.toFile(), f);
        AdminkaDatabaseProfilesJdbcStore store = profilesJdbcStore.getIfAvailable();
        if (store != null) {
            try {
                store.ensureTable();
                store.upsertProfilesJson(objectMapper.writeValueAsString(f));
            } catch (Exception e) {
                log.warn(
                    "Не удалось записать профили БД в таблицу схемы app.notification.data.schema "
                        + "(adminka_database_profiles_store): {}",
                    e.toString());
            }
        }
    }
}
