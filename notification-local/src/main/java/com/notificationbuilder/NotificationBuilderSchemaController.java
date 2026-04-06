package com.notificationbuilder;

import com.notificationbuilder.backend.DatabaseSettingsBodyParser;
import com.notificationbuilder.backend.notification.NotificationNbSchemaMaintenanceService;
import java.io.BufferedWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping({"/api/admin/notification-builder", "/api/notification-builder"})
public class NotificationBuilderSchemaController {

    private final NotificationNbSchemaMaintenanceService nbSchemaMaintenanceService;

    private final boolean standaloneDatasource;

    public NotificationBuilderSchemaController(
        NotificationNbSchemaMaintenanceService nbSchemaMaintenanceService,
        @Value("${app.nb.standalone-datasource:false}") boolean standaloneDatasource
    ) {
        this.nbSchemaMaintenanceService = nbSchemaMaintenanceService;
        this.standaloneDatasource = standaloneDatasource;
    }

    /**
     * Применяет встроенные SQL-миграции схемы NB (идемпотентный baseline + запись ревизии в
     * {@code sp_nb_schema_migration_state}).
     */
    @PostMapping("/schema-migrate")
    public ResponseEntity<Map<String, Object>> migrateSchema() {
        try {
            nbSchemaMaintenanceService.applyPendingMigrations();
            var diag = nbSchemaMaintenanceService.diagnose();
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("message", "Структура схемы приведена к ожидаемой ревизии артефакта NB");
            out.putAll(diag.toBootstrapMap());
            return ResponseEntity.ok(out);
        } catch (IllegalStateException | IllegalArgumentException ex) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(Map.of("ok", false, "error", ex.getMessage() != null ? ex.getMessage() : "Ошибка миграции"));
        } catch (Exception ex) {
            String msg = ex.getMessage() != null ? ex.getMessage() : "Ошибка выполнения SQL";
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).body(Map.of("ok", false, "error", msg));
        }
    }

    /**
     * Записывает {@code nb-local.properties} рядом с рабочим каталогом процесса; подхватывается при следующем старте
     * через {@code spring.config.import}. Доступно только в режиме standalone DataSource.
     */
    @PostMapping("/local-datasource-config")
    public ResponseEntity<Map<String, Object>> saveLocalDatasourceConfig(@RequestBody(required = false) Map<String, Object> rawBody) {
        if (!standaloneDatasource) {
            return ResponseEntity.status(HttpStatus.NOT_IMPLEMENTED)
                .body(Map.of(
                    "ok",
                    false,
                    "error",
                    "Сохранение локального файла подключения доступно только при app.nb.standalone-datasource=true"
                ));
        }
        Map<String, Object> body = rawBody != null ? rawBody : Map.of();
        try {
            String jdbcUrl = DatabaseSettingsBodyParser.buildJdbcUrl(body);
            String username = DatabaseSettingsBodyParser.stringOrEmpty(body.get("username"));
            Object passObj = body.get("password");
            String password = passObj != null ? String.valueOf(passObj) : "";
            Path path = Path.of(System.getProperty("user.dir", ".")).resolve("nb-local.properties").normalize();
            Properties p = new Properties();
            p.setProperty("spring.datasource.url", jdbcUrl);
            p.setProperty("spring.datasource.username", username);
            p.setProperty("spring.datasource.password", password == null ? "" : password);
            try (BufferedWriter w = Files.newBufferedWriter(path, StandardCharsets.UTF_8)) {
                p.store(w, "Notification Builder — локальные переопределения spring.datasource (перезапуск процесса обязателен)");
            }
            return ResponseEntity.ok(Map.of(
                "ok",
                true,
                "path",
                path.toString(),
                "message",
                "Файл записан. Перезапустите процесс NB, чтобы применить параметры подключения."
            ));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", ex.getMessage()));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", ex.getMessage() != null ? ex.getMessage() : "Ошибка записи файла"));
        }
    }
}
