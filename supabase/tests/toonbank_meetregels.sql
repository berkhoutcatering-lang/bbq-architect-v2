-- Stap K1: toonbank_meetregels, opruimen en rechten (migratie 20270106090000).
-- Draait in een transactie die terugdraait; alleen op een proefdatabase, nooit op live.
BEGIN;
DO $$
DECLARE
    v_org UUID := gen_random_uuid(); v_app UUID := gen_random_uuid(); v_n INTEGER; v_fout BOOLEAN;
BEGIN
    INSERT INTO public.organizations (id, name) VALUES (v_org, 'Proef K1');
    INSERT INTO public.toonbank_apparaten (id, organization_id, naam, code) VALUES (v_app, v_org, 'Proef', 'T99');
    INSERT INTO public.toonbank_meetregels (organization_id, meet_id, apparaat_id, soort, moment, app_versie, online, gegevens, ontvangen_at)
    SELECT v_org, gen_random_uuid(), v_app, 'scan', now() - d * interval '1 day', 'proef', true, jsonb_build_object('uitslag', u), now() - d * interval '1 day'
      FROM (VALUES (100, 'onbekend'), (100, 'onbekend'), (100, 'op_bon'), (5, 'onbekend')) AS x(d, u);

    PERFORM public.toonbank_meetregels_opruimen(90);
    SELECT count(*) INTO v_n FROM public.toonbank_meetregels WHERE organization_id = v_org;
    ASSERT v_n = 1, 'alleen de verse regel blijft staan';
    SELECT aantal INTO v_n FROM public.toonbank_meet_tellingen WHERE organization_id = v_org AND soort = 'scan' AND uitslag = 'onbekend';
    ASSERT v_n = 2, 'de telling houdt het aantal';

    v_fout := false;
    BEGIN PERFORM public.toonbank_meetregels_opruimen(1); EXCEPTION WHEN invalid_parameter_value THEN v_fout := true; END;
    ASSERT v_fout, 'nooit sneller dan 30 dagen opruimen';
    ASSERT NOT has_table_privilege('authenticated', 'public.toonbank_meetregels', 'INSERT, UPDATE, DELETE'), 'ingelogd leest alleen';
    ASSERT NOT has_table_privilege('anon', 'public.toonbank_meetregels', 'SELECT'), 'anon ziet niets';
    ASSERT NOT has_function_privilege('authenticated', 'public.toonbank_meetregels_opruimen(integer)', 'EXECUTE'), 'opruimen alleen door de server';
END $$;
ROLLBACK;
