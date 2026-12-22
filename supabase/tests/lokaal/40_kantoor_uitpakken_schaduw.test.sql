-- Tests voor migratie 20261230090000_kantoor_uitpakken_schaduw. Alleen op de
-- lokale test-Postgres; zie draai.sh. Alle gegevens verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.fout(q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE OR REPLACE FUNCTION pg_temp.zet(p_soort TEXT, p_modus TEXT) RETURNS VOID LANGUAGE sql AS $$
    INSERT INTO kantoor_kettingsoorten (soort, modus) VALUES (p_soort, p_modus) ON CONFLICT (soort) DO UPDATE SET modus = p_modus $$;
-- Een levering met één getelde regel van 12, met of zonder ketting.
CREATE OR REPLACE FUNCTION pg_temp.levering(p_prod UUID, p_ketting BOOLEAN) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE k UUID; i UUID; org UUID := '00000000-0000-0000-0000-00000000000a';
BEGIN
    IF p_ketting THEN
        INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus)
        VALUES (org, 'uitpak', 'test', gen_random_uuid(), 'uitpak', 'wacht_op_jou', '{}', 'echt') RETURNING id INTO k;
    END IF;
    INSERT INTO voorraad_invoer (organization_id, bron, status, leverancier_id, leverancier_naam, ketting_id)
    VALUES (org, 'pdf', 'concept', 901, 'Brouwerij Test', k) RETURNING id INTO i;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, winkel_product_id, plek, aantal, omrekening, ontvangen_aantal, gefactureerd_aantal, afgetikt_at)
    VALUES (org, i, 1, 'Schaduwbier', p_prod, 'winkel', 12, 1, 12, 12, now());
    RETURN i;
END $$;

DO $$
DECLARE
    org UUID := '00000000-0000-0000-0000-00000000000a'; p UUID; a UUID; b UUID; v NUMERIC; n BIGINT;
BEGIN
    INSERT INTO winkel_producten (organization_id, naam) VALUES (org, 'Schaduwbier') RETURNING id INTO p;
    SELECT count(*) INTO n FROM winkel_voorraad_mutaties;
    PERFORM pg_temp.zet('uitpak', 'echt'); PERFORM pg_temp.zet('levering', 'schaduw');
    a := pg_temp.levering(p, true);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_klaar(%L, %L)', org, a)) = 'WV033', 'Uitpakken: "Klaar" boekt niet zolang levering op schaduw staat');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT voorraad_invoer_boeken(%L, %L)', org, a)) = 'WV033', 'Uitpakken: ook niet om het uitpakscherm heen');
    PERFORM pg_temp.eis(pg_temp.fout(format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', a)) = 'WV033', 'Uitpakken: ook niet met de hand op geboekt');
    PERFORM pg_temp.eis(pg_temp.fout(format('UPDATE voorraad_invoer SET status = ''geboekt'', ketting_id = NULL WHERE id = %L', a)) IN ('WV031', 'WV033'), 'Uitpakken: ook niet door de ketting er in dezelfde stap af te halen');
    PERFORM pg_temp.eis((SELECT voorraad IS NULL FROM winkel_producten WHERE id = p) AND (SELECT count(*) = n FROM winkel_voorraad_mutaties)
        AND (SELECT status = 'concept' FROM voorraad_invoer WHERE id = a), 'Uitpakken: na al die pogingen is er niets veranderd');
    PERFORM pg_temp.eis((SELECT ontvangen_aantal = 12 AND afgetikt_at IS NOT NULL FROM voorraad_invoer_regels WHERE invoer_id = a), 'Uitpakken: de telling blijft bewaard');
    PERFORM set_config('request.jwt.claim.sub', (SELECT user_id::TEXT FROM organization_members WHERE organization_id = org LIMIT 1), true);
    PERFORM pg_temp.eis(auth.uid() IS NOT NULL AND pg_temp.fout(format('UPDATE voorraad_invoer SET ketting_id = NULL WHERE id = %L', a)) = 'WV031', 'Uitpakken: een medewerker haalt de ketting er niet af');
    PERFORM set_config('request.jwt.claim.sub', '', true);

    -- Handmatige ontvangst zonder kantoor: blijft werken, ook in schaduw.
    b := pg_temp.levering(p, false);
    PERFORM voorraad_invoer_boeken(org, b);
    SELECT voorraad INTO v FROM winkel_producten WHERE id = p;
    PERFORM pg_temp.eis(v = 12, 'Uitpakken: een gewone ontvangst zonder kantoor boekt zoals altijd');

    PERFORM pg_temp.zet('levering', 'echt'); PERFORM pg_temp.zet('uitpak', 'schaduw');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_klaar(%L, %L)', org, a)) = 'WV033', 'Uitpakken: een ketting op schaduw boekt niet, ook als levering op echt staat');
    PERFORM pg_temp.zet('uitpak', 'echt');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_klaar(%L, %L)', org, a)) = 'WV033', 'Uitpakken: oud schaduwwerk wordt niet alsnog geboekt');
    -- Keuring 1e, bevinding A: ketting echt, maar de levering kwam binnen toen levering op schaduw stond.
    PERFORM pg_temp.zet('levering', 'schaduw');
    a := pg_temp.levering(p, true);
    PERFORM pg_temp.zet('levering', 'echt');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_klaar(%L, %L)', org, a)) = 'WV033', 'Uitpakken: binnen in schaduw blijft schaduw, ook als levering daarna op echt gaat');
    UPDATE voorraad_invoer SET kantoor_echt_periode = (SELECT echt_periode FROM kantoor_kettingsoorten WHERE soort = 'levering') WHERE id = a;
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_klaar(%L, %L)', org, a)) = 'WV033', 'Uitpakken: het tijdstip is niet met de hand te zetten');
    a := pg_temp.levering(p, true);
    PERFORM pg_temp.zet('levering', 'schaduw'); PERFORM pg_temp.zet('levering', 'echt');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_klaar(%L, %L)', org, a)) = 'WV033', 'Uitpakken: uit en weer aan maakt een open levering niet boekbaar');
    a := pg_temp.levering(p, true);
    UPDATE kantoor_kettingsoorten SET notitie = 'andere tekst' WHERE soort = 'levering';
    PERFORM kantoor_ontvangst_klaar(org, a);
    PERFORM pg_temp.eis((SELECT voorraad = 24 FROM winkel_producten WHERE id = p) AND (SELECT status = 'geboekt' FROM voorraad_invoer WHERE id = a), 'Uitpakken: alles op echt boekt gewoon');
    PERFORM pg_temp.zet('levering', 'schaduw');
    PERFORM pg_temp.eis((SELECT status = 'geboekt' FROM voorraad_invoer WHERE id = a), 'Uitpakken: wat al geboekt is blijft geboekt');
    -- Bevinding B: een dossier geeft geen vrije doorgang als de ketting op schaduw staat.
    PERFORM pg_temp.zet('levering', 'echt'); b := pg_temp.levering(p, true);
    INSERT INTO kantoor_dossiers (organization_id, modus) VALUES (org, 'echt') RETURNING id INTO a;
    UPDATE voorraad_invoer SET dossier_id = a WHERE id = b;
    PERFORM pg_temp.zet('uitpak', 'schaduw'); PERFORM set_config('app.kantoor_boekt', b::TEXT, true);
    PERFORM pg_temp.eis(pg_temp.fout(format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', b)) = 'WV033', 'Uitpakken: ook met een dossier telt de stand van de ketting');
    PERFORM set_config('app.kantoor_boekt', '', true); PERFORM pg_temp.zet('uitpak', 'echt');
    b := pg_temp.levering(p, true);
    PERFORM set_config('request.jwt.claim.sub', (SELECT user_id::TEXT FROM organization_members WHERE organization_id = org LIMIT 1), true);
    DELETE FROM kantoor_ketens WHERE id = (SELECT ketting_id FROM voorraad_invoer WHERE id = b);
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM pg_temp.eis((SELECT ketting_id IS NULL FROM voorraad_invoer WHERE id = b), 'Uitpakken: een ketting opruimen kan nog');
    PERFORM pg_temp.eis(NOT has_function_privilege('authenticated', 'public.kantoor_uitpak_slot()', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.kantoor_uitpak_slot()', 'EXECUTE'), 'Uitpakken: het slot is niet los aan te roepen');
    PERFORM pg_temp.zet('levering', 'echt');
END $$;
