DROP TRIGGER IF EXISTS tr_sp_channel_sync_name_eng ON __NB_DATA_SCHEMA__.sp_channel;
CREATE TRIGGER tr_sp_channel_sync_name_eng
    BEFORE INSERT OR UPDATE OF name ON __NB_DATA_SCHEMA__.sp_channel
    FOR EACH ROW
    EXECUTE PROCEDURE __NB_DATA_SCHEMA__.sync_name_eng();

DROP TRIGGER IF EXISTS tr_sp_template_sync_name_eng ON __NB_DATA_SCHEMA__.sp_template;
CREATE TRIGGER tr_sp_template_sync_name_eng
    BEFORE INSERT OR UPDATE OF name ON __NB_DATA_SCHEMA__.sp_template
    FOR EACH ROW
    EXECUTE PROCEDURE __NB_DATA_SCHEMA__.sync_name_eng();

DROP TRIGGER IF EXISTS tr_sp_attribute_query_group_sync_name_eng ON __NB_DATA_SCHEMA__.sp_attribute_query_group;
CREATE TRIGGER tr_sp_attribute_query_group_sync_name_eng
    BEFORE INSERT OR UPDATE OF name ON __NB_DATA_SCHEMA__.sp_attribute_query_group
    FOR EACH ROW
    EXECUTE PROCEDURE __NB_DATA_SCHEMA__.sync_name_eng();

-- ---------------------------------------------------------------------------
-- Начальные данные: каналы
-- ---------------------------------------------------------------------------

INSERT INTO __NB_DATA_SCHEMA__.sp_channel (code, name, name_eng, sort_order)
VALUES ('EMAIL', 'E-mail', 'E-mail', 1),
       ('PUSH', 'Push', 'Push', 2)
ON CONFLICT (code) DO NOTHING;

-- notification_term (глоссарий)
CREATE SCHEMA IF NOT EXISTS __NB_DATA_SCHEMA__;

CREATE TABLE IF NOT EXISTS __NB_DATA_SCHEMA__.notification_term
(
    id          uuid NOT NULL PRIMARY KEY,
    code        text NOT NULL,
    description text NOT NULL,
    CONSTRAINT notification_term_code_unique UNIQUE (code)
);

COMMENT ON TABLE __NB_DATA_SCHEMA__.notification_term IS 'Перечень терминов: код термина и описание';
