-- Terugweg van 20270108100000_prijsbronnen_stoppen.sql.
-- Let op: gestopte links worden daarna weer gelezen. De gelezen prijzen blijven staan.
BEGIN;
REVOKE UPDATE (gestopt, prijs_cents) ON TABLE public.winkel_prijsbronnen FROM service_role;
ALTER TABLE public.winkel_prijsbronnen DROP COLUMN IF EXISTS gestopt;
COMMIT;
