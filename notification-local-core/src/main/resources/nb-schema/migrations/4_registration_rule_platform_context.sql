-- Ревизия 4: ограничение правила регистрации контекстом платформы (nullable = все контексты).

ALTER TABLE __NB_DATA_SCHEMA__.sp_registration_rule
    ADD COLUMN IF NOT EXISTS platform_context_code character varying(128);

COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_registration_rule.platform_context_code IS
    'Если NULL или пусто — правило для любого контекста; иначе только при совпадении с sp_incoming_event_log.platform_context_code. Код правила (code) по-прежнему глобально уникален.';

CREATE INDEX IF NOT EXISTS idx_sp_registration_rule_event_active_platform
    ON __NB_DATA_SCHEMA__.sp_registration_rule (event_type_code, is_active, platform_context_code);
