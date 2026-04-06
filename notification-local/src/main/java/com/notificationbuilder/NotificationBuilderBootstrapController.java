package com.notificationbuilder;

import com.notificationbuilder.backend.notification.NotificationDirectEventParameterSourceService;
import com.notificationbuilder.backend.notification.NotificationNbSchemaMaintenanceService;
import com.notificationbuilder.backend.notification.NotificationSpSettingsRepository;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.namedparam.EmptySqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping({"/api/admin/notification-builder", "/api/notification-builder"})
public class NotificationBuilderBootstrapController {

    private final NamedParameterJdbcTemplate jdbc;
    private final NotificationDirectEventParameterSourceService directEventParameterSourceService;
    private final NotificationSpSettingsRepository spSettingsRepository;
    private final NotificationNbSchemaMaintenanceService nbSchemaMaintenanceService;

    public NotificationBuilderBootstrapController(
        NamedParameterJdbcTemplate jdbc,
        NotificationDirectEventParameterSourceService directEventParameterSourceService,
        NotificationSpSettingsRepository spSettingsRepository,
        NotificationNbSchemaMaintenanceService nbSchemaMaintenanceService
    ) {
        this.jdbc = jdbc;
        this.directEventParameterSourceService = directEventParameterSourceService;
        this.spSettingsRepository = spSettingsRepository;
        this.nbSchemaMaintenanceService = nbSchemaMaintenanceService;
    }

    /**
     * Готовность конструктора: доступ к БД и наличие таблиц схемы уведомлений (DDL применён).
     */
    @GetMapping("/bootstrap")
    public Map<String, Object> bootstrap() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ok", true);

        boolean databaseConnected = false;
        try {
            jdbc.queryForObject("select 1 as v", EmptySqlParameterSource.INSTANCE, Integer.class);
            databaseConnected = true;
        } catch (DataAccessException ignored) {
            databaseConnected = false;
        }
        body.put("databaseConnected", databaseConnected);

        boolean notificationSchemaReady = false;
        if (databaseConnected) {
            try {
                var diag = nbSchemaMaintenanceService.diagnose();
                notificationSchemaReady = diag.ready();
                body.putAll(diag.toBootstrapMap());
            } catch (RuntimeException ex) {
                notificationSchemaReady = false;
                body.put("nbSchemaDiagnosticError", ex.getMessage() != null ? ex.getMessage() : "diagnostic failed");
            }
        } else {
            body.put("nbSchemaSchemaExists", false);
            body.put("nbSchemaAppliedRevision", 0);
            body.put("nbSchemaExpectedRevision", NotificationNbSchemaMaintenanceService.EXPECTED_REVISION);
            body.put("nbSchemaMissingTables", java.util.List.of());
            body.put("nbSchemaReady", false);
        }
        body.put("notificationSchemaReady", notificationSchemaReady);
        boolean constructorEnabled = databaseConnected && notificationSchemaReady;
        body.put("constructorEnabled", constructorEnabled);
        boolean eventTypesCatalogInternal = false;
        if (constructorEnabled) {
            try {
                eventTypesCatalogInternal = directEventParameterSourceService.isEventTypesCatalogInternal();
            } catch (RuntimeException ignored) {
                eventTypesCatalogInternal = false;
            }
        }
        body.put("eventTypesCatalogInternal", eventTypesCatalogInternal);
        body.put(
            "kafkaDirectParameterSyncBuildMark",
            NotificationDirectEventParameterSourceService.KAFKA_SYNC_NAMING_BUILD_MARK);
        boolean userAuditEnabled = false;
        boolean sidebarSectionsAsMenu = false;
        if (databaseConnected) {
            try {
                userAuditEnabled = spSettingsRepository.isUserAuditEnabled();
            } catch (RuntimeException ignored) {
                userAuditEnabled = false;
            }
            try {
                sidebarSectionsAsMenu = spSettingsRepository.isSidebarSectionsAsMenu();
            } catch (RuntimeException ignored) {
                sidebarSectionsAsMenu = false;
            }
        }
        body.put("userAuditEnabled", userAuditEnabled);
        body.put("sidebarSectionsAsMenu", sidebarSectionsAsMenu);
        return body;
    }
}
