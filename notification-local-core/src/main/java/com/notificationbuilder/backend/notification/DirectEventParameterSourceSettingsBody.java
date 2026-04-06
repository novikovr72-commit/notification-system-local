package com.notificationbuilder.backend.notification;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Тело PUT {@code .../direct-event-parameters/source-settings}: типизированная модель вместо
 * {@code Map<String, Object>}, чтобы Jackson не использовал десериализатор не типизированных JSON-объектов
 * (избегаем проблем совместимости classpath вроде {@code UntypedObjectDeserializerNR$Scope}).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DirectEventParameterSourceSettingsBody(
    @JsonAlias("parameter_source") String parameterSource,
    @JsonAlias("source_table_qualified") String sourceTableQualified,
    @JsonAlias("event_type_field_name") String eventTypeFieldName,
    @JsonAlias("event_types_catalog_ref") String eventTypesCatalogRef,
    @JsonAlias("use_kafka_json_paths") Boolean useKafkaJsonPaths,
    @JsonAlias("excluded_field_names") List<String> excludedFieldNames
) {
    Map<String, Object> toServiceBodyMap() {
        Map<String, Object> m = new LinkedHashMap<>();
        if (parameterSource != null) {
            m.put("parameterSource", parameterSource);
        }
        if (sourceTableQualified != null) {
            m.put("sourceTableQualified", sourceTableQualified);
        }
        if (eventTypeFieldName != null) {
            m.put("eventTypeFieldName", eventTypeFieldName);
        }
        if (eventTypesCatalogRef != null) {
            m.put("eventTypesCatalogRef", eventTypesCatalogRef);
        }
        if (useKafkaJsonPaths != null) {
            m.put("useKafkaJsonPaths", useKafkaJsonPaths);
        }
        if (excludedFieldNames != null) {
            m.put("excludedFieldNames", excludedFieldNames);
        }
        return m;
    }
}
