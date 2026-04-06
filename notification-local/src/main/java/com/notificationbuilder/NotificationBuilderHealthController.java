package com.notificationbuilder;

import com.notificationbuilder.backend.AdminkaDatabaseProfilesService;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping({"/api/admin", "/api"})
public class NotificationBuilderHealthController {

    private final AdminkaDatabaseProfilesService databaseProfilesService;

    public NotificationBuilderHealthController(AdminkaDatabaseProfilesService databaseProfilesService) {
        this.databaseProfilesService = databaseProfilesService;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("ok", true);
        body.put("message", "Notification Builder");
        body.put("databaseHostIsLocal", databaseProfilesService.isActiveDatabaseHostLocal());
        return body;
    }
}
