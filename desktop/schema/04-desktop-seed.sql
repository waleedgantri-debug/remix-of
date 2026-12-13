-- First-run row the cashier needs: the invoice counter starting at 1 (the app creates its own settings row).
INSERT INTO public.invoice_number_counter (singleton, next_number) VALUES (true, 1) ON CONFLICT (singleton) DO NOTHING;
