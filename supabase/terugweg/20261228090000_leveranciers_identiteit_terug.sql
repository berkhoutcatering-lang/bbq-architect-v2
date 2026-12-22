-- Terugweg van 20261228090000_leveranciers_identiteit. Alleen na akkoord van Mathijs.
-- Let op: verwijdert ook de nummers die Mathijs intussen heeft ingevoerd.
BEGIN;
DROP TRIGGER IF EXISTS leveranciers_nummers_slot ON public.leveranciers;
DROP FUNCTION IF EXISTS public.leveranciers_nummers_slot();
DROP INDEX IF EXISTS public.leveranciers_kvk_norm_idx;
DROP INDEX IF EXISTS public.leveranciers_btw_nummer_norm_idx;
DROP INDEX IF EXISTS public.leveranciers_iban_norm_idx;
ALTER TABLE public.leveranciers DROP COLUMN IF EXISTS kvk_norm, DROP COLUMN IF EXISTS btw_nummer_norm, DROP COLUMN IF EXISTS iban_norm;
ALTER TABLE public.leveranciers DROP COLUMN IF EXISTS kvk, DROP COLUMN IF EXISTS btw_nummer, DROP COLUMN IF EXISTS iban;
COMMIT;
