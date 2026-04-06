package com.notificationbuilder.backend.notification;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;

/**
 * Общие хендлеры конструктора уведомлений: префикс задают наследники
 * ({@link NotificationConstructorController} и {@link NotificationConstructorPublicController}).
 */
public abstract class NotificationConstructorHandlerSupport {

    protected final NotificationConstructorService service;
    protected final NotificationDirectEventParameterSourceService directEventParameterSourceService;

    protected NotificationConstructorHandlerSupport(
        NotificationConstructorService service,
        NotificationDirectEventParameterSourceService directEventParameterSourceService
    ) {
        this.service = service;
        this.directEventParameterSourceService = directEventParameterSourceService;
    }

    protected static Map<String, Object> bodyOrEmpty(Map<String, Object> raw) {
        return raw != null ? raw : new LinkedHashMap<>();
    }

    @GetMapping("/options/query-groups")
    public ResponseEntity<Map<String, Object>> optionsQueryGroups() {
        return ResponseEntity.ok(service.optionsQueryGroups());
    }

    @GetMapping("/options/templates")
    public ResponseEntity<Map<String, Object>> optionsTemplates() {
        return ResponseEntity.ok(service.optionsTemplates());
    }

    @GetMapping("/options/event-types")
    public ResponseEntity<Map<String, Object>> optionsEventTypes() {
        return ResponseEntity.ok(service.optionsEventTypes());
    }

    @GetMapping("/attribute-query-groups")
    public ResponseEntity<Map<String, Object>> listAttributeQueryGroups(
        @RequestParam(value = "code", required = false) String code,
        @RequestParam(value = "name", required = false) String name,
        @RequestParam(value = "q", required = false) String q,
        @RequestParam(value = "rowMode", required = false) List<String> rowMode,
        @RequestParam(value = "isActive", required = false) String isActive,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(
            service.listAttributeQueryGroups(code, name, q, rowMode, isActive, sort, limit, offset));
    }

    @PostMapping("/attribute-query-groups/validate-sql")
    public ResponseEntity<Map<String, Object>> validateAttributeQueryGroupSql(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.validateAttributeQueryGroupSql(bodyOrEmpty(body)));
    }

    @GetMapping("/attribute-query-groups/{id}")
    public ResponseEntity<Map<String, Object>> getAttributeQueryGroup(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getAttributeQueryGroup(id));
    }

    @PostMapping("/attribute-query-groups")
    public ResponseEntity<Map<String, Object>> createAttributeQueryGroup(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createAttributeQueryGroup(bodyOrEmpty(body)));
    }

    @PutMapping("/attribute-query-groups/{id}")
    public ResponseEntity<Map<String, Object>> updateAttributeQueryGroup(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateAttributeQueryGroup(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/attribute-query-groups/{id}")
    public ResponseEntity<Map<String, Object>> deleteAttributeQueryGroup(@PathVariable("id") String id) {
        service.deleteAttributeQueryGroup(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/event-types")
    public ResponseEntity<Map<String, Object>> listEventTypes(
        @RequestParam(value = "code", required = false) String code,
        @RequestParam(value = "name", required = false) String name,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(service.listEventTypes(code, name, sort, limit, offset));
    }

    @GetMapping("/event-types/{id}")
    public ResponseEntity<Map<String, Object>> getEventType(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getEventType(id));
    }

    @PostMapping("/event-types")
    public ResponseEntity<Map<String, Object>> createEventType(@RequestBody(required = false) Map<String, Object> body) {
        return ResponseEntity.ok(service.createEventType(bodyOrEmpty(body)));
    }

    @PutMapping("/event-types/{id}")
    public ResponseEntity<Map<String, Object>> updateEventType(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateEventType(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/event-types/{id}")
    public ResponseEntity<Map<String, Object>> deleteEventType(@PathVariable("id") String id) {
        service.deleteEventType(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/notification-terms")
    public ResponseEntity<Map<String, Object>> listNotificationTerms(
        @RequestParam(value = "code", required = false) String code,
        @RequestParam(value = "description", required = false) String description,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(service.listNotificationTerms(code, description, sort, limit, offset));
    }

    @GetMapping("/notification-terms/{id}")
    public ResponseEntity<Map<String, Object>> getNotificationTerm(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getNotificationTerm(id));
    }

    @PostMapping("/notification-terms")
    public ResponseEntity<Map<String, Object>> createNotificationTerm(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createNotificationTerm(bodyOrEmpty(body)));
    }

    @PutMapping("/notification-terms/{id}")
    public ResponseEntity<Map<String, Object>> updateNotificationTerm(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateNotificationTerm(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/notification-terms/{id}")
    public ResponseEntity<Map<String, Object>> deleteNotificationTerm(@PathVariable("id") String id) {
        service.deleteNotificationTerm(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/resolved-attributes")
    public ResponseEntity<Map<String, Object>> listResolvedAttributes(
        @RequestParam(value = "attributeCode", required = false) String attributeCode,
        @RequestParam(value = "description", required = false) String description,
        @RequestParam(value = "queryGroupCode", required = false) List<String> queryGroupCode,
        @RequestParam(value = "valueKind", required = false) List<String> valueKind,
        @RequestParam(value = "resultType", required = false) List<String> resultType,
        @RequestParam(value = "q", required = false) String q,
        @RequestParam(value = "isActive", required = false) String isActive,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(
            service.listResolvedAttributes(
                attributeCode,
                description,
                queryGroupCode,
                valueKind,
                resultType,
                q,
                isActive,
                sort,
                limit,
                offset));
    }

    @GetMapping("/resolved-attributes/{id}")
    public ResponseEntity<Map<String, Object>> getResolvedAttribute(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getResolvedAttribute(id));
    }

    @PostMapping("/resolved-attributes")
    public ResponseEntity<Map<String, Object>> createResolvedAttribute(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createResolvedAttribute(bodyOrEmpty(body)));
    }

    @PutMapping("/resolved-attributes/{id}")
    public ResponseEntity<Map<String, Object>> updateResolvedAttribute(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateResolvedAttribute(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/resolved-attributes/{id}")
    public ResponseEntity<Map<String, Object>> deleteResolvedAttribute(@PathVariable("id") String id) {
        service.deleteResolvedAttribute(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/direct-event-parameters")
    public ResponseEntity<Map<String, Object>> listDirectEventParameters(
        @RequestParam(value = "attributeCode", required = false) String attributeCode,
        @RequestParam(value = "description", required = false) String description,
        @RequestParam(value = "jsonPath", required = false) String jsonPath,
        @RequestParam(value = "valueKind", required = false) List<String> valueKind,
        @RequestParam(value = "resultType", required = false) List<String> resultType,
        @RequestParam(value = "recordSource", required = false) String recordSource,
        @RequestParam(value = "q", required = false) String q,
        @RequestParam(value = "isActive", required = false) String isActive,
        @RequestParam(value = "isUniversal", required = false) String isUniversal,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(
            service.listDirectEventParameters(
                attributeCode,
                description,
                jsonPath,
                valueKind,
                resultType,
                recordSource,
                q,
                isActive,
                isUniversal,
                sort,
                limit,
                offset));
    }

    @GetMapping("/direct-event-parameters/{id}")
    public ResponseEntity<Map<String, Object>> getDirectEventParameter(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getDirectEventParameter(id));
    }

    @PostMapping("/direct-event-parameters")
    public ResponseEntity<Map<String, Object>> createDirectEventParameter(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createDirectEventParameter(bodyOrEmpty(body)));
    }

    @PutMapping("/direct-event-parameters/{id}")
    public ResponseEntity<Map<String, Object>> updateDirectEventParameter(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateDirectEventParameter(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/direct-event-parameters/{id}")
    public ResponseEntity<Map<String, Object>> deleteDirectEventParameter(@PathVariable("id") String id) {
        service.deleteDirectEventParameter(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/direct-event-parameters/source-settings")
    public ResponseEntity<Map<String, Object>> getDirectEventParameterSourceSettings() {
        return ResponseEntity.ok(directEventParameterSourceService.getSettings());
    }

    @PutMapping("/direct-event-parameters/source-settings")
    public ResponseEntity<Map<String, Object>> updateDirectEventParameterSourceSettings(
        @RequestBody(required = false) DirectEventParameterSourceSettingsBody body
    ) {
        Map<String, Object> map = body == null ? Map.of() : body.toServiceBodyMap();
        return ResponseEntity.ok(directEventParameterSourceService.updateSettings(bodyOrEmpty(map)));
    }

    @GetMapping("/direct-event-parameters/source-settings/db-tables")
    public ResponseEntity<Map<String, Object>> listDirectEventParameterSourceDbTables() {
        return ResponseEntity.ok(directEventParameterSourceService.listDbTables());
    }

    @GetMapping("/direct-event-parameters/source-settings/db-columns")
    public ResponseEntity<Map<String, Object>> listDirectEventParameterSourceDbColumns(
        @RequestParam("qualifiedName") String qualifiedName
    ) {
        return ResponseEntity.ok(directEventParameterSourceService.listDbColumns(qualifiedName));
    }

    @GetMapping("/direct-event-parameters/source-settings/kafka-value-keys")
    public ResponseEntity<Map<String, Object>> listDirectEventParameterSourceKafkaValueKeys() {
        return ResponseEntity.ok(directEventParameterSourceService.listKafkaValueKeys());
    }

    @PostMapping("/direct-event-parameters/sync-from-source")
    public ResponseEntity<Map<String, Object>> syncDirectEventParametersFromSource() {
        return ResponseEntity.ok(directEventParameterSourceService.syncDirectEventParametersFromSource());
    }

    @PostMapping("/direct-event-parameters/preview-event-type-links")
    public ResponseEntity<Map<String, Object>> previewDirectEventParameterEventTypeLinks(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        Map<String, Object> b = bodyOrEmpty(body);
        Object rawCode = firstBodyValue(b, "attributeCode", "attribute_code");
        String code = rawCode == null ? "" : String.valueOf(rawCode).trim();
        return ResponseEntity.ok(directEventParameterSourceService.previewEventTypeLinksForAttribute(code));
    }

    private static Object firstBodyValue(Map<String, Object> b, String camel, String snake) {
        if (b.containsKey(camel)) {
            return b.get(camel);
        }
        if (b.containsKey(snake)) {
            return b.get(snake);
        }
        for (Map.Entry<String, Object> e : b.entrySet()) {
            String k = e.getKey();
            if (k != null && (camel.equalsIgnoreCase(k) || snake.equalsIgnoreCase(k))) {
                return e.getValue();
            }
        }
        return null;
    }

    @PostMapping("/direct-event-parameters/{id}/refresh-event-type-links-from-source")
    public ResponseEntity<Map<String, Object>> refreshDirectEventParameterEventTypeLinks(
        @PathVariable("id") String id
    ) {
        return ResponseEntity.ok(directEventParameterSourceService.refreshDirectEventParameterEventTypeLinksFromSource(id));
    }

    @PostMapping("/direct-event-parameters/clear")
    public ResponseEntity<Map<String, Object>> clearAllDirectEventParameters() {
        return ResponseEntity.ok(service.clearAllDirectEventParameters());
    }

    @GetMapping("/templates")
    public ResponseEntity<Map<String, Object>> listTemplates(
        @RequestParam(value = "code", required = false) String code,
        @RequestParam(value = "name", required = false) String name,
        @RequestParam(value = "eventTypeCode", required = false) List<String> eventTypeCode,
        @RequestParam(value = "version", required = false) String version,
        @RequestParam(value = "q", required = false) String q,
        @RequestParam(value = "isActive", required = false) String isActive,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(
            service.listTemplates(code, name, eventTypeCode, version, q, isActive, sort, limit, offset));
    }

    @GetMapping("/templates/{id}")
    public ResponseEntity<Map<String, Object>> getTemplate(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getTemplate(id));
    }

    @PostMapping("/templates")
    public ResponseEntity<Map<String, Object>> createTemplate(@RequestBody(required = false) Map<String, Object> body) {
        return ResponseEntity.ok(service.createTemplate(bodyOrEmpty(body)));
    }

    @PutMapping("/templates/{id}")
    public ResponseEntity<Map<String, Object>> updateTemplate(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateTemplate(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/templates/{id}")
    public ResponseEntity<Map<String, Object>> deleteTemplate(@PathVariable("id") String id) {
        service.deleteTemplate(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/templates/{templateId}/channels")
    public ResponseEntity<Map<String, Object>> listChannels(@PathVariable("templateId") String templateId) {
        return ResponseEntity.ok(service.listChannels(templateId));
    }

    @GetMapping("/templates/{templateId}/recipient-bindings")
    public ResponseEntity<Map<String, Object>> listRecipientBindingsForTemplate(
        @PathVariable("templateId") String templateId
    ) {
        return ResponseEntity.ok(service.listRecipientBindingsForTemplate(templateId));
    }

    @PostMapping("/templates/{templateId}/channels")
    public ResponseEntity<Map<String, Object>> createChannel(
        @PathVariable("templateId") String templateId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createChannel(templateId, bodyOrEmpty(body)));
    }

    @PutMapping("/template-channels/{channelId}")
    public ResponseEntity<Map<String, Object>> updateChannel(
        @PathVariable("channelId") String channelId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateChannel(channelId, bodyOrEmpty(body)));
    }

    @DeleteMapping("/template-channels/{channelId}")
    public ResponseEntity<Map<String, Object>> deleteChannel(@PathVariable("channelId") String channelId) {
        service.deleteChannel(channelId);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/template-channels/{channelId}/placeholders")
    public ResponseEntity<Map<String, Object>> listPlaceholders(@PathVariable("channelId") String channelId) {
        return ResponseEntity.ok(service.listPlaceholders(channelId));
    }

    @PostMapping("/template-channels/{channelId}/placeholders")
    public ResponseEntity<Map<String, Object>> createPlaceholder(
        @PathVariable("channelId") String channelId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createPlaceholder(channelId, bodyOrEmpty(body)));
    }

    @PutMapping("/template-placeholders/{placeholderId}")
    public ResponseEntity<Map<String, Object>> updatePlaceholder(
        @PathVariable("placeholderId") String placeholderId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updatePlaceholder(placeholderId, bodyOrEmpty(body)));
    }

    @DeleteMapping("/template-placeholders/{placeholderId}")
    public ResponseEntity<Map<String, Object>> deletePlaceholder(@PathVariable("placeholderId") String placeholderId) {
        service.deletePlaceholder(placeholderId);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/template-channels/{channelId}/recipient-bindings")
    public ResponseEntity<Map<String, Object>> listRecipientBindings(@PathVariable("channelId") String channelId) {
        return ResponseEntity.ok(service.listRecipientBindings(channelId));
    }

    @PostMapping("/template-channels/{channelId}/recipient-bindings")
    public ResponseEntity<Map<String, Object>> createRecipientBinding(
        @PathVariable("channelId") String channelId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createRecipientBinding(channelId, bodyOrEmpty(body)));
    }

    @PutMapping("/template-recipient-bindings/{bindingId}")
    public ResponseEntity<Map<String, Object>> updateRecipientBinding(
        @PathVariable("bindingId") String bindingId,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateRecipientBinding(bindingId, bodyOrEmpty(body)));
    }

    @DeleteMapping("/template-recipient-bindings/{bindingId}")
    public ResponseEntity<Map<String, Object>> deleteRecipientBinding(@PathVariable("bindingId") String bindingId) {
        service.deleteRecipientBinding(bindingId);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @GetMapping("/registration-rules")
    public ResponseEntity<Map<String, Object>> listRegistrationRules(
        @RequestParam(value = "code", required = false) String code,
        @RequestParam(value = "eventTypeCode", required = false) List<String> eventTypeCode,
        @RequestParam(value = "matchMode", required = false) List<String> matchMode,
        @RequestParam(value = "priority", required = false) String priority,
        @RequestParam(value = "templateId", required = false) List<String> templateId,
        @RequestParam(value = "q", required = false) String q,
        @RequestParam(value = "isActive", required = false) String isActive,
        @RequestParam(value = "sort", required = false) String sort,
        @RequestParam(value = "limit", defaultValue = "50") int limit,
        @RequestParam(value = "offset", defaultValue = "0") int offset
    ) {
        return ResponseEntity.ok(
            service.listRegistrationRules(
                code, eventTypeCode, matchMode, priority, templateId, q, isActive, sort, limit, offset));
    }

    @GetMapping("/registration-rules/{id}")
    public ResponseEntity<Map<String, Object>> getRegistrationRule(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.getRegistrationRule(id));
    }

    @PostMapping("/registration-rules")
    public ResponseEntity<Map<String, Object>> createRegistrationRule(
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.createRegistrationRule(bodyOrEmpty(body)));
    }

    @PutMapping("/registration-rules/{id}")
    public ResponseEntity<Map<String, Object>> updateRegistrationRule(
        @PathVariable("id") String id,
        @RequestBody(required = false) Map<String, Object> body
    ) {
        return ResponseEntity.ok(service.updateRegistrationRule(id, bodyOrEmpty(body)));
    }

    @DeleteMapping("/registration-rules/{id}")
    public ResponseEntity<Map<String, Object>> deleteRegistrationRule(@PathVariable("id") String id) {
        service.deleteRegistrationRule(id);
        return ResponseEntity.ok(Map.of("ok", true));
    }
}
