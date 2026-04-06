package com.notificationbuilder.backend.apiingest;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * POST на путь из настроек API-приёма: тело — JSON с обязательным {@code eventType}, остальные поля произвольны.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 100)
public class ApiIngestPostFilter extends OncePerRequestFilter {

    public static final String HEADER_X_API_KEY = "X-Api-Key";

    private final ApiIngestSettingsService ingestSettings;
    private final ApiIngestEventService ingestEventService;
    private final ObjectMapper objectMapper;

    public ApiIngestPostFilter(
        ApiIngestSettingsService ingestSettings,
        ApiIngestEventService ingestEventService,
        ObjectMapper objectMapper
    ) {
        this.ingestSettings = ingestSettings;
        this.ingestEventService = ingestEventService;
        this.objectMapper = objectMapper;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!"POST".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        if (!ingestSettings.isIngestEnabled()) {
            return true;
        }
        return !ingestSettings.requestPathMatchesIngestPath(request);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
        throws ServletException, IOException {
        if (!ingestSettings.authorizeIngestRequest(request.getHeader(HEADER_X_API_KEY))) {
            writeJson(response, HttpServletResponse.SC_UNAUTHORIZED, Map.of("ok", false, "error", "Неверный или отсутствует заголовок X-Api-Key"));
            return;
        }
        String body = StreamUtils.copyToString(request.getInputStream(), StandardCharsets.UTF_8);
        ApiIngestEventService.IngestOutcome outcome = ingestEventService.ingestJsonBody(body);
        if (!outcome.ok()) {
            int status =
                outcome.errorMessage() != null
                        && (outcome.errorMessage().contains("Обязателен")
                            || outcome.errorMessage().contains("JSON")
                            || outcome.errorMessage().contains("объект")
                            || outcome.errorMessage().contains("Пустое"))
                    ? HttpServletResponse.SC_BAD_REQUEST
                    : HttpServletResponse.SC_INTERNAL_SERVER_ERROR;
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("ok", false);
            err.put("error", outcome.errorMessage() != null ? outcome.errorMessage() : "Ошибка приёма");
            if (outcome.logId() != null) {
                err.put("id", outcome.logId());
            }
            writeJson(response, status, err);
            return;
        }
        Map<String, Object> ok = new LinkedHashMap<>();
        ok.put("ok", true);
        ok.put("id", outcome.logId());
        ok.put("newlyInserted", outcome.newlyInserted());
        writeJson(response, HttpServletResponse.SC_OK, ok);
    }

    private void writeJson(HttpServletResponse response, int status, Map<String, ?> body) throws IOException {
        response.setStatus(status);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        objectMapper.writeValue(response.getOutputStream(), body);
    }
}
