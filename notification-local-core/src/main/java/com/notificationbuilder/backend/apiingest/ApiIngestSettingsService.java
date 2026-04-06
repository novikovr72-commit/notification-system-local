package com.notificationbuilder.backend.apiingest;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.ArrayList;
import java.util.List;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.system.ApplicationHome;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Хранение настроек входящего HTTP API (аналог файла профилей Kafka).
 */
@Service
public class ApiIngestSettingsService {

    private static final Logger log = LoggerFactory.getLogger(ApiIngestSettingsService.class);

    private final Path settingsPath;
    private final ObjectMapper objectMapper = new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT);

    private final Object lock = new Object();
    private ApiIngestSettingsFile state;

    public ApiIngestSettingsService(
        @Value("${app.api-ingest-settings-file:config/adminka-api-ingest-settings.json}") String relative
    ) {
        this.settingsPath = resolveSettingsFilePath(relative);
        this.state = loadOrCreate();
        log.info(
            "API-приём событий: файл={}, включен={}",
            this.settingsPath.toAbsolutePath().normalize(),
            isApiIngestEnabled(state));
    }

    /**
     * Относительный путь ищем в нескольких местах: иначе после перезапуска с другим {@code user.dir}
     * создаётся второй JSON с выключенным приёмом и журнал перестаёт пополняться.
     */
    private static Path resolveSettingsFilePath(String relative) {
        String trimmed = relative == null ? "" : relative.trim();
        if (trimmed.isEmpty()) {
            trimmed = "config/adminka-api-ingest-settings.json";
        }
        Path rel = Path.of(trimmed);
        if (rel.isAbsolute()) {
            return rel.normalize();
        }
        List<Path> candidates = configFileCandidates(rel);
        List<Path> existing = new ArrayList<>();
        for (Path p : candidates) {
            if (Files.isRegularFile(p)) {
                existing.add(p);
            }
        }
        if (existing.isEmpty()) {
            return candidates.get(0);
        }
        if (existing.size() == 1) {
            return existing.get(0).normalize();
        }
        Path chosen = pickExistingSettingsFilePreferEnabled(existing);
        log.warn(
            "Несколько файлов настроек API-приёма {}; ожидаемый — один. Используется: {}",
            existing.stream().map(Path::toAbsolutePath).toList(),
            chosen.toAbsolutePath().normalize());
        return chosen.normalize();
    }

    /**
     * Сначала каталог проекта (родитель {@code ApplicationHome}), затем каталог артефакта, затем {@code user.dir}.
     * Так при {@code java -jar …/target/*.jar} из $HOME не подхватывается ошибочный {@code ~/config/…}.
     */
    private static List<Path> configFileCandidates(Path relative) {
        LinkedHashSet<Path> unique = new LinkedHashSet<>();
        ApplicationHome home = new ApplicationHome(ApiIngestSettingsService.class);
        if (home.getDir() != null) {
            Path jarDir = home.getDir().toPath().toAbsolutePath().normalize();
            Path parent = jarDir.getParent();
            if (parent != null) {
                unique.add(parent.resolve(relative).normalize());
            }
            unique.add(jarDir.resolve(relative).normalize());
        }
        Path userDir = Path.of(System.getProperty("user.dir", ".")).toAbsolutePath().normalize();
        unique.add(userDir.resolve(relative).normalize());
        return new ArrayList<>(unique);
    }

    private static Path pickExistingSettingsFilePreferEnabled(List<Path> existing) {
        for (Path p : existing) {
            if (Boolean.TRUE.equals(readApiIngestEnabledFromFile(p))) {
                return p;
            }
        }
        return existing.get(0);
    }

    private static Boolean readApiIngestEnabledFromFile(Path file) {
        try (Reader reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
            ApiIngestSettingsFile loaded = new ObjectMapper().readValue(reader, ApiIngestSettingsFile.class);
            return loaded.getApiIngestEnabled();
        } catch (IOException e) {
            return null;
        }
    }

    private ApiIngestSettingsFile loadOrCreate() {
        try {
            if (Files.isRegularFile(settingsPath)) {
                try (Reader reader = Files.newBufferedReader(settingsPath, StandardCharsets.UTF_8)) {
                    ApiIngestSettingsFile loaded = objectMapper.readValue(reader, ApiIngestSettingsFile.class);
                    normalizeInPlace(loaded);
                    return loaded;
                }
            }
        } catch (IOException e) {
            throw new IllegalStateException("Не удалось прочитать настройки API-приёма: " + settingsPath, e);
        }
        ApiIngestSettingsFile def = defaults();
        try {
            persistLocked(def);
        } catch (IOException e) {
            throw new IllegalStateException("Не удалось создать файл настроек API-приёма: " + settingsPath, e);
        }
        return def;
    }

    private static ApiIngestSettingsFile defaults() {
        ApiIngestSettingsFile f = new ApiIngestSettingsFile();
        f.setVersion(1);
        f.setApiIngestEnabled(true);
        f.setRelativePath("/integration/incoming-events");
        f.setApiKey(null);
        return f;
    }

    private static void normalizeInPlace(ApiIngestSettingsFile f) {
        if (f.getRelativePath() == null || f.getRelativePath().isBlank()) {
            f.setRelativePath("/integration/incoming-events");
        } else {
            f.setRelativePath(f.getRelativePath().trim());
        }
    }

    public Map<String, Object> getPublicState() {
        synchronized (lock) {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("apiIngestEnabled", isApiIngestEnabled(state));
            map.put("relativePath", state.getRelativePath() == null ? "" : state.getRelativePath());
            String k = state.getApiKey();
            map.put("apiKeySet", k != null && !k.isBlank());
            map.put("settingsFile", settingsPath.toAbsolutePath().normalize().toString());
            return map;
        }
    }

    private static boolean isApiIngestEnabled(ApiIngestSettingsFile f) {
        return Boolean.TRUE.equals(f.getApiIngestEnabled());
    }

    public void saveFromBody(Map<String, Object> body) throws IOException {
        synchronized (lock) {
            applyBody(body != null ? body : Map.of());
            validate();
            persistLocked(state);
        }
    }

    private void applyBody(Map<String, Object> body) {
        Object en = body.get("apiIngestEnabled");
        if (en == null) {
            en = body.get("api_ingest_enabled");
        }
        if (en instanceof Boolean b) {
            state.setApiIngestEnabled(b);
        } else if (en instanceof String s && !s.isBlank()) {
            state.setApiIngestEnabled(Boolean.parseBoolean(s.trim()));
        }

        String path = str(body.get("relativePath"));
        if (path == null) {
            path = str(body.get("relative_path"));
        }
        if (body.containsKey("relativePath") || body.containsKey("relative_path") || (path != null && !path.isEmpty())) {
            state.setRelativePath(path == null ? "" : path.trim());
        }

        if (body.containsKey("apiKey") || body.containsKey("api_key")) {
            Object raw = body.containsKey("apiKey") ? body.get("apiKey") : body.get("api_key");
            if (raw == null) {
                return;
            }
            String ks = String.valueOf(raw);
            if (ks.isBlank()) {
                state.setApiKey(null);
            } else {
                state.setApiKey(ks.trim());
            }
        }
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o).trim();
    }

    private void validate() {
        if (!isApiIngestEnabled(state)) {
            return;
        }
        String p = state.getRelativePath() == null ? "" : state.getRelativePath().trim();
        if (p.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите относительный путь URI для приёма событий");
        }
        if (!p.startsWith("/")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Путь URI должен начинаться с «/»");
        }
        if (p.contains("..")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Недопустимый путь URI");
        }
    }

    private void persistLocked(ApiIngestSettingsFile f) throws IOException {
        Path parent = settingsPath.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        objectMapper.writeValue(settingsPath.toFile(), f);
    }

    /** Для будущего HTTP-контроллера приёма событий. */
    public boolean isIngestEnabled() {
        synchronized (lock) {
            return isApiIngestEnabled(state);
        }
    }

    public String getRelativePath() {
        synchronized (lock) {
            return state.getRelativePath() == null ? "" : state.getRelativePath();
        }
    }

    public boolean matchesApiKey(String headerValue) {
        if (headerValue == null || headerValue.isBlank()) {
            return false;
        }
        synchronized (lock) {
            String expected = state.getApiKey();
            if (expected == null || expected.isBlank()) {
                return false;
            }
            return expected.equals(headerValue.trim());
        }
    }

    /** Если ключ в настройках не задан — допускаем запрос без заголовка; иначе нужен верный {@code X-Api-Key}. */
    public boolean authorizeIngestRequest(String xApiKeyHeader) {
        synchronized (lock) {
            String expected = state.getApiKey();
            if (expected == null || expected.isBlank()) {
                return true;
            }
            return xApiKeyHeader != null && expected.equals(xApiKeyHeader.trim());
        }
    }

    public boolean requestPathMatchesIngestPath(HttpServletRequest request) {
        if (request == null) {
            return false;
        }
        String incoming = normalizePath(contextRelativePath(request));
        String configured = normalizePath(getRelativePath());
        return !incoming.isEmpty() && incoming.equals(configured);
    }

    private static String contextRelativePath(HttpServletRequest request) {
        String uri = request.getRequestURI();
        if (uri == null) {
            return "";
        }
        String ctx = request.getContextPath();
        if (ctx != null && !ctx.isEmpty() && uri.startsWith(ctx)) {
            return uri.substring(ctx.length());
        }
        return uri;
    }

    static String normalizePath(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String t = raw.trim();
        if (!t.startsWith("/")) {
            t = "/" + t;
        }
        while (t.length() > 1 && t.endsWith("/")) {
            t = t.substring(0, t.length() - 1);
        }
        return t;
    }
}
