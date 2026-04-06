package com.notificationbuilder.backend.notification.runtime;

import com.notificationbuilder.backend.kafka.KafkaEventProducerService;
import com.notificationbuilder.backend.notification.NotificationPreparedNotificationProperties;
import com.notificationbuilder.backend.notification.NotificationSchemaRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Service;
import org.springframework.web.util.HtmlUtils;

/**
 * Рантайм после {@code sp_incoming_event_log}: прямые атрибуты из JSON → косвенные (SQL-группы) →
 * правила ({@code match_mode} / {@code conditions_json}) → первая активная строка канала шаблона →
 * {@code sp_prepared_notification} и {@code sp_prepared_notification_recipient}.
 * <p>Доставка транспорту из {@code PREPARED} — вне этого класса.
 */
@Service
public class NotificationIncomingEventRuntimeService {

    private static final Logger log = LoggerFactory.getLogger(NotificationIncomingEventRuntimeService.class);
    private static final int ERROR_TEXT_MAX = 4000;
    /** Проходы подстановки {{CODE}} — если значение атрибута само содержит другой токен. */
    private static final int TEMPLATE_TOKEN_SUBSTITUTE_MAX_ROUNDS = 24;
    /** Снятие обёрток редактора с параметрами (вложенные span). */
    private static final int NC_PARAM_STRIP_MAX_ROUNDS = 48;
    /**
     * Код в {{ ... }}: латиница, цифры, _, ., — перед }} допускаем {@code \s} и ZWSP/BOM (редактор/Quill).
     */
    private static final Pattern INLINE_ATTR_TOKEN =
        Pattern.compile("\\{\\{\\s*([A-Za-z0-9_.-]+)[\\s\\u200B\\uFEFF]*\\}\\}");
    /**
     * То же в {@code href} после нормализации браузером/Quill: {@code {{X}} → %7B%7BX%7D%7D}.
     * Иначе {@link #INLINE_ATTR_TOKEN} не находит токен и ссылка уходит в письмо закодированной.
     */
    private static final Pattern INLINE_ATTR_TOKEN_PCT_ENCODED =
        Pattern.compile(
            "%7[Bb]%7[Bb]\\s*([A-Za-z0-9_.-]+)[\\s\\u200B\\uFEFF]*%7[Dd]%7[Dd]");
    private static final Pattern NC_PARAM_HIGHLIGHT_SPAN =
        Pattern.compile("<span\\s[^>]*\\bnc-param-highlight\\b[^>]*>([\\s\\S]*?)</span>", Pattern.CASE_INSENSITIVE);

    private final NotificationSchemaRepository repo;
    private final ObjectMapper objectMapper;
    private final NotificationPreparedNotificationProperties preparedNotificationUrlProperties;

    public NotificationIncomingEventRuntimeService(
        NotificationSchemaRepository repo,
        ObjectMapper objectMapper,
        NotificationPreparedNotificationProperties preparedNotificationUrlProperties
    ) {
        this.repo = repo;
        this.objectMapper = objectMapper;
        this.preparedNotificationUrlProperties = preparedNotificationUrlProperties;
    }

    /**
     * Без одной длинной {@code @Transactional}: при {@link Error} внутри пайплайна откат отменял и первый
     * {@code PROCESSING} — в журнале оставался вечный {@code RECEIVED}.
     */
    /**
     * @param eventPlatformContextCode контекст платформы из журнала (Kafka header / API); {@code null} или пусто — в выборке
     * правил участвуют только строки без привязки к контексту либо с пустым {@code platform_context_code}.
     */
    public void processAfterIncomingLogInsert(
        UUID logId,
        String eventTypeCode,
        String payloadJson,
        String eventPlatformContextCode
    ) {
        if (logId == null) {
            return;
        }
        String type = eventTypeCode == null ? "" : eventTypeCode.trim();
        String platformCtx =
            eventPlatformContextCode == null || eventPlatformContextCode.isBlank()
                ? null
                : eventPlatformContextCode.trim();
        try {
            int claimed = repo.claimIncomingEventLogForProcessing(logId);
            if (claimed != 1) {
                Optional<String> st = repo.findIncomingEventLogProcessingStatus(logId);
                if (st.isPresent() && "RECEIVED".equalsIgnoreCase(st.get().strip())) {
                    log.error(
                        "notification-runtime: захват из RECEIVED не обновил строку (logId={}) — схема/БД/права/триггеры",
                        logId);
                    repo.updateIncomingEventLogStatus(
                        logId,
                        "FAILED",
                        "RECEIVED→PROCESSING не выполнился (0 строк). Проверьте app.notification.data, триггеры на журнале и права UPDATE.");
                } else {
                    log.debug(
                        "notification-runtime: захват пропущен (не RECEIVED или нет строки) logId={} dbStatus={}",
                        logId,
                        st.orElse("?"));
                }
                return;
            }
            JsonNode root = objectMapper.readTree(payloadJson == null || payloadJson.isBlank() ? "{}" : payloadJson);
            Map<String, String> attrs = buildDirectAttributeStrings(root, type);
            enrichResolvedAttributes(attrs);
            Map<String, Object> snap = new LinkedHashMap<>(attrs);
            List<Map<String, Object>> rules = repo.listActiveRegistrationRulesForEventRuntime(type, platformCtx);
            int prepared = 0;
            List<String> errors = new ArrayList<>();
            for (Map<String, Object> rule : rules) {
                if (!ruleMatches(rule, attrs, root)) {
                    continue;
                }
                try {
                    if (prepareOneRule(logId, rule, attrs, snap)) {
                        prepared++;
                    }
                } catch (Exception e) {
                    String code = String.valueOf(rule.getOrDefault("code", "?"));
                    errors.add(code + ": " + e.getMessage());
                    log.warn("notification-runtime: правило {}", code, e);
                }
            }
            if (prepared > 0) {
                repo.updateIncomingEventLogStatus(logId, "PREPARED", null);
            } else if (errors.isEmpty()) {
                repo.updateIncomingEventLogStatus(
                    logId,
                    "NO_MATCHING_RULE",
                    "Нет сработавших правил или не удалось подготовить уведомление");
            } else {
                repo.updateIncomingEventLogStatus(logId, "FAILED", truncate(joinErrors(errors)));
            }
        } catch (Throwable e) {
            log.error("notification-runtime: сбой обработки logId={}", logId, e);
            try {
                repo.updateIncomingEventLogStatus(logId, "FAILED", truncate(e.getMessage()));
            } catch (Throwable e2) {
                log.error("notification-runtime: не удалось записать FAILED для logId={}", logId, e2);
            }
        }
    }

    private boolean ruleMatches(Map<String, Object> rule, Map<String, String> attrs, JsonNode root) {
        return NotificationRegistrationRuleConditionEvaluator.ruleMatches(
            String.valueOf(rule.getOrDefault("matchMode", "ALWAYS")),
            String.valueOf(rule.getOrDefault("conditionsJson", "[]")),
            attrs,
            root,
            objectMapper
        );
    }

    private boolean prepareOneRule(
        UUID logId,
        Map<String, Object> rule,
        Map<String, String> attrs,
        Map<String, Object> snap
    ) {
        UUID ruleId = UUID.fromString(String.valueOf(rule.get("id")));
        UUID templateId = UUID.fromString(String.valueOf(rule.get("templateId")));
        List<Map<String, Object>> channels = repo.listChannelsByTemplate(templateId);
        Map<String, Object> channelRow = null;
        for (Map<String, Object> ch : channels) {
            if (Boolean.FALSE.equals(ch.get("isActive"))) {
                continue;
            }
            channelRow = ch;
            break;
        }
        if (channelRow == null) {
            log.debug(
                "notification-runtime: для шаблона {} нет активного канала — правило {}",
                templateId,
                rule.get("code"));
            return false;
        }
        UUID channelId = UUID.fromString(String.valueOf(channelRow.get("id")));
        String channelCode = String.valueOf(channelRow.get("channelCode"));
        String subject = String.valueOf(channelRow.getOrDefault("subjectTemplate", ""));
        String body = String.valueOf(channelRow.getOrDefault("bodyHtml", ""));
        List<Map<String, Object>> placeholders = repo.listPlaceholdersByChannel(channelId);
        // Сначала снимаем обёртки Quill «параметр», иначе {{имя}} внутри <span class="nc-param-highlight">
        // не совпадает с якорем таблицы / подстановкой по имени плейсхолдера (особенно для кириллицы).
        subject = stripNcParamHighlightSpans(subject);
        body = stripNcParamHighlightSpans(body);
        subject = applyPlaceholdersWithTableSupport(subject, placeholders, attrs);
        body = applyPlaceholdersWithTableSupport(body, placeholders, attrs);
        // Любой токен {{CODE}} из визуального редактора → значение из снимка атрибутов; цикл — если в
        // значении вложен другой {{…}}. Затем снимаем span подсветки редактора для текста «как у получателя».
        subject = replaceInlineAttributeTokensFromAttrBag(subject, attrs);
        body = replaceInlineAttributeTokensFromAttrBag(body, attrs);
        subject = stripNcParamHighlightSpans(subject);
        body = stripNcParamHighlightSpans(body);
        List<Map<String, Object>> bindings = repo.listRecipientBindingsByChannel(channelId);
        List<String> addresses = new ArrayList<>();
        for (Map<String, Object> b : bindings) {
            String src = String.valueOf(b.get("sourceAttributeCode")).trim().toUpperCase(Locale.ROOT);
            String addr = attrs.getOrDefault(src, "").trim();
            boolean req = Boolean.TRUE.equals(b.get("isRequired"));
            if (addr.isEmpty() && req) {
                log.debug(
                    "notification-runtime: нет обязательного получателя {} — правило {}",
                    src,
                    rule.get("code"));
                return false;
            }
            if (!addr.isEmpty()) {
                addresses.add(addr);
            }
        }
        String snapJson;
        try {
            snapJson = objectMapper.writeValueAsString(snap);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
        String prepIdStr =
            repo.insertPreparedNotification(
                logId, ruleId, templateId, channelId, channelCode, subject, body, snapJson);
        UUID prepId = UUID.fromString(prepIdStr);
        if (preparedNotificationUrlProperties.hasViewerUrlTemplate()) {
            String urlToStore = preparedNotificationUrlProperties.expandRecordUrl(prepIdStr);
            if (urlToStore != null && !urlToStore.isBlank()) {
                repo.updatePreparedNotificationRecordUrlIfBlank(prepId, urlToStore);
            }
        }
        int sort = 0;
        for (String a : addresses) {
            repo.insertPreparedNotificationRecipient(prepId, channelCode, a, sort++);
        }
        log.info(
            "notification-runtime: sp_prepared_notification id={} rule={} channel={}",
            prepIdStr,
            rule.get("code"),
            channelCode);
        return true;
    }

    private Map<String, String> buildDirectAttributeStrings(JsonNode root, String eventTypeCode) {
        List<Map<String, Object>> defs = repo.listDirectEventParametersForRuntime(eventTypeCode);
        Map<String, String> out = new LinkedHashMap<>();
        for (Map<String, Object> d : defs) {
            String code = String.valueOf(d.get("attributeCode")).trim().toUpperCase(Locale.ROOT);
            if (code.isEmpty()) {
                continue;
            }
            String path = String.valueOf(d.get("jsonPath")).trim();
            String dot = jsonPathToDot(path);
            JsonNode n = dot.isEmpty() ? null : KafkaEventProducerService.resolveKafkaSyncPath(root, dot, objectMapper);
            /* В bag — исходный JSON для массивов/объектов: иначе таблицы плейсхолдеров не парсятся (tryParseJsonArray). */
            out.put(code, jsonNodeToAttrBagString(n));
        }
        return out;
    }

    /** Значение прямого параметра в map атрибутов: скаляр как текст, массив/объект — JSON-строка (для is_table). */
    private String jsonNodeToAttrBagString(JsonNode n) {
        if (n == null || n.isNull()) {
            return "";
        }
        if (n.isValueNode()) {
            return n.asText("");
        }
        try {
            return objectMapper.writeValueAsString(n);
        } catch (JsonProcessingException e) {
            return n.toString();
        }
    }

    private void enrichResolvedAttributes(Map<String, String> attrs) {
        List<Map<String, Object>> defs = repo.listActiveResolvedAttributeDefinitionsForRuntime();
        if (defs.isEmpty()) {
            return;
        }
        Map<String, List<Map<String, Object>>> groups = new LinkedHashMap<>();
        for (Map<String, Object> d : defs) {
            String gid = String.valueOf(d.getOrDefault("queryGroupId", "")).trim();
            if (gid.isEmpty()) {
                continue;
            }
            groups.computeIfAbsent(gid, k -> new ArrayList<>()).add(d);
        }
        Set<String> executed = new HashSet<>();
        int maxRounds = groups.size() + 20;
        for (int round = 0; round < maxRounds; round++) {
            if (executed.size() >= groups.size()) {
                break;
            }
            boolean progress = false;
            for (Map.Entry<String, List<Map<String, Object>>> e : groups.entrySet()) {
                String gid = e.getKey();
                if (executed.contains(gid)) {
                    continue;
                }
                List<Map<String, Object>> g = e.getValue();
                String sqlText = String.valueOf(g.get(0).getOrDefault("sqlText", "")).trim();
                String paramsJson = String.valueOf(g.get(0).getOrDefault("parametersJson", "[]"));
                if (sqlText.isEmpty()) {
                    executed.add(gid);
                    continue;
                }
                boolean depsOk = true;
                for (Map<String, Object> def : g) {
                    if (!dependsSatisfied(String.valueOf(def.getOrDefault("dependsOnCodes", "")), attrs)) {
                        depsOk = false;
                        break;
                    }
                }
                if (!depsOk) {
                    continue;
                }
                MapSqlParameterSource bind = repo.buildAttributeQueryRuntimeBindOrNull(paramsJson, attrs);
                if (bind == null) {
                    continue;
                }
                List<Map<String, Object>> rows;
                try {
                    rows = repo.executeNotificationAttributeRuntimeSelect(sqlText, bind);
                } catch (Exception ex) {
                    log.warn("notification-runtime: ошибка SELECT для группы {}: {}", gid, ex.getMessage());
                    for (Map<String, Object> def : g) {
                        String code = String.valueOf(def.getOrDefault("attributeCode", ""))
                            .trim()
                            .toUpperCase(Locale.ROOT);
                        if (!code.isEmpty()) {
                            attrs.putIfAbsent(code, "");
                        }
                    }
                    executed.add(gid);
                    progress = true;
                    continue;
                }
                String rowMode = String.valueOf(g.get(0).getOrDefault("rowMode", "SINGLE_ROW")).trim();
                applyResolvedGroupRows(attrs, g, rows, rowMode);
                executed.add(gid);
                progress = true;
            }
            if (!progress) {
                break;
            }
        }
    }

    private boolean dependsSatisfied(String dependsOnCodesJson, Map<String, String> attrs) {
        String raw = dependsOnCodesJson == null ? "" : dependsOnCodesJson.trim();
        if (raw.isEmpty() || "null".equalsIgnoreCase(raw)) {
            return true;
        }
        try {
            JsonNode d = objectMapper.readTree(raw);
            if (!d.isArray()) {
                return true;
            }
            for (JsonNode x : d) {
                String c = x.asText("").trim().toUpperCase(Locale.ROOT);
                if (!c.isEmpty() && attrs.getOrDefault(c, "").isEmpty()) {
                    return false;
                }
            }
        } catch (Exception ignored) {
            return true;
        }
        return true;
    }

    private void applyResolvedGroupRows(
        Map<String, String> attrs,
        List<Map<String, Object>> groupDefs,
        List<Map<String, Object>> rows,
        String rowMode
    ) {
        List<Map<String, Object>> r = rows == null ? List.of() : rows;
        boolean many =
            "MANY_ROWS".equalsIgnoreCase(rowMode)
                || rowMode.toUpperCase(Locale.ROOT).contains("MANY");
        if (many) {
            for (Map<String, Object> def : groupDefs) {
                String code =
                    String.valueOf(def.getOrDefault("attributeCode", "")).trim().toUpperCase(Locale.ROOT);
                if (code.isEmpty()) {
                    continue;
                }
                String col = columnAliasFor(def, code);
                List<Object> vals = new ArrayList<>();
                for (Map<String, Object> row : r) {
                    vals.add(rowValueForResolvedColumn(row, def, code, col));
                }
                try {
                    attrs.put(code, objectMapper.writeValueAsString(vals));
                } catch (JsonProcessingException e) {
                    attrs.put(code, vals.toString());
                }
            }
            return;
        }
        Map<String, Object> first = r.isEmpty() ? Map.of() : r.get(0);
        for (Map<String, Object> def : groupDefs) {
            String code =
                String.valueOf(def.getOrDefault("attributeCode", "")).trim().toUpperCase(Locale.ROOT);
            if (code.isEmpty()) {
                continue;
            }
            String col = columnAliasFor(def, code);
            Object val = rowValueForResolvedColumn(first, def, code, col);
            attrs.put(code, valueToAttrString(val));
        }
    }

    private static String columnAliasFor(Map<String, Object> def, String attributeCode) {
        String a = String.valueOf(def.getOrDefault("resultColumnAlias", "")).trim();
        return !a.isEmpty() ? a : attributeCode;
    }

    /**
     * Значение ячейки: по {@code result_column_alias}, иначе по коду атрибута (как в {@code AS} в SQL),
     * если в справочнике указан алиас, не совпадающий с метаданными ResultSet.
     */
    private static Object rowValueForResolvedColumn(
        Map<String, Object> row,
        Map<String, Object> def,
        String attributeCode,
        String resolvedColumnAlias
    ) {
        Object v = rowValueIgnoreCase(row, resolvedColumnAlias);
        if (v != null) {
            return v;
        }
        if (!resolvedColumnAlias.equalsIgnoreCase(attributeCode)) {
            v = rowValueIgnoreCase(row, attributeCode);
            if (v != null) {
                return v;
            }
        }
        return null;
    }

    private String valueToAttrString(Object val) {
        if (val == null) {
            return "";
        }
        if (val instanceof String s) {
            return s;
        }
        if (val instanceof Number || val instanceof Boolean) {
            return String.valueOf(val);
        }
        try {
            return objectMapper.writeValueAsString(val);
        } catch (Exception e) {
            return String.valueOf(val);
        }
    }

    private static Object rowValueIgnoreCase(Map<String, ?> row, String key) {
        if (row == null || key == null || key.isEmpty()) {
            return null;
        }
        if (row.containsKey(key)) {
            return row.get(key);
        }
        for (Map.Entry<String, ?> e : row.entrySet()) {
            if (e.getKey() != null && e.getKey().equalsIgnoreCase(key)) {
                return e.getValue();
            }
        }
        return null;
    }

    private static String jsonPathToDot(String jsonPath) {
        if (jsonPath == null || jsonPath.isBlank()) {
            return "";
        }
        String p = jsonPath.trim();
        if (p.startsWith("$.")) {
            return p.substring(2);
        }
        if ("$".equals(p)) {
            return "";
        }
        if (p.startsWith("$") && p.length() > 1 && p.charAt(1) == '.') {
            return p.substring(2);
        }
        return p;
    }

    private record TableColumnSpec(String placeholderName, String attributeCode, Map<String, Object> phRow) {
        private TableColumnSpec {
            phRow = phRow == null ? Map.of() : phRow;
        }
    }

    /** Строка из Map JDBC/API: camelCase или snake_case. */
    private static String rowString(Map<String, ?> row, String k1, String k2) {
        if (row == null) {
            return "";
        }
        Object v = row.get(k1);
        if (v == null) {
            v = row.get(k2);
        }
        if (v == null) {
            return "";
        }
        return String.valueOf(v).trim();
    }

    /** Плейсхолдер канала: имя в шаблоне (в т.ч. кириллица). */
    private static String rowPlaceholderName(Map<String, ?> ph) {
        return rowString(ph, "placeholderName", "placeholder_name");
    }

    /** Код атрибута плейсхолдера. */
    private static String rowAttributeCode(Map<String, ?> ph) {
        return rowString(ph, "attributeCode", "attribute_code");
    }

    /** isTable / is_table из строки канала. */
    private static boolean rowIsTable(Map<String, ?> ph) {
        if (ph == null) {
            return false;
        }
        Object v = ph.get("isTable");
        if (v == null) {
            v = ph.get("is_table");
        }
        return truthyIsTable(v);
    }

    /**
     * Плейсхолдеры канала: обычные — одно значение; подряд идущие с {@code is_table=true} — одна HTML-таблица,
     * колонки из JSON-массивов атрибутов (как у {@code MANY_ROWS}), строка i = i-е элементы массивов.
     */
    private String applyPlaceholdersWithTableSupport(
        String template,
        List<Map<String, Object>> placeholders,
        Map<String, String> attrs
    ) {
        if (template == null) {
            return "";
        }
        if (template.isEmpty() || placeholders == null || placeholders.isEmpty()) {
            return template;
        }
        List<List<TableColumnSpec>> runs = extractConsecutiveTableRuns(placeholders);
        Set<String> consumed = new HashSet<>();
        String out = template;
        for (List<TableColumnSpec> run : runs) {
            out = expandTableRun(out, run, attrs, consumed);
        }
        for (Map<String, Object> ph : placeholders) {
            String name = rowPlaceholderName(ph);
            if (name.isEmpty() || consumed.contains(name)) {
                continue;
            }
            String ac = rowAttributeCode(ph).toUpperCase(Locale.ROOT);
            String val = AttributeScalarDisplay.fromString(attrs.getOrDefault(ac, ""), objectMapper);
            val = PlaceholderFormatting.formatCell(val, ph);
            if (PlaceholderFormatting.usesFixedColumnWidth(ph)) {
                val = PlaceholderFormatting.wrapScalarHtml(HtmlUtils.htmlEscape(val), ph);
            }
            out = replacePlaceholder(out, name, val);
            consumed.add(name);
        }
        return out;
    }

    private List<List<TableColumnSpec>> extractConsecutiveTableRuns(List<Map<String, Object>> placeholders) {
        List<List<TableColumnSpec>> runs = new ArrayList<>();
        List<TableColumnSpec> cur = null;
        for (Map<String, Object> ph : placeholders) {
            if (!rowIsTable(ph)) {
                if (cur != null) {
                    runs.add(cur);
                    cur = null;
                }
                continue;
            }
            String name = rowPlaceholderName(ph);
            String ac = rowAttributeCode(ph).toUpperCase(Locale.ROOT);
            if (name.isEmpty() || ac.isEmpty()) {
                continue;
            }
            if (cur == null) {
                cur = new ArrayList<>();
            }
            Map<String, Object> phFrozen = Collections.unmodifiableMap(new LinkedHashMap<>(ph));
            cur.add(new TableColumnSpec(name, ac, phFrozen));
        }
        if (cur != null) {
            runs.add(cur);
        }
        return runs;
    }

    private static boolean truthyIsTable(Object raw) {
        if (Boolean.TRUE.equals(raw)) {
            return true;
        }
        if (raw instanceof Number n && n.intValue() != 0) {
            return true;
        }
        return "true".equalsIgnoreCase(String.valueOf(raw).trim());
    }

    private String expandTableRun(
        String template,
        List<TableColumnSpec> run,
        Map<String, String> attrs,
        Set<String> consumed
    ) {
        if (run.isEmpty()) {
            return template;
        }
        List<JsonNode> arrays = new ArrayList<>();
        for (TableColumnSpec col : run) {
            String raw = attrs.getOrDefault(col.attributeCode(), "");
            JsonNode parsed = tryParseJsonArray(raw);
            if (parsed == null || !parsed.isArray()) {
                return expandRunAsScalarPlaceholders(template, run, attrs, consumed);
            }
            arrays.add(parsed);
        }
        int rowCount = 0;
        for (JsonNode arr : arrays) {
            rowCount = Math.max(rowCount, arr.size());
        }
        String tableHtml = buildHtmlTableFromJsonColumns(run, arrays, rowCount);
        TableColumnSpec anchor = anchorPlaceholderForTable(template, run);
        if (anchor == null) {
            return expandRunAsScalarPlaceholders(template, run, attrs, consumed);
        }
        String out = template;
        for (TableColumnSpec col : run) {
            if (!col.placeholderName().equals(anchor.placeholderName())) {
                out = replacePlaceholder(out, col.placeholderName(), "");
            }
            consumed.add(col.placeholderName());
        }
        out = replacePlaceholder(out, anchor.placeholderName(), tableHtml);
        return out;
    }

    /** Колонка, у которой в шаблоне левее всего встречается {@code {{placeholderName}}}. */
    private static TableColumnSpec anchorPlaceholderForTable(String template, List<TableColumnSpec> run) {
        int bestPos = Integer.MAX_VALUE;
        TableColumnSpec best = null;
        for (TableColumnSpec col : run) {
            Matcher m = Pattern.compile("\\{\\{\\s*" + Pattern.quote(col.placeholderName()) + "\\s*\\}\\}")
                .matcher(template);
            if (m.find() && m.start() < bestPos) {
                bestPos = m.start();
                best = col;
            }
        }
        return best;
    }

    private String expandRunAsScalarPlaceholders(
        String template,
        List<TableColumnSpec> run,
        Map<String, String> attrs,
        Set<String> consumed
    ) {
        String out = template;
        for (TableColumnSpec col : run) {
            String val = AttributeScalarDisplay.fromString(attrs.getOrDefault(col.attributeCode(), ""), objectMapper);
            val = PlaceholderFormatting.formatCell(val, col.phRow());
            if (PlaceholderFormatting.usesFixedColumnWidth(col.phRow())) {
                val = PlaceholderFormatting.wrapScalarHtml(HtmlUtils.htmlEscape(val), col.phRow());
            }
            out = replacePlaceholder(out, col.placeholderName(), val);
            consumed.add(col.placeholderName());
        }
        return out;
    }

    private JsonNode tryParseJsonArray(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            JsonNode n = objectMapper.readTree(raw);
            return n.isArray() ? n : null;
        } catch (Exception e) {
            return null;
        }
    }

    private String buildHtmlTableFromJsonColumns(
        List<TableColumnSpec> columns,
        List<JsonNode> arrays,
        int rowCount
    ) {
        StringBuilder sb = new StringBuilder(256);
        boolean fixedCol =
            columns.stream().anyMatch(c -> PlaceholderFormatting.usesFixedColumnWidth(c.phRow()));
        sb.append("<table border=\"1\" cellpadding=\"4\" cellspacing=\"0\" style=\"border-collapse:collapse");
        if (fixedCol) {
            sb.append(";table-layout:fixed");
        }
        sb.append("\">");
        sb.append("<thead><tr>");
        for (TableColumnSpec col : columns) {
            String thSt = PlaceholderFormatting.thStyle(col.phRow());
            sb.append("<th")
                .append(thSt.isEmpty() ? ">" : " style=\"" + thSt + "\">")
                .append(HtmlUtils.htmlEscape(col.placeholderName()))
                .append("</th>");
        }
        sb.append("</tr></thead><tbody>");
        for (int r = 0; r < rowCount; r += 1) {
            sb.append("<tr>");
            for (int c = 0; c < arrays.size(); c += 1) {
                JsonNode arr = arrays.get(c);
                String cell = "";
                if (r < arr.size()) {
                    cell = cellTextForTable(arr.get(r));
                }
                TableColumnSpec colSpec = columns.get(c);
                cell = PlaceholderFormatting.formatCell(cell, colSpec.phRow());
                String tdSt = PlaceholderFormatting.tdStyle(colSpec.phRow());
                sb.append("<td")
                    .append(tdSt.isEmpty() ? ">" : " style=\"" + HtmlUtils.htmlEscape(tdSt) + "\">")
                    .append(HtmlUtils.htmlEscape(cell))
                    .append("</td>");
            }
            sb.append("</tr>");
        }
        sb.append("</tbody></table>");
        return sb.toString();
    }

    private String cellTextForTable(JsonNode cellNode) {
        if (cellNode == null || cellNode.isNull()) {
            return "";
        }
        if (cellNode.isArray()) {
            return AttributeScalarDisplay.fromJsonNode(cellNode, objectMapper);
        }
        if (cellNode.isValueNode()) {
            return cellNode.asText("");
        }
        try {
            return objectMapper.writeValueAsString(cellNode);
        } catch (JsonProcessingException e) {
            return cellNode.toString();
        }
    }

    /**
     * Все токены {@code {{Code}}} в шаблоне заменяет значениями из {@code attrs} (ключ — код в верхнем регистре).
     * Несколько раундов — на случай вложенных подстановок в значениях атрибутов.
     */
    private String replaceInlineAttributeTokensFromAttrBag(String template, Map<String, String> attrs) {
        if (template == null || template.isEmpty() || attrs == null || attrs.isEmpty()) {
            return template == null ? "" : template;
        }
        /* Quill/DOM могут дать %7B, %257B (двойное), &#123; — приводим к {{…}} для INLINE_ATTR_TOKEN. */
        String out = normalizeInlineTokenDelimitersForSubstitution(template);
        for (int r = 0; r < TEMPLATE_TOKEN_SUBSTITUTE_MAX_ROUNDS; r += 1) {
            String next = replaceInlineAttributeTokensFromAttrBagOnce(out, attrs);
            if (next.equals(out)) {
                return next;
            }
            out = next;
        }
        return out;
    }

    private String replaceInlineAttributeTokensFromAttrBagOnce(String template, Map<String, String> attrs) {
        String step = replaceInlineTokensWithPattern(template, attrs, INLINE_ATTR_TOKEN);
        return replaceInlineTokensWithPattern(step, attrs, INLINE_ATTR_TOKEN_PCT_ENCODED);
    }

    /**
     * Приводит «закодированные» ограничители inline-токенов к литералам {@code {{ }}}, чтобы matcher
     * и замена по {@code attrs} сработали. Несколько проходов — двойное процент-кодирование и т.п.
     */
    static String normalizeInlineTokenDelimitersForSubstitution(String html) {
        if (html == null || html.isEmpty()) {
            return html;
        }
        String out = html;
        for (int pass = 0; pass < 12; pass++) {
            String n = applyOneInlineDelimiterNormalizePass(out);
            if (n.equals(out)) {
                return out;
            }
            out = n;
        }
        return out;
    }

    private static String applyOneInlineDelimiterNormalizePass(String s) {
        return s
            .replace("%257B%257B", "{{")
            .replace("%257b%257b", "{{")
            .replace("%257B%257b", "{{")
            .replace("%257b%257B", "{{")
            .replace("%257D%257D", "}}")
            .replace("%257d%257d", "}}")
            .replace("%257D%257d", "}}")
            .replace("%257d%257D", "}}")
            .replace("%7B%7B", "{{")
            .replace("%7b%7b", "{{")
            .replace("%7B%7b", "{{")
            .replace("%7b%7B", "{{")
            .replace("%7D%7D", "}}")
            .replace("%7d%7d", "}}")
            .replace("%7D%7d", "}}")
            .replace("%7d%7D", "}}")
            .replace("&#123;&#123;", "{{")
            .replace("&#125;&#125;", "}}")
            .replace("&#x7b;&#x7b;", "{{")
            .replace("&#x7B;&#x7B;", "{{")
            .replace("&#x7d;&#x7d;", "}}")
            .replace("&#x7D;&#x7D;", "}}");
    }

    private String replaceInlineTokensWithPattern(String template, Map<String, String> attrs, Pattern tokenPattern) {
        Matcher m = tokenPattern.matcher(template);
        StringBuilder sb = new StringBuilder();
        int lastAppend = 0;
        while (m.find()) {
            String code =
                m.group(1)
                    .trim()
                    .toUpperCase(Locale.ROOT)
                    .replace("\u200B", "")
                    .replace("\uFEFF", "");
            if (code.isEmpty()) {
                continue;
            }
            if (attrs.containsKey(code)) {
                sb.append(template, lastAppend, m.start());
                String v = attrs.get(code);
                sb.append(v == null ? "" : AttributeScalarDisplay.fromString(v, objectMapper));
                lastAppend = m.end();
            }
        }
        sb.append(template, lastAppend, template.length());
        return sb.toString();
    }

    /** Убирает обёртку Quill «параметр», оставляя только подставленное содержимое. */
    private static String stripNcParamHighlightSpans(String html) {
        if (html == null || html.isEmpty()) {
            return html == null ? "" : html;
        }
        String out = html;
        for (int r = 0; r < NC_PARAM_STRIP_MAX_ROUNDS; r += 1) {
            Matcher m = NC_PARAM_HIGHLIGHT_SPAN.matcher(out);
            if (!m.find()) {
                return out;
            }
            StringBuffer sb = new StringBuffer();
            m.reset();
            while (m.find()) {
                m.appendReplacement(sb, Matcher.quoteReplacement(m.group(1)));
            }
            m.appendTail(sb);
            String next = sb.toString();
            if (next.equals(out)) {
                return out;
            }
            out = next;
        }
        return out;
    }

    private static String replacePlaceholder(String template, String placeholderName, String value) {
        if (template == null || template.isEmpty() || placeholderName == null || placeholderName.isEmpty()) {
            return template == null ? "" : template;
        }
        String v = value == null ? "" : value;
        Pattern pat =
            Pattern.compile(
                "\\{\\{\\s*"
                    + Pattern.quote(placeholderName)
                    + "[\\s\\u200B\\uFEFF]*\\}\\}");
        return pat.matcher(template).replaceAll(Matcher.quoteReplacement(v));
    }

    private static String joinErrors(List<String> errors) {
        return String.join("; ", errors);
    }

    private static String truncate(String s) {
        if (s == null) {
            return null;
        }
        return s.length() <= ERROR_TEXT_MAX ? s : s.substring(0, ERROR_TEXT_MAX);
    }
}
