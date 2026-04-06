-- Ревизия 3: контекст платформы в журнале приёма (единый NB для нескольких продуктов).

ALTER TABLE __NB_DATA_SCHEMA__.sp_incoming_event_log
    ADD COLUMN IF NOT EXISTS platform_context_code character varying(128);

COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_incoming_event_log.platform_context_code IS
    'Код контекста платформы (продукт/контур). Заполняется из Kafka header (см. app.notification.worker.platform-context-kafka-header) или позже из API.';

CREATE INDEX IF NOT EXISTS idx_sp_incoming_event_log_platform_context
    ON __NB_DATA_SCHEMA__.sp_incoming_event_log (platform_context_code)
    WHERE platform_context_code IS NOT NULL;
