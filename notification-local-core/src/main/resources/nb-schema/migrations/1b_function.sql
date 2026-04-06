CREATE OR REPLACE FUNCTION __NB_DATA_SCHEMA__.sync_name_eng()
    RETURNS trigger
    LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.name_eng := NEW.name;
    RETURN NEW;
END;
$function$;
