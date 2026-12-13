-- Desktop-only additions: change notifications for live screens (no effect on data or rules).
CREATE OR REPLACE FUNCTION _desktop.notify_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  payload text;
BEGIN
  payload := json_build_object(
    'schema', TG_TABLE_SCHEMA, 'table', TG_TABLE_NAME, 'type', TG_OP, 'commit_timestamp', now(),
    'record', CASE WHEN TG_OP <> 'DELETE' THEN row_to_json(NEW) END,
    'old_record', CASE WHEN TG_OP <> 'INSERT' THEN row_to_json(OLD) END)::text;
  IF octet_length(payload) > 7500 THEN
    payload := json_build_object(
      'schema', TG_TABLE_SCHEMA, 'table', TG_TABLE_NAME, 'type', TG_OP, 'commit_timestamp', now(),
      'record', CASE WHEN TG_OP <> 'DELETE' THEN json_build_object('id', to_jsonb(NEW) -> 'id') END,
      'old_record', CASE WHEN TG_OP <> 'INSERT' THEN json_build_object('id', to_jsonb(OLD) -> 'id') END)::text;
  END IF;
  PERFORM pg_notify('desktop_realtime', payload);
  RETURN NULL;
END $$;
GRANT USAGE ON SCHEMA _desktop TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION _desktop.notify_change() TO anon, authenticated, service_role;

DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r' LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS zz_desktop_realtime ON public.%I', t.relname);
    EXECUTE format('CREATE TRIGGER zz_desktop_realtime AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION _desktop.notify_change()', t.relname);
  END LOOP;
END $$;
