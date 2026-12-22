-- Terugweg van migratie 20261230090000_kantoor_uitpakken_schaduw.
-- Eerst deze, daarna pas de terugweg van een oudere kantoormigratie.
-- Let op: hierna houdt de database "Klaar" in schaduw niet meer tegen. De nieuwe
-- app-code boekt dan ook niets (die vindt de kolommen niet); oude app-code wel.
-- Alleen na akkoord van Mathijs.
BEGIN;
DROP TRIGGER IF EXISTS kantoor_uitpak_slot ON public.voorraad_invoer;
DROP TRIGGER IF EXISTS kantoor_soort_sinds ON public.kantoor_kettingsoorten;
DROP FUNCTION IF EXISTS public.kantoor_uitpak_slot();
DROP FUNCTION IF EXISTS public.kantoor_soort_sinds();
ALTER TABLE public.voorraad_invoer DROP COLUMN IF EXISTS kantoor_echt_periode;
ALTER TABLE public.kantoor_kettingsoorten DROP COLUMN IF EXISTS echt_periode;
COMMIT;
