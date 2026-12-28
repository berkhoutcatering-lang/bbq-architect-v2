-- Terugweg van 20270106090000_toonbank_meetregels.sql.
-- Let op: hiermee verdwijnen alle meetregels en de redenen van myPOS. Zet eerst de app terug; de code
-- werkt ook zonder deze tabellen (het meeschrijven staat dan uit). Alleen draaien als het moet.
BEGIN;
DROP FUNCTION IF EXISTS public.toonbank_meetregels_opruimen(INTEGER);
DROP TABLE IF EXISTS public.toonbank_meet_tellingen;
DROP TABLE IF EXISTS public.toonbank_meetregels;
ALTER TABLE public.toonbank_pinbetalingen DROP COLUMN IF EXISTS mypos_reden;
ALTER TABLE public.winkel_instellingen DROP COLUMN IF EXISTS toonbank_meten_aan;
COMMIT;
