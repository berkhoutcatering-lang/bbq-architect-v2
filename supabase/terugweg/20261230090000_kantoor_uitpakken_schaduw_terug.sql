-- Terugweg van migratie 20261230090000_kantoor_uitpakken_schaduw.
-- Let op: daarna boekt "Klaar" op het uitpakscherm weer echte voorraad, ook in
-- schaduw, tenzij de app het tegenhoudt. Alleen na akkoord van Mathijs.
BEGIN;
DROP TRIGGER IF EXISTS kantoor_uitpak_slot ON public.voorraad_invoer;
DROP FUNCTION IF EXISTS public.kantoor_uitpak_slot();
COMMIT;
