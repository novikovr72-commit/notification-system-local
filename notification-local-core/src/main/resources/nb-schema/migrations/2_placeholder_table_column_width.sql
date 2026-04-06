-- Ширина колонки таблицы плейсхолдеров (NB UI + рендер HTML-таблицы).
ALTER TABLE __NB_DATA_SCHEMA__.sp_template_placeholder
    ADD COLUMN IF NOT EXISTS table_column_auto_width boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS table_column_width_px integer;
