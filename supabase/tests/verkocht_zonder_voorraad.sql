-- Test voor 20261201120000_voorraad_verkocht_zonder_voorraad.sql
-- Draait zichzelf terug. Na de migratie: de nieuwe soort mag in de staat, een onbekende niet.
BEGIN;
DO $$
DECLARE
    v_org UUID := (SELECT id FROM public.organizations ORDER BY created_at LIMIT 1);
BEGIN
    INSERT INTO public.voorraad_melding_staat (organization_id, bron, item_id, soort)
    VALUES (v_org, 'artikel', 'open:test-vlees', 'verkocht_zonder_voorraad');
    BEGIN
        INSERT INTO public.voorraad_melding_staat (organization_id, bron, item_id, soort)
        VALUES (v_org, 'artikel', 'open:test-kaas', 'verzonnen_soort');
        RAISE EXCEPTION 'FOUT: een onbekende soort werd geaccepteerd';
    EXCEPTION WHEN check_violation THEN
        NULL;
    END;
    RAISE NOTICE 'verkocht_zonder_voorraad: ok';
END $$;
ROLLBACK;
