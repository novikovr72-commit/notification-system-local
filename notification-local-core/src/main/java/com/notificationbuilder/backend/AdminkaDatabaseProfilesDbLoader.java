package com.notificationbuilder.backend;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.event.ContextRefreshedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * При старте поднимает профили из таблицы {@link AdminkaDatabaseProfilesJdbcStore}, если в ней уже есть JSON; иначе остаётся файл/.env.
 */
@Component
@ConditionalOnProperty(name = "app.nb.standalone-datasource", havingValue = "false", matchIfMissing = true)
public class AdminkaDatabaseProfilesDbLoader {

    private static final Logger log = LoggerFactory.getLogger(AdminkaDatabaseProfilesDbLoader.class);

    private final AdminkaDatabaseProfilesService profilesService;
    private final AdminkaDatabaseProfilesJdbcStore jdbcStore;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public AdminkaDatabaseProfilesDbLoader(
        AdminkaDatabaseProfilesService profilesService,
        AdminkaDatabaseProfilesJdbcStore jdbcStore
    ) {
        this.profilesService = profilesService;
        this.jdbcStore = jdbcStore;
    }

    @Order(100)
    @EventListener(ContextRefreshedEvent.class)
    public void loadFromDatabaseRow(ContextRefreshedEvent event) {
        if (event.getApplicationContext().getParent() != null) {
            return;
        }
        try {
            Optional<String> json = jdbcStore.loadProfilesJson();
            if (json.isEmpty()) {
                return;
            }
            AdminkaDatabaseProfilesFile file = objectMapper.readValue(json.get(), AdminkaDatabaseProfilesFile.class);
            profilesService.importLoadedProfilesFile(file);
        } catch (Exception e) {
            log.warn(
                "Профили подключения к БД из таблицы <schema>.adminka_database_profiles_store не применены (файл/.env): {}",
                e.getMessage()
            );
        }
    }
}
