-- Terugweg van 20270106100000_winkel_allergie_controles.sql.
-- Let op: hiermee verdwijnt ook wie welke allergie nakeek. Zet eerst de app terug; de code werkt
-- ook zonder deze tabel (hij vraagt het dan wel, maar bewaart het niet). Alleen draaien als het moet.
BEGIN;
DROP TABLE IF EXISTS public.winkel_allergie_controles;
COMMIT;
