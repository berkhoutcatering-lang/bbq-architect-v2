-- Terugweg van 20270108090000_inkoop_koppelingen.sql.
-- Let op: hiermee verdwijnt welke bonregels je koppelde of wegzette. Inkoopprijzen bij producten blijven staan.
-- De code werkt ook zonder deze tabel. Alleen draaien als het moet.
BEGIN;
DROP TABLE IF EXISTS public.winkel_inkoop_koppelingen;
COMMIT;
