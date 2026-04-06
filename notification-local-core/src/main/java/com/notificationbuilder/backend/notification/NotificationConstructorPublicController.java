package com.notificationbuilder.backend.notification;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Тот же API без префикса adminka (монолит Notification Builder): {@code /api/notification}.
 */
@RestController
@RequestMapping("/api/notification")
public class NotificationConstructorPublicController extends NotificationConstructorHandlerSupport {

    public NotificationConstructorPublicController(
        NotificationConstructorService service,
        NotificationDirectEventParameterSourceService directEventParameterSourceService
    ) {
        super(service, directEventParameterSourceService);
    }

    @ExceptionHandler(AttributeQuerySqlValidationException.class)
    public ResponseEntity<Map<String, Object>> handleAttributeQuerySqlValidation(AttributeQuerySqlValidationException ex) {
        Map<String, Object> err = new LinkedHashMap<>();
        err.put("message", ex.getMessage());
        if (ex.getSqlErrorLine() != null) {
            err.put("sqlErrorLine", ex.getSqlErrorLine());
        }
        return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(err);
    }
}
