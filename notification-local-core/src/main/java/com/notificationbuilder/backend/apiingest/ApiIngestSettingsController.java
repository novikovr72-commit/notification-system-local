package com.notificationbuilder.backend.apiingest;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping({"/api/admin", "/api"})
public class ApiIngestSettingsController {

    private final ApiIngestSettingsService service;

    public ApiIngestSettingsController(ApiIngestSettingsService service) {
        this.service = service;
    }

    @GetMapping("/api-ingest-settings")
    public ResponseEntity<Map<String, Object>> getSettings() {
        Map<String, Object> body = new LinkedHashMap<>(service.getPublicState());
        if (!body.containsKey("ok")) {
            body.put("ok", true);
        }
        return ResponseEntity.ok(body);
    }

    @PostMapping("/api-ingest-settings")
    public ResponseEntity<Map<String, Object>> save(@RequestBody(required = false) Map<String, Object> rawBody) {
        try {
            service.saveFromBody(rawBody != null ? rawBody : Map.of());
            Map<String, Object> out = new LinkedHashMap<>(service.getPublicState());
            out.put("ok", true);
            out.put("message", "Настройки приёма по API сохранены");
            return ResponseEntity.ok(out);
        } catch (org.springframework.web.server.ResponseStatusException e) {
            HttpStatus st = HttpStatus.resolve(e.getStatusCode().value());
            if (st == null) {
                st = HttpStatus.BAD_REQUEST;
            }
            return ResponseEntity.status(st).body(Map.of("ok", false, "error", e.getReason()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(
                    Map.of(
                        "ok",
                        false,
                        "error",
                        e.getMessage() != null ? e.getMessage() : "Ошибка сохранения"
                    )
                );
        }
    }
}
