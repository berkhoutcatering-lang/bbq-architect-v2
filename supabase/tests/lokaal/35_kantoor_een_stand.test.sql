-- Tests voor migratie 20261229090000_kantoor_een_stand. Alleen op de lokale
-- test-Postgres; zie draai.sh. Alle gegevens verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.fout(q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;
CREATE OR REPLACE FUNCTION pg_temp.keten(p_soort TEXT, p_bron TEXT, p_modus TEXT) RETURNS TEXT LANGUAGE sql AS $$
    INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus)
    VALUES ('00000000-0000-0000-0000-00000000000a', p_soort, 'test', gen_random_uuid(), p_bron, 'wacht_op_jou', '{}', p_modus) RETURNING modus $$;
CREATE OR REPLACE FUNCTION pg_temp.stand(p_bron TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT modus FROM kantoor_ketens WHERE titel = p_bron $$;
CREATE OR REPLACE FUNCTION pg_temp.zet(p_soort TEXT, p_modus TEXT) RETURNS VOID LANGUAGE sql AS $$ UPDATE kantoor_kettingsoorten SET modus = p_modus WHERE soort = p_soort $$;

DO $$
DECLARE d UUID; v_op UUID; org UUID := '00000000-0000-0000-0000-00000000000a';
BEGIN
    PERFORM pg_temp.eis(pg_temp.keten('drank', 's1', 'echt') = 'schaduw', 'Stand: nieuw werk begint in schaduw als de schakelaar op schaduw staat');
    PERFORM pg_temp.eis(pg_temp.keten('nieuwesoort', 's2', 'echt') = 'schaduw', 'Stand: een onbekende soort is schaduw');
    PERFORM pg_temp.eis(pg_temp.fout($q$UPDATE kantoor_ketens SET modus = 'echt' WHERE titel = 's1'$q$) = 'WV032', 'Stand: iets op echt zetten wordt geweigerd zolang de schakelaar op schaduw staat');
    PERFORM pg_temp.zet('drank', 'echt');
    PERFORM pg_temp.eis(pg_temp.stand('s1') = 'schaduw', 'Stand: oud schaduwwerk wordt niet vanzelf echt');
    PERFORM pg_temp.eis(pg_temp.keten('drank', 's3', 'echt') = 'echt' AND pg_temp.keten('drank', 's4', 'schaduw') = 'schaduw', 'Stand: met de schakelaar op echt kan nieuw werk echt zijn');
    PERFORM pg_temp.eis(pg_temp.fout($q$UPDATE kantoor_ketens SET soort = 'twijfel' WHERE titel = 's3'$q$) = 'WV032', 'Stand: echt werk kan niet naar een soort die op schaduw staat');
    UPDATE kantoor_kettingsoorten SET notitie = 'andere tekst' WHERE soort = 'drank';
    PERFORM pg_temp.eis(pg_temp.stand('s3') = 'echt', 'Stand: een andere wijziging aan de schakelaar raakt lopend werk niet');
    PERFORM pg_temp.zet('twijfel', 'echt'); PERFORM pg_temp.keten('twijfel', 's5', 'echt');
    PERFORM pg_temp.zet('drank', 'schaduw');
    PERFORM pg_temp.eis(pg_temp.stand('s3') = 'schaduw', 'Stand: de schakelaar op schaduw zet lopend werk meteen op schaduw');
    PERFORM pg_temp.eis(pg_temp.stand('s5') = 'echt', 'Stand: alleen de eigen soort gaat mee');
    PERFORM pg_temp.eis((SELECT count(*) > 0 FROM kantoor_dossiers WHERE modus = 'echt'), 'Stand: dossiers luisteren niet naar drank');
    UPDATE kantoor_ketens SET status = 'klaar' WHERE titel = 's3';
    PERFORM pg_temp.zet('drank', 'echt');
    PERFORM pg_temp.eis(pg_temp.stand('s3') = 'schaduw', 'Stand: weer aanzetten maakt niets vanzelf echt');
    DELETE FROM kantoor_kettingsoorten WHERE soort = 'twijfel';
    PERFORM pg_temp.eis(pg_temp.stand('s5') = 'schaduw', 'Stand: een verwijderde soort is schaduw');
    PERFORM pg_temp.keten('drank', 's6', 'echt');
    UPDATE kantoor_kettingsoorten SET soort = 'drank_oud' WHERE soort = 'drank';
    PERFORM pg_temp.eis(pg_temp.stand('s6') = 'schaduw', 'Stand: een hernoemde soort laat niets op echt achter');

    PERFORM pg_temp.zet('levering', 'schaduw');
    PERFORM pg_temp.eis((SELECT count(*) = 0 FROM kantoor_dossiers WHERE modus = 'echt'), 'Stand: levering op schaduw zet alle dossiers op schaduw');
    SELECT id INTO d FROM kantoor_dossiers LIMIT 1;
    PERFORM pg_temp.eis(pg_temp.fout(format('UPDATE kantoor_dossiers SET modus = ''echt'' WHERE id = %L', d)) = 'WV032', 'Stand: een dossier kan niet op echt zolang levering op schaduw staat');
    INSERT INTO kantoor_dossiers (organization_id, modus) VALUES (org, 'echt') RETURNING id INTO d;
    PERFORM pg_temp.eis((SELECT modus = 'schaduw' FROM kantoor_dossiers WHERE id = d), 'Stand: een nieuw dossier begint in schaduw');
    INSERT INTO voorraad_invoer (organization_id, bron, status, leverancier_id, leverancier_naam, dossier_id)
    VALUES (org, 'pdf', 'concept', 901, 'Brouwerij Test', d) RETURNING id INTO v_op;
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', org, v_op)) = 'WV026', 'Stand: de boekfunctie weigert als levering op schaduw staat');
    PERFORM pg_temp.eis(NOT has_function_privilege('authenticated', 'public.kantoor_stand_volg()', 'EXECUTE')
        AND NOT has_function_privilege('anon', 'public.kantoor_stand_bewaak()', 'EXECUTE'), 'Stand: de bewaking is niet los aan te roepen');
    PERFORM pg_temp.zet('levering', 'echt');
END $$;
