-- Terugweg van 20270108120000_pakjes_schoon_tellen.sql.
-- Pakjes die al schoon geteld zijn, blijven afgeschreven (te vinden aan hun notitie).
BEGIN;
DROP FUNCTION IF EXISTS public.winkel_stuks_schoon_tellen(UUID, UUID[], TEXT);
DO $$
DECLARE
    v_def TEXT := pg_get_functiondef('public.winkel_stuk_afboeken(uuid,uuid,text,text)'::REGPROCEDURE);
BEGIN
    IF position($q$IF v_product.voorraad > 0 AND v_stuk.bron = 'sticker' THEN$q$ IN v_def) = 0 THEN
        RAISE EXCEPTION 'pakjes_schoon_tellen_terug: winkel_stuk_afboeken is anders dan verwacht';
    END IF;
    EXECUTE replace(v_def, $q$IF v_product.voorraad > 0 AND v_stuk.bron = 'sticker' THEN$q$, $q$IF v_product.voorraad IS NOT NULL AND v_stuk.bron = 'sticker' THEN$q$);
END $$;
COMMIT;
