-- Tests voor migratie 20270103100000_kantoor_terugdraaien. Alleen op de lokale
-- test-Postgres; zie draai.sh. Alle gegevens verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.als(wie TEXT, q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT; n BIGINT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', CASE wie WHEN 'baas' THEN '00000000-0000-0000-0000-0000000006f1' WHEN 'mede' THEN '00000000-0000-0000-0000-0000000006f2'
        WHEN 'vreemd' THEN '00000000-0000-0000-0000-0000000006f3' ELSE '' END, true);
    PERFORM set_config('role', CASE wie WHEN 'server' THEN 'service_role' ELSE 'authenticated' END, true);
    BEGIN
        IF q ILIKE 'select%' THEN EXECUTE q INTO v; ELSE EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; v := 'rijen:' || n; END IF;
    EXCEPTION WHEN OTHERS THEN v := 'fout:' || SQLSTATE; END;
    PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.o() RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT '00000000-0000-0000-0000-0000000006a0'::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.p(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000006c' || n)::uuid $$;
-- Zoals live: een ingelogde gebruiker mag weten wie hij is, en RLS regelt de rest.
GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON voorraad_invoer, voorraad_invoer_regels TO authenticated, service_role;
INSERT INTO organizations (id, name) VALUES (pg_temp.o(), 'Terug'), ('00000000-0000-0000-0000-0000000006b0', 'Ander');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    (pg_temp.o(), '00000000-0000-0000-0000-0000000006f1', 'Admin', 'active'), (pg_temp.o(), '00000000-0000-0000-0000-0000000006f2', 'Medewerker', 'active'),
    ('00000000-0000-0000-0000-0000000006b0', '00000000-0000-0000-0000-0000000006f3', 'Admin', 'active');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (1601, pg_temp.o(), 'Verkeerde Brouwerij'), (1602, pg_temp.o(), 'Goede Brouwerij'), (1603, pg_temp.o(), 'Jaar Brouwerij'), (1604, pg_temp.o(), 'Dubbel Brouwerij');
INSERT INTO winkel_producten (id, organization_id, naam) VALUES (pg_temp.p(1), pg_temp.o(), 'Terug Blond'), (pg_temp.p(2), pg_temp.o(), 'Terug Tripel');

-- Een stuk post in zijn dossier, zoals de leesronde het doet. Geeft de uitkomst.
CREATE OR REPLACE FUNCTION pg_temp.post(n TEXT, lev INT, nr TEXT, datum DATE, binnen DATE DEFAULT '2027-01-10') RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE v JSONB; p UUID;
BEGIN
    p := (kantoor_post_ontvang(pg_temp.o(), 'gmail:' || n, 'mail', 'test@voorbeeld.nl', binnen, n || '.pdf', 'pdf', md5(n) || md5(n), true, 'gmail:' || n) ->> 'id')::uuid;
    v := kantoor_post_plaats_op(pg_temp.o(), p, lev, nr, 'test', 'inkoopfactuur', '[]', datum);
    INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus) VALUES (pg_temp.o(), 'levering', 'kantoor_post', p, n, 'schaduw', jsonb_build_object('dossier_id', v ->> 'dossier_id'), 'echt');
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.klaar(d UUID, regels TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format('SELECT kantoor_telling_klaarzetten(%L, %L, %L, ''Brouwerij'', ''2027-01-05'', 12100, %L)', pg_temp.o(), d, (SELECT id FROM kantoor_ketens WHERE plan ->> 'dossier_id' = d::text LIMIT 1), regels)) $$;
CREATE OR REPLACE FUNCTION pg_temp.regel(d UUID, n INT) RETURNS voorraad_invoer_regels LANGUAGE sql AS $$
    SELECT x FROM voorraad_invoer_regels x JOIN voorraad_invoer i ON i.id = x.invoer_id WHERE i.dossier_id = d AND i.status <> 'verworpen' AND x.volgorde = n $$;
CREATE OR REPLACE FUNCTION pg_temp.tel(d UUID, n INT, stuks INT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 0, geteld_los = %s, geteld_kapot = 0, ontvangen_aantal = %s, afgetikt_at = now() WHERE id = %L', stuks, stuks, (pg_temp.regel(d, n)).id)) $$;
CREATE OR REPLACE FUNCTION pg_temp.boek(d UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', pg_temp.o(), (SELECT id FROM voorraad_invoer WHERE dossier_id = d AND status <> 'verworpen'))) $$;
CREATE OR REPLACE FUNCTION pg_temp.terug(wie TEXT, d UUID) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_dossier_terug(%L, %L)', pg_temp.o(), d)) $$;
CREATE OR REPLACE FUNCTION pg_temp.zelfde(wie TEXT, a UUID, b UUID) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_dossier_zelfde(%L, %L, %L)', pg_temp.o(), a, b)) $$;
-- Een open vraag over een verschil, zoals telling.ts hem maakt. Geeft het besluit.
CREATE OR REPLACE FUNCTION pg_temp.vraag(d UUID, i UUID, n INT, geteld INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE t UUID; o UUID := pg_temp.o();
BEGIN
    PERFORM kantoor_taken_maak(o, d, jsonb_build_array(jsonb_build_object('taak_id', 'VERSCHIL-01', 'team', 'T04', 'object', 'regel:' || n || '#1', 'voorgangers', '[]'::jsonb)));
    SELECT id INTO t FROM kantoor_opdrachten WHERE dossier_id = d AND object = 'regel:' || n || '#1';
    PERFORM kantoor_taak_zet(o, t, 'gereed', 'bezig', 'rol'); PERFORM kantoor_taak_zet(o, t, 'bezig', 'controle_nodig', 'rol', '{"x":1}');
    RETURN kantoor_besluit_vraag(o, t, 'verschil_akkoord', 'kantoor_verschil_akkoord', 'Klopt deze telling?', jsonb_build_object('invoer_id', i, 'regel', n, 'geteld', geteld), NULL, 'vandaag', NULL);
END $$;
CREATE OR REPLACE FUNCTION pg_temp.tik(wie TEXT, b UUID, v INT) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_besluit_tik(%L, %L, %s)', pg_temp.o(), b, v)) $$;
CREATE OR REPLACE FUNCTION pg_temp.d(id_ UUID) RETURNS kantoor_dossiers LANGUAGE sql AS $$ SELECT x FROM kantoor_dossiers x WHERE id = id_ $$;

DO $$
DECLARE
    v JSONB; w JSONB; a UUID; b UUID; c UUID; e UUID; i1 UUID; i2 UUID; t BOOLEAN; u TEXT; n BIGINT; los UUID;
    R CONSTANT TEXT := '[{"nr":1,"naam":"Terug blond","code":"77","aantal":2,"eenheid":"Tray","inhoud":24,"prijs_cents":4440,"btw_pct":21}]';
    R2 CONSTANT TEXT := '[{"nr":1,"naam":"Terug blond","code":"77","aantal":2,"eenheid":"Tray","inhoud":24,"prijs_cents":4440,"btw_pct":21},{"nr":2,"naam":"Terug tripel","code":"78","aantal":1,"eenheid":"Doos","inhoud":12,"prijs_cents":3000,"btw_pct":21}]';
BEGIN
    UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'levering';
    v := pg_temp.post('S0', 1601, 'S-0', '2027-01-05');
    PERFORM pg_temp.eis((pg_temp.d((v ->> 'dossier_id')::uuid)).modus = 'schaduw', 'Stand: met de schakelaar op schaduw begint een dossier in schaduw');
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    PERFORM pg_temp.eis((pg_temp.d((v ->> 'dossier_id')::uuid)).modus = 'schaduw', 'Stand: aanzetten verandert wat er al was niet');
    v := pg_temp.post('S1', 1601, 'S-1', '2027-01-05');
    PERFORM pg_temp.eis((pg_temp.d((v ->> 'dossier_id')::uuid)).modus = 'echt', 'Stand: met de schakelaar op echt begint een nieuw dossier op echt');

    -- ── Leverancier terugdraaien ──
    v := pg_temp.post('A', NULL, 'F-100', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.eis((pg_temp.d(a)).factuurdatum = '2027-01-05' AND v ->> 'status' = 'wacht_op_leverancier', 'Terug: de datum van het papier wordt bewaard, ook zonder leverancier');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(%L, %L, 1601)', pg_temp.o(), a));
    PERFORM pg_temp.klaar(a, R2); i1 := (pg_temp.regel(a, 1)).invoer_id;
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 24)', pg_temp.o(), (pg_temp.regel(a, 1)).id, pg_temp.p(1)));
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 12)', pg_temp.o(), (pg_temp.regel(a, 2)).id, pg_temp.p(2)));
    -- Een andere levering van dezelfde leverancier gebruikt artikel 78 ook.
    v := pg_temp.post('A2', 1601, 'G-7', '2027-01-06'); b := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(b, '[{"nr":1,"naam":"Terug tripel","code":"78","aantal":1,"eenheid":"Doos","inhoud":12,"prijs_cents":3000,"btw_pct":21}]');
    PERFORM pg_temp.tel(a, 1, 40);
    INSERT INTO kantoor_opdrachten (organization_id, dossier_id, kamer, wie, taak_id, object, versie, taakstatus, status, modus) VALUES
        (pg_temp.o(), a, 'ontvangst', 'ONTV-06', 'ONTV-06', 'regel:1', 1, 'akkoord_nodig', 'wacht_op_jou', 'echt'), (pg_temp.o(), a, 'factuur', 'FACT-01', 'FACT-01', 'factuur', 1, 'gereed', 'wacht', 'echt');
    PERFORM pg_temp.eis(pg_temp.terug('mede', a) = 'fout:42501' AND pg_temp.terug('vreemd', a) = 'fout:42501' AND pg_temp.terug('server', a) = 'fout:42501' AND (pg_temp.d(a)).leverancier_id = 1601, 'Terug: alleen de eigenaar draait een leverancier terug');
    u := pg_temp.terug('baas', a); w := CASE WHEN u LIKE '{%' THEN u::jsonb END;
    PERFORM pg_temp.eis((w ->> 'telling_weg')::boolean AND (pg_temp.d(a)).leverancier_id IS NULL AND (pg_temp.d(a)).status = 'wacht_op_leverancier' AND (pg_temp.d(a)).vraag LIKE 'leverancier teruggedraaid%', 'Terug: de factuur vraagt weer van wie hij is (' || u || ')');
    PERFORM pg_temp.eis((SELECT status = 'verworpen' AND ketting_id IS NULL FROM voorraad_invoer WHERE id = i1) AND NOT EXISTS (SELECT 1 FROM kantoor_plafonds WHERE dossier_id = a), 'Terug: de telling staat niet meer klaar, de rij blijft bestaan');
    PERFORM pg_temp.eis((SELECT taakstatus = 'verouderd' FROM kantoor_opdrachten WHERE dossier_id = a AND object = 'regel:1') AND (SELECT taakstatus = 'gereed' FROM kantoor_opdrachten WHERE dossier_id = a AND object = 'factuur')
        AND EXISTS (SELECT 1 FROM kantoor_logboek WHERE dossier_id = a AND naar = 'verouderd'), 'Terug: alleen de vragen over die telling vervallen');
    PERFORM pg_temp.eis((w ->> 'artikelen_vergeten')::int = 1 AND NOT EXISTS (SELECT 1 FROM kantoor_artikelkoppelingen WHERE leverancier_id = 1601 AND sleutel = '77|TRAY' AND actief)
        AND EXISTS (SELECT 1 FROM kantoor_artikelkoppelingen WHERE leverancier_id = 1601 AND sleutel = '78|DOOS' AND actief), 'Terug: wat het artikel was wordt vergeten, behalve als een andere levering het ook gebruikt');
    PERFORM pg_temp.eis(pg_temp.terug('baas', a) = 'fout:22023', 'Terug: twee keer tikken doet niets extra');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''concept'' WHERE id = %L', i1)) = 'fout:WV031'
        AND pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET ontvangen_aantal = 48 WHERE invoer_id = %L', i1)) <> 'fout:WV008', 'Terug: een verworpen levering zet je niet met de hand terug');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(%L, %L, 1602)', pg_temp.o(), a));
    PERFORM pg_temp.eis((pg_temp.d(a)).status = 'open' AND (pg_temp.d(a)).vraag IS NULL AND (pg_temp.d(a)).leverancier_id = 1602, 'Terug: daarna de goede leverancier kiezen');
    u := pg_temp.klaar(a, R2); i2 := (pg_temp.regel(a, 1)).invoer_id;
    PERFORM pg_temp.eis(u::jsonb ->> 'nieuw' = 'true' AND i2 <> i1 AND (pg_temp.regel(a, 1)).winkel_product_id IS NULL AND (pg_temp.regel(a, 1)).ontvangen_aantal IS NULL, 'Terug: opnieuw klaarzetten geeft een nieuwe, lege telling');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 24)', pg_temp.o(), (pg_temp.regel(a, 1)).id, pg_temp.p(1)));
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 12)', pg_temp.o(), (pg_temp.regel(a, 2)).id, pg_temp.p(2)));
    PERFORM pg_temp.tel(a, 1, 48); PERFORM pg_temp.tel(a, 2, 12);
    u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND (SELECT voorraad = 48 FROM winkel_producten WHERE id = pg_temp.p(1)) AND (SELECT voorraad = 12 FROM winkel_producten WHERE id = pg_temp.p(2)), 'Terug: na het terugdraaien boekt hij één keer goed (' || u || ')');
    PERFORM pg_temp.eis(pg_temp.terug('baas', a) = 'fout:WV034' AND (pg_temp.d(a)).leverancier_id = 1602, 'Terug: na het boeken kan het niet meer');
    PERFORM pg_temp.boek(a);
    PERFORM pg_temp.eis((SELECT voorraad = 48 FROM winkel_producten WHERE id = pg_temp.p(1)), 'Terug: nog eens boeken doet niets');
    -- Loopt er iets waarvan niet zeker is of het gebeurd is, dan eerst dat uitzoeken.
    INSERT INTO kantoor_opdrachten (organization_id, dossier_id, kamer, wie, taak_id, object, versie, taakstatus, status, modus) VALUES (pg_temp.o(), b, 'ontvangst', 'ONTV-06', 'ONTV-06', 'regel:1', 1, 'uitvoering_onzeker', 'vast', 'echt');
    PERFORM pg_temp.eis(pg_temp.terug('baas', b) = 'fout:WV034' AND (pg_temp.d(b)).leverancier_id = 1601, 'Terug: niet terwijl er nog iets loopt');
    v := pg_temp.post('A3', NULL, NULL, NULL); e := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(%L, %L, 1601)', pg_temp.o(), e));
    PERFORM pg_temp.terug('baas', e);
    PERFORM pg_temp.eis((pg_temp.d(e)).status = 'voorlopig' AND (pg_temp.d(e)).leverancier_id IS NULL, 'Terug: een pakbon zonder nummer blijft voorlopig');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(%L, %L, 1602)', pg_temp.o(), e));
    PERFORM pg_temp.eis((pg_temp.d(e)).leverancier_id = 1602 AND (pg_temp.d(e)).vraag LIKE 'geen factuurnummer%', 'Terug: en kan daarna opnieuw een leverancier krijgen');

    -- ── Dezelfde levering, factuur eerst geboekt ──
    v := pg_temp.post('D1', 1604, 'D-1', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, R);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 24)', pg_temp.o(), (pg_temp.regel(a, 1)).id, pg_temp.p(1)));
    PERFORM pg_temp.tel(a, 1, 48); PERFORM pg_temp.boek(a);
    PERFORM pg_temp.eis((SELECT voorraad = 96 FROM winkel_producten WHERE id = pg_temp.p(1)), 'Zelfde: de factuur is geboekt');
    v := pg_temp.post('D2', 1604, NULL, NULL); b := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.eis(pg_temp.zelfde('mede', b, a) = 'fout:42501' AND pg_temp.zelfde('server', b, a) = 'fout:42501', 'Zelfde: alleen de eigenaar zegt dat');
    PERFORM pg_temp.eis(pg_temp.zelfde('baas', b, (SELECT id FROM kantoor_dossiers WHERE factuurnummer = 'G-7' AND organization_id = pg_temp.o())) = 'fout:WV058', 'Zelfde: niet bij een andere leverancier');
    u := pg_temp.zelfde('baas', a, b);
    PERFORM pg_temp.eis(u LIKE '{%' AND (pg_temp.d(b)).hoort_bij = a AND (pg_temp.d(a)).hoort_bij IS NULL AND (pg_temp.d(b)).vraag IS NULL, 'Zelfde: de pakbon hangt aan de geboekte factuur, ook andersom getikt (' || u || ')');
    PERFORM pg_temp.eis(pg_temp.klaar(b, R)::jsonb ->> 'ok' = 'false', 'Zelfde: die pakbon wordt niet nog eens geteld');
    PERFORM pg_temp.eis(pg_temp.zelfde('baas', b, a) = 'fout:22023', 'Zelfde: nog eens tikken verandert niets');
    -- De bon zonder nummer mag de vraag bij de volgende niet laten verdwijnen.
    v := pg_temp.post('D3', 1604, NULL, NULL); c := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.eis(jsonb_array_length(pg_temp.als('baas', format('SELECT kantoor_dossier_vragen(%L, %L)', pg_temp.o(), c))::jsonb) = 1, 'Zelfde: de volgende pakbon krijgt nog steeds de vraag');
    -- Een factuur met een ander nummer, terwijl deze levering al geboekt is.
    v := pg_temp.post('D4', 1604, 'D1', '2027-01-07'); c := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.eis(v ->> 'status' = 'voorlopig' AND pg_temp.zelfde('baas', c, b) LIKE '{%' AND (pg_temp.d(c)).hoort_bij = a, 'Zelfde: wijs je de pakbon aan, dan komt de factuur bij de levering zelf');
    v := pg_temp.post('D5', 1604, 'X-9', '2027-01-07'); c := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(c, R); PERFORM pg_temp.tel(c, 1, 48); i1 := (pg_temp.regel(c, 1)).invoer_id;
    u := pg_temp.zelfde('baas', c, a);
    PERFORM pg_temp.eis(u LIKE '{%' AND (SELECT status = 'verworpen' FROM voorraad_invoer WHERE id = i1) AND pg_temp.boek(c) LIKE 'fout:%'
        AND (SELECT voorraad = 96 FROM winkel_producten WHERE id = pg_temp.p(1)), 'Zelfde: een telling die al klaarstond gaat weg en boekt niet');

    -- ── Een verschil goedkeuren en uitvoeren in één tik ──
    v := pg_temp.post('V1', 1604, 'V-1', '2027-01-08'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, R2); i1 := (pg_temp.regel(a, 1)).invoer_id;
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 24)', pg_temp.o(), (pg_temp.regel(a, 1)).id, pg_temp.p(1)));
    PERFORM pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, 12)', pg_temp.o(), (pg_temp.regel(a, 2)).id, pg_temp.p(2)));
    PERFORM pg_temp.tel(a, 1, 46); PERFORM pg_temp.tel(a, 2, 12);
    n := (SELECT voorraad FROM winkel_producten WHERE id = pg_temp.p(1));
    PERFORM pg_temp.eis(pg_temp.boek(a) = 'fout:WV027', 'Verschil: zonder tik boekt er niets');
    e := pg_temp.vraag(a, i1, 1, 46);
    PERFORM pg_temp.eis(pg_temp.tik('mede', e, 1) = 'fout:42501' AND pg_temp.tik('server', e, 1) = 'fout:42501' AND pg_temp.tik('vreemd', e, 1) = 'fout:42501', 'Verschil: alleen de eigenaar tikt');
    PERFORM pg_temp.eis(pg_temp.tik('baas', e, 9)::jsonb ->> 'reden' = 'veranderd', 'Verschil: een oude versie telt niet');
    -- Intussen anders geteld: dan is er niets goedgekeurd en niets uitgevoerd.
    PERFORM pg_temp.tel(a, 1, 45);
    PERFORM pg_temp.eis(pg_temp.tik('baas', e, 1) = 'fout:22023' AND (SELECT gekozen IS NULL FROM kantoor_keuzes WHERE id = e)
        AND (SELECT taakstatus = 'akkoord_nodig' FROM kantoor_opdrachten WHERE dossier_id = a AND object = 'regel:1#1'), 'Verschil: lukt het uitvoeren niet, dan staat de vraag er nog en is er niets goedgekeurd');
    PERFORM pg_temp.tel(a, 1, 46);
    u := pg_temp.tik('baas', e, 1);
    PERFORM pg_temp.eis(u::jsonb ->> 'uitgevoerd' = 'true' AND (SELECT taakstatus = 'uitgevoerd' AND bewijs IS NOT NULL FROM kantoor_opdrachten WHERE dossier_id = a AND object = 'regel:1#1')
        AND (SELECT akkoord_aantal = 46 AND akkoord_door IS NOT NULL FROM kantoor_plafonds WHERE dossier_id = a AND regel = 1), 'Verschil: één tik keurt goed en voert uit (' || u || ')');
    PERFORM pg_temp.eis((SELECT voorraad = n FROM winkel_producten WHERE id = pg_temp.p(1)), 'Verschil: de tik zelf boekt niets');
    PERFORM pg_temp.eis(pg_temp.tik('baas', e, 1)::jsonb ->> 'reden' = 'al_beslist', 'Verschil: twee keer tikken doet niets extra');
    PERFORM pg_temp.boek(a); PERFORM pg_temp.boek(a);
    PERFORM pg_temp.eis((SELECT voorraad = n + 46 FROM winkel_producten WHERE id = pg_temp.p(1)) AND kantoor_ontvangst_controleer(pg_temp.o(), a) ->> 'ok' = 'true', 'Verschil: daarna boekt hij precies wat er geteld is, één keer');
    -- Meer binnen dan op de factuur: het kantoor boekt nooit boven de factuur.
    v := pg_temp.post('V2', 1604, 'V-2', '2027-01-08'); b := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(b, R); PERFORM pg_temp.tel(b, 1, 50);
    e := pg_temp.vraag(b, (pg_temp.regel(b, 1)).invoer_id, 1, 50);
    PERFORM pg_temp.eis(pg_temp.tik('baas', e, 1) = 'fout:WV022' AND (SELECT gekozen IS NULL FROM kantoor_keuzes WHERE id = e), 'Verschil: meer dan de factuur kan niet goedgekeurd worden');
    -- In schaduw is een tik alleen een antwoord.
    UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'levering';
    PERFORM pg_temp.eis(pg_temp.tik('baas', e, 1)::jsonb @> '{"ok":true,"uitgevoerd":false}' AND (SELECT akkoord_aantal IS NULL FROM kantoor_plafonds WHERE dossier_id = b AND regel = 1), 'Verschil: in schaduw blijft het bij een antwoord');
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';

    -- ── Een nummer dat een jaar later terugkomt ──
    v := pg_temp.post('J1', 1603, '12', '2026-01-08', '2026-01-09'); a := (v ->> 'dossier_id')::uuid;
    w := pg_temp.post('J1b', 1603, '12', '2026-01-08', '2027-01-09');
    PERFORM pg_temp.eis(w ->> 'dossier_id' = a::text, 'Jaar: dezelfde factuur nog eens gemaild blijft dezelfde');
    v := pg_temp.post('J2', 1603, '12', '2027-01-08', '2027-01-09'); b := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.eis(b <> a AND v ->> 'status' = 'voorlopig' AND v ->> 'vraag' LIKE '%12 was er ook al op 08-01-2026, deze is van 08-01-2027%' AND (pg_temp.d(b)).factuurnummer = '12 (2027)', 'Jaar: nummer 12 van een jaar later verdwijnt niet in de oude factuur (' || COALESCE(v ->> 'vraag', '-') || ')');
    u := pg_temp.als('baas', format('SELECT kantoor_dossier_los(%L, %L, ARRAY[%L]::uuid[])', pg_temp.o(), b, a));
    PERFORM pg_temp.eis(u::jsonb ->> 'ok' = 'true' AND (pg_temp.d(b)).status = 'open', 'Jaar: is het een andere, dan gaat hij gewoon open');
    w := pg_temp.post('J3', 1603, '12', '2027-01-08', '2027-02-01');
    PERFORM pg_temp.eis(w ->> 'dossier_id' = b::text AND (w ->> 'nieuw')::boolean IS FALSE, 'Jaar: de nieuwe nog eens gemaild komt bij de nieuwe');
    v := pg_temp.post('J4', NULL, '12', '2028-01-08', '2028-01-09'); c := (v ->> 'dossier_id')::uuid;
    u := pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(%L, %L, 1603)', pg_temp.o(), c));
    PERFORM pg_temp.eis(u::jsonb ->> 'vraag' IS NOT NULL AND u::jsonb ->> 'botst_met' IS NULL AND (pg_temp.d(c)).factuurnummer = '12 (2028)', 'Jaar: ook als de leverancier later gekozen wordt (' || u || ')');
    PERFORM pg_temp.terug('baas', c);
    PERFORM pg_temp.eis((pg_temp.d(c)).factuurnummer = '12', 'Jaar: bij terugdraaien gaat het jaar er weer af');
    v := pg_temp.post('J5', 1603, '55', NULL, '2027-01-09'); w := pg_temp.post('J6', 1603, '55', NULL, '2027-12-01');
    PERFORM pg_temp.eis(w ->> 'dossier_id' <> v ->> 'dossier_id' AND w ->> 'vraag' IS NOT NULL, 'Jaar: zonder datum telt de dag van binnenkomst');
    w := pg_temp.post('J7', 1603, '55', NULL, '2027-03-01');
    PERFORM pg_temp.eis(w ->> 'dossier_id' = v ->> 'dossier_id', 'Jaar: een herinnering na een paar weken is gewoon dezelfde');

    -- ── Niet omzeilen ──
    v := pg_temp.post('O1', 1602, 'O-1', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, R); i1 := (pg_temp.regel(a, 1)).invoer_id;
    PERFORM pg_temp.eis((pg_temp.d(a)).modus = 'echt' AND (SELECT kantoor_echt_periode IS NOT NULL FROM voorraad_invoer WHERE id = i1), 'Omzeilen: deze levering is echt');
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, leverancier_naam, factuurnummer, datum) VALUES (pg_temp.o(), 'handmatig', 1602, 'Goede Brouwerij', 'o1', '2027-01-05') RETURNING id INTO los;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'fout:WV035' AND pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'fout:WV035', 'Omzeilen: dezelfde factuur gaat er niet nog eens in als gewone ontvangst');
    UPDATE voorraad_invoer SET factuurnummer = NULL WHERE id = los;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'fout:WV035', 'Omzeilen: het nummer weglaten helpt niet');
    UPDATE voorraad_invoer SET leverancier_id = NULL WHERE id = los;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'fout:WV035', 'Omzeilen: de leverancier weglaten ook niet');
    UPDATE voorraad_invoer SET leverancier_id = 1602, factuurnummer = 'HEEL-ANDERS' WHERE id = los;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'rijen:1', 'Omzeilen: een andere factuur kan gewoon');
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, leverancier_naam) VALUES (pg_temp.o(), 'handmatig', 1602, 'Goede Brouwerij') RETURNING id INTO los;
    PERFORM pg_temp.eis(pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'rijen:1', 'Omzeilen: de eigenaar mag zonder nummer wel');
    PERFORM pg_temp.eis(pg_temp.als('vreemd', format('SELECT COALESCE(kantoor_telt_al(%L, %L, 1602, ''O-1'', ''2027-01-05''), ''niets'')', pg_temp.o(), gen_random_uuid())) = 'niets', 'Omzeilen: een ander bedrijf krijgt niets te zien');
    -- Verhuizen, wissen en opnieuw aanmaken.
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_naam) VALUES (pg_temp.o(), 'handmatig', 'Gewoon') RETURNING id INTO los;
    FOREACH u IN ARRAY ARRAY['mede', 'baas'] LOOP
        PERFORM pg_temp.eis(pg_temp.als(u, format('UPDATE voorraad_invoer_regels SET invoer_id = %L WHERE id = %L', los, (pg_temp.regel(a, 1)).id)) = 'fout:WV031'
            AND pg_temp.als(u, format('DELETE FROM voorraad_invoer WHERE id = %L', i1)) = 'fout:WV031'
            AND pg_temp.als(u, format('INSERT INTO voorraad_invoer (organization_id, bron, leverancier_naam, ketting_id) SELECT organization_id, ''pdf'', ''Nep'', ketting_id FROM voorraad_invoer WHERE id = %L', i1)) = 'fout:WV031'
            AND pg_temp.als(u, format('UPDATE voorraad_invoer SET ketting_id = (SELECT ketting_id FROM voorraad_invoer WHERE id = %L) WHERE id = %L', i1, los)) = 'fout:WV031', 'Omzeilen: verhuizen, wissen of opnieuw aanmaken gaat niet (' || u || ')');
    END LOOP;
    BEGIN DELETE FROM kantoor_ketens WHERE id = (SELECT ketting_id FROM voorraad_invoer WHERE id = i1); t := false; EXCEPTION WHEN SQLSTATE 'WV036' THEN t := true; END;
    PERFORM pg_temp.eis(t, 'Omzeilen: ook de server ruimt een ketting met een levering niet op');
    -- Staat het kantoor op schaduw, dan boekt Mathijs met de hand en houdt niets hem tegen.
    UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'levering';
    UPDATE voorraad_invoer SET leverancier_id = 1602, factuurnummer = 'O-1' WHERE id = los;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'rijen:1', 'Omzeilen: in schaduw kan de gewone ontvangst nog');
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, leverancier_naam, factuurnummer) VALUES (pg_temp.o(), 'handmatig', 1604, 'Dubbel Brouwerij', 'D-1') RETURNING id INTO los;
    PERFORM pg_temp.eis(pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'fout:WV035', 'Omzeilen: wat het kantoor al geboekt heeft, gaat er ook in schaduw niet nog eens in');
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
END $$;
-- ── Goede prijs, geen oud ja, en verder kunnen als een levering vastloopt ──
INSERT INTO leveranciers (id, organization_id, naam) VALUES (1605, pg_temp.o(), 'Vast Brouwerij'), (1606, pg_temp.o(), 'Zelf Brouwerij');
INSERT INTO winkel_producten (id, organization_id, naam, eenheid, prijs_per) VALUES (pg_temp.p(3), pg_temp.o(), 'Vast Kaas', 'gram', 100), (pg_temp.p(4), pg_temp.o(), 'Vast Stout', 'stuk', 1), (pg_temp.p(5), pg_temp.o(), 'Vast Bok', 'stuk', 1), (pg_temp.p(6), pg_temp.o(), 'Vast Saison', 'stuk', 1);
CREATE OR REPLACE FUNCTION pg_temp.telk(d UUID, n INT, goed INT, stuk INT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 0, geteld_los = %s, geteld_kapot = %s, kapot_foto = %L, ontvangen_aantal = %s, afgetikt_at = now() WHERE id = %L', goed + stuk, stuk, pg_temp.o() || '/kantoor/x.jpg', goed, (pg_temp.regel(d, n)).id)) $$;
CREATE OR REPLACE FUNCTION pg_temp.koppel(d UUID, n INT, p UUID, f INT) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, %s)', pg_temp.o(), (pg_temp.regel(d, n)).id, p, f)) $$;
CREATE OR REPLACE FUNCTION pg_temp.v(n INT) RETURNS NUMERIC LANGUAGE sql AS $$ SELECT COALESCE(voorraad, 0) FROM winkel_producten WHERE id = pg_temp.p(n) $$;
-- Wat het kantoor al boekte. De server geeft dat mee als hij het nagekeken heeft.
CREATE OR REPLACE FUNCTION pg_temp.geboekt() RETURNS UUID[] LANGUAGE sql AS $$ SELECT array_agg(id) FROM voorraad_invoer WHERE organization_id = pg_temp.o() AND dossier_id IS NOT NULL AND status = 'geboekt' $$;
CREATE OR REPLACE FUNCTION pg_temp.akkoord(d UUID, n INT, geteld INT) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als('baas', format('SELECT kantoor_verschil_akkoord(%L, %L, %s, %s)', pg_temp.o(), (pg_temp.regel(d, n)).invoer_id, n, geteld)) $$;
DO $$
DECLARE
    v JSONB; a UUID; b UUID; i UUID; e UUID; los UUID; keer UUID; r RECORD; u TEXT; n NUMERIC;
    R2 CONSTANT TEXT := '[{"nr":1,"naam":"Vast stout","code":"91","aantal":2,"eenheid":"Tray","inhoud":24,"prijs_cents":4440,"btw_pct":21},{"nr":2,"naam":"Vast bok","code":"92","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":3000,"btw_pct":21}]';
BEGIN
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    -- De prijs: 2 kilo voor 20 euro per kilo is 2 euro per 100 gram.
    v := pg_temp.post('K1', 1605, 'K-1', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast kaas","code":"90","aantal":2,"eenheid":"kg","prijs_cents":2000,"btw_pct":9}]');
    PERFORM pg_temp.koppel(a, 1, pg_temp.p(3), 1000); PERFORM pg_temp.tel(a, 1, 2000);
    u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND (SELECT inkoop_excl_cents = 200 FROM winkel_producten WHERE id = pg_temp.p(3))
        AND (SELECT waarde_cents = 4000 FROM winkel_voorraad_mutaties WHERE winkel_product_id = pg_temp.p(3) AND type = 'ontvangst'), 'Prijs: een prijs per 100 gram blijft een prijs per 100 gram (' || u || ')');

    -- Twee regels met hetzelfde product: de hoogste inkoop blijft staan, gratis of goedkoper erbij telt niet.
    UPDATE winkel_producten SET inkoop_excl_cents = 111 WHERE id = pg_temp.p(6);
    v := pg_temp.post('K8', 1605, 'K-8', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast saison","code":"96","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":4800,"btw_pct":21},{"nr":2,"naam":"Vast saison","code":"96","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":3600,"btw_pct":21},{"nr":3,"naam":"Vast saison","code":"96","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":0,"btw_pct":21}]');
    FOR k IN 1..3 LOOP PERFORM pg_temp.koppel(a, k, pg_temp.p(6), 24); PERFORM pg_temp.tel(a, k, 24); END LOOP;
    u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND pg_temp.v(6) = 72 AND (SELECT inkoop_excl_cents = 200 FROM winkel_producten WHERE id = pg_temp.p(6)), 'Inkoop: bij drie regels van één product blijft de hoogste staan, niet die van de laatste (' || u || ')');
    PERFORM pg_temp.eis((SELECT array_agg(waarde_cents ORDER BY id) = ARRAY[4800, 3600, 0] FROM winkel_voorraad_mutaties WHERE winkel_product_id = pg_temp.p(6) AND type = 'ontvangst'), 'Inkoop: in het logboek houdt elke regel zijn eigen waarde');
    -- Alleen gratis: dan blijft staan wat er stond. Een lagere prijs op één regel telt wel.
    v := pg_temp.post('K9', 1605, 'K-9', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast saison","code":"96","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":0,"btw_pct":21}]');
    PERFORM pg_temp.koppel(a, 1, pg_temp.p(6), 24); PERFORM pg_temp.tel(a, 1, 24); u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND pg_temp.v(6) = 96 AND (SELECT inkoop_excl_cents = 200 FROM winkel_producten WHERE id = pg_temp.p(6)), 'Inkoop: alleen gratis binnen maakt de inkoop geen nul (' || u || ')');
    v := pg_temp.post('K10', 1605, 'K-10', '2027-01-05'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast saison","code":"96","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":3600,"btw_pct":21}]');
    PERFORM pg_temp.koppel(a, 1, pg_temp.p(6), 24); PERFORM pg_temp.tel(a, 1, 24); u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND (SELECT inkoop_excl_cents = 150 FROM winkel_producten WHERE id = pg_temp.p(6)), 'Inkoop: de volgende levering mag gewoon goedkoper zijn (' || u || ')');

    -- Een oud ja telt niet meer als er opnieuw geteld is, ook niet als er weer hetzelfde uit komt.
    v := pg_temp.post('K2', 1605, 'K-2', '2027-01-06'); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.klaar(a, R2); PERFORM pg_temp.koppel(a, 1, pg_temp.p(4), 24); PERFORM pg_temp.koppel(a, 2, pg_temp.p(5), 24); i := (pg_temp.regel(a, 1)).invoer_id;
    PERFORM pg_temp.tel(a, 1, 40); PERFORM pg_temp.tel(a, 2, 24);
    PERFORM pg_temp.akkoord(a, 1, 40); PERFORM pg_temp.tel(a, 1, 41); PERFORM pg_temp.tel(a, 1, 40);
    PERFORM pg_temp.eis(pg_temp.boek(a) = 'fout:WV027' AND pg_temp.v(4) = 0, 'Oud ja: van 40 naar 41 en terug naar 40 vraagt een nieuw ja');
    -- Iets kapot is een verschil, ook als er precies genoeg heel is.
    PERFORM pg_temp.akkoord(a, 1, 40); PERFORM pg_temp.telk(a, 2, 24, 1);
    PERFORM pg_temp.eis(pg_temp.boek(a) = 'fout:WV027' AND pg_temp.v(5) = 0, 'Kapot: 24 heel en 1 kapot wacht op een ja');
    e := pg_temp.vraag(a, i, 2, 24); UPDATE kantoor_keuzes SET voorstel = voorstel || '{"kapot":2}' WHERE id = e;
    PERFORM pg_temp.eis(pg_temp.tik('baas', e, 1) = 'fout:22023' AND (SELECT gekozen IS NULL FROM kantoor_keuzes WHERE id = e), 'Kapot: een ja op een ander aantal kapot telt niet');
    -- Er ligt nog een vraag. Na het boeken is die weg.
    PERFORM pg_temp.akkoord(a, 2, 24);
    u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND pg_temp.v(4) = 40 AND pg_temp.v(5) = 24, 'Kapot: na het ja boekt hij alleen wat heel is (' || u || ')');
    PERFORM pg_temp.eis((SELECT taakstatus = 'verouderd' FROM kantoor_opdrachten WHERE dossier_id = a AND object = 'regel:2#1'), 'Vraag: na het boeken ligt er geen vraag meer over deze levering');
    PERFORM pg_temp.eis((SELECT akkoord_aantal = 40 FROM kantoor_plafonds WHERE dossier_id = a AND regel = 1), 'Oud ja: het boeken zelf wist het akkoord niet');

    -- Een aantal dat niet van de factuur te lezen was.
    v := pg_temp.post('K3', 1605, 'K-3', '2027-01-07'); a := (v ->> 'dossier_id')::uuid; n := pg_temp.v(4);
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast stout","code":"91","eenheid":"Tray","inhoud":24,"btw_pct":21},{"nr":2,"naam":"Vast bok","code":"92","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":3000,"btw_pct":21}]');
    PERFORM pg_temp.tel(a, 1, 48); PERFORM pg_temp.tel(a, 2, 24);
    PERFORM pg_temp.eis((pg_temp.regel(a, 1)).gefactureerd_aantal IS NULL AND pg_temp.boek(a) = 'fout:WV021', 'Aantal: onbekend blijft onbekend en boekt niet');
    u := format('SELECT kantoor_regel_aantal_zet(%L, %L, 2)', pg_temp.o(), (pg_temp.regel(a, 1)).id);
    PERFORM pg_temp.eis(pg_temp.als('mede', u) = 'fout:42501' AND pg_temp.als('vreemd', u) = 'fout:42501' AND pg_temp.als('server', u) = 'fout:42501' AND (pg_temp.regel(a, 1)).bron_aantal IS NULL, 'Aantal: alleen de eigenaar zegt het');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_regel_aantal_zet(%L, %L, 0)', pg_temp.o(), (pg_temp.regel(a, 1)).id)) = 'fout:22023', 'Aantal: nul is geen antwoord');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_regel_aantal_zet(%L, %L, 9)', pg_temp.o(), (pg_temp.regel(a, 2)).id)) = 'fout:22023' AND (pg_temp.regel(a, 2)).bron_aantal = 1, 'Aantal: wat het kantoor las verandert niet');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_regel_aantal_zet(%L, %L, 3)', pg_temp.o(), (pg_temp.regel(a, 1)).id));
    PERFORM pg_temp.eis((pg_temp.regel(a, 1)).gefactureerd_aantal = 72 AND (pg_temp.regel(a, 1)).afwijking = 'te_weinig' AND pg_temp.boek(a) = 'fout:WV027', 'Aantal: vergist, dan is er een verschil');
    PERFORM pg_temp.als('baas', u);
    PERFORM pg_temp.eis((pg_temp.regel(a, 1)).gefactureerd_aantal = 48 AND (pg_temp.regel(a, 1)).afwijking IS NULL AND (pg_temp.regel(a, 1)).concept ->> 'aantal_door' = '00000000-0000-0000-0000-0000000006f1', 'Aantal: zijn eigen antwoord kan hij verbeteren, en er staat bij wie het zei');
    u := pg_temp.boek(a);
    PERFORM pg_temp.eis(u LIKE '{%' AND pg_temp.v(4) = n + 48, 'Aantal: daarna boekt hij gewoon (' || u || ')');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_regel_aantal_zet(%L, %L, 5)', pg_temp.o(), (pg_temp.regel(a, 1)).id)) = 'fout:WV008', 'Aantal: na het boeken staat het vast');

    -- "Nee, een andere levering" over een eigen ontvangst: één keer antwoorden is genoeg.
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, leverancier_naam) VALUES (pg_temp.o(), 'handmatig', 1605, 'Vast Brouwerij') RETURNING id INTO los;
    v := pg_temp.post('K4', 1605, 'K-4', '2027-01-08'); a := (v ->> 'dossier_id')::uuid; n := pg_temp.v(4);
    u := format('SELECT kantoor_dossier_apart(%L, %L, %L)', pg_temp.o(), a, los);
    PERFORM pg_temp.eis(pg_temp.als('mede', u) = 'fout:42501' AND pg_temp.als('server', u) = 'fout:42501' AND pg_temp.als('baas', format('SELECT kantoor_dossier_apart(%L, %L, %L)', pg_temp.o(), a, i)) = 'fout:P0002', 'Apart: alleen de eigenaar, en alleen over een eigen ontvangst');
    PERFORM pg_temp.als('baas', u); PERFORM pg_temp.als('baas', u);
    PERFORM pg_temp.eis((pg_temp.d(a)).los_van = ARRAY[los], 'Apart: het antwoord staat er één keer');
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast stout","code":"91","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":2400,"btw_pct":21}]'); PERFORM pg_temp.tel(a, 1, 24);
    PERFORM pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'', geboekt_at = now() WHERE id = %L', los));
    PERFORM pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_boekvragen(%L, %L)', pg_temp.o(), a)) = '[]' AND pg_temp.boek(a) LIKE '{%' AND pg_temp.v(4) = n + 24, 'Apart: na het tellen vraagt het boeken het niet nog eens');
    -- Een ontvangst die er pas na het klaarzetten bij kwam, is wel een vraag, en die is te zien en te beantwoorden.
    v := pg_temp.post('K5', 1605, 'K-5', '2027-01-09'); a := (v ->> 'dossier_id')::uuid; n := pg_temp.v(4);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_los(%L, %L, ARRAY[%L]::uuid[])', pg_temp.o(), a, los));
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast stout","code":"91","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":2400,"btw_pct":21}]'); PERFORM pg_temp.tel(a, 1, 24); i := (pg_temp.regel(a, 1)).invoer_id;
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, leverancier_naam) VALUES (pg_temp.o(), 'handmatig', 1605, 'Vast Brouwerij') RETURNING id INTO b;
    PERFORM pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'', geboekt_at = now() WHERE id = %L', b));
    u := pg_temp.als('server', format('SELECT kantoor_boekvragen(%L, %L)', pg_temp.o(), a));
    PERFORM pg_temp.eis(pg_temp.boek(a) = 'fout:WV030' AND jsonb_array_length(u::jsonb) = 1 AND u::jsonb -> 0 ->> 'dossier' = b::text, 'Vraag: wat het boeken tegenhoudt is te lezen (' || u || ')');
    u := format('SELECT kantoor_dossier_al_ingevoerd(%L, %L, %L)', pg_temp.o(), a, b);
    PERFORM pg_temp.eis(pg_temp.als('mede', u) = 'fout:42501' AND pg_temp.als('vreemd', u) = 'fout:42501' AND pg_temp.als('server', u) = 'fout:42501', 'Al ingevoerd: alleen de eigenaar');
    u := pg_temp.als('baas', u);
    PERFORM pg_temp.eis(u::jsonb ->> 'telling_weg' = 'true' AND (SELECT status = 'verworpen' FROM voorraad_invoer WHERE id = i) AND NOT EXISTS (SELECT 1 FROM kantoor_plafonds WHERE dossier_id = a)
        AND (pg_temp.d(a)).leverancier_id = 1605 AND pg_temp.v(4) = n, 'Al ingevoerd: de telling gaat eraf, de leverancier blijft en er wordt niets geboekt');
    a := (SELECT id FROM kantoor_dossiers WHERE organization_id = pg_temp.o() AND factuurnummer = 'K-4');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_al_ingevoerd(%L, %L, %L)', pg_temp.o(), a, b)) = 'fout:WV034', 'Al ingevoerd: niet als het kantoor hem al geboekt heeft');

    -- Zelf binnen geboekt met de knop Ontvangst boeken, zonder ontvangst: dezelfde vraag. Product 4 hoort bij deze bestelling.
    INSERT INTO concept_inkoop_orders (organization_id, leverancier_id, status, window_start, window_end, vakje, sent_at, created_at)
        VALUES (pg_temp.o(), 1606, 'sent', '2027-01-01', '2027-01-08', 'winkel-bestelling', now() - INTERVAL '25 days', now() - INTERVAL '26 days') RETURNING id INTO b;
    INSERT INTO inkoop_order_lines (organization_id, concept_order_id, winkel_product_id, naam, qty_ordered, unit) VALUES (pg_temp.o(), b, pg_temp.p(4), 'Vast stout', 48, 'stuk') RETURNING id INTO los;
    v := pg_temp.post('Z1', 1606, 'Z-1', CURRENT_DATE); a := (v ->> 'dossier_id')::uuid; n := pg_temp.v(4);
    PERFORM pg_temp.eis(NOT EXISTS (SELECT 1 FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a)), 'Zelf binnen: onderweg en nog niets binnen is geen vraag');
    u := format('SELECT kantoor_bestelling_ontvang(%L, %L, %L::jsonb, %L::uuid[])', pg_temp.o(), b, jsonb_build_array(jsonb_build_object('line_id', los, 'qty_received', 24)), pg_temp.geboekt());
    PERFORM pg_temp.eis(pg_temp.als('vreemd', u) = 'fout:42501' AND pg_temp.v(4) = n, 'Zelf boeken: niet voor een ander bedrijf');
    v := to_jsonb(pg_temp.als('mede', u));
    PERFORM pg_temp.eis(v = '"sent"' AND pg_temp.v(4) = n + 24 AND (SELECT qty_received = 24 FROM inkoop_order_lines WHERE id = los), 'Zelf boeken: een deel komt erbij en de bestelling blijft onderweg');
    PERFORM pg_temp.eis(pg_temp.als('mede', u) = 'sent' AND pg_temp.v(4) = n + 24, 'Zelf boeken: nog eens met hetzelfde totaal boekt niets');
    PERFORM pg_temp.eis((SELECT count(*) = 1 AND min(z.producten) LIKE '24 x %' AND min(z.plek) = 'winkel' AND bool_and(NOT z.verwerkt AND NOT z.gebruikt) AND min(z.besteld) = (now() AT TIME ZONE 'Europe/Amsterdam')::date - 26 FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a) z), 'Zelf binnen: te vinden, met wat het was en van welke bestelling');
    SELECT ontvangst INTO keer FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a);
    FOR r IN SELECT * FROM (VALUES (-26, true), (-20, true), (60, true), (-27, false), (61, false)) x(dagen, ja) LOOP
        UPDATE kantoor_dossiers SET factuurdatum = (now() AT TIME ZONE 'Europe/Amsterdam')::date + r.dagen WHERE id = a;
        PERFORM pg_temp.eis(EXISTS (SELECT 1 FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a)) = r.ja, format('Zelf binnen: een factuur van %s dagen %s', r.dagen, CASE WHEN r.ja THEN 'hoort er misschien bij' ELSE 'is een andere levering' END));
    END LOOP;
    UPDATE kantoor_dossiers SET factuurdatum = CURRENT_DATE WHERE id = a;
    UPDATE concept_inkoop_orders SET send_note = 'Zelf besteld' || chr(10) || 'kantoorlevering:' || a WHERE id = b;
    PERFORM pg_temp.eis((SELECT array_agg(z.ontvangst) = ARRAY[keer] FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a) z), 'Zelf binnen: hoort de bestelling ook bij een levering van het kantoor, dan blijft wat hij zelf boekte een vraag');
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast stout","code":"91","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":2400,"btw_pct":21}]'); PERFORM pg_temp.tel(a, 1, 24); i := (pg_temp.regel(a, 1)).invoer_id;
    u := pg_temp.als('server', format('SELECT kantoor_boekvragen(%L, %L)', pg_temp.o(), a));
    PERFORM pg_temp.eis(pg_temp.boek(a) = 'fout:WV030' AND pg_temp.v(4) = n + 24 AND u::jsonb -> 0 ->> 'dossier' = keer::text AND u LIKE '%boekte je zelf al 24 x %(winkelbestelling van %) binnen: is dit dezelfde levering?%', 'Zelf binnen: het boeken wacht op het antwoord (' || u || ')');
    u := format('SELECT kantoor_dossier_al_ingevoerd(%L, %L, %L)', pg_temp.o(), a, keer);
    PERFORM pg_temp.eis(pg_temp.als('mede', u) = 'fout:42501' AND pg_temp.als('vreemd', u) = 'fout:42501' AND pg_temp.als('baas', format('SELECT kantoor_dossier_al_ingevoerd(%L, %L, %L)', pg_temp.o(), a, b)) = 'fout:P0002'
        AND pg_temp.als('baas', format('SELECT kantoor_dossier_apart(%L, %L, %L)', pg_temp.o(), a, b)) = 'fout:P0002', 'Zelf binnen: alleen de eigenaar, en alleen over iets dat gevraagd wordt');
    u := pg_temp.als('baas', u);
    PERFORM pg_temp.eis(u::jsonb ->> 'telling_weg' = 'true' AND (SELECT status = 'verworpen' FROM voorraad_invoer WHERE id = i) AND pg_temp.v(4) = n + 24, 'Zelf binnen: ja haalt de telling eraf en boekt niets');
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast stout","code":"91","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":2400,"btw_pct":21}]'); PERFORM pg_temp.koppel(a, 1, pg_temp.p(4), 24); PERFORM pg_temp.tel(a, 1, 24);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_apart(%L, %L, %L)', pg_temp.o(), a, keer)); PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_apart(%L, %L, %L)', pg_temp.o(), a, keer));
    u := pg_temp.boek(a);
    PERFORM pg_temp.eis((pg_temp.d(a)).los_van = ARRAY[keer] AND u LIKE '{%' AND pg_temp.v(4) = n + 48, 'Zelf binnen: na nee boekt hij gewoon (' || u || ')');

    -- Het kantoor boekte net. Zelf boeken mag dan pas als die levering nagekeken is.
    i := (pg_temp.regel(a, 1)).invoer_id;
    u := format('SELECT kantoor_bestelling_ontvang(%L, %L, %L::jsonb, %%L::uuid[])', pg_temp.o(), b, jsonb_build_array(jsonb_build_object('line_id', los, 'qty_received', 48)));
    PERFORM pg_temp.eis(pg_temp.als('mede', format(u, array_remove(pg_temp.geboekt(), i))) = 'fout:WV056' AND pg_temp.v(4) = n + 48 AND (SELECT qty_received = 24 FROM inkoop_order_lines WHERE id = los), 'Zelf boeken: boekte het kantoor net, dan eerst nakijken');
    PERFORM pg_temp.eis(pg_temp.als('mede', format(u, pg_temp.geboekt())) = 'received' AND pg_temp.v(4) = n + 72, 'Zelf boeken: is die nagekeken, dan komt de rest erbij en is de bestelling binnen');
    PERFORM pg_temp.eis(pg_temp.als('mede', format(u, pg_temp.geboekt())) = 'fout:WV056' AND pg_temp.v(4) = n + 72, 'Zelf boeken: wat al binnen is komt er niet nog eens bij');

    -- "Al binnen en verwerkt", zonder aantallen. En een bestelling op een andere leverancierskaart met hetzelfde product.
    INSERT INTO concept_inkoop_orders (organization_id, leverancier_id, status, window_start, window_end, sent_at, created_at) VALUES (pg_temp.o(), 1605, 'received', '2027-01-01', '2027-01-08', now() - INTERVAL '3 days', now() - INTERVAL '3 days') RETURNING id INTO b;
    INSERT INTO inkoop_order_lines (organization_id, concept_order_id, winkel_product_id, naam, qty_ordered, unit) VALUES (pg_temp.o(), b, pg_temp.p(4), 'Vast stout', 24, 'stuk');
    v := pg_temp.post('Z2', 1606, 'Z-2', CURRENT_DATE); a := (v ->> 'dossier_id')::uuid;
    PERFORM pg_temp.eis((SELECT z.verwerkt AND z.plek = 'keuken' FROM kantoor_zelf_binnen(pg_temp.o(), 1605, a) z WHERE z.ontvangst = b) AND NOT EXISTS (SELECT 1 FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a) z WHERE z.ontvangst = b), 'Zelf binnen: al binnen en verwerkt telt mee, bij die leverancier');
    PERFORM pg_temp.klaar(a, '[{"nr":1,"naam":"Vast stout","code":"91","aantal":1,"eenheid":"Tray","inhoud":24,"prijs_cents":2400,"btw_pct":21}]');
    PERFORM pg_temp.eis(EXISTS (SELECT 1 FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a) z WHERE z.ontvangst = b), 'Zelf binnen: staat er hetzelfde product op, dan ook bij een andere leverancier');
    UPDATE concept_inkoop_orders SET send_note = 'kantoorlevering:' || a WHERE id = b;
    PERFORM pg_temp.eis(NOT EXISTS (SELECT 1 FROM kantoor_zelf_binnen(pg_temp.o(), 1606, a) z WHERE z.ontvangst = b), 'Zelf binnen: is hij binnen via een levering van het kantoor, dan geen vraag');

    -- Een nalevering op een factuur die al geboekt is.
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, leverancier_naam, factuurnummer, datum) VALUES (pg_temp.o(), 'handmatig', 1605, 'Vast Brouwerij', 'K-2', '2027-01-06') RETURNING id INTO los;
    u := kantoor_telt_al(pg_temp.o(), los, 1605, 'K-2', '2027-01-06');
    PERFORM pg_temp.eis(u LIKE '%al geboekt%nalevering%' AND u NOT LIKE '%tel hem daar%' AND pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'fout:WV035', 'Nalevering: hetzelfde nummer mag niet, en de melding zegt wat wel kan (' || u || ')');
    UPDATE voorraad_invoer SET factuurnummer = 'K-2 nalevering' WHERE id = los;
    PERFORM pg_temp.eis(pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', los)) = 'rijen:1', 'Nalevering: met nalevering achter het nummer kan het');
END $$;
SELECT pg_temp.eis(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['kantoor_verschilvragen_dicht(uuid,uuid)', 'kantoor_akkoord_vervalt()', 'kantoor_boekvragen(uuid,uuid)', 'kantoor_zelf_binnen(uuid,integer,uuid)', 'kantoor_zelf_slot(uuid,integer,uuid[],uuid[])', 'kantoor_hoeveel(numeric,text,text)']) f, unnest(ARRAY['anon', 'authenticated']) r WHERE has_function_privilege(r, 'public.' || f, 'EXECUTE'))
    AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['kantoor_regel_aantal_zet(uuid,uuid,numeric)', 'kantoor_dossier_apart(uuid,uuid,uuid)', 'kantoor_dossier_al_ingevoerd(uuid,uuid,uuid)']) f, unnest(ARRAY['anon', 'service_role']) r WHERE has_function_privilege(r, 'public.' || f, 'EXECUTE')), 'Rechten: de nieuwe knoppen werken alleen met de eigen login');
SELECT pg_temp.eis((SELECT bool_and(has_function_privilege('authenticated', 'public.' || f, 'EXECUTE') AND NOT has_function_privilege('anon', 'public.' || f, 'EXECUTE')) FROM unnest(ARRAY['kantoor_bestelling_ontvang(uuid,uuid,jsonb,uuid[])', 'kantoor_ontvangst_zelf(uuid,uuid,uuid[])']) f), 'Rechten: zelf boeken kan iedereen van het bedrijf, en niemand zonder login');
SELECT pg_temp.eis(NOT EXISTS (SELECT 1 FROM unnest(ARRAY['kantoor_telling_weg(uuid,uuid)', 'kantoor_post_plaats_op(uuid,uuid,integer,text,text,text,jsonb,date)', 'kantoor_nummer_met_jaar(uuid,integer,text,uuid,date,date)', 'kantoor_factuurdatum(uuid)', 'kantoor_binnen_op(uuid)', 'kantoor_keten_blijft()', 'kantoor_levering_echt(uuid)']) f, unnest(ARRAY['anon', 'authenticated']) r
    WHERE has_function_privilege(r, 'public.' || f, 'EXECUTE')) AND NOT has_function_privilege('authenticated', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('service_role', 'public.kantoor_besluit_tik(uuid,uuid,integer)', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.kantoor_besluit_tik(uuid,uuid,integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.kantoor_dossier_terug(uuid,uuid)', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.kantoor_dossier_zelfde(uuid,uuid,uuid)', 'EXECUTE'), 'Rechten: de hulpfuncties zijn niet los aan te roepen, en boeken blijft op slot');
