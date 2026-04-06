package com.notificationbuilder.backend.kafka;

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
public class KafkaConnectionSettingsController {

    private final AdminkaKafkaProfilesService profilesService;
    private final KafkaEventProducerService kafkaEventProducerService;

    public KafkaConnectionSettingsController(
        AdminkaKafkaProfilesService profilesService,
        KafkaEventProducerService kafkaEventProducerService
    ) {
        this.profilesService = profilesService;
        this.kafkaEventProducerService = kafkaEventProducerService;
    }

    @GetMapping("/kafka-connection-settings")
    public ResponseEntity<Map<String, Object>> getSettings() {
        Map<String, Object> body = new LinkedHashMap<>(profilesService.getPublicState());
        body.put("ok", true);
        return ResponseEntity.ok(body);
    }

    @PostMapping("/kafka-connection-settings/test")
    public ResponseEntity<Map<String, Object>> testTopic(@RequestBody(required = false) Map<String, Object> rawBody) {
        try {
            profilesService.testTopicAccess(rawBody != null ? rawBody : Map.of());
            return ResponseEntity.ok(Map.of("ok", true, "message", "Доступ к топику подтверждён"));
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(
                    Map.of(
                        "ok",
                        false,
                        "error",
                        exception.getMessage() != null ? exception.getMessage() : "Ошибка проверки топика"
                    )
                );
        }
    }

    @PostMapping("/kafka-connection-settings")
    public ResponseEntity<Map<String, Object>> saveCurrent(@RequestBody(required = false) Map<String, Object> rawBody) {
        try {
            profilesService.saveCurrentProfile(rawBody != null ? rawBody : Map.of());
            kafkaEventProducerService.syncAfterKafkaConnectionSettingsChanged();
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Профиль Kafka сохранён и применён");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка"));
        }
    }

    @PostMapping("/kafka-connection-settings/save-as")
    public ResponseEntity<Map<String, Object>> saveAsNew(@RequestBody(required = false) Map<String, Object> rawBody) {
        try {
            profilesService.saveAsNewProfile(rawBody != null ? rawBody : Map.of());
            kafkaEventProducerService.syncAfterKafkaConnectionSettingsChanged();
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Создан новый профиль Kafka и применён");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка"));
        }
    }

    @PostMapping("/kafka-connection-settings/activate")
    public ResponseEntity<Map<String, Object>> activate(@RequestBody(required = false) Map<String, Object> rawBody) {
        try {
            String profileId = stringOrEmpty(rawBody != null ? rawBody.get("profileId") : null);
            if (profileId.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("ok", false, "error", "Укажите profileId"));
            }
            profilesService.activateProfile(profileId);
            kafkaEventProducerService.syncAfterKafkaConnectionSettingsChanged();
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Профиль Kafka выбран и применён");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка"));
        }
    }

    @DeleteMapping("/kafka-connection-settings/profiles/{profileId}")
    public ResponseEntity<Map<String, Object>> deleteProfile(@PathVariable("profileId") String profileId) {
        try {
            profilesService.deleteProfile(profileId);
            kafkaEventProducerService.syncAfterKafkaConnectionSettingsChanged();
            Map<String, Object> out = new LinkedHashMap<>(profilesService.getPublicState());
            out.put("ok", true);
            out.put("message", "Профиль Kafka удалён");
            return ResponseEntity.ok(out);
        } catch (IllegalArgumentException exception) {
            return ResponseEntity.badRequest().body(Map.of("ok", false, "error", exception.getMessage()));
        } catch (Exception exception) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("ok", false, "error", exception.getMessage() != null ? exception.getMessage() : "Ошибка"));
        }
    }

    private static String stringOrEmpty(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }
}
