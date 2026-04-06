package com.notificationbuilder.backend.notification;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.SqlParameterValue;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class NotificationConstructorService {

    private static final Logger log = LoggerFactory.getLogger(NotificationConstructorService.class);

    private static final String DEFAULT_JSON_ARRAY = "[]";

    private static final Set<String> AQG_API_SORT_FIELDS = Set.of("code", "name", "rowMode", "isActive");

    /** Причина {@code nonactive_reason} при явном выключении активности пользователем (сохранение группы SQL). */
    private static final String AQG_NONACTIVE_REASON_MANUAL = "Изменена пользователем в ручном режиме";

    private static final Set<String> RA_API_SORT_FIELDS =
        Set.of("attributeCode", "description", "queryGroupCode", "valueKind", "resultType", "isActive");

    private static final Set<String> DEP_API_SORT_FIELDS =
        Set.of(
            "attributeCode",
            "description",
            "jsonPath",
            "recordSource",
            "valueKind",
            "resultType",
            "isActive",
            "isUniversal");

    private static final Set<String> TEMPLATE_API_SORT_FIELDS =
        Set.of("code", "name", "eventTypeCode", "version", "isActive");

    private static final Set<String> REGISTRATION_RULE_API_SORT_FIELDS =
        Set.of("code", "eventTypeCode", "priority", "matchMode", "isActive", "templateId");

    private static final Set<String> EVENT_TYPE_API_SORT_FIELDS = Set.of("code", "name");

    private static final Set<String> NOTIFICATION_TERM_API_SORT_FIELDS = Set.of("code", "description");

    private static final Pattern AQG_PARAM_UPPER_SNAKE = Pattern.compile("^[A-Z0-9]+(_[A-Z0-9]+)*$");

    /** EN: Position: / at character · RU: Позиция: (сообщения PostgreSQL зависят от локали сервера). */
    private static final Pattern PG_ERROR_POSITION =
        Pattern.compile("(?iu)(?:\\bposition:|позиция:)\\s*(\\d+)|(?i)at\\s+character\\s+(\\d+)");

    private static final String AQG_EXPLAIN_PREFIX = "EXPLAIN (FORMAT TEXT) ";

    private final NotificationSchemaRepository repo;
    private final ObjectMapper objectMapper;
    private final NotificationDirectEventParameterSourceService directEventParameterSourceService;
    /** Прямые атрибута события по каталогу classpath (как на фронте). */
    private final Set<String> notificationEventPayloadAttributeCodes;

    public NotificationConstructorService(
        NotificationSchemaRepository repo,
        ObjectMapper objectMapper,
        NotificationDirectEventParameterSourceService directEventParameterSourceService
    ) {
        this.repo = repo;
        this.objectMapper = objectMapper;
        this.directEventParameterSourceService = directEventParameterSourceService;
        this.notificationEventPayloadAttributeCodes = NotificationEventPayloadAttributeCodes.loadUnmodifiableSet(objectMapper);
    }

    public Map<String, Object> listAttributeQueryGroups(
        String code,
        String name,
        String q,
        List<String> rowMode,
        String isActiveRaw,
        String sortJson,
        int limit,
        int offset
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        Boolean isActive = parseTriStateBoolean(isActiveRaw);
        List<NotificationSchemaRepository.AttributeQueryGroupSort> sorts = parseAttributeQueryGroupSorts(sortJson);
        int total = repo.countAttributeQueryGroups(code, name, q, rowMode, isActive);
        List<Map<String, Object>> items =
            repo.listAttributeQueryGroups(code, name, q, rowMode, isActive, sorts, safeLimit, safeOffset);
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private List<NotificationSchemaRepository.AttributeQueryGroupSort> parseAttributeQueryGroupSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.AttributeQueryGroupSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!AQG_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.AttributeQueryGroupSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    private static Boolean parseTriStateBoolean(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if ("true".equals(s) || "1".equals(s) || "yes".equals(s) || "да".equals(s)) {
            return true;
        }
        if ("false".equals(s) || "0".equals(s) || "no".equals(s) || "нет".equals(s)) {
            return false;
        }
        return null;
    }

    public Map<String, Object> getAttributeQueryGroup(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getAttributeQueryGroupById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createAttributeQueryGroup(Map<String, Object> body) {
        NotificationSchemaRepository.AttributeQueryGroupWrite base = toAttributeQueryGroupWrite(body);
        NotificationSchemaRepository.AttributeQueryGroupWrite row = applyAttributeQueryGroupInactivePolicy(base, null);
        try {
            String newId = repo.insertAttributeQueryGroup(row);
            Map<String, Object> item = repo.getAttributeQueryGroupById(UUID.fromString(newId));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("id", newId);
            out.put("item", item != null ? item : Map.of());
            return out;
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateAttributeQueryGroup(String id, Map<String, Object> body) {
        UUID uuid = parseUuid(id);
        if (repo.getAttributeQueryGroupById(uuid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        NotificationSchemaRepository.AttributeQueryGroupWrite base = toAttributeQueryGroupWrite(body);
        NotificationSchemaRepository.AttributeQueryGroupWrite row = applyAttributeQueryGroupInactivePolicy(base, uuid);
        try {
            repo.updateAttributeQueryGroup(uuid, row);
            Map<String, Object> item = repo.getAttributeQueryGroupById(uuid);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("item", item != null ? item : Map.of());
            return out;
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteAttributeQueryGroup(String id) {
        UUID uuid = parseUuid(id);
        if (repo.deleteAttributeQueryGroup(uuid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
    }

    public Map<String, Object> listEventTypes(String code, String name, String sortJson, int limit, int offset) {
        directEventParameterSourceService.requireEventTypesCatalogInternalForPageApi();
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        List<NotificationSchemaRepository.EventTypeSort> sorts = parseEventTypeSorts(sortJson);
        int total = repo.countEventTypes(code, name);
        List<Map<String, Object>> items = repo.listEventTypes(code, name, sorts, safeLimit, safeOffset);
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private List<NotificationSchemaRepository.EventTypeSort> parseEventTypeSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.EventTypeSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!EVENT_TYPE_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.EventTypeSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    public Map<String, Object> getEventType(String id) {
        directEventParameterSourceService.requireEventTypesCatalogInternalForPageApi();
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getEventTypeById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createEventType(Map<String, Object> body) {
        directEventParameterSourceService.requireEventTypesCatalogInternalForPageApi();
        NotificationSchemaRepository.EventTypeWrite row = toEventTypeWrite(body);
        UUID id = UUID.randomUUID();
        try {
            String newId = repo.insertEventType(id, row);
            return Map.of("ok", true, "id", newId);
        } catch (DataIntegrityViolationException e) {
            throw eventTypeCodeConflict(e);
        }
    }

    public Map<String, Object> updateEventType(String id, Map<String, Object> body) {
        directEventParameterSourceService.requireEventTypesCatalogInternalForPageApi();
        UUID uuid = parseUuid(id);
        if (repo.getEventTypeById(uuid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        NotificationSchemaRepository.EventTypeWrite row = toEventTypeWrite(body);
        try {
            repo.updateEventType(uuid, row);
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw eventTypeCodeConflict(e);
        }
    }

    public void deleteEventType(String id) {
        directEventParameterSourceService.requireEventTypesCatalogInternalForPageApi();
        UUID uuid = parseUuid(id);
        if (repo.deleteEventType(uuid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
    }

    public Map<String, Object> listNotificationTerms(
        String code, String description, String sortJson, int limit, int offset
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        List<NotificationSchemaRepository.NotificationTermSort> sorts = parseNotificationTermSorts(sortJson);
        int total = repo.countNotificationTerms(code, description);
        List<Map<String, Object>> items =
            repo.listNotificationTerms(code, description, sorts, safeLimit, safeOffset);
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private List<NotificationSchemaRepository.NotificationTermSort> parseNotificationTermSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.NotificationTermSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!NOTIFICATION_TERM_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.NotificationTermSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    public Map<String, Object> getNotificationTerm(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getNotificationTermById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createNotificationTerm(Map<String, Object> body) {
        NotificationSchemaRepository.NotificationTermWrite row = toNotificationTermWrite(body);
        UUID id = UUID.randomUUID();
        try {
            String newId = repo.insertNotificationTerm(id, row);
            return Map.of("ok", true, "id", newId);
        } catch (DataIntegrityViolationException e) {
            throw notificationTermCodeConflict(e);
        }
    }

    public Map<String, Object> updateNotificationTerm(String id, Map<String, Object> body) {
        UUID uuid = parseUuid(id);
        if (repo.getNotificationTermById(uuid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        NotificationSchemaRepository.NotificationTermWrite row = toNotificationTermWrite(body);
        try {
            repo.updateNotificationTerm(uuid, row);
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw notificationTermCodeConflict(e);
        }
    }

    public void deleteNotificationTerm(String id) {
        UUID uuid = parseUuid(id);
        if (repo.deleteNotificationTerm(uuid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
    }

    private NotificationSchemaRepository.NotificationTermWrite toNotificationTermWrite(Map<String, Object> body) {
        String desc = str(body, "description");
        if (desc.isEmpty()) {
            desc = str(body, "description_eng");
        }
        String descTrim = desc.trim();
        if (descTrim.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите описание термина");
        }
        String codeTrim = str(body, "code").trim();
        if (codeTrim.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите код термина");
        }
        return new NotificationSchemaRepository.NotificationTermWrite(codeTrim, descTrim);
    }

    private static ResponseStatusException notificationTermCodeConflict(DataIntegrityViolationException e) {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Термин с таким кодом уже существует", e);
    }

    private NotificationSchemaRepository.EventTypeWrite toEventTypeWrite(Map<String, Object> body) {
        String name = str(body, "name");
        if (name.isEmpty()) {
            name = str(body, "name_eng");
        }
        String nameTrim = name.trim();
        if (nameTrim.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите наименование");
        }
        String codeTrim = str(body, "code").trim();
        if (codeTrim.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Укажите код события");
        }
        return new NotificationSchemaRepository.EventTypeWrite(codeTrim, nameTrim);
    }

    private static ResponseStatusException eventTypeCodeConflict(DataIntegrityViolationException e) {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Тип события с таким кодом уже существует", e);
    }

    public Map<String, Object> validateAttributeQueryGroupSql(Map<String, Object> body) {
        String sqlText = str(body, "sqlText");
        if (sqlText.isEmpty()) {
            sqlText = str(body, "sql_text");
        }
        if (sqlText.isEmpty()) {
            throw new AttributeQuerySqlValidationException("Поле sqlText обязательно", null);
        }
        Object parametersRaw = body.get("parametersJson");
        if (parametersRaw == null) {
            parametersRaw = body.get("parameters_json");
        }
        String parametersJson = jsonArrayText(parametersRaw);

        String policyErr = NotificationAttributeQuerySqlSupport.validateSelectOnlyPolicy(sqlText);
        if (policyErr != null) {
            throw new AttributeQuerySqlValidationException(policyErr, attributeQueryPolicyErrorLine(sqlText, policyErr));
        }

        String normalized = NotificationAttributeQuerySqlSupport.normalizeSingleSqlStatement(sqlText);
        Set<String> jsonParamNames = parseAttributeQueryParameterNames(parametersJson);
        Set<String> sqlNormParams = new HashSet<>();
        NotificationAttributeQuerySqlSupport.collectNormalizedParamNamesFromSql(normalized, sqlNormParams);

        for (String p : sqlNormParams) {
            if (!jsonParamNames.contains(p)) {
                Integer line = NotificationAttributeQuerySqlSupport.lineOfFirstNormalizedNamedParam(normalized, p);
                throw new AttributeQuerySqlValidationException(
                    "Параметр «"
                        + p
                        + "» используется в SQL, но не объявлен во входящих параметрах "
                        + "(имя после : и нормализованное имя должны совпадать с полем param в JSON).",
                    line
                );
            }
        }
        for (String p : jsonParamNames) {
            if (!sqlNormParams.contains(p)) {
                throw new AttributeQuerySqlValidationException(
                    "Параметр «" + p + "» объявлен во входящих параметрах, но не используется в SQL",
                    null
                );
            }
        }

        try {
            var bindMap = NotificationAttributeQuerySqlSupport.buildNamedParameterBindMap(normalized);
            if (bindMap.isEmpty()) {
                repo.explainNotificationAttributeQuerySql(normalized);
            } else {
                MapSqlParameterSource mps = new MapSqlParameterSource();
                for (String key : bindMap.keySet()) {
                    // VARCHAR давал бы тип text → ошибки вида «uuid = character varying» при EXPLAIN.
                    // OTHER — нет явного SQL-типа; PostgreSQL выводит тип по месту (= uuid и т.д.).
                    mps.addValue(key, new SqlParameterValue(Types.OTHER, null));
                }
                repo.explainNotificationAttributeQuerySql(normalized, mps);
            }
        } catch (DataAccessException e) {
            throw translateAttributeQueryExplainFailure(normalized, e);
        }
        return Map.of("ok", true);
    }

    private static Integer attributeQueryPolicyErrorLine(String sqlText, String policyErr) {
        if (policyErr == null) {
            return null;
        }
        if ("SQL-запрос пуст".equals(policyErr)) {
            return 1;
        }
        if (policyErr.startsWith("SQL-запрос должен содержать только один оператор")) {
            var opt = NotificationAttributeQuerySqlSupport.lineOfSemicolonTriggeringMultipleStatements(sqlText);
            return opt.isPresent() ? opt.getAsInt() : 1;
        }
        if (policyErr.startsWith("Разрешены только SELECT")) {
            return 1;
        }
        if (policyErr.startsWith("SQL-запрос содержит недопустимую команду: ")) {
            String kw = policyErr.substring("SQL-запрос содержит недопустимую команду: ".length()).trim();
            return NotificationAttributeQuerySqlSupport.firstLineWithSqlKeyword(sqlText, kw);
        }
        return 1;
    }

    private Set<String> parseAttributeQueryParameterNames(String parametersJson) {
        JsonNode arr;
        try {
            arr = objectMapper.readTree(parametersJson);
        } catch (Exception e) {
            throw new AttributeQuerySqlValidationException("Некорректный JSON параметров", null);
        }
        if (arr == null || !arr.isArray()) {
            throw new AttributeQuerySqlValidationException("Ожидается JSON-массив параметров", null);
        }
        Set<String> out = new HashSet<>();
        for (JsonNode el : arr) {
            if (el == null || !el.isObject()) {
                continue;
            }
            String paramNorm = NotificationAttributeQuerySqlSupport.normalizeSqlParamName(el.path("param").asText());
            String from = el.path("from_attribute").asText("").trim();
            boolean hasP = !paramNorm.isEmpty();
            boolean hasF = !from.isEmpty();
            if (!hasP && !hasF) {
                continue;
            }
            if (!hasP || !hasF) {
                throw new AttributeQuerySqlValidationException(
                    "В каждой строке входящих параметров должны быть заполнены оба поля "
                        + "(имя в SQL и входящий параметр), либо удалите неполную строку.",
                    null
                );
            }
            if (!AQG_PARAM_UPPER_SNAKE.matcher(paramNorm).matches()) {
                throw new AttributeQuerySqlValidationException(
                    "Имя параметра SQL должно быть в формате UPPER_SNAKE (латиница, цифры, подчёркивание). Сейчас: «"
                        + paramNorm
                        + "».",
                    null
                );
            }
            out.add(paramNorm);
        }
        return out;
    }

    private static AttributeQuerySqlValidationException translateAttributeQueryExplainFailure(
        String normalizedSql,
        DataAccessException e
    ) {
        Throwable root = e.getRootCause() != null ? e.getRootCause() : e;
        String msg = root.getMessage();
        if (msg == null || msg.isBlank()) {
            msg = e.getMessage();
        }
        if (msg == null || msg.isBlank()) {
            msg = "Ошибка проверки SQL";
        }
        Integer pos = pgErrorCharPosition(msg);
        Integer line = null;
        int prefixLen = AQG_EXPLAIN_PREFIX.length();
        if (pos != null && pos > prefixLen) {
            line = NotificationAttributeQuerySqlSupport.lineAtOneBasedCharPosition(normalizedSql, pos - prefixLen);
        }
        return new AttributeQuerySqlValidationException(msg, line);
    }

    private static Integer pgErrorCharPosition(String message) {
        if (message == null) {
            return null;
        }
        Matcher m = PG_ERROR_POSITION.matcher(message);
        if (!m.find()) {
            return null;
        }
        String num = m.group(1);
        if (num == null) {
            num = m.group(2);
        }
        if (num == null) {
            return null;
        }
        try {
            return Integer.parseInt(num);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    public Map<String, Object> listResolvedAttributes(
        String attributeCode,
        String description,
        List<String> queryGroupCode,
        List<String> valueKind,
        List<String> resultType,
        String q,
        String isActiveRaw,
        String sortJson,
        int limit,
        int offset
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        Boolean isActive = parseTriStateBoolean(isActiveRaw);
        List<NotificationSchemaRepository.ResolvedAttributeSort> sorts = parseResolvedAttributeSorts(sortJson);
        int total =
            repo.countResolvedAttributes(
                attributeCode, description, queryGroupCode, valueKind, resultType, q, isActive);
        List<Map<String, Object>> items =
            repo.listResolvedAttributes(
                attributeCode,
                description,
                queryGroupCode,
                valueKind,
                resultType,
                q,
                isActive,
                sorts,
                safeLimit,
                safeOffset
            );
        for (Map<String, Object> item : items) {
            enrichResolvedAttributeDependsOnCodes(item);
        }
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private List<NotificationSchemaRepository.ResolvedAttributeSort> parseResolvedAttributeSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.ResolvedAttributeSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!RA_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.ResolvedAttributeSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    public Map<String, Object> getResolvedAttribute(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getResolvedAttributeById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        enrichResolvedAttributeDependsOnCodes(row);
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createResolvedAttribute(Map<String, Object> body) {
        NotificationSchemaRepository.ResolvedAttributeWrite row = toResolvedAttributeWrite(body);
        validateResolvedAttributeCodesAgainstGroupSql(
            row.queryGroupId(), row.attributeCode(), row.resultColumnAlias());
        try {
            String newId = repo.insertResolvedAttribute(row);
            return Map.of("ok", true, "id", newId);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateResolvedAttribute(String id, Map<String, Object> body) {
        UUID uuid = parseUuid(id);
        if (repo.getResolvedAttributeById(uuid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        NotificationSchemaRepository.ResolvedAttributeWrite row = toResolvedAttributeWrite(body);
        validateResolvedAttributeCodesAgainstGroupSql(
            row.queryGroupId(), row.attributeCode(), row.resultColumnAlias());
        try {
            repo.updateResolvedAttribute(uuid, row);
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteResolvedAttribute(String id) {
        UUID uuid = parseUuid(id);
        if (repo.deleteResolvedAttribute(uuid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
    }

    public Map<String, Object> listDirectEventParameters(
        String attributeCode,
        String description,
        String jsonPath,
        List<String> valueKinds,
        List<String> resultTypes,
        String recordSource,
        String q,
        String isActiveRaw,
        String isUniversalRaw,
        String sortJson,
        int limit,
        int offset
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        Boolean isActive = parseTriStateBoolean(isActiveRaw);
        Boolean isUniversal = parseTriStateBoolean(isUniversalRaw);
        List<NotificationSchemaRepository.DirectEventParameterSort> sorts = parseDirectEventParameterSorts(sortJson);
        int total =
            repo.countDirectEventParameters(
                attributeCode,
                description,
                jsonPath,
                valueKinds,
                resultTypes,
                recordSource,
                q,
                isActive,
                isUniversal);
        List<Map<String, Object>> items =
            repo.listDirectEventParameters(
                attributeCode,
                description,
                jsonPath,
                valueKinds,
                resultTypes,
                recordSource,
                q,
                isActive,
                isUniversal,
                sorts,
                safeLimit,
                safeOffset
            );
        List<Map<String, Object>> eventTypeOpts = repo.listEventTypeOptions();
        for (Map<String, Object> item : items) {
            decodeDirectEventParameterEventTypeCodes(item, eventTypeOpts);
        }
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private List<NotificationSchemaRepository.DirectEventParameterSort> parseDirectEventParameterSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.DirectEventParameterSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!DEP_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.DirectEventParameterSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    public Map<String, Object> getDirectEventParameter(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getDirectEventParameterById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        decodeDirectEventParameterEventTypeCodes(row, repo.listEventTypeOptions());
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createDirectEventParameter(Map<String, Object> body) {
        NotificationSchemaRepository.DirectEventParameterWrite row = toDirectEventParameterWrite(body);
        try {
            String newId = repo.insertDirectEventParameter(row);
            UUID nid = parseUuid(newId);
            if (row.isUniversal()) {
                repo.replaceDirectEventParameterEventTypes(nid, List.of());
            } else {
                repo.replaceDirectEventParameterEventTypes(nid, resolveEventTypeBindingsForCreate(body));
            }
            return Map.of("ok", true, "id", newId);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateDirectEventParameter(String id, Map<String, Object> body) {
        UUID uuid = parseUuid(id);
        Map<String, Object> existing = repo.getDirectEventParameterById(uuid);
        if (existing == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        Map<String, Object> bodyForWrite = mergeDefaultRecordSourceForDepUpdate(body, existing);
        NotificationSchemaRepository.DirectEventParameterWrite row = toDirectEventParameterWrite(bodyForWrite, null);
        try {
            repo.updateDirectEventParameter(uuid, row);
            if (row.isUniversal()) {
                repo.replaceDirectEventParameterEventTypes(uuid, List.of());
            } else {
                applyDirectEventParameterEventTypesFromBody(body, uuid);
            }
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteDirectEventParameter(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getDirectEventParameterById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        String attributeCode = Objects.toString(row.get("attributeCode"), "").trim();
        if (attributeCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "У записи не задан код атрибута");
        }
        Set<String> blocked = repo.filterAttributeCodesThatHaveInboundReferences(Set.of(attributeCode));
        if (!blocked.isEmpty()) {
            List<String> details = repo.summarizeInboundReferencesForAttributeCode(attributeCode);
            String suffix =
                details.isEmpty()
                    ? ""
                    : (" Например: " + String.join("; ", details) + (details.size() >= 5 ? " …" : ""));
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Нельзя удалить параметр «"
                    + attributeCode
                    + "»: он используется в настройках уведомлений (группа SQL, косвенный атрибут, текст шаблона и др.)."
                    + suffix
            );
        }
        if (repo.deleteDirectEventParameter(uuid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
    }

    /**
     * Удаляет все прямые параметры, на которые нет ссылок в конфигурации, по одному: сбой по строке не откатывает
     * остальные удаления. В БД остаются записи с внешними ссылками и те, чьё удаление завершилось ошибкой.
     */
    public Map<String, Object> clearAllDirectEventParameters() {
        List<String> allCodes = repo.listAllDirectEventParameterAttributeCodes();
        LinkedHashSet<String> allSet = new LinkedHashSet<>();
        for (String c : allCodes) {
            if (c != null && !c.isBlank()) {
                allSet.add(c.trim());
            }
        }
        Set<String> referenced = repo.filterAttributeCodesThatHaveInboundReferences(allSet);
        LinkedHashSet<String> toDelete = new LinkedHashSet<>(allSet);
        toDelete.removeAll(referenced);
        int deletedParameters = 0;
        int keptDueToDeleteError = 0;
        List<String> errorSampleCodes = new ArrayList<>();
        for (String codeRaw : toDelete) {
            if (codeRaw == null || codeRaw.isBlank()) {
                continue;
            }
            String code = codeRaw.trim();
            try {
                Optional<UUID> id = repo.findDirectEventParameterIdByAttributeCode(code);
                if (id.isEmpty()) {
                    continue;
                }
                int n = repo.deleteDirectEventParameter(id.get());
                if (n > 0) {
                    deletedParameters++;
                }
            } catch (Exception e) {
                keptDueToDeleteError++;
                if (errorSampleCodes.size() < 25) {
                    errorSampleCodes.add(code);
                }
                log.warn("Очистка прямых параметров: пропуск «{}» после ошибки удаления: {}", code, e.toString());
            }
        }
        LinkedHashMap<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("deletedParameters", deletedParameters);
        out.put("keptDueToReferences", referenced.size());
        out.put("keptDueToDeleteError", keptDueToDeleteError);
        if (!errorSampleCodes.isEmpty()) {
            out.put("keptDueToDeleteErrorSampleCodes", errorSampleCodes);
        }
        return out;
    }

    public Map<String, Object> listTemplates(
        String code,
        String name,
        List<String> eventTypeCodeRaw,
        String version,
        String q,
        String isActiveRaw,
        String sortJson,
        int limit,
        int offset
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        Boolean isActive = parseTriStateBoolean(isActiveRaw);
        List<NotificationSchemaRepository.TemplateSort> sorts = parseTemplateSorts(sortJson);
        List<String> eventTypeCodes = normalizeTemplateListEventTypeCodes(eventTypeCodeRaw);
        int total = repo.countTemplates(code, name, eventTypeCodes, version, q, isActive);
        List<Map<String, Object>> items =
            repo.listTemplates(code, name, eventTypeCodes, version, q, isActive, sorts, safeLimit, safeOffset);
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private static List<String> normalizeTemplateListEventTypeCodes(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String t = s.trim();
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return List.copyOf(out);
    }

    private List<NotificationSchemaRepository.TemplateSort> parseTemplateSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.TemplateSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!TEMPLATE_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.TemplateSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    public Map<String, Object> getTemplate(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getTemplateById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createTemplate(Map<String, Object> body) {
        NotificationSchemaRepository.TemplateWrite row = toTemplateWrite(body);
        try {
            String newId = repo.insertTemplate(row);
            return Map.of("ok", true, "id", newId);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateTemplate(String id, Map<String, Object> body) {
        UUID uuid = parseUuid(id);
        if (repo.getTemplateById(uuid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        NotificationSchemaRepository.TemplateWrite row = toTemplateWrite(body);
        try {
            repo.updateTemplate(uuid, row);
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteTemplate(String id) {
        UUID uuid = parseUuid(id);
        try {
            if (repo.deleteTemplate(uuid) == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
            }
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(
                HttpStatus.CONFLICT,
                "Нельзя удалить шаблон: есть правила регистрации или связанные данные"
            );
        }
    }

    public Map<String, Object> listChannels(String templateId) {
        UUID tid = parseUuid(templateId);
        if (repo.getTemplateById(tid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Шаблон не найден");
        }
        return Map.of("ok", true, "items", repo.listChannelsByTemplate(tid));
    }

    public Map<String, Object> createChannel(String templateId, Map<String, Object> body) {
        UUID tid = parseUuid(templateId);
        if (repo.getTemplateById(tid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Шаблон не найден");
        }
        NotificationSchemaRepository.TemplateChannelWrite row = toTemplateChannelWrite(body);
        Optional<String> deactivationMsg =
            channelDeactivationUserMessage(null, row.subjectTemplate(), row.bodyHtml());
        NotificationSchemaRepository.TemplateChannelWrite rowToSave =
            deactivationMsg.isPresent()
                ? new NotificationSchemaRepository.TemplateChannelWrite(
                    row.channelName(),
                    row.channelCode(),
                    row.subjectTemplate(),
                    row.bodyHtml(),
                    row.locale(),
                    false)
                : row;
        try {
            String id = repo.insertTemplateChannel(tid, rowToSave);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            out.put("id", id);
            deactivationMsg.ifPresent(m -> out.put("message", m));
            return out;
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateChannel(String channelId, Map<String, Object> body) {
        UUID cid = parseUuid(channelId);
        Map<String, Object> existing = repo.getTemplateChannelById(cid);
        if (existing == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Канал не найден");
        }
        NotificationSchemaRepository.TemplateChannelWrite row = toTemplateChannelWriteUpdate(existing, body);
        Optional<String> deactivationMsg =
            channelDeactivationUserMessage(cid, row.subjectTemplate(), row.bodyHtml());
        NotificationSchemaRepository.TemplateChannelWrite rowToSave =
            deactivationMsg.isPresent()
                ? new NotificationSchemaRepository.TemplateChannelWrite(
                    row.channelName(),
                    row.channelCode(),
                    row.subjectTemplate(),
                    row.bodyHtml(),
                    row.locale(),
                    false)
                : row;
        try {
            repo.updateTemplateChannel(cid, rowToSave);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("ok", true);
            deactivationMsg.ifPresent(m -> out.put("message", m));
            return out;
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteChannel(String channelId) {
        UUID cid = parseUuid(channelId);
        if (repo.deleteTemplateChannel(cid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Канал не найден");
        }
    }

    /**
     * Допустимые имена {@code {{маркера}}}: атрибуты события (classpath), прямые и расчётные параметры в БД (включая
     * неактивные), а также {@code placeholder_name} плейсхолдеров канала.
     */
    private Set<String> allowedChannelTemplateMarkers(UUID channelId) {
        Set<String> allowed = new HashSet<>(notificationEventPayloadAttributeCodes);
        allowed.addAll(repo.listAllDirectEventParameterCodes());
        allowed.addAll(repo.listAllResolvedAttributeCodes());
        if (channelId != null) {
            for (Map<String, Object> ph : repo.listPlaceholdersByChannel(channelId)) {
                String pn = stringOrEmpty(ph.get("placeholderName"));
                if (!pn.isEmpty()) {
                    allowed.add(pn);
                }
            }
        }
        return allowed;
    }

    /**
     * Если в тексте есть неизвестный маркер, неактивный прямой/расчётный параметр или плейсхолдер на такой параметр —
     * сообщение для клиента о принудительном выключении {@code is_active} у канала (сохранение не останавливается).
     */
    private Optional<String> channelDeactivationUserMessage(
            UUID channelId, String subjectTemplate, String bodyHtml) {
        LinkedHashSet<String> reasons = collectInactiveChannelMarkerReasons(channelId, subjectTemplate, bodyHtml);
        if (reasons.isEmpty()) {
            return Optional.empty();
        }
        return Optional.of("Канал сохранён, но сделан неактивным: " + String.join("; ", reasons));
    }

    private LinkedHashSet<String> collectInactiveChannelMarkerReasons(
            UUID channelId, String subjectTemplate, String bodyHtml) {
        Set<String> allowed = allowedChannelTemplateMarkers(channelId);
        Set<String> inactiveDirect = new HashSet<>(repo.listInactiveDirectEventParameterCodes());
        Set<String> inactiveResolved = new HashSet<>(repo.listInactiveResolvedAttributeCodes());
        Map<String, String> placeholderToAttribute = new LinkedHashMap<>();
        if (channelId != null) {
            for (Map<String, Object> ph : repo.listPlaceholdersByChannel(channelId)) {
                String pn = stringOrEmpty(ph.get("placeholderName"));
                String ac = stringOrEmpty(ph.get("attributeCode"));
                if (!pn.isEmpty() && !ac.isEmpty()) {
                    placeholderToAttribute.put(pn, ac);
                }
            }
        }
        LinkedHashSet<String> used =
            NotificationChannelTemplateParameterNames.collectFromTexts(subjectTemplate, bodyHtml);
        if (used.isEmpty()) {
            return new LinkedHashSet<>();
        }
        List<String> sortedTokens = new ArrayList<>(used);
        Collections.sort(sortedTokens);
        LinkedHashSet<String> reasons = new LinkedHashSet<>();
        for (String token : sortedTokens) {
            if (!allowed.contains(token)) {
                reasons.add("используется неизвестный или удалённый параметр «" + token + "»");
                continue;
            }
            if (inactiveDirect.contains(token)) {
                reasons.add("используется неактивный прямой параметр «" + token + "»");
                continue;
            }
            if (inactiveResolved.contains(token)) {
                reasons.add("используется неактивный расчётный параметр «" + token + "»");
                continue;
            }
            String attr = placeholderToAttribute.get(token);
            if (attr != null) {
                if (inactiveDirect.contains(attr)) {
                    reasons.add(
                        "плейсхолдер «" + token + "» ссылается на неактивный прямой параметр «" + attr + "»");
                } else if (inactiveResolved.contains(attr)) {
                    reasons.add(
                        "плейсхолдер «" + token + "» ссылается на неактивный расчётный параметр «" + attr + "»");
                }
            }
        }
        return reasons;
    }

    public Map<String, Object> listPlaceholders(String channelId) {
        UUID cid = parseUuid(channelId);
        if (repo.getTemplateChannelById(cid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Канал не найден");
        }
        return Map.of("ok", true, "items", repo.listPlaceholdersByChannel(cid));
    }

    public Map<String, Object> createPlaceholder(String channelId, Map<String, Object> body) {
        UUID cid = parseUuid(channelId);
        if (repo.getTemplateChannelById(cid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Канал не найден");
        }
        NotificationSchemaRepository.PlaceholderWrite row = toPlaceholderWrite(body);
        try {
            String id = repo.insertPlaceholder(cid, row);
            return Map.of("ok", true, "id", id);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updatePlaceholder(String placeholderId, Map<String, Object> body) {
        UUID pid = parseUuid(placeholderId);
        NotificationSchemaRepository.PlaceholderWrite row = toPlaceholderWrite(body);
        try {
            if (repo.updatePlaceholder(pid, row) == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Плейсхолдер не найден");
            }
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deletePlaceholder(String placeholderId) {
        UUID pid = parseUuid(placeholderId);
        if (repo.deletePlaceholder(pid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Плейсхолдер не найден");
        }
    }

    public Map<String, Object> listRecipientBindings(String channelId) {
        UUID cid = parseUuid(channelId);
        if (repo.getTemplateChannelById(cid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Канал не найден");
        }
        return Map.of("ok", true, "items", repo.listRecipientBindingsByChannel(cid));
    }

    public Map<String, Object> listRecipientBindingsForTemplate(String templateId) {
        UUID tid = parseUuid(templateId);
        if (repo.getTemplateById(tid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Шаблон не найден");
        }
        return Map.of("ok", true, "items", repo.listRecipientBindingsByTemplate(tid));
    }

    public Map<String, Object> createRecipientBinding(String channelId, Map<String, Object> body) {
        UUID cid = parseUuid(channelId);
        if (repo.getTemplateChannelById(cid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Канал не найден");
        }
        NotificationSchemaRepository.RecipientBindingWrite row = toRecipientBindingWrite(body);
        try {
            String id = repo.insertRecipientBinding(cid, row);
            return Map.of("ok", true, "id", id);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateRecipientBinding(String bindingId, Map<String, Object> body) {
        UUID bid = parseUuid(bindingId);
        NotificationSchemaRepository.RecipientBindingWrite row = toRecipientBindingWrite(body);
        try {
            if (repo.updateRecipientBinding(bid, row) == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Привязка не найдена");
            }
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteRecipientBinding(String bindingId) {
        UUID bid = parseUuid(bindingId);
        if (repo.deleteRecipientBinding(bid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Привязка не найдена");
        }
    }

    public Map<String, Object> listRegistrationRules(
        String code,
        List<String> eventTypeCodeRaw,
        List<String> matchModeRaw,
        String priority,
        List<String> templateIdRaw,
        String q,
        String isActiveRaw,
        String sortJson,
        int limit,
        int offset
    ) {
        int safeLimit = Math.min(Math.max(limit, 1), 200);
        int safeOffset = Math.max(offset, 0);
        Boolean isActive = parseTriStateBoolean(isActiveRaw);
        List<NotificationSchemaRepository.RegistrationRuleSort> sorts = parseRegistrationRuleSorts(sortJson);
        List<String> eventTypeCodes = normalizeDistinctTrimmedStrings(eventTypeCodeRaw);
        List<String> matchModes = normalizeDistinctTrimmedStrings(matchModeRaw);
        List<UUID> templateIds = normalizeDistinctUuids(templateIdRaw);
        int total =
            repo.countRegistrationRules(code, eventTypeCodes, matchModes, priority, templateIds, q, isActive);
        List<Map<String, Object>> items =
            repo.listRegistrationRules(
                code,
                eventTypeCodes,
                matchModes,
                priority,
                templateIds,
                q,
                isActive,
                sorts,
                safeLimit,
                safeOffset);
        return Map.of("ok", true, "totalCount", total, "items", items);
    }

    private static List<String> normalizeDistinctTrimmedStrings(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            String t = s.trim();
            if (!t.isEmpty()) {
                out.add(t);
            }
        }
        return List.copyOf(out);
    }

    private static List<UUID> normalizeDistinctUuids(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        LinkedHashSet<UUID> out = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null) {
                continue;
            }
            try {
                out.add(UUID.fromString(s.trim()));
            } catch (IllegalArgumentException ignored) {
                // пропускаем некорректный UUID
            }
        }
        return List.copyOf(out);
    }

    private List<NotificationSchemaRepository.RegistrationRuleSort> parseRegistrationRuleSorts(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        try {
            JsonNode arr = objectMapper.readTree(raw);
            if (!arr.isArray()) {
                return List.of();
            }
            List<NotificationSchemaRepository.RegistrationRuleSort> out = new ArrayList<>();
            HashSet<String> seen = new HashSet<>();
            for (JsonNode el : arr) {
                if (el == null || !el.isObject()) {
                    continue;
                }
                String field = el.path("field").asText("").trim();
                String direction = el.path("direction").asText("ASC").trim().toUpperCase(Locale.ROOT);
                if (!REGISTRATION_RULE_API_SORT_FIELDS.contains(field)
                    || (!"ASC".equals(direction) && !"DESC".equals(direction))
                    || seen.contains(field)) {
                    continue;
                }
                seen.add(field);
                out.add(new NotificationSchemaRepository.RegistrationRuleSort(field, direction));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    public Map<String, Object> getRegistrationRule(String id) {
        UUID uuid = parseUuid(id);
        Map<String, Object> row = repo.getRegistrationRuleById(uuid);
        if (row == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        return Map.of("ok", true, "item", row);
    }

    public Map<String, Object> createRegistrationRule(Map<String, Object> body) {
        NotificationSchemaRepository.RegistrationRuleWrite row = toRegistrationRuleWrite(body);
        try {
            String newId = repo.insertRegistrationRule(row);
            return Map.of("ok", true, "id", newId);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public Map<String, Object> updateRegistrationRule(String id, Map<String, Object> body) {
        UUID uuid = parseUuid(id);
        if (repo.getRegistrationRuleById(uuid) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
        NotificationSchemaRepository.RegistrationRuleWrite row = toRegistrationRuleWrite(body);
        try {
            repo.updateRegistrationRule(uuid, row);
            return Map.of("ok", true);
        } catch (DataIntegrityViolationException e) {
            throw conflict(e);
        }
    }

    public void deleteRegistrationRule(String id) {
        UUID uuid = parseUuid(id);
        if (repo.deleteRegistrationRule(uuid) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Запись не найдена");
        }
    }

    public Map<String, Object> optionsQueryGroups() {
        return Map.of("ok", true, "items", repo.listQueryGroupOptions());
    }

    public Map<String, Object> optionsTemplates() {
        return Map.of("ok", true, "items", repo.listTemplateOptions());
    }

    public Map<String, Object> optionsEventTypes() {
        return Map.of("ok", true, "items", repo.listEventTypeOptions());
    }

    private static ResponseStatusException conflict(DataIntegrityViolationException e) {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Нарушение целостности данных", e);
    }

    private static UUID parseUuid(String id) {
        try {
            return UUID.fromString(String.valueOf(id).trim());
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Некорректный идентификатор");
        }
    }

    private NotificationSchemaRepository.AttributeQueryGroupWrite toAttributeQueryGroupWrite(Map<String, Object> body) {
        String code = str(body, "code");
        String name = str(body, "name");
        String sqlText = str(body, "sqlText");
        if (sqlText.isEmpty()) {
            sqlText = str(body, "sql_text");
        }
        if (code.isEmpty() || name.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поля code и name обязательны");
        }
        if (sqlText.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле sqlText обязательно");
        }
        Object parametersRaw = body.get("parametersJson");
        if (parametersRaw == null) {
            parametersRaw = body.get("parameters_json");
        }
        String parametersJson = jsonArrayText(parametersRaw);
        String rowMode = strOr(body, "rowMode", "SINGLE_ROW");
        String dataSourceHint = nullableStr(body, "dataSourceHint");
        boolean isActive = bool(body, "isActive", true);
        return new NotificationSchemaRepository.AttributeQueryGroupWrite(
            code,
            name,
            sqlText,
            parametersJson,
            rowMode,
            dataSourceHint,
            isActive,
            null
        );
    }

    /**
     * Активность группы SQL и {@code nonactive_reason}: принудительное отключение, если связаны неактивные атрибуты
     * (расчетные атрибуты по {@code query_group_id}; событийные атрибуты — коды из {@code from_attribute} в {@code parameters_json}).
     *
     * @param groupIdForResolvedLinks {@code null} при создании записи (расчетные атрибуты ещё не привязаны к новому id)
     */
    private NotificationSchemaRepository.AttributeQueryGroupWrite applyAttributeQueryGroupInactivePolicy(
        NotificationSchemaRepository.AttributeQueryGroupWrite base,
        UUID groupIdForResolvedLinks
    ) {
        boolean userWantsActive = base.isActive();
        List<String> inactiveDirect = repo.listInactiveDirectAttributeCodesFromParametersJson(base.parametersJson());
        List<String> inactiveResolved =
            groupIdForResolvedLinks == null
                ? List.of()
                : repo.listInactiveResolvedAttributeCodesLinkedToQueryGroup(groupIdForResolvedLinks);
        boolean forcedInactive = !inactiveDirect.isEmpty() || !inactiveResolved.isEmpty();
        if (userWantsActive && forcedInactive) {
            return new NotificationSchemaRepository.AttributeQueryGroupWrite(
                base.code(),
                base.name(),
                base.sqlText(),
                base.parametersJson(),
                base.rowMode(),
                base.dataSourceHint(),
                false,
                buildAqgNonactiveReasonFromInactiveLinkedAttributes(inactiveDirect, inactiveResolved));
        }
        if (!userWantsActive) {
            return new NotificationSchemaRepository.AttributeQueryGroupWrite(
                base.code(),
                base.name(),
                base.sqlText(),
                base.parametersJson(),
                base.rowMode(),
                base.dataSourceHint(),
                false,
                AQG_NONACTIVE_REASON_MANUAL);
        }
        return new NotificationSchemaRepository.AttributeQueryGroupWrite(
            base.code(),
            base.name(),
            base.sqlText(),
            base.parametersJson(),
            base.rowMode(),
            base.dataSourceHint(),
            true,
            null);
    }

    private static String buildAqgNonactiveReasonFromInactiveLinkedAttributes(
        List<String> inactiveDirectCodes, List<String> inactiveResolvedCodes
    ) {
        StringBuilder sb =
            new StringBuilder("Группа переведена в неактивное состояние из-за неактивных атрибутов");
        boolean any = false;
        if (!inactiveDirectCodes.isEmpty()) {
            any = true;
            sb.append(": событийные атрибуты — ");
            sb.append(String.join(", ", inactiveDirectCodes));
        }
        if (!inactiveResolvedCodes.isEmpty()) {
            if (any) {
                sb.append("; ");
            }
            any = true;
            sb.append("расчетные атрибуты — ");
            sb.append(String.join(", ", inactiveResolvedCodes));
        }
        if (!any) {
            sb.append(".");
            return sb.toString();
        }
        sb.append(".");
        return sb.toString();
    }

    /**
     * Согласование с колонками SELECT группы (без учёта регистра):
     * псевдоним пуст — код атрибута должен совпадать с одним из алиасов результата;
     * псевдоним задан — совпадать должен хотя бы один из пары (псевдоним или код атрибута).
     */
    private void validateResolvedAttributeCodesAgainstGroupSql(
        String queryGroupId, String attributeCode, String resultColumnAlias
    ) {
        UUID qid = parseUuid(queryGroupId);
        Map<String, Object> group = repo.getAttributeQueryGroupById(qid);
        if (group == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Группа SQL не найдена");
        }
        Object sqlObj = group.get("sqlText");
        String sqlText = sqlObj == null ? "" : String.valueOf(sqlObj).trim();
        if (sqlText.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "У выбранной группы SQL пустой текст запроса");
        }
        String normalized = NotificationAttributeQuerySqlSupport.normalizeSingleSqlStatement(sqlText);
        String policyErr = NotificationAttributeQuerySqlSupport.validateSelectOnlyPolicy(normalized);
        if (policyErr != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "SQL группы не проходит проверку: " + policyErr);
        }
        List<String> columns;
        try {
            columns = repo.listNotificationAttributeQueryOutputColumnLabels(normalized);
        } catch (DataAccessException e) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Не удалось определить колонки SELECT группы SQL: "
                    + e.getMostSpecificCause().getMessage()
            );
        }
        if (columns.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Не удалось определить колонки результата SQL группы — проверьте синтаксис SELECT"
            );
        }
        List<String> normalizedLabels = new ArrayList<>();
        for (String c : columns) {
            String n = normalizeSqlResultColumnLabel(c);
            if (!n.isEmpty()) {
                normalizedLabels.add(n);
            }
        }
        if (normalizedLabels.isEmpty()) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "Не удалось определить колонки результата SQL группы — проверьте синтаксис SELECT"
            );
        }
        String attr = attributeCode == null ? "" : attributeCode.trim();
        String alias = resultColumnAlias == null ? "" : resultColumnAlias.trim();
        boolean attrMatch = normalizedLabels.stream().anyMatch(c -> c.equalsIgnoreCase(attr));
        boolean aliasMatch = normalizedLabels.stream().anyMatch(c -> c.equalsIgnoreCase(alias));
        String columnsHint = String.join(", ", normalizedLabels);
        if (alias.isEmpty()) {
            if (!attrMatch) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Если псевдоним колонки результата не задан, код атрибута должен совпадать с одним из алиасов SELECT группы "
                        + "(без учёта регистра). Колонки в запросе: "
                        + columnsHint
                );
            }
        } else {
            if (!aliasMatch && !attrMatch) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Псевдоним колонки результата или код атрибута должны совпадать с одним из алиасов SELECT группы "
                        + "(без учёта регистра; достаточно совпадения любого из полей). Колонки в запросе: "
                        + columnsHint
                );
            }
        }
    }

    private NotificationSchemaRepository.ResolvedAttributeWrite toResolvedAttributeWrite(Map<String, Object> body) {
        String attributeCode = strFirst(body, "attributeCode", "attribute_code");
        if (attributeCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле attributeCode обязательно");
        }
        String description = nullableStr(body, "description");
        String valueKind = strOr(body, "valueKind", "SCALAR");
        String resultType = strOr(body, "resultType", "STRING");
        String queryGroupId = nullableStrFirst(body, "queryGroupId", "query_group_id");
        if (queryGroupId == null || queryGroupId.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле queryGroupId обязательно");
        }
        String dependsOnCodes = resolveDependsOnCodesForWrite(queryGroupId);
        String resultColumnAlias = nullableStrFirst(body, "resultColumnAlias", "result_column_alias");
        boolean isActive = bool(body, "isActive", true);
        return new NotificationSchemaRepository.ResolvedAttributeWrite(
            attributeCode,
            description,
            valueKind,
            resultType,
            dependsOnCodes,
            queryGroupId,
            resultColumnAlias,
            isActive
        );
    }

    private static Object extractEventTypeCodesRaw(Map<String, Object> body) {
        if (body == null) {
            return null;
        }
        if (body.containsKey("eventTypeCodes")) {
            return body.get("eventTypeCodes");
        }
        if (body.containsKey("event_type_codes")) {
            return body.get("event_type_codes");
        }
        return null;
    }

    private List<NotificationSchemaRepository.DirectEventParameterEventTypeBinding> resolveEventTypeBindingsForCreate(
        Map<String, Object> body
    ) {
        if (body != null
            && (body.containsKey("eventTypeBindings") || body.containsKey("event_type_bindings"))) {
            Object raw =
                body.containsKey("eventTypeBindings")
                    ? body.get("eventTypeBindings")
                    : body.get("event_type_bindings");
            return resolveEventTypeBindingsForReplace(raw);
        }
        return bindingsFromCodesOnly(normalizeEventTypeCodesList(extractEventTypeCodesRaw(body)));
    }

    private void applyDirectEventParameterEventTypesFromBody(Map<String, Object> body, UUID directEventParameterId) {
        if (body == null) {
            return;
        }
        if (body.containsKey("eventTypeBindings") || body.containsKey("event_type_bindings")) {
            Object raw =
                body.containsKey("eventTypeBindings")
                    ? body.get("eventTypeBindings")
                    : body.get("event_type_bindings");
            repo.replaceDirectEventParameterEventTypes(directEventParameterId, resolveEventTypeBindingsForReplace(raw));
            return;
        }
        if (!body.containsKey("eventTypeCodes") && !body.containsKey("event_type_codes")) {
            return;
        }
        Object raw =
            body.containsKey("eventTypeCodes") ? body.get("eventTypeCodes") : body.get("event_type_codes");
        repo.replaceDirectEventParameterEventTypes(
            directEventParameterId, bindingsFromCodesOnly(normalizeEventTypeCodesList(raw)));
    }

    private List<NotificationSchemaRepository.DirectEventParameterEventTypeBinding> bindingsFromCodesOnly(
        List<String> codes
    ) {
        List<NotificationSchemaRepository.DirectEventParameterEventTypeBinding> out = new ArrayList<>();
        if (codes == null) {
            return out;
        }
        LinkedHashSet<UUID> seen = new LinkedHashSet<>();
        for (String c : codes) {
            if (c == null || c.isBlank()) {
                continue;
            }
            String t = c.trim();
            UUID id =
                repo.findInternalEventTypeIdByCode(t)
                    .orElseThrow(
                        () -> new ResponseStatusException(
                            HttpStatus.BAD_REQUEST, "Неизвестный код типа события: " + t));
            if (seen.add(id)) {
                out.add(new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(id, true));
            }
        }
        return out;
    }

    private List<NotificationSchemaRepository.DirectEventParameterEventTypeBinding> resolveEventTypeBindingsForReplace(
        Object raw
    ) {
        Map<UUID, NotificationSchemaRepository.DirectEventParameterEventTypeBinding> byId = new LinkedHashMap<>();
        if (raw == null) {
            return new ArrayList<>();
        }
        if (raw instanceof List<?> list) {
            for (Object o : list) {
                if (o == null) {
                    continue;
                }
                if (o instanceof Map<?, ?> mapRaw) {
                    Map<String, Object> map = new LinkedHashMap<>();
                    for (Map.Entry<?, ?> e : mapRaw.entrySet()) {
                        map.put(String.valueOf(e.getKey()), e.getValue());
                    }
                    boolean active = true;
                    if (map.containsKey("isActive")) {
                        active = bool(map, "isActive", true);
                    } else if (map.containsKey("is_active")) {
                        active = bool(map, "is_active", true);
                    }
                    String idStr = str(map, "eventTypeId");
                    if (idStr.isEmpty()) {
                        idStr = str(map, "event_type_id");
                    }
                    if (!idStr.isEmpty()) {
                        UUID eid = parseUuidLenient(idStr);
                        if (eid != null) {
                            byId.put(eid, new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(
                                eid, active));
                            continue;
                        }
                    }
                    String codeRaw = str(map, "eventTypeCode");
                    if (codeRaw.isEmpty()) {
                        codeRaw = str(map, "event_type_code");
                    }
                    if (codeRaw.isEmpty()) {
                        continue;
                    }
                    final String codeNorm = codeRaw.trim();
                    UUID eid =
                        repo.findInternalEventTypeIdByCode(codeNorm)
                            .orElseThrow(
                                () -> new ResponseStatusException(
                                    HttpStatus.BAD_REQUEST,
                                    "Неизвестный код типа события: " + codeNorm));
                    byId.put(eid, new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(eid, active));
                } else {
                    String code = String.valueOf(o).trim();
                    if (!code.isEmpty()) {
                        UUID eid =
                            repo.findInternalEventTypeIdByCode(code)
                                .orElseThrow(
                                    () -> new ResponseStatusException(
                                        HttpStatus.BAD_REQUEST, "Неизвестный код типа события: " + code));
                        byId.put(eid, new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(
                            eid, true));
                    }
                }
            }
            return new ArrayList<>(byId.values());
        }
        if (raw instanceof String str) {
            String t = str.trim();
            if (t.isEmpty()) {
                return new ArrayList<>();
            }
            try {
                JsonNode arr = objectMapper.readTree(t);
                if (arr.isArray()) {
                    for (JsonNode el : arr) {
                        if (el == null || el.isNull()) {
                            continue;
                        }
                        if (el.isTextual()) {
                            String code = el.asText("").trim();
                            if (!code.isEmpty()) {
                                UUID eid =
                                    repo.findInternalEventTypeIdByCode(code)
                                        .orElseThrow(
                                            () -> new ResponseStatusException(
                                                HttpStatus.BAD_REQUEST,
                                                "Неизвестный код типа события: " + code));
                                byId.put(eid, new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(
                                    eid, true));
                            }
                        } else if (el.isObject()) {
                            boolean active = true;
                            if (el.has("isActive")) {
                                active = el.path("isActive").asBoolean(true);
                            } else if (el.has("is_active")) {
                                active = el.path("is_active").asBoolean(true);
                            }
                            String idStr = el.path("eventTypeId").asText("").trim();
                            if (idStr.isEmpty()) {
                                idStr = el.path("event_type_id").asText("").trim();
                            }
                            if (!idStr.isEmpty()) {
                                UUID eid = parseUuidLenient(idStr);
                                if (eid != null) {
                                    byId.put(eid, new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(
                                        eid, active));
                                    continue;
                                }
                            }
                            String codeRaw = el.path("eventTypeCode").asText("").trim();
                            if (codeRaw.isEmpty()) {
                                codeRaw = el.path("event_type_code").asText("").trim();
                            }
                            if (codeRaw.isEmpty()) {
                                continue;
                            }
                            final String codeNorm = codeRaw.trim();
                            UUID eid =
                                repo.findInternalEventTypeIdByCode(codeNorm)
                                    .orElseThrow(
                                        () -> new ResponseStatusException(
                                            HttpStatus.BAD_REQUEST,
                                            "Неизвестный код типа события: " + codeNorm));
                            byId.put(eid, new NotificationSchemaRepository.DirectEventParameterEventTypeBinding(
                                eid, active));
                        }
                    }
                }
            } catch (ResponseStatusException e) {
                throw e;
            } catch (Exception e) {
                return new ArrayList<>();
            }
            return new ArrayList<>(byId.values());
        }
        return new ArrayList<>();
    }

    private static UUID parseUuidLenient(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return UUID.fromString(raw.trim());
        } catch (Exception e) {
            return null;
        }
    }

    private List<String> normalizeEventTypeCodesList(Object raw) {
        LinkedHashSet<String> acc = new LinkedHashSet<>();
        if (raw == null) {
            return new ArrayList<>();
        }
        if (raw instanceof List<?> list) {
            for (Object o : list) {
                if (o == null) {
                    continue;
                }
                String s = String.valueOf(o).trim();
                if (!s.isEmpty()) {
                    acc.add(s);
                }
            }
            return new ArrayList<>(acc);
        }
        if (raw instanceof String str) {
            String t = str.trim();
            if (t.isEmpty()) {
                return new ArrayList<>();
            }
            try {
                JsonNode n = objectMapper.readTree(t);
                if (n.isArray()) {
                    for (JsonNode el : n) {
                        String s = el.asText("").trim();
                        if (!s.isEmpty()) {
                            acc.add(s);
                        }
                    }
                }
            } catch (Exception e) {
                return new ArrayList<>();
            }
            return new ArrayList<>(acc);
        }
        return new ArrayList<>();
    }

    private static boolean directParamRowBoolUniversal(Map<String, Object> row) {
        if (row == null) {
            return false;
        }
        Object v = row.get("isUniversal");
        if (v == null) {
            v = row.get("is_universal");
        }
        if (v instanceof Boolean b) {
            return b;
        }
        if (v == null) {
            return false;
        }
        return Boolean.parseBoolean(String.valueOf(v));
    }

    private void decodeDirectEventParameterEventTypeCodes(
        Map<String, Object> row, List<Map<String, Object>> allEventTypeOptions
    ) {
        if (row == null) {
            return;
        }
        if (directParamRowBoolUniversal(row)
            && allEventTypeOptions != null
            && !allEventTypeOptions.isEmpty()) {
            List<Map<String, Object>> asMaps = new ArrayList<>();
            List<String> activeCodes = new ArrayList<>();
            for (Map<String, Object> o : allEventTypeOptions) {
                if (o == null) {
                    continue;
                }
                String code = String.valueOf(o.get("code") == null ? "" : o.get("code")).trim();
                if (code.isEmpty()) {
                    continue;
                }
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("eventTypeId", String.valueOf(o.get("id") == null ? "" : o.get("id")).trim());
                m.put("eventTypeCode", code);
                m.put("isActive", true);
                asMaps.add(m);
                activeCodes.add(code);
            }
            row.put("eventTypeBindings", asMaps);
            row.put("eventTypeCodes", activeCodes);
            row.put("isUniversal", true);
            return;
        }
        Object raw = row.get("eventTypeBindings");
        List<Map<String, Object>> asMaps = new ArrayList<>();
        List<String> activeCodes = new ArrayList<>();
        if (raw instanceof String s && !s.isBlank()) {
            try {
                JsonNode arr = objectMapper.readTree(s);
                if (arr.isArray()) {
                    for (JsonNode el : arr) {
                        if (el == null || !el.isObject()) {
                            continue;
                        }
                        Map<String, Object> m = new LinkedHashMap<>();
                        String eid = el.path("eventTypeId").asText("").trim();
                        if (eid.isEmpty()) {
                            eid = el.path("event_type_id").asText("").trim();
                        }
                        m.put("eventTypeId", eid);
                        String code = el.path("eventTypeCode").asText("").trim();
                        if (code.isEmpty()) {
                            code = el.path("event_type_code").asText("").trim();
                        }
                        m.put("eventTypeCode", code);
                        boolean active = el.path("isActive").asBoolean(true);
                        if (el.has("is_active") && !el.has("isActive")) {
                            active = el.path("is_active").asBoolean(true);
                        }
                        m.put("isActive", active);
                        asMaps.add(m);
                        if (active && !code.isEmpty()) {
                            activeCodes.add(code);
                        }
                    }
                }
            } catch (Exception e) {
                asMaps = new ArrayList<>();
                activeCodes = new ArrayList<>();
            }
        }
        row.put("eventTypeBindings", asMaps);
        row.put("eventTypeCodes", activeCodes);
        row.put("isUniversal", directParamRowBoolUniversal(row));
    }

    private static final Set<String> DIRECT_EVENT_PARAMETER_RECORD_SOURCES =
        Set.of("MANUAL", "DB_TABLE", "KAFKA_TOPIC");

    private static String strOrExistingRecordSource(Map<String, Object> existingRow) {
        if (existingRow == null) {
            return "MANUAL";
        }
        String s = str(existingRow, "recordSource");
        return s.isEmpty() ? "MANUAL" : s;
    }

    /**
     * Если в теле PUT не передан recordSource — оставляем значение из БД (совместимость со старыми клиентами).
     */
    private static Map<String, Object> mergeDefaultRecordSourceForDepUpdate(
        Map<String, Object> body, Map<String, Object> existing
    ) {
        Map<String, Object> merged = body == null ? new LinkedHashMap<>() : new LinkedHashMap<>(body);
        String rs = str(merged, "recordSource");
        if (rs.isEmpty()) {
            rs = str(merged, "record_source");
        }
        if (rs.isEmpty()) {
            merged.put("recordSource", strOrExistingRecordSource(existing));
        }
        return merged;
    }

    private NotificationSchemaRepository.DirectEventParameterWrite toDirectEventParameterWrite(Map<String, Object> body) {
        return toDirectEventParameterWrite(body, null);
    }

    /**
     * @param recordSourceOverride если не {@code null} — подставляется как {@code record_source}; если {@code null} —
     *     берётся из тела запроса или {@code MANUAL} (создание / обновление с явным телом).
     */
    private NotificationSchemaRepository.DirectEventParameterWrite toDirectEventParameterWrite(
        Map<String, Object> body, String recordSourceOverride
    ) {
        String attributeCode = str(body, "attributeCode");
        if (attributeCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле attributeCode обязательно");
        }
        String jsonPath = str(body, "jsonPath");
        if (jsonPath.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле jsonPath обязательно");
        }
        String description = nullableStr(body, "description");
        String valueKind = strOr(body, "valueKind", "SCALAR");
        String resultType = strOr(body, "resultType", "STRING");
        boolean isActive = bool(body, "isActive", true);
        boolean isUniversal = bool(body, "isUniversal", false);
        String recordSource =
            recordSourceOverride != null
                ? (recordSourceOverride.isBlank() ? "MANUAL" : recordSourceOverride.trim())
                : strOr(body, "recordSource", "MANUAL");
        recordSource = recordSource.trim().toUpperCase(Locale.ROOT);
        if (!DIRECT_EVENT_PARAMETER_RECORD_SOURCES.contains(recordSource)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Некорректный источник записи (recordSource)");
        }
        return new NotificationSchemaRepository.DirectEventParameterWrite(
            attributeCode,
            description,
            jsonPath.trim(),
            valueKind,
            resultType,
            isActive,
            isUniversal,
            recordSource
        );
    }

    /**
     * Зависимости косвенного атрибута = уникальные {@code from_attribute} из {@code parameters_json} связанной группы
     * (единый источник истины; поле в запросе API {@code dependsOnCodes} игнорируется).
     */
    private String resolveDependsOnCodesForWrite(String queryGroupId) {
        if (queryGroupId == null || queryGroupId.isBlank()) {
            return DEFAULT_JSON_ARRAY;
        }
        UUID gid = parseUuid(queryGroupId);
        Map<String, Object> group = repo.getAttributeQueryGroupById(gid);
        if (group == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Группа SQL не найдена");
        }
        Object pj = group.get("parametersJson");
        return dependsOnCodesFromGroupParametersJson(pj == null ? "" : String.valueOf(pj));
    }

    private void enrichResolvedAttributeDependsOnCodes(Map<String, Object> row) {
        if (row == null) {
            return;
        }
        String gp = Objects.toString(row.get("groupParametersJson"), "");
        row.put("dependsOnCodes", dependsOnCodesFromGroupParametersJson(gp));
        row.remove("groupParametersJson");
    }

    private String dependsOnCodesFromGroupParametersJson(String parametersJsonText) {
        if (parametersJsonText == null || parametersJsonText.isBlank() || "null".equalsIgnoreCase(parametersJsonText.trim())) {
            return DEFAULT_JSON_ARRAY;
        }
        try {
            JsonNode arr = objectMapper.readTree(parametersJsonText.trim());
            if (arr == null || !arr.isArray()) {
                return DEFAULT_JSON_ARRAY;
            }
            LinkedHashSet<String> ordered = new LinkedHashSet<>();
            for (JsonNode el : arr) {
                if (el != null && el.isObject()) {
                    String from = el.path("from_attribute").asText("").trim();
                    if (!from.isEmpty()) {
                        ordered.add(from);
                    }
                }
            }
            if (ordered.isEmpty()) {
                return DEFAULT_JSON_ARRAY;
            }
            return objectMapper.writeValueAsString(new ArrayList<>(ordered));
        } catch (Exception e) {
            return DEFAULT_JSON_ARRAY;
        }
    }

    private NotificationSchemaRepository.TemplateWrite toTemplateWrite(Map<String, Object> body) {
        String code = str(body, "code");
        String name = str(body, "name");
        if (code.isEmpty() || name.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поля code и name обязательны");
        }
        int version = intVal(body, "version", 1);
        boolean isActive = bool(body, "isActive", true);
        String validFrom = blankToNull(str(body, "validFrom"));
        String validTo = blankToNull(str(body, "validTo"));
        return new NotificationSchemaRepository.TemplateWrite(
            code,
            name,
            version,
            isActive,
            validFrom,
            validTo
        );
    }

    private NotificationSchemaRepository.TemplateChannelWrite toTemplateChannelWrite(Map<String, Object> body) {
        Map<String, Object> b = normalizeTemplateChannelBodyKeys(body);
        String channelName = str(b, "channelName");
        if (channelName.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле channelName обязательно");
        }
        String channelCode = str(b, "channelCode");
        if (channelCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле channelCode обязательно");
        }
        String subjectTemplate = nullableStr(b, "subjectTemplate");
        String bodyHtml = nullableStr(b, "bodyHtml");
        String locale = nullableStr(b, "locale");
        boolean isActive = bool(b, "isActive", true);
        return new NotificationSchemaRepository.TemplateChannelWrite(
            channelName,
            channelCode,
            subjectTemplate == null ? "" : subjectTemplate,
            bodyHtml == null ? "" : bodyHtml,
            locale == null ? "" : locale,
            isActive
        );
    }

    /**
     * PATCH-семантика: отсутствующие в теле поля не затирают значения в БД (важно, если клиент не прислал ключ из-за JSON.stringify(undefined)).
     */
    private NotificationSchemaRepository.TemplateChannelWrite toTemplateChannelWriteUpdate(
        Map<String, Object> existing,
        Map<String, Object> body
    ) {
        Map<String, Object> b = normalizeTemplateChannelBodyKeys(body);
        String channelName =
            b.containsKey("channelName")
                ? str(b, "channelName")
                : stringOrEmpty(existing.get("channelName"));
        if (channelName.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле channelName обязательно");
        }
        String channelCode = b.containsKey("channelCode")
            ? str(b, "channelCode")
            : stringOrEmpty(existing.get("channelCode"));
        if (channelCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поле channelCode обязательно");
        }
        String subjectTemplate = b.containsKey("subjectTemplate")
            ? str(b, "subjectTemplate")
            : stringOrEmpty(existing.get("subjectTemplate"));
        String bodyHtml = b.containsKey("bodyHtml")
            ? str(b, "bodyHtml")
            : stringOrEmpty(existing.get("bodyHtml"));
        String locale = b.containsKey("locale")
            ? str(b, "locale")
            : stringOrEmpty(existing.get("locale"));
        boolean isActive = b.containsKey("isActive")
            ? bool(b, "isActive", true)
            : boolFromValue(existing.get("isActive"), true);
        return new NotificationSchemaRepository.TemplateChannelWrite(
            channelName,
            channelCode,
            subjectTemplate,
            bodyHtml,
            locale,
            isActive
        );
    }

    private static Map<String, Object> normalizeTemplateChannelBodyKeys(Map<String, Object> body) {
        if (body == null || body.isEmpty()) {
            return new LinkedHashMap<>();
        }
        Map<String, Object> out = new LinkedHashMap<>(body);
        copySnakeIfAbsent(out, "channelName", "channel_name");
        copySnakeIfAbsent(out, "channelCode", "channel_code");
        copySnakeIfAbsent(out, "subjectTemplate", "subject_template");
        copySnakeIfAbsent(out, "bodyHtml", "body_html");
        copySnakeIfAbsent(out, "isActive", "is_active");
        return out;
    }

    private static void copySnakeIfAbsent(Map<String, Object> out, String camel, String snake) {
        if (!out.containsKey(camel) && out.containsKey(snake)) {
            out.put(camel, out.get(snake));
        }
    }

    private static String stringOrEmpty(Object v) {
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static boolean boolFromValue(Object v, boolean def) {
        if (v == null) {
            return def;
        }
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        String s = String.valueOf(v).trim().toLowerCase(Locale.ROOT);
        return "true".equals(s) || "1".equals(s) || "yes".equals(s) || "да".equals(s);
    }

    private NotificationSchemaRepository.PlaceholderWrite toPlaceholderWrite(Map<String, Object> body) {
        Map<String, Object> b = body == null ? new LinkedHashMap<>() : new LinkedHashMap<>(body);
        copySnakeIfAbsent(b, "placeholderName", "placeholder_name");
        copySnakeIfAbsent(b, "attributeCode", "attribute_code");
        copySnakeIfAbsent(b, "isTable", "is_table");
        copySnakeIfAbsent(b, "displayOrder", "display_order");
        copySnakeIfAbsent(b, "lineWrap", "line_wrap");
        copySnakeIfAbsent(b, "valueType", "value_type");
        copySnakeIfAbsent(b, "displayFormat", "display_format");
        copySnakeIfAbsent(b, "horizAlign", "horiz_align");
        copySnakeIfAbsent(b, "vertAlign", "vert_align");
        copySnakeIfAbsent(b, "columnAutoWidth", "table_column_auto_width");
        copySnakeIfAbsent(b, "columnWidthPx", "table_column_width_px");
        String placeholderName = str(b, "placeholderName");
        String attributeCode = str(b, "attributeCode");
        if (placeholderName.isEmpty() || attributeCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поля placeholderName и attributeCode обязательны");
        }
        boolean isTable = bool(b, "isTable", false);
        int displayOrder = intVal(b, "displayOrder", 0);
        boolean columnAutoWidth = boolFromValue(b.get("columnAutoWidth"), true);
        Integer columnWidthPx = null;
        if (!columnAutoWidth) {
            columnWidthPx = positivePixelIntOrNull(b.get("columnWidthPx"));
            if (columnWidthPx == null) {
                throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "При выключенной автоширине укажите ширину столбца (целое число пикселей, 1–4096)"
                );
            }
        }
        boolean lineWrap = bool(b, "lineWrap", true);
        String valueType = strOr(b, "valueType", "text").trim().toLowerCase(Locale.ROOT);
        if (!List.of("text", "number", "boolean", "date", "datetime").contains(valueType)) {
            valueType = "text";
        }
        String displayFormat = strOr(b, "displayFormat", "");
        String horizAlign = strOr(b, "horizAlign", "СЛЕВА");
        String vertAlign = strOr(b, "vertAlign", "ВЕРХ");
        return new NotificationSchemaRepository.PlaceholderWrite(
            placeholderName,
            attributeCode,
            isTable,
            displayOrder,
            columnAutoWidth,
            columnWidthPx,
            lineWrap,
            valueType,
            displayFormat,
            horizAlign,
            vertAlign
        );
    }

    private static Integer positivePixelIntOrNull(Object raw) {
        if (raw == null) {
            return null;
        }
        if (raw instanceof Number n) {
            int v = n.intValue();
            return v >= 1 && v <= 4096 ? v : null;
        }
        String s = String.valueOf(raw).trim();
        if (s.isEmpty()) {
            return null;
        }
        try {
            int v = Integer.parseInt(s);
            return v >= 1 && v <= 4096 ? v : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private NotificationSchemaRepository.RecipientBindingWrite toRecipientBindingWrite(Map<String, Object> body) {
        String channelCode = str(body, "channelCode");
        String sourceAttributeCode = str(body, "sourceAttributeCode");
        if (channelCode.isEmpty() || sourceAttributeCode.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поля channelCode и sourceAttributeCode обязательны");
        }
        String recipientRole = strOr(body, "recipientRole", "TO");
        boolean isRequired = bool(body, "isRequired", false);
        String multiplicity = strOr(body, "multiplicity", "SINGLE");
        return new NotificationSchemaRepository.RecipientBindingWrite(
            channelCode,
            recipientRole,
            sourceAttributeCode,
            isRequired,
            multiplicity
        );
    }

    private NotificationSchemaRepository.RegistrationRuleWrite toRegistrationRuleWrite(Map<String, Object> body) {
        String code = str(body, "code");
        String eventTypeCode = str(body, "eventTypeCode");
        String templateId = str(body, "templateId");
        if (code.isEmpty() || eventTypeCode.isEmpty() || templateId.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Поля code, eventTypeCode и templateId обязательны");
        }
        parseUuid(templateId);
        int priority = intVal(body, "priority", 0);
        boolean active = bool(body, "isActive", true);
        String matchMode = strOr(body, "matchMode", "ALWAYS");
        String conditionsJson = jsonArrayText(body.get("conditionsJson"));
        String validFrom = blankToNull(str(body, "validFrom"));
        String validTo = blankToNull(str(body, "validTo"));
        String platformContextCode = nullableStrFirst(body, "platformContextCode", "platform_context_code");
        return new NotificationSchemaRepository.RegistrationRuleWrite(
            code,
            eventTypeCode,
            priority,
            active,
            matchMode,
            conditionsJson,
            templateId,
            validFrom,
            validTo,
            platformContextCode
        );
    }

    private static String str(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static String nullableStr(Map<String, Object> body, String key) {
        String s = str(body, key);
        return s.isEmpty() ? null : s;
    }

    /** Первый непустой ключ (camelCase и snake_case для интеграций). */
    private static String strFirst(Map<String, Object> body, String... keys) {
        if (body == null || keys == null) {
            return "";
        }
        for (String key : keys) {
            if (key == null || key.isEmpty()) {
                continue;
            }
            String s = str(body, key);
            if (!s.isEmpty()) {
                return s;
            }
        }
        return "";
    }

    private static String nullableStrFirst(Map<String, Object> body, String... keys) {
        String s = strFirst(body, keys);
        return s.isEmpty() ? null : s;
    }

    /**
     * Лейбл колонки из {@link java.sql.ResultSetMetaData} (JDBC): trim и снятие внешних кавычек,
     * как у идентификаторов в PostgreSQL.
     */
    private static String normalizeSqlResultColumnLabel(String raw) {
        if (raw == null) {
            return "";
        }
        String s = raw.trim();
        if (s.length() >= 2 && s.startsWith("\"") && s.endsWith("\"")) {
            s = s.substring(1, s.length() - 1).replace("\"\"", "\"").trim();
        }
        return s;
    }

    private static String strOr(Map<String, Object> body, String key, String def) {
        String s = str(body, key);
        return s.isEmpty() ? def : s;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static boolean bool(Map<String, Object> body, String key, boolean def) {
        Object v = body == null ? null : body.get(key);
        if (v == null) {
            return def;
        }
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        String s = String.valueOf(v).trim().toLowerCase();
        return "true".equals(s) || "1".equals(s) || "yes".equals(s);
    }

    private static int intVal(Map<String, Object> body, String key, int def) {
        Object v = body == null ? null : body.get(key);
        if (v == null) {
            return def;
        }
        if (v instanceof Number n) {
            return n.intValue();
        }
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            return def;
        }
    }

    private String jsonArrayText(Object raw) {
        if (raw == null) {
            return DEFAULT_JSON_ARRAY;
        }
        if (raw instanceof String s) {
            String t = s.trim();
            if (t.isEmpty()) {
                return DEFAULT_JSON_ARRAY;
            }
            validateJsonArray(t);
            return t;
        }
        try {
            return objectMapper.writeValueAsString(raw);
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Некорректный JSON массива");
        }
    }

    private void validateJsonArray(String json) {
        try {
            JsonNode node = objectMapper.readTree(json);
            if (!node.isArray()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Ожидается JSON-массив");
            }
        } catch (ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Некорректный JSON");
        }
    }
}
