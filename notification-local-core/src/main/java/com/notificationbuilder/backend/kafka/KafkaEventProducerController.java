package com.notificationbuilder.backend.kafka;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping({"/api/admin/kafka-event-producer", "/api/kafka-event-producer"})
public class KafkaEventProducerController {

    private static String describeException(Throwable e) {
        Throwable t = e;
        while (t.getCause() != null && t.getCause() != t) {
            t = t.getCause();
        }
        String m = t.getMessage();
        if (m != null && !m.isBlank()) {
            return m;
        }
        return e.getClass().getSimpleName();
    }

    private final KafkaEventProducerService kafkaEventProducerService;

    public KafkaEventProducerController(KafkaEventProducerService kafkaEventProducerService) {
        this.kafkaEventProducerService = kafkaEventProducerService;
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> status(
        @RequestParam(name = "peekMessagesLimit", required = false) Integer peekMessagesLimit
    ) {
        Map<String, Object> body = kafkaEventProducerService.status();
        if (peekMessagesLimit != null) {
            try {
                body.put("topicMessages", kafkaEventProducerService.peekRecentMessages(peekMessagesLimit));
                body.put("topicMessagesError", null);
            } catch (Exception e) {
                body.put("topicMessages", Collections.emptyList());
                body.put("topicMessagesError", describeException(e));
            }
        }
        return ResponseEntity.ok(body);
    }

    /**
     * Снимок последних сообщений в топике из текущей конфигурации (bootstrap + topic), без влияния на группу монитора.
     */
    @GetMapping("/messages")
    public List<Map<String, Object>> messages(@RequestParam(name = "limit", defaultValue = "50") int limit) {
        try {
            return kafkaEventProducerService.peekRecentMessages(limit);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, describeException(e), e);
        }
    }

    @PostMapping("/start")
    public ResponseEntity<Map<String, Object>> start(@RequestBody(required = false) Map<String, Object> body) {
        kafkaEventProducerService.start(body != null ? body : Map.of());
        return ResponseEntity.ok(kafkaEventProducerService.status());
    }

    @PostMapping("/stop")
    public ResponseEntity<Map<String, Object>> stop() {
        kafkaEventProducerService.stop();
        return ResponseEntity.ok(kafkaEventProducerService.status());
    }

    /**
     * Одно сообщение в топик активного профиля. Тело: {@code { "value": "<JSON-строка как в брокере>", "key": "опц." }}.
     */
    @PostMapping("/publish-once")
    public ResponseEntity<Map<String, Object>> publishOnce(@RequestBody Map<String, Object> body) {
        if (body == null || body.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ожидается JSON с полем value (строка сообщения).");
        }
        Object raw = body.get("value");
        if (raw == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле value обязательно.");
        }
        String value = String.valueOf(raw).trim();
        if (value.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле value не может быть пустым.");
        }
        String key = null;
        Object keyObj = body.get("key");
        if (keyObj != null) {
            String ks = String.valueOf(keyObj).trim();
            if (!ks.isEmpty()) {
                key = ks;
            }
        }
        try {
            kafkaEventProducerService.publishOnce(value, key);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, describeException(e), e);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, describeException(e), e);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.putAll(kafkaEventProducerService.status());
        return ResponseEntity.ok(out);
    }

    @PutMapping("/config")
    public ResponseEntity<Map<String, Object>> config(@RequestBody(required = false) Map<String, Object> body) {
        kafkaEventProducerService.applyConfig(body != null ? body : Map.of());
        return ResponseEntity.ok(kafkaEventProducerService.status());
    }

    /** Удаление всех записей в топике из текущей конфигурации (bootstrap + topic). */
    @PostMapping("/topic/clear")
    public ResponseEntity<Map<String, Object>> clearTopic() {
        try {
            kafkaEventProducerService.clearCurrentTopicRecords();
            return ResponseEntity.ok(Map.of("ok", true, "message", "Топик очищен"));
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, describeException(e), e);
        }
    }
}
