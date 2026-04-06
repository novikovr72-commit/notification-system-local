package com.notificationbuilder.backend;

import java.sql.Connection;
import java.sql.DriverManager;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping({"/api/admin", "/api"})
public class DatabaseSettingsController {

    private final AdminkaDatabaseProfilesService profilesService;

    public DatabaseSettingsController(AdminkaDatabaseProfilesService profilesService) {
        this.profilesService = profilesService;
    }

    @GetMapping("/database-settings")
    public ResponseEntity<Map<String, Object>> getSettings() {
        Map<String, Object> body = new LinkedHashMap<>(profilesService.getPublicState());
        body.put("ok", true);
        body.put("standaloneDatasource", profilesService.isStandaloneDatasource());
        return ResponseEntity.ok(body);
    }

    @PostMapping("/database-settings/test")
    public ResponseEntity<Map<String, Object>> testConnection(@RequestBody(required = false) Map<String, Object> rawBody) {
        Map<String, Object> body = rawBody != null ? rawBody : Map.of();
        try {
            String jdbcUrl = DatabaseSettingsBodyParser.buildJdbcUrl(body);
            String username = DatabaseSettingsBodyParser.stringOrEmpty(body.get("username"));
            Object passObj = body.get("password");
            String typedPassword = passObj != null ? String.valueOf(passObj) : null;
            String password;
            if (typedPassword != null && !typedPassword.isEmpty()) {
                password = typedPassword;
            } else {
                String profileId = DatabaseSettingsBodyParser.stringOrEmpty(body.get("profileId"));
                password = profilesService.getStoredPasswordForProfileOrActive(profileId);
            }
            try (Connection connection = DriverManager.getConnection(jdbcUrl, username, password == null ? "" : password)) {
                if (!connection.isValid(5)) {
                    return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                        .body(Map.of("ok", false, "error", "Соединение не прошло проверку isValid"));
                }
            }
            return ResponseEntity.ok(Map.of("ok", true, "message", "Подключение успешно"));
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка подключения"));
        }
    }

    /** Сохранить поля в активный профиль и применить к приложению. */
    @PostMapping("/database-settings")
    public ResponseEntity<Map<String, Object>> saveCurrent(@RequestBody(required = false) Map<String, Object> rawBody) {
        if (profilesService.isStandaloneDatasource()) {
            return ResponseEntity.status(HttpStatus.NOT_IMPLEMENTED).body(Map.of(
                "ok",
                false,
                "error",
                "Подключение к БД задаётся spring.datasource / переменными окружения процесса; смена профилей из UI недоступна."
            ));
        }
        try {
            profilesService.saveCurrentProfile(rawBody != null ? rawBody : Map.of());
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Профиль сохранён, применён и записан в базу");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка сохранения"));
        }
    }

    /** Создать новый профиль по полям формы, сделать активным и применить. */
    @PostMapping("/database-settings/save-as")
    public ResponseEntity<Map<String, Object>> saveAsNew(@RequestBody(required = false) Map<String, Object> rawBody) {
        if (profilesService.isStandaloneDatasource()) {
            return ResponseEntity.status(HttpStatus.NOT_IMPLEMENTED).body(Map.of(
                "ok",
                false,
                "error",
                "Подключение к БД задаётся spring.datasource / переменными окружения процесса; смена профилей из UI недоступна."
            ));
        }
        try {
            profilesService.saveAsNewProfile(rawBody != null ? rawBody : Map.of());
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Создан новый профиль, применён и записан в базу");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка сохранения"));
        }
    }

    @PostMapping("/database-settings/activate")
    public ResponseEntity<Map<String, Object>> activate(@RequestBody(required = false) Map<String, Object> rawBody) {
        if (profilesService.isStandaloneDatasource()) {
            return ResponseEntity.status(HttpStatus.NOT_IMPLEMENTED).body(Map.of(
                "ok",
                false,
                "error",
                "Подключение к БД задаётся spring.datasource / переменными окружения процесса; смена профилей из UI недоступна."
            ));
        }
        try {
            String profileId = DatabaseSettingsBodyParser.stringOrEmpty(
                rawBody != null ? rawBody.get("profileId") : null
            );
            if (profileId.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("ok", false, "error", "Укажите profileId"));
            }
            profilesService.activateProfile(profileId);
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Профиль выбран и применён");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка"));
        }
    }

    @DeleteMapping("/database-settings/profiles/{profileId}")
    public ResponseEntity<Map<String, Object>> deleteProfile(@PathVariable("profileId") String profileId) {
        if (profilesService.isStandaloneDatasource()) {
            return ResponseEntity.status(HttpStatus.NOT_IMPLEMENTED).body(Map.of(
                "ok",
                false,
                "error",
                "Подключение к БД задаётся spring.datasource / переменными окружения процесса; смена профилей из UI недоступна."
            ));
        }
        try {
            profilesService.deleteProfile(profileId);
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Профиль удалён");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка удаления"));
        }
    }
}
