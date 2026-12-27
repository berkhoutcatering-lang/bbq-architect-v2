-- Tests voor migratie 20261231090000_kantoor_opslag. Alleen op de lokale
-- test-Postgres; zie draai.sh. Alle gegevens verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;
-- Voert q uit als eigenaar, medewerker, vreemde of server. Geeft het antwoord als tekst, of 'fout:<code>'.
CREATE OR REPLACE FUNCTION pg_temp.als(wie TEXT, q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', CASE wie WHEN 'baas' THEN '00000000-0000-0000-0000-0000000004f1' WHEN 'mede' THEN '00000000-0000-0000-0000-0000000004f2'
        WHEN 'vreemd' THEN '00000000-0000-0000-0000-0000000004f3' ELSE '' END, true);
    PERFORM set_config('role', CASE wie WHEN 'server' THEN 'service_role' ELSE 'authenticated' END, true);
    BEGIN EXECUTE q INTO v; EXCEPTION WHEN OTHERS THEN v := 'fout:' || SQLSTATE; END;
    PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v;
END $$;
CREATE TEMP TABLE w (k TEXT PRIMARY KEY, v TEXT);
CREATE OR REPLACE FUNCTION pg_temp.o() RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT '00000000-0000-0000-0000-0000000004a0'::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.post(bericht TEXT, h TEXT, leesbaar BOOLEAN DEFAULT true) RETURNS JSONB LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format($q$SELECT kantoor_post_ontvang(%L, %L, 'mail', 'factuur@brouwerij.test', '2026-12-22 08:00+01', 'factuur.pdf', 'pdf', %L, %L, 'mail:1')$q$, pg_temp.o(), bericht, h, leesbaar))::jsonb $$;
CREATE OR REPLACE FUNCTION pg_temp.plaats(post TEXT, lev INT, nr TEXT, taken TEXT DEFAULT '[{"taak_id":"LEES-02","team":"T03"},{"taak_id":"LEES-05","team":"T03","voorgangers":["LEES-02"]}]') RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format('SELECT kantoor_post_plaats(%L, %L, %L, %L, NULL, ''inkoopfactuur'', %L)', pg_temp.o(), post, lev, nr, taken)) $$;
CREATE OR REPLACE FUNCTION pg_temp.taak(dossier TEXT, t TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT id FROM kantoor_opdrachten WHERE dossier_id = dossier::uuid AND taak_id = t ORDER BY versie DESC LIMIT 1 $$;
CREATE OR REPLACE FUNCTION pg_temp.st(id UUID) RETURNS TEXT LANGUAGE sql AS $$ SELECT taakstatus FROM kantoor_opdrachten o WHERE o.id = st.id $$;
CREATE OR REPLACE FUNCTION pg_temp.zet(id UUID, van TEXT, naar TEXT, wie TEXT, extra TEXT DEFAULT '') RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format('SELECT kantoor_taak_zet(%L, %L, %L, %L, %L%s)', pg_temp.o(), id, van, naar, wie, extra)) $$;
-- Zoals live: de server mag alles op de bestaande tabellen, behalve wat de migratie afneemt.
GRANT SELECT, INSERT, UPDATE, DELETE ON kantoor_opdrachten, kantoor_keuzes TO service_role; GRANT SELECT, INSERT, UPDATE ON kantoor_dossiers, kantoor_dossier_bronnen TO service_role;
-- Een taak tot aan controle brengen en er een besluit van maken.
CREATE OR REPLACE FUNCTION pg_temp.vraag(id UUID, voorstel TEXT DEFAULT '{"aantal":24}', waarschuwing TEXT DEFAULT NULL) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_temp.zet(id, 'gereed', 'bezig', 'rol'); PERFORM pg_temp.zet(id, 'bezig', 'controle_nodig', 'rol');
    RETURN pg_temp.als('server', format('SELECT kantoor_besluit_vraag(%L, %L, ''boek'', ''voorraad'', ''Boek 24?'', %L, %L, ''vandaag'')', pg_temp.o(), id, voorstel, waarschuwing));
END $$;
CREATE OR REPLACE FUNCTION pg_temp.kies(wie TEXT, keuze TEXT, versie INT, wat TEXT, reden TEXT DEFAULT NULL) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(wie, format('SELECT kantoor_besluit_kies(%L, %L, %L, %L, %L)', pg_temp.o(), keuze, versie, wat, reden)) $$;
CREATE OR REPLACE FUNCTION pg_temp.srv(f TEXT, id UUID, extra TEXT DEFAULT '') RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format('SELECT %s(%L, %L%s)', f, pg_temp.o(), id, extra)) $$;

INSERT INTO organizations (id, name) VALUES (pg_temp.o(), 'Opslag'), ('00000000-0000-0000-0000-0000000004b0', 'Ander');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    (pg_temp.o(), '00000000-0000-0000-0000-0000000004f1', 'Admin', 'active'), (pg_temp.o(), '00000000-0000-0000-0000-0000000004f2', 'Medewerker', 'active'),
    ('00000000-0000-0000-0000-0000000004b0', '00000000-0000-0000-0000-0000000004f3', 'Admin', 'active');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (1401, pg_temp.o(), 'Opslag Brouwerij');


-- ── Post ──
INSERT INTO w SELECT 'p1', pg_temp.post('m1', 'h1')->>'id';
SELECT pg_temp.eis((SELECT v IS NOT NULL FROM w WHERE k = 'p1'), 'Post: een bijlage wordt bewaard');
INSERT INTO w SELECT 'p1b', pg_temp.post('m1', 'h1')::text;
SELECT pg_temp.eis((SELECT v::jsonb->>'id' = (SELECT v FROM w WHERE k = 'p1') AND v::jsonb->>'nieuw' = 'false' FROM w WHERE k = 'p1b') AND (SELECT count(*) = 1 FROM kantoor_post WHERE bericht_id = 'm1'), 'Post: dezelfde mail opnieuw geeft niets nieuws');
SELECT pg_temp.eis(pg_temp.post('m1', 'h2')->>'nieuw' = 'true', 'Post: een ander bestand in dezelfde mail is een nieuw stuk');
INSERT INTO w SELECT 'kapot', pg_temp.post('m2', 'h3', false)->>'id';
SELECT pg_temp.eis((SELECT status = 'onleesbaar' FROM kantoor_post WHERE id = (SELECT v::uuid FROM w WHERE k = 'kapot')) AND pg_temp.post('m2', 'h3', true)->>'leesbaar' = 'false' AND pg_temp.plaats((SELECT v FROM w WHERE k = 'kapot'), 1401, 'X') = 'fout:WV040', 'Post: een onleesbaar stuk blijft staan en komt in geen dossier');
SELECT pg_temp.eis(pg_temp.als('server', 'UPDATE kantoor_post SET naam = ''x''') LIKE 'fout:%' AND pg_temp.als('server', 'DELETE FROM kantoor_post') LIKE 'fout:%', 'Post: de server wijzigt of wist geen post');
SELECT pg_temp.eis(pg_temp.als('mede', 'SELECT count(*) FROM kantoor_post') = 'fout:42501' AND pg_temp.als('mede', 'SELECT count(*) FROM kantoor_logboek') = 'fout:42501', 'Post: een medewerker leest geen post en geen logboek');
SELECT pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_post_ontvang(%L, ''m3'', ''mail'', ''a@b.test'', now(), ''x.pdf'', ''pdf'', '' '', true, NULL)', pg_temp.o())) LIKE 'fout:%', 'Post: zonder bestandskenmerk wordt niets bewaard');

-- ── Dossier en taken ──
INSERT INTO w SELECT 'r1', pg_temp.plaats((SELECT v FROM w WHERE k = 'p1'), 1401, 'F 100');
INSERT INTO w SELECT 'd1', (SELECT v::jsonb->>'dossier_id' FROM w WHERE k = 'r1');
SELECT pg_temp.eis((SELECT v::jsonb->>'taken' = '2' AND v::jsonb->>'status' = 'open' FROM w WHERE k = 'r1'), 'Taken: een open dossier krijgt zijn taken');
SELECT pg_temp.eis(pg_temp.plaats((SELECT v FROM w WHERE k = 'p1'), 1401, 'F 100')::jsonb->>'taken' = '0', 'Taken: hetzelfde stuk opnieuw geeft geen nieuwe taken');
INSERT INTO w SELECT 'p4', pg_temp.post('m4', 'h4')->>'id';
INSERT INTO w SELECT 'r4', pg_temp.plaats((SELECT v FROM w WHERE k = 'p4'), 1401, 'f100');
SELECT pg_temp.eis((SELECT v::jsonb->>'taken' = '0' AND v::jsonb->>'dossier_id' = (SELECT v FROM w WHERE k = 'd1') FROM w WHERE k = 'r4')
    AND (SELECT count(*) = 2 FROM kantoor_opdrachten WHERE dossier_id = (SELECT v::uuid FROM w WHERE k = 'd1')), 'Taken: de UBL met het nummer anders getypt komt in hetzelfde dossier, zonder dubbele taken');
INSERT INTO w SELECT 'p5', pg_temp.post('m5', 'h5')->>'id';
INSERT INTO w SELECT 'r2', pg_temp.plaats((SELECT v FROM w WHERE k = 'p5'), NULL, 'F200');
SELECT pg_temp.eis((SELECT v::jsonb->>'status' = 'wacht_op_leverancier' AND v::jsonb->>'taken' = '0' FROM w WHERE k = 'r2'), 'Taken: zonder bevestigde leverancier geen taken');
SELECT pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_taken_maak(%L, %L, ''[{"taak_id":"LEES-02","team":"T03"}]'')', pg_temp.o(), (SELECT v::jsonb->>'dossier_id' FROM w WHERE k = 'r2'))) = 'fout:WV020', 'Taken: een dossier dat niet open is weigert taken');
SELECT pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_taken_maak(''00000000-0000-0000-0000-0000000004b0'', %L, ''[{"taak_id":"LEES-02","team":"T03"}]'')', (SELECT v FROM w WHERE k = 'd1'))) = 'fout:P0002', 'Taken: een dossier van een andere organisatie bestaat niet');
SELECT pg_temp.eis((SELECT organization_id = pg_temp.o() AND modus = 'schaduw' AND kamer = 'T03' AND status = 'wacht' FROM kantoor_opdrachten WHERE id = pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'LEES-02')), 'Taken: een taak staat in schaduw op het bord');

INSERT INTO w SELECT 't1', pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'LEES-02')::text;
INSERT INTO w SELECT 't2', pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'LEES-05')::text;
CREATE OR REPLACE FUNCTION pg_temp.u(s TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT v::uuid FROM w WHERE k = s $$;
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t2'), 'gereed', 'bezig', 'rol') = 'fout:WV042', 'Taken: een taak start niet voordat zijn voorganger klaar is');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'gereed', 'bezig', 'reviewer') = 'fout:WV041', 'Taken: de verkeerde rol mag een stap niet zetten');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'gereed', 'bevestigd', 'rol') = 'fout:WV041', 'Taken: een stap overslaan mag niet');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'gereed', 'overgeslagen', 'manager') = 'fout:WV043', 'Taken: overslaan vraagt een reden');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'gereed', 'bezig', 'rol') = 'bezig', 'Taken: de rol start');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'gereed', 'bezig', 'rol') = 'fout:WV044', 'Taken: twee starters tegelijk, de tweede krijgt nee');
SELECT pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_taak_zet(''00000000-0000-0000-0000-0000000004b0'', %L, ''bezig'', ''controle_nodig'', ''rol'')', pg_temp.u('t1'))) = 'fout:P0002', 'Taken: een taak van een andere organisatie bestaat niet');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'bezig', 'controle_nodig', 'rol', ', ''{"regels":3}''') = 'controle_nodig' AND pg_temp.zet(pg_temp.u('t1'), 'controle_nodig', 'teruggestuurd', 'reviewer') = 'fout:WV043', 'Taken: terugsturen vraagt een reden');
SELECT pg_temp.zet(pg_temp.u('t1'), 'controle_nodig', 'teruggestuurd', 'reviewer', ', NULL, NULL, ''datum ontbreekt''');
SELECT pg_temp.eis((SELECT poging = 1 AND fout = 'datum ontbreekt' AND uitkomst = '{"regels":3}' FROM kantoor_opdrachten WHERE id = pg_temp.u('t1')), 'Taken: reden en resultaat staan bij de taak');
DO $$ BEGIN FOR i IN 1..2 LOOP
    PERFORM pg_temp.zet(pg_temp.u('t1'), 'teruggestuurd', 'bezig', 'manager'); PERFORM pg_temp.zet(pg_temp.u('t1'), 'bezig', 'controle_nodig', 'rol');
    PERFORM pg_temp.zet(pg_temp.u('t1'), 'controle_nodig', 'teruggestuurd', 'reviewer', ', NULL, NULL, ''nog niet goed'''); END LOOP; END $$;
SELECT pg_temp.eis((SELECT poging = 3 FROM kantoor_opdrachten WHERE id = pg_temp.u('t1')) AND pg_temp.zet(pg_temp.u('t1'), 'teruggestuurd', 'bezig', 'manager') = 'fout:WV045', 'Taken: na drie pogingen stopt het');
SELECT pg_temp.zet(pg_temp.u('t1'), 'teruggestuurd', 'mens_nodig', 'manager');
SELECT pg_temp.eis((SELECT taakstatus = 'mens_nodig' AND status = 'wacht_op_jou' FROM kantoor_opdrachten WHERE id = pg_temp.u('t1')), 'Taken: daarna is een mens aan zet, ook op het bord');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t1'), 'mens_nodig', 'controle_nodig', 'mens') = 'fout:WV043', 'Taken: een mens-stap zonder naam telt niet');
SELECT pg_temp.zet(pg_temp.u('t1'), 'mens_nodig', 'controle_nodig', 'mens', ', NULL, NULL, NULL, ''00000000-0000-0000-0000-0000000004f2''');
SELECT pg_temp.zet(pg_temp.u('t1'), 'controle_nodig', 'bevestigd', 'reviewer');
SELECT pg_temp.eis((SELECT door = '00000000-0000-0000-0000-0000000004f2' FROM kantoor_logboek WHERE opdracht_id = pg_temp.u('t1') AND wie = 'mens'), 'Logboek: wie het met de hand deed staat erbij');
SELECT pg_temp.eis((SELECT count(*) = 13 AND bool_and(organization_id = pg_temp.o()) FROM kantoor_logboek WHERE opdracht_id = pg_temp.u('t1')), 'Logboek: elke geslaagde stap één regel, geweigerde stappen geen');
SELECT pg_temp.eis(pg_temp.als('server', 'UPDATE kantoor_logboek SET wie = ''x''') LIKE 'fout:%' AND pg_temp.als('server', 'DELETE FROM kantoor_logboek') LIKE 'fout:%' AND pg_temp.als('server', 'TRUNCATE kantoor_logboek') LIKE 'fout:%', 'Logboek: alleen aanvullen, nooit wijzigen of wissen');
SELECT pg_temp.eis((SELECT count(*) = 0 FROM information_schema.columns WHERE table_name = 'kantoor_logboek' AND data_type IN ('jsonb', 'json')), 'Logboek: er is geen plek voor de inhoud van een document');
SELECT pg_temp.eis(pg_temp.als('server', format('UPDATE kantoor_opdrachten SET taakstatus = ''goedgekeurd'' WHERE id = %L', pg_temp.u('t2'))) = 'fout:42501'
    AND pg_temp.als('server', format('DELETE FROM kantoor_opdrachten WHERE id = %L', pg_temp.u('t2'))) = 'fout:42501', 'Taken: buiten de functies om wijzigen of wissen mag niet');
SELECT pg_temp.eis(pg_temp.als('server', format('INSERT INTO kantoor_opdrachten (organization_id, kamer, wie, onderwerp) VALUES (%L, ''kelder'', ''manager'', ''los'') RETURNING kamer', pg_temp.o())) = 'kelder'
    AND pg_temp.als('server', 'UPDATE kantoor_opdrachten SET status = ''klaar'' WHERE onderwerp = ''los'' RETURNING status') = 'klaar', 'Taken: het gewone bord van het hotel blijft werken');
SELECT pg_temp.eis(pg_temp.als('server', format('UPDATE kantoor_opdrachten SET taak_id = ''BON-01'', dossier_id = %L, object = ''x'', versie = 1, taakstatus = ''goedgekeurd'' WHERE onderwerp = ''los''', pg_temp.u('d1'))) = 'fout:42501', 'Taken: een gewone regel wordt niet stiekem een taak');

-- ── Besluiten ──
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t2'), 'gereed', 'bezig', 'rol') = 'bezig' AND pg_temp.zet(pg_temp.u('t2'), 'bezig', 'controle_nodig', 'rol') = 'controle_nodig', 'Taken: na de voorganger mag de volgende');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t2'), 'controle_nodig', 'akkoord_nodig', 'reviewer') = 'fout:WV041', 'Besluit: akkoord vragen kan alleen met een voorstel erbij');
SELECT pg_temp.eis(pg_temp.vraag(pg_temp.u('t2'), 'null') = 'fout:23514' AND pg_temp.als('server', format('SELECT kantoor_besluit_vraag(%L, %L, ''boek'', ''voorraad'', '' '', ''{}'', NULL, ''later'')', pg_temp.o(), pg_temp.u('t2'))) = 'fout:23514', 'Besluit: een leeg voorstel of een lege vraag komt niet op de lijst');
INSERT INTO w SELECT 'b1', pg_temp.vraag(pg_temp.u('t2'));
SELECT pg_temp.eis((SELECT vraag = 'Boek 24?' AND versie = 1 AND gekozen IS NULL AND datum IS NULL AND urgentie = 'vandaag' FROM kantoor_keuzes WHERE id = pg_temp.u('b1')) AND pg_temp.st(pg_temp.u('t2')) = 'akkoord_nodig', 'Besluit: het voorstel staat op de ene lijst');
SELECT pg_temp.eis(pg_temp.kies('mede', (SELECT v FROM w WHERE k = 'b1'), 1, 'goedkeuren') = 'fout:42501' AND pg_temp.kies('vreemd', (SELECT v FROM w WHERE k = 'b1'), 1, 'goedkeuren') = 'fout:42501' AND pg_temp.kies('server', (SELECT v FROM w WHERE k = 'b1'), 1, 'goedkeuren') = 'fout:42501', 'Besluit: medewerker, vreemde en server kunnen niet voor Mathijs beslissen');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t2'), 'akkoord_nodig', 'goedgekeurd', 'mathijs') = 'fout:WV041' AND pg_temp.zet(pg_temp.u('t2'), 'akkoord_nodig', 'goedgekeurd', 'regel') = 'fout:WV041', 'Besluit: de server kan zich niet uitgeven voor Mathijs');
SELECT pg_temp.eis(pg_temp.als('server', format('UPDATE kantoor_keuzes SET gekozen = ''A'' WHERE id = %L', pg_temp.u('b1'))) = 'fout:42501' AND pg_temp.als('server', format('UPDATE kantoor_keuzes SET voorstel = ''{"aantal":99}'' WHERE id = %L', pg_temp.u('b1'))) = 'fout:42501', 'Besluit: niemand past een voorstel of keuze stil aan');
SELECT pg_temp.eis(pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b1'), 2, 'goedkeuren')::jsonb->>'reden' = 'veranderd', 'Besluit: een tik voor een andere versie telt niet');
SELECT pg_temp.eis(pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b1'), 1, 'afwijzen', ' ')::jsonb->>'reden' = 'reden_nodig', 'Besluit: afwijzen vraagt een reden');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2')) = 'fout:WV046', 'Besluit: zonder akkoord wordt niets uitgevoerd');

INSERT INTO w SELECT 'n2', pg_temp.srv('kantoor_besluit_wijzig', pg_temp.u('t2'), ', ''Boek 20?'', ''{"aantal":20}'', ''4 te weinig''');
INSERT INTO w SELECT 't2b', (SELECT v::jsonb->>'opdracht_id' FROM w WHERE k = 'n2');
INSERT INTO w SELECT 'b2', (SELECT v::jsonb->>'besluit_id' FROM w WHERE k = 'n2');
SELECT pg_temp.eis(pg_temp.st(pg_temp.u('t2')) = 'verouderd' AND pg_temp.st(pg_temp.u('t2b')) = 'akkoord_nodig' AND (SELECT versie = 2 AND waarschuwing = '4 te weinig' FROM kantoor_keuzes WHERE id = pg_temp.u('b2')) AND (SELECT vraag = 'Boek 24?' FROM kantoor_keuzes WHERE id = pg_temp.u('b1')), 'Besluit: een nieuw voorstel is een nieuwe versie, de oude blijft leesbaar');
SELECT pg_temp.eis(pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b1'), 1, 'goedkeuren')::jsonb->>'reden' = 'veranderd', 'Besluit: een tik op het oude voorstel telt niet meer');
SELECT pg_temp.eis(pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b2'), 2, 'goedkeuren')::jsonb->>'ok' = 'true' AND pg_temp.st(pg_temp.u('t2b')) = 'goedgekeurd', 'Besluit: de eigenaar keurt goed');
SELECT pg_temp.eis((SELECT gekozen = 'A' AND gekozen_door = '00000000-0000-0000-0000-0000000004f1' AND gekozen_at IS NOT NULL FROM kantoor_keuzes WHERE id = pg_temp.u('b2')), 'Besluit: wie en wanneer staat erbij');
SELECT pg_temp.eis(pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b2'), 2, 'afwijzen', 'toch niet')::jsonb->>'reden' = 'al_beslist', 'Besluit: een tweede tik verandert niets');

-- ── Uitvoeren: precies één keer ──
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV026' AND pg_temp.st(pg_temp.u('t2b')) = 'goedgekeurd', 'Uitvoeren: in schaduw wordt niets uitgevoerd');
UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV026', 'Uitvoeren: een akkoord uit de schaduwtijd wordt nooit alsnog uitgevoerd');
UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = pg_temp.u('d1');
UPDATE kantoor_dossiers SET status = 'gestopt' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV020', 'Uitvoeren: een gestopt dossier voert niets uit');
UPDATE kantoor_dossiers SET status = 'open' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV026', 'Uitvoeren: ook met het dossier op echt telt een akkoord uit de schaduwtijd niet');
-- Opnieuw vragen, akkoord in echt, dan de schakelaar uit en weer aan: weer niet.
CREATE OR REPLACE FUNCTION pg_temp.opnieuw() RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE r JSONB;
BEGIN
    r := pg_temp.srv('kantoor_besluit_wijzig', pg_temp.u('t2b'), ', ''Boek 20?'', ''{"aantal":20}''')::jsonb;
    UPDATE w SET v = r->>'opdracht_id' WHERE k = 't2b'; UPDATE w SET v = r->>'besluit_id' WHERE k = 'b2';
    PERFORM pg_temp.kies('baas', r->>'besluit_id', (SELECT versie FROM kantoor_keuzes WHERE id = (r->>'besluit_id')::uuid), 'goedkeuren');
END $$;
SELECT pg_temp.opnieuw();
UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'levering'; UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV026' AND pg_temp.st(pg_temp.u('t2b')) = 'goedgekeurd', 'Uitvoeren: na uit en weer aan telt een oud akkoord niet meer');
-- De schakelaar staat op echt, maar dit ene dossier nog op schaduw: ook dat akkoord telt later niet.
UPDATE kantoor_dossiers SET modus = 'schaduw' WHERE id = pg_temp.u('d1');
SELECT pg_temp.opnieuw();
UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV026', 'Uitvoeren: akkoord op een schaduwdossier telt niet, ook niet met de schakelaar op echt');
SELECT pg_temp.opnieuw();
UPDATE kantoor_dossiers SET modus = 'schaduw' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV026', 'Uitvoeren: een dossier dat terug naar schaduw ging voert niets uit');
UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = pg_temp.u('d1');
UPDATE kantoor_dossiers SET hoort_bij = (SELECT (v::jsonb->>'dossier_id')::uuid FROM w WHERE k = 'r2') WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV025', 'Uitvoeren: een factuur die aan een levering hangt boekt niet zelf');
UPDATE kantoor_dossiers SET hoort_bij = NULL WHERE id = pg_temp.u('d1');
INSERT INTO w SELECT 's1', pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b'));
SELECT pg_temp.eis((SELECT v::jsonb->'voorstel' = '{"aantal":20}' AND v::jsonb->>'besluit_id' = (SELECT v FROM w WHERE k = 'b2') FROM w WHERE k = 's1') AND pg_temp.st(pg_temp.u('t2b')) = 'uitvoering_onzeker', 'Uitvoeren: krijgt precies het goedgekeurde voorstel en staat meteen op onzeker');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b')) = 'fout:WV046', 'Uitvoeren: een tweede start krijgt nee');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_wijzig', pg_temp.u('t2b'), ', ''Boek 10?'', ''{"aantal":10}''') = 'fout:WV047' AND pg_temp.zet(pg_temp.u('t2b'), 'uitvoering_onzeker', 'verouderd', 'registerbeheerder') = 'fout:WV041', 'Uitvoeren: zolang het onzeker is verandert het voorstel niet');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_teruggelezen', pg_temp.u('t2b'), ', false, ''{"stand":0}''') = 'fout:WV048', 'Uitvoeren: niet gebeurd zeggen terwijl hij misschien nog loopt mag niet');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_klaar', pg_temp.u('t2b'), format(', %L, ''{"na":20}''', gen_random_uuid())) = 'fout:WV046', 'Uitvoeren: alleen de starter zelf meldt klaar');
UPDATE kantoor_opdrachten SET uitvoering_at = now() - interval '16 minutes' WHERE id = pg_temp.u('t2b');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_teruggelezen', pg_temp.u('t2b'), ', false, NULL') = 'fout:WV043', 'Uitvoeren: teruglezen vraagt bewijs');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_teruggelezen', pg_temp.u('t2b'), ', false, ''{"stand":0}''') = 'goedgekeurd', 'Uitvoeren: niet gebeurd, dan alleen terug naar goedgekeurd');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_klaar', pg_temp.u('t2b'), format(', %L, ''{"na":20}''', (SELECT v::jsonb->>'uitvoering' FROM w WHERE k = 's1'))) = 'fout:WV046', 'Uitvoeren: een late melding van de oude start telt niet meer');
INSERT INTO w SELECT 's2', pg_temp.srv('kantoor_besluit_start', pg_temp.u('t2b'));
SELECT pg_temp.eis((SELECT a.v::jsonb->>'besluit_id' = b.v::jsonb->>'besluit_id' AND a.v::jsonb->>'uitvoering' <> b.v::jsonb->>'uitvoering' FROM w a, w b WHERE a.k = 's1' AND b.k = 's2'), 'Uitvoeren: opnieuw starten houdt dezelfde vaste sleutel');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_klaar', pg_temp.u('t2b'), format(', %L, NULL', (SELECT v::jsonb->>'uitvoering' FROM w WHERE k = 's2'))) = 'fout:WV043', 'Uitvoeren: klaar zonder bewijs telt niet');
SELECT pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_taken_maak(%L, %L, ''[{"taak_id":"LEES-05","team":"T03","versie":9}]'')', pg_temp.o(), pg_temp.u('d1'))) = '0', 'Taken: een tweede versie naast de eerste maken kan niet');
SELECT pg_temp.eis(pg_temp.als('server', format('DELETE FROM kantoor_dossiers WHERE id = %L', pg_temp.u('d1'))) = 'fout:42501' AND pg_temp.als('server', 'DELETE FROM kantoor_dossier_bronnen') = 'fout:42501'
    AND pg_temp.als('server', 'TRUNCATE kantoor_keuzes') = 'fout:42501' AND pg_temp.als('server', 'TRUNCATE kantoor_opdrachten CASCADE') = 'fout:42501', 'Historie: de server wist geen dossier, bron, taak of besluit');
DO $$ BEGIN DELETE FROM kantoor_opdrachten WHERE id = pg_temp.u('t1'); RAISE EXCEPTION 'MISLUKT: Historie: een taak met logboek is te wissen'; EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'GESLAAGD: Historie: een taak met een logboek kan niet weg, ook niet voor de beheerder'; END $$;
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_klaar', pg_temp.u('t2b'), format(', %L, ''{}''', (SELECT v::jsonb->>'uitvoering' FROM w WHERE k = 's2'))) = 'fout:WV043', 'Uitvoeren: leeg bewijs is geen bewijs');
-- Een andere organisatie komt nergens bij.
CREATE OR REPLACE FUNCTION pg_temp.ander(f TEXT, extra TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als('server', format('SELECT %s(''00000000-0000-0000-0000-0000000004b0'', %L%s)', f, pg_temp.u('t2b'), extra)) $$;
SELECT pg_temp.eis(pg_temp.ander('kantoor_besluit_vraag', ', ''a'', ''b'', ''c'', ''{}'', NULL, ''later''') = 'fout:P0002' AND pg_temp.ander('kantoor_besluit_wijzig', ', ''c'', ''{}''') = 'fout:P0002' AND pg_temp.ander('kantoor_besluit_start', '') = 'fout:P0002'
    AND pg_temp.ander('kantoor_besluit_klaar', ', gen_random_uuid(), ''{"a":1}''') = 'fout:P0002' AND pg_temp.ander('kantoor_besluit_teruggelezen', ', true, ''{"a":1}''') = 'fout:P0002', 'Uitvoeren: een andere organisatie komt bij geen enkele stap');
SELECT pg_temp.eis(pg_temp.als('vreemd', format('SELECT kantoor_besluit_kies(''00000000-0000-0000-0000-0000000004b0'', %L, 5, ''goedkeuren'')', pg_temp.u('b2'))) = 'fout:P0002' AND pg_temp.als('server', format('SELECT kantoor_post_plaats(''00000000-0000-0000-0000-0000000004b0'', %L, NULL, ''X'', NULL, ''inkoopfactuur'', ''[]'')', pg_temp.u('p1'))) = 'fout:P0002', 'Besluit en post: ook niet met de eigen organisatie als dekmantel');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_klaar', pg_temp.u('t2b'), format(', %L, ''{"na":20}''', (SELECT v::jsonb->>'uitvoering' FROM w WHERE k = 's2'))) = 'uitgevoerd', 'Uitvoeren: klaar met bewijs');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_wijzig', pg_temp.u('t2b'), ', ''Boek 10?'', ''{}''') = 'fout:WV047' AND pg_temp.zet(pg_temp.u('t2b'), 'uitgevoerd', 'verouderd', 'registerbeheerder') = 'fout:WV041', 'Uitvoeren: wat gebeurd is wordt niet meer gewijzigd of verouderd');
SELECT pg_temp.eis(pg_temp.zet(pg_temp.u('t2b'), 'uitgevoerd', 'bevestigd', 'standlezer') = 'fout:WV043' AND pg_temp.zet(pg_temp.u('t2b'), 'uitgevoerd', 'bevestigd', 'standlezer', ', NULL, ''{"gelezen":20}''') = 'bevestigd', 'Uitvoeren: dicht pas na teruglezen met bewijs');
SELECT pg_temp.eis((SELECT bewijs->'uitgevoerd' = '{"na":20}' AND bewijs->'bevestigd' = '{"gelezen":20}' FROM kantoor_opdrachten WHERE id = pg_temp.u('t2b')), 'Uitvoeren: het eerdere bewijs blijft bewaard');

-- Terugsturen, opnieuw voorstellen, afwijzen; en onzeker maar wel gebeurd.
SELECT pg_temp.als('server', format('SELECT kantoor_taken_maak(%L, %L, ''[{"taak_id":"ART-02","team":"T03"},{"taak_id":"ART-04","team":"T03","object":"regel:1"},{"taak_id":"BON-01","team":"T03","gereed":false}]'')', pg_temp.o(), pg_temp.u('d1')));
INSERT INTO w SELECT 't3', pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'ART-02')::text;
INSERT INTO w SELECT 'b3', pg_temp.vraag(pg_temp.u('t3'));
SELECT pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b3'), 1, 'terugsturen', 'verkeerd bier');
SELECT pg_temp.eis((SELECT fout = 'verkeerd bier' AND taakstatus = 'teruggestuurd' FROM kantoor_opdrachten WHERE id = pg_temp.u('t3')) AND (SELECT gekozen = 'B' AND reden = 'verkeerd bier' FROM kantoor_keuzes WHERE id = pg_temp.u('b3')), 'Besluit: terugsturen gaat met reden naar de taak die het maakte');
SELECT pg_temp.zet(pg_temp.u('t3'), 'teruggestuurd', 'bezig', 'manager'); SELECT pg_temp.zet(pg_temp.u('t3'), 'bezig', 'controle_nodig', 'rol');
INSERT INTO w SELECT 'b4', pg_temp.vraag(pg_temp.u('t3'));
SELECT pg_temp.eis((SELECT versie = 2 FROM kantoor_keuzes WHERE id = pg_temp.u('b4')) AND pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b3'), 1, 'goedkeuren')::jsonb->>'reden' = 'veranderd', 'Besluit: het verbeterde voorstel is versie 2, het oude telt niet meer');
SELECT pg_temp.eis(pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b4'), 2, 'goedkeuren')::jsonb->>'ok' = 'true', 'Besluit: versie 2 goedkeuren kan');
UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_teruggelezen', pg_temp.u('t3'), ', false, ''{"a":1}''') = 'fout:WV044', 'Uitvoeren: teruglezen kan alleen als er iets onzeker is');
INSERT INTO w SELECT 'n5', pg_temp.srv('kantoor_besluit_wijzig', pg_temp.u('t3'), ', ''Anders?'', ''{"aantal":5}''');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t3')) = 'fout:WV046' AND pg_temp.srv('kantoor_besluit_start', (SELECT (v::jsonb->>'opdracht_id')::uuid FROM w WHERE k = 'n5')) = 'fout:WV046', 'Besluit: verandert het voorstel na akkoord, dan vervalt het akkoord');
SELECT pg_temp.kies('baas', (SELECT v::jsonb->>'besluit_id' FROM w WHERE k = 'n5'), 3, 'afwijzen', 'niet nodig');
SELECT pg_temp.eis(pg_temp.st((SELECT (v::jsonb->>'opdracht_id')::uuid FROM w WHERE k = 'n5')) = 'afgewezen' AND (SELECT gekozen = 'C' FROM kantoor_keuzes WHERE id = (SELECT (v::jsonb->>'besluit_id')::uuid FROM w WHERE k = 'n5')), 'Besluit: afwijzen sluit het');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_wijzig', (SELECT (v::jsonb->>'opdracht_id')::uuid FROM w WHERE k = 'n5'), ', ''Toch?'', ''{}''') = 'fout:WV047', 'Besluit: een afgewezen voorstel komt niet via een omweg terug');
INSERT INTO w SELECT 't4', pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'ART-04')::text;
INSERT INTO w SELECT 'b5', pg_temp.vraag(pg_temp.u('t4'));
SELECT pg_temp.eis((SELECT object = 'regel:1' FROM kantoor_opdrachten WHERE id = pg_temp.u('t4')) AND (SELECT taakstatus = 'wacht_op_bron' FROM kantoor_opdrachten WHERE id = pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'BON-01')), 'Taken: een taak per regel, en een taak die op invoer wacht');
SELECT pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b5'), 1, 'goedkeuren'); SELECT pg_temp.srv('kantoor_besluit_start', pg_temp.u('t4'));
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_teruggelezen', pg_temp.u('t4'), ', true, ''{"stand":24}''') = 'uitgevoerd', 'Uitvoeren: teruglezen toont dat het gebeurd is, dan niet nog eens');
SELECT pg_temp.eis((SELECT bool_and(taakstatus <> 'goedgekeurd') FROM kantoor_opdrachten WHERE dossier_id = pg_temp.u('d1')), 'Uitvoeren: er staat niets goedgekeurds open dat nog eens kan');

-- ── De ochtendlijst blijft zoals hij was ──
INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan) VALUES (pg_temp.o(), 'drank', 'test', '00000000-0000-0000-0000-0000000004c1', 'ochtend', 'wacht_op_jou', '{}');
SELECT pg_temp.eis(pg_temp.als('server', format('INSERT INTO kantoor_keuzes (organization_id, datum, positie, keten_id, vraag, opties) SELECT %L, ''2026-12-22'', 1, id, ''Oud?'', ''[]'' FROM kantoor_ketens WHERE titel = ''ochtend'' RETURNING positie', pg_temp.o())) = '1'
    AND pg_temp.als('server', 'UPDATE kantoor_keuzes SET gekozen = ''B'' WHERE vraag = ''Oud?'' RETURNING gekozen') = 'B', 'Ochtendlijst: maken en kiezen werkt zoals voorheen');
SELECT pg_temp.eis(pg_temp.als('server', format('INSERT INTO kantoor_keuzes (organization_id, vraag, opties) VALUES (%L, ''half'', ''[]'')', pg_temp.o())) = 'fout:23514', 'Ochtendlijst: een halve regel wordt nog steeds geweigerd');
SELECT pg_temp.eis(pg_temp.als('server', format('INSERT INTO kantoor_keuzes (organization_id, opdracht_id, vraag, opties, actie, bestemming, voorstel, versie, urgentie, gekozen) VALUES (%L, %L, ''nep'', ''[]'', ''boek'', ''voorraad'', ''{}'', 9, ''later'', ''A'')', pg_temp.o(), pg_temp.u('t4'))) = 'fout:42501', 'Besluit: de server maakt geen besluit buiten de functie om');
SELECT pg_temp.eis((SELECT bool_and(CASE WHEN p.proname IN ('kantoor_besluit_kies', 'kantoor_besluit_tik') THEN has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
        WHEN p.proname IN ('kantoor_taak_pak', 'kantoor_taak_mag_starten', 'kantoor_taak_stap', 'kantoor_overgang_mag', 'kantoor_alleen_functie', 'kantoor_besluit_rij') THEN NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
        ELSE has_function_privilege('service_role', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') END AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')) AND count(*) = 19
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^kantoor_(post_|taken_|taak_|besluit_|overgang_|alleen_functie|logboek_)'), 'Rechten: elke functie alleen voor wie hem nodig heeft');

-- Voorgangers: ontbreekt er een, is er een nog bezig, of is een oude versie vervallen.
SELECT pg_temp.als('server', format('SELECT kantoor_taken_maak(%L, %L, ''[{"taak_id":"REGEL-01","team":"T03","voorgangers":["REGEL-99"]},{"taak_id":"REGEL-02","team":"T03","voorgangers":["LEES-02","BON-01"]},{"taak_id":"REGEL-03","team":"T03","voorgangers":["LEES-05"]},{"taak_id":"REGEL-04","team":"T03","voorgangers":["REGEL-05"]},{"taak_id":"REGEL-05","team":"T03","object":"a"},{"taak_id":"REGEL-05","team":"T03","object":"b"}]'')', pg_temp.o(), pg_temp.u('d1')));
CREATE OR REPLACE FUNCTION pg_temp.begin(t TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.zet(pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), t), 'gereed', 'bezig', 'rol') $$;
SELECT pg_temp.eis((SELECT object = 'factuur' FROM kantoor_opdrachten WHERE id = pg_temp.taak((SELECT v FROM w WHERE k = 'd1'), 'REGEL-01')), 'Taken: het object hangt niet aan het factuurnummer, zodat een ander nummer geen dubbele taken geeft');
SELECT pg_temp.eis(pg_temp.begin('REGEL-01') = 'fout:WV042', 'Voorganger: bestaat hij niet, dan start de taak niet');
SELECT pg_temp.eis(pg_temp.begin('REGEL-02') = 'fout:WV042', 'Voorganger: allemaal klaar, niet een van de twee');
SELECT pg_temp.eis((SELECT array_agg(taak_id ORDER BY taak_id) = ARRAY['REGEL-03', 'REGEL-05', 'REGEL-05'] FROM kantoor_taken_startbaar(pg_temp.o(), ARRAY['REGEL-01', 'REGEL-02', 'REGEL-03', 'REGEL-04', 'REGEL-05'])), 'Startbaar: alleen taken waarvan elke voorganger klaar is');
INSERT INTO kantoor_opdrachten (organization_id, kamer, wie, onderwerp, dossier_id, object, taak_id, versie, taakstatus, created_at)
    SELECT pg_temp.o(), 'T03', 'manager', 'blijft liggen', pg_temp.u('d1'), 'oud' || i, 'OUD-01', 1, 'gereed', now() - interval '1 year' FROM generate_series(1, 250) i;
SELECT pg_temp.eis((SELECT array_agg(taak_id) = ARRAY['REGEL-03'] FROM kantoor_taken_startbaar(pg_temp.o(), ARRAY['REGEL-03'])), 'Startbaar: taken die blijven liggen verdringen ander werk niet');
SELECT pg_temp.eis((SELECT count(*) = 200 FROM kantoor_taken_startbaar(pg_temp.o(), ARRAY['OUD-01'])), 'Startbaar: hooguit 200 per keer');
DELETE FROM kantoor_opdrachten WHERE taak_id = 'OUD-01';
SELECT pg_temp.eis((SELECT count(*) = 0 FROM kantoor_taken_startbaar('00000000-0000-0000-0000-0000000004b0', ARRAY['REGEL-03'])), 'Startbaar: niets van een andere organisatie');
UPDATE kantoor_dossiers SET status = 'gestopt' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis((SELECT count(*) = 0 FROM kantoor_taken_startbaar(pg_temp.o(), ARRAY['REGEL-01', 'REGEL-02', 'REGEL-03', 'REGEL-04', 'REGEL-05'])), 'Startbaar: een gestopt dossier levert geen werk');
UPDATE kantoor_dossiers SET status = 'open' WHERE id = pg_temp.u('d1');
SELECT pg_temp.eis(pg_temp.begin('REGEL-03') = 'bezig', 'Voorganger: een vervallen oude versie houdt niets tegen');
SELECT pg_temp.zet((SELECT id FROM kantoor_opdrachten WHERE dossier_id = pg_temp.u('d1') AND object = 'a'), 'gereed', 'overgeslagen', 'manager', ', NULL, NULL, ''niet nodig''');
SELECT pg_temp.eis(pg_temp.begin('REGEL-04') = 'fout:WV042', 'Voorganger: per regel, dan moeten alle regels klaar zijn');

-- Teruggestuurd, beter voorstel, akkoord: dan wordt het nieuwe voorstel uitgevoerd.
INSERT INTO w SELECT 't6', (SELECT id::text FROM kantoor_opdrachten WHERE dossier_id = pg_temp.u('d1') AND object = 'b');
INSERT INTO w SELECT 'b6', pg_temp.vraag(pg_temp.u('t6'), '{"aantal":1}');
SELECT pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b6'), 1, 'terugsturen', 'moet 2 zijn');
SELECT pg_temp.zet(pg_temp.u('t6'), 'teruggestuurd', 'bezig', 'manager'); SELECT pg_temp.zet(pg_temp.u('t6'), 'bezig', 'controle_nodig', 'rol');
INSERT INTO w SELECT 'b7', pg_temp.vraag(pg_temp.u('t6'), '{"aantal":2}');
SELECT pg_temp.kies('baas', (SELECT v FROM w WHERE k = 'b7'), 2, 'goedkeuren');
SELECT pg_temp.eis(pg_temp.srv('kantoor_besluit_start', pg_temp.u('t6'))::jsonb->'voorstel' = '{"aantal":2}', 'Uitvoeren: na terugsturen telt het laatste voorstel');
