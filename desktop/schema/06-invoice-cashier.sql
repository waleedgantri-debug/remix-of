ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS cashier_user_id uuid, ADD COLUMN IF NOT EXISTS cashier_name text;
CREATE OR REPLACE FUNCTION public.stamp_invoice_cashier() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF TG_OP='INSERT' THEN IF auth.uid() IS NOT NULL THEN NEW.cashier_user_id:=auth.uid(); SELECT full_name INTO NEW.cashier_name FROM public.profiles WHERE user_id=auth.uid(); END IF; ELSE NEW.cashier_user_id:=OLD.cashier_user_id; NEW.cashier_name:=OLD.cashier_name; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.stamp_invoice_cashier() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stamp_invoice_cashier() TO authenticated,service_role;
DROP TRIGGER IF EXISTS stamp_invoice_cashier ON public.invoices;
CREATE TRIGGER stamp_invoice_cashier BEFORE INSERT OR UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.stamp_invoice_cashier();