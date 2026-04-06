-- Схема __NB_DATA_SCHEMA__: конструктор уведомлений для приложения NotificationBuilder (отдельный артефакт).
-- На стороне заказчика: выполнить на целевой PostgreSQL при внедрении интеграции.
-- Таблицы с префиксом sp_; внешний справочник — public.event_types; встроенный (INTERNAL_EVENT_TYPES) — sp_event_types.

CREATE SCHEMA IF NOT EXISTS __NB_DATA_SCHEMA__;

-- ---------------------------------------------------------------------------
-- Справочники
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_channel
(
    code        character varying(32)  NOT NULL,
    name        character varying(256) NOT NULL,
    name_eng    character varying(256) NOT NULL,
    sort_order  integer                NOT NULL DEFAULT 0,
    CONSTRAINT sp_channel_pkey PRIMARY KEY (code)
);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_channel IS 'Каналы доставки (EMAIL, PUSH, …)';

-- ---------------------------------------------------------------------------
-- Шаблоны и каналы шаблона
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_template
(
    id               uuid                     NOT NULL DEFAULT gen_random_uuid(),
    code             character varying(128)   NOT NULL,
    name             character varying(500)   NOT NULL,
    name_eng         character varying(500)   NOT NULL,
    event_type_code  character varying(128),
    version          integer                  NOT NULL DEFAULT 1,
    is_active        boolean                  NOT NULL DEFAULT true,
    valid_from       timestamp with time zone,
    valid_to         timestamp with time zone,
    created_at       timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_template_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_template_code
    ON __NB_DATA_SCHEMA__.sp_template (code COLLATE "C");

CREATE INDEX IF NOT EXISTS idx_sp_template_event_type
    ON __NB_DATA_SCHEMA__.sp_template (event_type_code, is_active);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_template IS 'Логический шаблон уведомления — тело по каналам — sp_template_channel';
COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_template.event_type_code IS 'Не используется в API: тип события задаётся в sp_registration_rule';

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_template_channel
(
    id               uuid                     NOT NULL DEFAULT gen_random_uuid(),
    template_id      uuid                     NOT NULL,
    channel_name     character varying(500)   NOT NULL DEFAULT '',
    channel_code     character varying(32)    NOT NULL,
    subject_template text,
    body_html        text,
    locale           character varying(16),
    is_active        boolean                  NOT NULL DEFAULT true,
    created_at       timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_template_channel_pkey PRIMARY KEY (id),
    CONSTRAINT sp_template_channel_template_fk
        FOREIGN KEY (template_id) REFERENCES __NB_DATA_SCHEMA__.sp_template (id) ON DELETE CASCADE,
    CONSTRAINT sp_template_channel_channel_fk
        FOREIGN KEY (channel_code) REFERENCES __NB_DATA_SCHEMA__.sp_channel (code) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sp_template_channel_template
    ON __NB_DATA_SCHEMA__.sp_template_channel (template_id);

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_template_placeholder
(
    id                  uuid                     NOT NULL DEFAULT gen_random_uuid(),
    template_channel_id uuid                     NOT NULL,
    placeholder_name    character varying(256)   NOT NULL,
    attribute_code      character varying(256)   NOT NULL,
    is_table            boolean                  NOT NULL DEFAULT false,
    display_order       integer                  NOT NULL DEFAULT 0,
    line_wrap           boolean                  NOT NULL DEFAULT true,
    value_type          character varying(32)    NOT NULL DEFAULT 'text',
    display_format           character varying(128)   NOT NULL DEFAULT '',
    horiz_align              character varying(32)    NOT NULL DEFAULT 'СЛЕВА',
    vert_align               character varying(32)    NOT NULL DEFAULT 'ВЕРХ',
    table_column_auto_width  boolean                  NOT NULL DEFAULT true,
    table_column_width_px    integer,
    CONSTRAINT sp_template_placeholder_pkey PRIMARY KEY (id),
    CONSTRAINT sp_template_placeholder_channel_fk
        FOREIGN KEY (template_channel_id) REFERENCES __NB_DATA_SCHEMA__.sp_template_channel (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sp_template_placeholder_channel
    ON __NB_DATA_SCHEMA__.sp_template_placeholder (template_channel_id);

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_template_channel_recipient_binding
(
    id                    uuid                     NOT NULL DEFAULT gen_random_uuid(),
    template_channel_id   uuid                     NOT NULL,
    channel_code          character varying(32)    NOT NULL,
    recipient_role        character varying(16)    NOT NULL DEFAULT 'TO',
    source_attribute_code character varying(256)   NOT NULL,
    is_required           boolean                  NOT NULL DEFAULT false,
    multiplicity          character varying(16)    NOT NULL DEFAULT 'SINGLE',
    CONSTRAINT sp_template_channel_recipient_binding_pkey PRIMARY KEY (id),
    CONSTRAINT sp_tcrb_template_channel_fk
        FOREIGN KEY (template_channel_id) REFERENCES __NB_DATA_SCHEMA__.sp_template_channel (id) ON DELETE CASCADE,
    CONSTRAINT sp_tcrb_channel_fk
        FOREIGN KEY (channel_code) REFERENCES __NB_DATA_SCHEMA__.sp_channel (code) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sp_tcrb_template_channel
    ON __NB_DATA_SCHEMA__.sp_template_channel_recipient_binding (template_channel_id);

-- ---------------------------------------------------------------------------
-- SQL-группы и косвенные атрибуты
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_attribute_query_group
(
    id               uuid                     NOT NULL DEFAULT gen_random_uuid(),
    code             character varying(128)   NOT NULL,
    name             character varying(500)   NOT NULL,
    name_eng         character varying(500)   NOT NULL,
    sql_text         text                     NOT NULL,
    parameters_json  jsonb                    NOT NULL DEFAULT '[]'::jsonb,
    row_mode         character varying(32)    NOT NULL DEFAULT 'SINGLE_ROW',
    data_source_hint character varying(128),
    is_active        boolean                  NOT NULL DEFAULT true,
    nonactive_reason text,
    created_at       timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_attribute_query_group_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_attribute_query_group_code
    ON __NB_DATA_SCHEMA__.sp_attribute_query_group (code COLLATE "C");

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_resolved_attribute_definition
(
    id                   uuid                     NOT NULL DEFAULT gen_random_uuid(),
    attribute_code       character varying(256)   NOT NULL,
    description          text,
    value_kind           character varying(32)    NOT NULL DEFAULT 'SCALAR',
    result_type          character varying(32)    NOT NULL DEFAULT 'STRING',
    depends_on_codes     jsonb                    NOT NULL DEFAULT '[]'::jsonb,
    query_group_id       uuid,
    result_column_alias  character varying(256),
    is_active            boolean                  NOT NULL DEFAULT true,
    created_at           timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_resolved_attribute_definition_pkey PRIMARY KEY (id),
    CONSTRAINT sp_resolved_attr_query_group_fk
        FOREIGN KEY (query_group_id) REFERENCES __NB_DATA_SCHEMA__.sp_attribute_query_group (id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_resolved_attribute_code
    ON __NB_DATA_SCHEMA__.sp_resolved_attribute_definition (attribute_code COLLATE "C");

CREATE INDEX IF NOT EXISTS idx_sp_resolved_attribute_query_group
    ON __NB_DATA_SCHEMA__.sp_resolved_attribute_definition (query_group_id)
    WHERE query_group_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_direct_event_parameter
(
    id              uuid                     NOT NULL DEFAULT gen_random_uuid(),
    attribute_code  character varying(256)   NOT NULL,
    description     text,
    json_path       text                     NOT NULL DEFAULT '',
    value_kind      character varying(32)    NOT NULL DEFAULT 'SCALAR',
    result_type     character varying(32)    NOT NULL DEFAULT 'STRING',
    is_active       boolean                  NOT NULL DEFAULT true,
    is_universal    boolean                  NOT NULL DEFAULT false,
    record_source   character varying(32)    NOT NULL DEFAULT 'MANUAL',
    created_at      timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_direct_event_parameter_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_direct_event_parameter_code
    ON __NB_DATA_SCHEMA__.sp_direct_event_parameter (attribute_code COLLATE "C");

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_direct_event_parameter IS
    'Прямые параметры события: код для маркеров {{код}} в шаблонах и путь к значению в JSON payload';

COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_direct_event_parameter.json_path IS
    'Путь к полю во входящем JSON (например $.field или payload.userId — по соглашению интеграции)';

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_direct_event_parameter_source
(
    id                       uuid                     NOT NULL DEFAULT gen_random_uuid(),
    parameter_source         character varying(32)    NOT NULL DEFAULT 'MANUAL',
    source_table_qualified   text                     NOT NULL DEFAULT '',
    event_type_field_name    text                     NOT NULL DEFAULT '',
    event_types_catalog_ref  text                     NOT NULL DEFAULT 'INTERNAL_EVENT_TYPES',
    created_at               timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_direct_event_parameter_source_pkey PRIMARY KEY (id),
    CONSTRAINT ck_sp_direct_event_parameter_source CHECK (
        parameter_source IN ('MANUAL', 'DB_TABLE', 'KAFKA_TOPIC')
        )
);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_direct_event_parameter_source IS
    'Единая строка настроек источника прямых параметров события (режим, таблица, поле типа события, справочник типов)';

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_direct_event_parameter_field_exclusion
(
    id         uuid                     NOT NULL DEFAULT gen_random_uuid(),
    source_id  uuid                     NOT NULL,
    field_name character varying(512)    NOT NULL,
    created_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_direct_event_parameter_field_exclusion_pkey PRIMARY KEY (id),
    CONSTRAINT sp_direct_event_parameter_field_exclusion_source_fk
        FOREIGN KEY (source_id) REFERENCES __NB_DATA_SCHEMA__.sp_direct_event_parameter_source (id) ON DELETE CASCADE,
    CONSTRAINT uq_sp_direct_event_parameter_field_exclusion UNIQUE (source_id, field_name)
);

CREATE INDEX IF NOT EXISTS idx_sp_dep_field_excl_source
    ON __NB_DATA_SCHEMA__.sp_direct_event_parameter_field_exclusion (source_id);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_direct_event_parameter_field_exclusion IS
    'Поля источника (колонка БД / ключ JSON), которые нельзя использовать как прямые параметры {{код}} в шаблонах';
COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_direct_event_parameter_field_exclusion.field_name IS
    'Имя поля — не подставляется в каналы как прямой параметр события';

-- ---------------------------------------------------------------------------
-- Дополнительные настройки приложения (NotificationBuilder)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_settings
(
    id                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
    user_audit_enabled boolean                  NOT NULL DEFAULT false,
    updated_at         timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_settings_pkey PRIMARY KEY (id)
);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_settings IS
                  'Глобальные флаги standalone Notification Builder (одна строка — аудит действий пользователя и др.)';
COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_settings.user_audit_enabled IS
    'При true действия пользователя в UI пишутся в дневные log-файлы на сервере';

INSERT INTO __NB_DATA_SCHEMA__.sp_settings (id, user_audit_enabled, updated_at)
SELECT gen_random_uuid(), false, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM __NB_DATA_SCHEMA__.sp_settings LIMIT 1);

-- Структура как у public.event_types (id, code, name).
CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_event_types
(
    id   uuid NOT NULL,
    code text,
    name text NOT NULL,
    CONSTRAINT sp_event_types_pkey PRIMARY KEY (id),
    CONSTRAINT sp_event_types_code_key UNIQUE (code)
);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_event_types IS
    'Внутренний справочник типов событий (INTERNAL_EVENT_TYPES в sp_direct_event_parameter_source). Структура как у public.event_types';

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_direct_event_parameter_event_type
(
    id                        uuid                     NOT NULL DEFAULT gen_random_uuid(),
    direct_event_parameter_id uuid                     NOT NULL,
    event_type_id             uuid                     NOT NULL,
    is_active                 boolean                  NOT NULL DEFAULT true,
    created_at                timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_direct_event_parameter_event_type_pkey PRIMARY KEY (id),
    CONSTRAINT sp_dep_ev_type_dep_fk
        FOREIGN KEY (direct_event_parameter_id)
            REFERENCES __NB_DATA_SCHEMA__.sp_direct_event_parameter (id) ON DELETE CASCADE,
    CONSTRAINT sp_dep_ev_type_ev_fk
        FOREIGN KEY (event_type_id)
            REFERENCES __NB_DATA_SCHEMA__.sp_event_types (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sp_dep_ev_type
    ON __NB_DATA_SCHEMA__.sp_direct_event_parameter_event_type (direct_event_parameter_id, event_type_id);

CREATE INDEX IF NOT EXISTS idx_sp_dep_ev_type_dep
    ON __NB_DATA_SCHEMA__.sp_direct_event_parameter_event_type (direct_event_parameter_id);

COMMENT ON TABLE __NB_DATA_SCHEMA__.sp_direct_event_parameter_event_type IS
    'Типы событий, для которых актуален прямой параметр. Если связей нет — параметр для всех типов';
COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_direct_event_parameter_event_type.event_type_id IS
    'Ссылка на sp_event_types.id';
COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_direct_event_parameter_event_type.is_active IS
    'Связь параметра с типом события активна (false — связь сохранена, но не используется)';

-- ---------------------------------------------------------------------------
-- Правила регистрации
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_registration_rule
(
    id                uuid                     NOT NULL DEFAULT gen_random_uuid(),
    code              character varying(128)   NOT NULL,
    event_type_code   character varying(128)   NOT NULL,
    priority          integer                  NOT NULL DEFAULT 0,
    is_active         boolean                  NOT NULL DEFAULT true,
    match_mode        character varying(32)    NOT NULL DEFAULT 'ALWAYS',
    conditions_json   jsonb                    NOT NULL DEFAULT '[]'::jsonb,
    template_id       uuid                     NOT NULL,
    valid_from        timestamp with time zone,
    valid_to          timestamp with time zone,
    platform_context_code character varying(128),
    created_at        timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_registration_rule_pkey PRIMARY KEY (id),
    CONSTRAINT sp_registration_rule_template_fk
        FOREIGN KEY (template_id) REFERENCES __NB_DATA_SCHEMA__.sp_template (id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_registration_rule_code
    ON __NB_DATA_SCHEMA__.sp_registration_rule (code COLLATE "C");

CREATE INDEX IF NOT EXISTS idx_sp_registration_rule_event_active
    ON __NB_DATA_SCHEMA__.sp_registration_rule (event_type_code, is_active);

COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_registration_rule.event_type_code IS
    'Код типа: public.event_types при внешнем справочнике или sp_event_types при INTERNAL_EVENT_TYPES';

-- ---------------------------------------------------------------------------
-- Журнал событий и подготовленные уведомления
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_incoming_event_log
(
    id                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
    kafka_topic        character varying(256)   NOT NULL,
    kafka_partition    integer                  NOT NULL,
    kafka_offset       bigint                   NOT NULL,
    event_id           character varying(256),
    message_key        character varying(512),
    event_type_code    character varying(128)   NOT NULL,
    payload_json       jsonb                    NOT NULL DEFAULT '{}'::jsonb,
    processing_status  character varying(64)    NOT NULL DEFAULT 'RECEIVED',
    error_text         text,
    comment_text       text,
    record_url         text,
    platform_context_code character varying(128),
    created_at         timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at         timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_incoming_event_log_pkey PRIMARY KEY (id)
);

ALTER TABLE __NB_DATA_SCHEMA__.sp_incoming_event_log
    ADD COLUMN IF NOT EXISTS record_url text;

COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_incoming_event_log.record_url IS 'Публичная ссылка на запись (UI/REST). Может задаваться приложением по шаблону app.notification.incoming-event-log.viewer-url-template';

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_incoming_event_log_kafka_pos
    ON __NB_DATA_SCHEMA__.sp_incoming_event_log (kafka_topic, kafka_partition, kafka_offset);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sp_incoming_event_log_event_id
    ON __NB_DATA_SCHEMA__.sp_incoming_event_log (event_id)
    WHERE event_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_prepared_notification
(
    id                       uuid                     NOT NULL DEFAULT gen_random_uuid(),
    incoming_event_log_id    uuid                     NOT NULL,
    registration_rule_id     uuid                     NOT NULL,
    template_id              uuid                     NOT NULL,
    template_channel_id      uuid                     NOT NULL,
    channel_code             character varying(32)    NOT NULL,
    subject_rendered         text,
    body_rendered            text,
    attributes_snapshot_json jsonb                    NOT NULL DEFAULT '{}'::jsonb,
    status                   character varying(32)    NOT NULL DEFAULT 'PREPARED',
    record_url               text,
    created_at               timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at               timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT sp_prepared_notification_pkey PRIMARY KEY (id),
    CONSTRAINT sp_prepared_notification_log_fk
        FOREIGN KEY (incoming_event_log_id) REFERENCES __NB_DATA_SCHEMA__.sp_incoming_event_log (id) ON DELETE CASCADE,
    CONSTRAINT sp_prepared_notification_rule_fk
        FOREIGN KEY (registration_rule_id) REFERENCES __NB_DATA_SCHEMA__.sp_registration_rule (id) ON DELETE RESTRICT,
    CONSTRAINT sp_prepared_notification_template_fk
        FOREIGN KEY (template_id) REFERENCES __NB_DATA_SCHEMA__.sp_template (id) ON DELETE RESTRICT,
    CONSTRAINT sp_prepared_notification_template_channel_fk
        FOREIGN KEY (template_channel_id) REFERENCES __NB_DATA_SCHEMA__.sp_template_channel (id) ON DELETE RESTRICT,
    CONSTRAINT sp_prepared_notification_channel_fk
        FOREIGN KEY (channel_code) REFERENCES __NB_DATA_SCHEMA__.sp_channel (code) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sp_prepared_notification_status_created
    ON __NB_DATA_SCHEMA__.sp_prepared_notification (status, created_at);

ALTER TABLE __NB_DATA_SCHEMA__.sp_prepared_notification
    ADD COLUMN IF NOT EXISTS record_url text;

COMMENT ON COLUMN __NB_DATA_SCHEMA__.sp_prepared_notification.record_url IS 'Публичная ссылка на карточку (UI/REST). Может задаваться приложением по шаблону app.notification.prepared-notification.viewer-url-template';

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.sp_prepared_notification_recipient
(
    id                       uuid                     NOT NULL DEFAULT gen_random_uuid(),
    prepared_notification_id uuid                     NOT NULL,
    channel_code             character varying(32)    NOT NULL,
    address                  text                     NOT NULL,
    sort_order               integer                  NOT NULL DEFAULT 0,
    status                   character varying(32)    NOT NULL DEFAULT 'PENDING',
    CONSTRAINT sp_prepared_notification_recipient_pkey PRIMARY KEY (id),
    CONSTRAINT sp_prepared_recipient_notification_fk
        FOREIGN KEY (prepared_notification_id) REFERENCES __NB_DATA_SCHEMA__.sp_prepared_notification (id) ON DELETE CASCADE,
    CONSTRAINT sp_prepared_recipient_channel_fk
        FOREIGN KEY (channel_code) REFERENCES __NB_DATA_SCHEMA__.sp_channel (code) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sp_prepared_recipient_notification
    ON __NB_DATA_SCHEMA__.sp_prepared_notification_recipient (prepared_notification_id);

-- ---------------------------------------------------------------------------
-- Дублирование JSON профилей подключения к СУБД (экран «Настройка сервиса»)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.adminka_database_profiles_store
(
    id             smallint                NOT NULL PRIMARY KEY DEFAULT 1,
    profiles_json  text                    NOT NULL,
    updated_at     timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT adminka_database_profiles_store_singleton CHECK (id = 1)
);

COMMENT ON TABLE __NB_DATA_SCHEMA__.adminka_database_profiles_store IS
    'Один ряд JSON-профилей БД (id=1). Дублирует config/adminka-database-profiles.json. Ранее — public.adminka_database_profiles_store';

-- ---------------------------------------------------------------------------
-- name_eng = name
-- ---------------------------------------------------------------------------

