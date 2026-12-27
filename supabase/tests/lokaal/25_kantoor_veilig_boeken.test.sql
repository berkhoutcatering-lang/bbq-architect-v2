-- Keuring 22-12-2026, bevinding 2 t/m 8, en de gaten in de tests van migratie 1.
-- Alleen op de lokale test-Postgres; zie draai.sh. Alle gegevens verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1

CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF; RAISE NOTICE 'GESLAAGD: %', naam; END $$;
CREATE OR REPLACE FUNCTION pg_temp.fout(q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-00000000000d', 'Test veilig'), ('00000000-0000-0000-0000-00000000000e', 'Ander bedrijf');
INSERT INTO voorraad_plekken (organization_id, soort, naam) VALUES ('00000000-0000-0000-0000-00000000000d', 'winkel', 'Winkel');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (951, '00000000-0000-0000-0000-00000000000d', 'Brouwerij Veilig');
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-0000000000f2'), ('00000000-0000-0000-0000-0000000000f3');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000f1', 'Admin', 'active'),
    ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-0000000000f2', 'Medewerker', 'active'),
    ('00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-0000000000f3', 'Admin', 'active');

CREATE OR REPLACE FUNCTION pg_temp.als(p TEXT) RETURNS VOID LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', p, false) $$;
CREATE OR REPLACE FUNCTION pg_temp.prod(p_naam TEXT, p_ean TEXT DEFAULT NULL) RETURNS UUID LANGUAGE sql AS $$
    INSERT INTO winkel_producten (organization_id, naam, ean) VALUES ('00000000-0000-0000-0000-00000000000d', p_naam, p_ean) RETURNING id $$;
-- Dossier van deze leverancier, op echt.
CREATE OR REPLACE FUNCTION pg_temp.dossier(p_nr TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    v := (kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000d', 'upload', 'veilig-' || p_nr, 'pdf', 951, p_nr)->>'dossier_id')::uuid;
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = v;
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.plafond(d UUID, regel INTEGER, n NUMERIC, bron TEXT DEFAULT 'factuur', p UUID DEFAULT NULL) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.fout(format('SELECT kantoor_plafond_zet(%L, %L, %s, %L, %s, %L)', '00000000-0000-0000-0000-00000000000d', d, regel, bron, n, p)) $$;
CREATE OR REPLACE FUNCTION pg_temp.lever(d UUID) RETURNS UUID LANGUAGE sql AS $$
    INSERT INTO voorraad_invoer (organization_id, bron, status, leverancier_id, dossier_id)
    VALUES ('00000000-0000-0000-0000-00000000000d', 'pdf', 'concept', 951, d) RETURNING id $$;
CREATE OR REPLACE FUNCTION pg_temp.regel(o UUID, nr INTEGER, p UUID, gefact NUMERIC, ontv NUMERIC, p_ean TEXT DEFAULT NULL) RETURNS UUID LANGUAGE sql AS $$
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, winkel_product_id, omrekening, gefactureerd_aantal, ontvangen_aantal, afgetikt_at, concept, ean, ean_gescand)
    VALUES ('00000000-0000-0000-0000-00000000000d', o, nr, 'Regel ' || nr, p, 1, gefact, ontv, now(),
            CASE WHEN p IS NULL THEN '{"nieuw":true,"naam":"Nieuw bier"}'::jsonb ELSE '{}'::jsonb END, p_ean, p_ean IS NOT NULL) RETURNING id $$;
CREATE OR REPLACE FUNCTION pg_temp.boek(o UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', '00000000-0000-0000-0000-00000000000d', o)) $$;
CREATE OR REPLACE FUNCTION pg_temp.akkoord(o UUID, nr INTEGER, n NUMERIC, wie TEXT DEFAULT '00000000-0000-0000-0000-0000000000f1') RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
    PERFORM pg_temp.als(wie);
    v := pg_temp.fout(format('SELECT kantoor_verschil_akkoord(%L, %L, %s, %s)', '00000000-0000-0000-0000-00000000000d', o, nr, n));
    PERFORM pg_temp.als('');
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.stand(p UUID) RETURNS NUMERIC LANGUAGE sql AS $$ SELECT voorraad FROM winkel_producten WHERE id = p $$;

-- ── Bevinding 2: nieuw bier, dezelfde levering twee keer ───────────────────
DO $$
DECLARE d UUID; o UUID; c JSONB; t TEXT;
BEGIN
    d := pg_temp.dossier('B2'); PERFORM pg_temp.plafond(d, 1, 48);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, NULL, 48, 48);
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL, 'Bevinding 2: de eerste levering van een nieuw bier (48) wordt geboekt');
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, NULL, 48, 48);
    t := pg_temp.boek(o);
    PERFORM pg_temp.eis(t = 'WV022'
        AND (SELECT sum(voorraad) FROM winkel_producten WHERE naam = 'Nieuw bier') = 48
        AND (SELECT count(*) FROM winkel_producten WHERE naam = 'Nieuw bier') = 1,
        'Bevinding 2: dezelfde levering nog een keer = blijft 48 en één product');
    DELETE FROM voorraad_invoer WHERE id = o;
    c := kantoor_ontvangst_controleer('00000000-0000-0000-0000-00000000000d', d);
    PERFORM pg_temp.eis((c->>'ok')::bool, 'Bevinding 2: de nacontrole keurt 48 van 48 goed');
    PERFORM winkel_muteer_voorraad('00000000-0000-0000-0000-00000000000d', (SELECT id FROM winkel_producten WHERE naam = 'Nieuw bier'), 'ontvangst', 48,
        p_idempotency_key => 'kantoor:' || d || ':r1:pnep:onep');
    c := kantoor_ontvangst_controleer('00000000-0000-0000-0000-00000000000d', d);
    PERFORM pg_temp.eis(NOT (c->>'ok')::bool AND jsonb_array_length(c->'boven_plafond') = 1, 'Bevinding 2: de nacontrole ziet 96 op een plafond van 48');
END $$;

DO $$
DECLARE d UUID; o UUID; t TEXT;
BEGIN
    d := pg_temp.dossier('B2-N'); PERFORM pg_temp.plafond(d, 1, 12);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, NULL, 12, 10); UPDATE voorraad_invoer_regels SET concept = '{"nieuw":true,"naam":"Nabier"}' WHERE invoer_id = o;
    PERFORM pg_temp.akkoord(o, 1, 10); PERFORM pg_temp.boek(o);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, NULL, 12, 2); UPDATE voorraad_invoer_regels SET concept = '{"nieuw":true,"naam":"Nabier"}' WHERE invoer_id = o;
    t := pg_temp.boek(o);
    PERFORM pg_temp.eis(t IS NULL AND (SELECT array_agg(voorraad) FROM winkel_producten WHERE naam = 'Nabier') = ARRAY[12::numeric],
        'Bevinding 2: een nalevering van een nieuw bier komt op hetzelfde product (10 + 2 = 12)');
END $$;

-- ── Bevinding 3: de leverancier wordt pas later bevestigd ──────────────────
DO $$
DECLARE d UUID; x UUID; o UUID; p UUID := pg_temp.prod('B3'); y JSONB;
BEGIN
    d := pg_temp.dossier('F-B-3'); PERFORM pg_temp.plafond(d, 1, 48);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 48, 48); PERFORM pg_temp.boek(o);
    x := (kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000d', 'upload', 'later', 'pdf', NULL, 'FB3')->>'dossier_id')::uuid;
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = x;
    y := kantoor_dossier_leverancier('00000000-0000-0000-0000-00000000000d', x, 951);
    PERFORM pg_temp.eis(NOT (y->>'ok')::bool AND (SELECT status <> 'open' AND vraag LIKE '%lijkt op%' FROM kantoor_dossiers WHERE id = x),
        'Bevinding 3: FB3 lijkt op F-B-3, ook na later bevestigen = vraag aan Mathijs, niet open');
    PERFORM pg_temp.plafond(x, 1, 48, 'bestelling');
    o := pg_temp.lever(x); PERFORM pg_temp.regel(o, 1, p, 48, 48);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV020' AND pg_temp.stand(p) = 48,
        'Bevinding 3: zolang de vraag openstaat wordt er niet geboekt, ook niet op een bestelling; stand blijft 48');
    x := (kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000d', 'upload', 'later2', 'pdf', NULL, 'GEHEEL-ANDERS')->>'dossier_id')::uuid;
    y := kantoor_dossier_leverancier('00000000-0000-0000-0000-00000000000d', x, 951);
    PERFORM pg_temp.eis((y->>'ok')::bool AND (SELECT status FROM kantoor_dossiers WHERE id = x) = 'open',
        'Bevinding 3: een echt ander nummer gaat na bevestigen gewoon open');
END $$;

DO $$
DECLARE l UUID; x UUID; o UUID; y JSONB; t TEXT;
BEGIN
    INSERT INTO leveranciers (id, organization_id, naam) VALUES (952, '00000000-0000-0000-0000-00000000000d', 'Pakbonbrouwer');
    l := (kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000d', 'upload', 'pb-932', 'pakbon', 952, NULL)->>'dossier_id')::uuid;
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = l;
    PERFORM pg_temp.plafond(l, 1, 6, 'pakbon'); o := pg_temp.lever(l); PERFORM pg_temp.regel(o, 1, pg_temp.prod('B3 pakbon'), NULL, 6);
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL, 'Bevinding 3: een levering op de pakbon wordt geboekt vóór de factuur');
    x := (kantoor_dossier_plaats('00000000-0000-0000-0000-00000000000d', 'upload', 'f-932', 'pdf', NULL, 'P-932')->>'dossier_id')::uuid;
    y := kantoor_dossier_leverancier('00000000-0000-0000-0000-00000000000d', x, 952);
    PERFORM pg_temp.eis(NOT (y->>'ok')::bool AND y->>'vraag' LIKE 'hoort factuur%',
        'Bevinding 3: de factuur na een geboekte pakbon wordt ook bij later bevestigen een vraag');
    PERFORM pg_temp.als('00000000-0000-0000-0000-0000000000f1');
    t := pg_temp.fout(format('SELECT kantoor_dossier_koppel(%L, %L, %L)', '00000000-0000-0000-0000-00000000000d', x, l));
    PERFORM pg_temp.eis(t IS NULL
        AND (SELECT hoort_bij = l AND leverancier_id = 952 FROM kantoor_dossiers WHERE id = x),
        'Bevinding 3: Mathijs kan die vraag beantwoorden door te koppelen');
    PERFORM pg_temp.als('');
END $$;

-- ── Bevinding 4: schaduw boekt niets ───────────────────────────────────────
DO $$
DECLARE d UUID; o UUID; p UUID := pg_temp.prod('B4');
BEGIN
    d := pg_temp.dossier('B4'); UPDATE kantoor_dossiers SET modus = 'schaduw' WHERE id = d;
    PERFORM pg_temp.plafond(d, 1, 48); o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 48, 48);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV026' AND pg_temp.stand(p) IS NULL AND (SELECT status FROM voorraad_invoer WHERE id = o) = 'concept',
        'Bevinding 4: een dossier in schaduw boekt niets');
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = d;
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand(p) = 48, 'Bevinding 4: hetzelfde dossier op echt boekt wel');
END $$;

-- ── Bevinding 5: elk verschil is één tik van Mathijs ───────────────────────
DO $$
DECLARE d UUID; o UUID; p UUID := pg_temp.prod('B5'); q UUID := pg_temp.prod('B5b'); r UUID; t TEXT;
BEGIN
    d := pg_temp.dossier('B5'); PERFORM pg_temp.plafond(d, 1, 48);
    o := pg_temp.lever(d); r := pg_temp.regel(o, 1, p, 48, 40);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027' AND pg_temp.stand(p) IS NULL, 'Bevinding 5: 40 van 48 zonder akkoord = stop, niets geboekt');
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 1, 40, '00000000-0000-0000-0000-0000000000f2') = '42501' AND pg_temp.boek(o) = 'WV027', 'Bevinding 5: een medewerker kan geen akkoord geven');
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 1, 40, '') = '42501', 'Bevinding 5: de server kan geen akkoord geven namens Mathijs');
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 1, 39) = '22023', 'Bevinding 5: akkoord op een ander aantal dan geteld wordt geweigerd');
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 1, 40) IS NULL, 'Bevinding 5: Mathijs geeft akkoord op 40');
    UPDATE voorraad_invoer_regels SET ontvangen_aantal = 30 WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027' AND pg_temp.stand(p) IS NULL, 'Bevinding 5: na het akkoord de telling wijzigen = weer stop');
    UPDATE voorraad_invoer_regels SET ontvangen_aantal = 40 WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027' AND pg_temp.stand(p) IS NULL, 'Bevinding 5: ook als er weer 40 uit komt, telt het oude ja niet');
    PERFORM pg_temp.akkoord(o, 1, 40);
    t := pg_temp.boek(o);
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.stand(p) = 40
        AND (SELECT notitie LIKE '%akkoord Mathijs: 40 van 48%' FROM winkel_voorraad_mutaties WHERE winkel_product_id = p AND type = 'ontvangst'),
        'Bevinding 5: met akkoord geboekt, en het akkoord staat in het logboek');
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 48, 5);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027' AND pg_temp.stand(p) = 40, 'Bevinding 5: het akkoord van de vorige levering geldt niet voor de volgende');

    d := pg_temp.dossier('B5-0'); PERFORM pg_temp.plafond(d, 1, 12); PERFORM pg_temp.plafond(d, 2, 6);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, q, 12, 12); r := pg_temp.regel(o, 2, p, 6, 0);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027', 'Bevinding 5: niets ontvangen van een regel is ook een verschil');
    UPDATE voorraad_invoer_regels SET overslaan = true WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027', 'Bevinding 5: een regel overslaan verstopt het verschil niet');
    DELETE FROM voorraad_invoer_regels WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027' AND pg_temp.stand(q) IS NULL, 'Bevinding 5: een regel weghalen verstopt het verschil niet');
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 2, 0) IS NULL AND pg_temp.boek(o) IS NULL AND pg_temp.stand(q) = 12, 'Bevinding 5: na akkoord op 0 boekt de rest');
END $$;

-- ── Bevinding 6: het plafond ligt vast ─────────────────────────────────────
DO $$
DECLARE d UUID; o UUID; p UUID := pg_temp.prod('B6'); q UUID := pg_temp.prod('B6b'); f TEXT;
BEGIN
    d := pg_temp.dossier('B6'); PERFORM pg_temp.plafond(d, 1, 48);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 48, 48); PERFORM pg_temp.boek(o);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 96, 48);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV022' AND pg_temp.stand(p) = 48, 'Bevinding 6: later 96 gefactureerd invullen helpt niet, stand blijft 48');
    UPDATE voorraad_invoer_regels SET volgorde = 2 WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV021' AND pg_temp.stand(p) = 48, 'Bevinding 6: een zelfbedacht regelnummer heeft geen plafond');
    PERFORM pg_temp.eis(pg_temp.plafond(d, 1, 96) = 'WV028', 'Bevinding 6: na een boeking verandert het plafond niet meer');
    PERFORM pg_temp.eis(pg_temp.plafond(d, 1, 48) IS NULL, 'Bevinding 6: hetzelfde plafond nog een keer zetten mag');

    d := pg_temp.dossier('B6-2');
    PERFORM pg_temp.eis(pg_temp.plafond(d, 1, 12, 'bestelling') IS NULL AND pg_temp.plafond(d, 1, 10, 'factuur') IS NULL AND pg_temp.plafond(d, 1, 12, 'bestelling') = 'WV028' AND pg_temp.plafond(d, 1, 11, 'factuur') = 'WV028',
        'Bevinding 6: vóór de boeking vervangt alleen een betere bron het plafond');
    PERFORM pg_temp.plafond(d, 2, 5, 'factuur', q);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 10, 10); PERFORM pg_temp.regel(o, 2, p, 5, 5);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV029', 'Bevinding 6: een ander product op een regel met een vast product wordt geweigerd');
    UPDATE voorraad_invoer_regels SET volgorde = 1, winkel_product_id = p, ontvangen_aantal = 5 WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = '22023', 'Bevinding 6: twee regels met hetzelfde nummer worden geweigerd');
    f := format('INSERT INTO kantoor_plafonds (organization_id, dossier_id, regel, bron, aantal) VALUES (%L, %L, 9, ''factuur'', 999)', '00000000-0000-0000-0000-00000000000d', d);
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false);
    SET LOCAL ROLE authenticated;
    BEGIN EXECUTE f; RAISE EXCEPTION 'MISLUKT: medewerker schrijft een plafond'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN UPDATE kantoor_plafonds SET aantal = 999; RAISE EXCEPTION 'MISLUKT: medewerker wijzigt een plafond'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN DELETE FROM kantoor_plafonds; RAISE EXCEPTION 'MISLUKT: medewerker wist een plafond'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000000d', d, 9, 'factuur', 999, NULL); RAISE EXCEPTION 'MISLUKT: medewerker zet een plafond'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    RESET ROLE;
    PERFORM pg_temp.als('');
    RAISE NOTICE 'GESLAAGD: Bevinding 6: een medewerker kan het plafond niet zetten, wijzigen of wissen';
END $$;

-- ── Bevinding 7: nalevering die alleen de rest noemt ───────────────────────
DO $$
DECLARE d UUID; o UUID; p UUID := pg_temp.prod('B7');
BEGIN
    d := pg_temp.dossier('B7'); PERFORM pg_temp.plafond(d, 1, 48);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 48, 46); PERFORM pg_temp.akkoord(o, 1, 46); PERFORM pg_temp.boek(o);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 2, 3);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV022' AND pg_temp.akkoord(o, 1, 3) = 'WV022' AND pg_temp.stand(p) = 46, 'Bevinding 7: 46 en daarna 3 is boven de 48 = stop');
    UPDATE voorraad_invoer_regels SET ontvangen_aantal = 2 WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand(p) = 48, 'Bevinding 7: 46 en daarna 2 = 48, zonder extra akkoord');
END $$;

-- ── Bevinding 8: op slot, ook na migratie 2 ────────────────────────────────
SELECT pg_temp.eis(NOT has_function_privilege('authenticated', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE'), 'Bevinding 8: de boekfunctie zit ook na migratie 2 op slot');
SELECT pg_temp.eis(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('kantoor_plafond_zet', 'kantoor_verschil_akkoord', 'kantoor_regel_plafond_tik', 'kantoor_dossier_vragen', 'kantoor_dossier_los', 'kantoor_dossier_vergelijk', 'kantoor_dossier_koppel', 'kantoor_dossier_twijfel', 'kantoor_levering_gedekt', 'kantoor_regel_logboek', 'kantoor_is_eigenaar', 'kantoor_nummer_lijkt', 'kantoor_invoer_slot', 'kantoor_dossier_plaats', 'kantoor_dossier_leverancier', 'kantoor_ontvangst_controleer')
    AND has_function_privilege('anon', p.oid, 'EXECUTE')), 'Bevinding 8: een bezoeker kan geen enkele functie van dit onderdeel uitvoeren');
SELECT pg_temp.eis(NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('kantoor_plafond_zet', 'kantoor_dossier_twijfel', 'kantoor_levering_gedekt', 'kantoor_regel_logboek', 'kantoor_is_eigenaar', 'kantoor_nummer_lijkt', 'kantoor_invoer_slot')
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE')), 'Bevinding 8: hulpfuncties zijn alleen voor de server');
SELECT pg_temp.eis(NOT has_table_privilege('anon', 'public.kantoor_plafonds', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    AND NOT has_table_privilege('authenticated', 'public.kantoor_plafonds', 'INSERT,UPDATE,DELETE,TRUNCATE'), 'Bevinding 8: de plafondtabel is niet te schrijven');

-- ── Gaten in de tests van migratie 1 ───────────────────────────────────────
DO $$
DECLARE d UUID; o UUID; p UUID := pg_temp.prod('Gat'); q UUID := pg_temp.prod('Gat ander', '8710000000017'); m UUID := pg_temp.prod('Gat met code', '8710000000024'); t TEXT;
BEGIN
    d := pg_temp.dossier('GAT-1');
    PERFORM pg_temp.eis(pg_temp.fout($q$INSERT INTO kantoor_dossiers (organization_id, status, leverancier_id, factuurnummer) VALUES ('00000000-0000-0000-0000-00000000000d', 'open', 951, 'gat -1')$q$) = '23505',
        'Gat 1: dezelfde factuur kan nooit twee dossiers krijgen');
    PERFORM pg_temp.plafond(d, 1, 10);
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 10, 10);
    PERFORM pg_temp.als('00000000-0000-0000-0000-0000000000f3');
    t := pg_temp.boek(o);
    PERFORM pg_temp.als('');
    PERFORM pg_temp.eis(t = '42501' AND pg_temp.stand(p) IS NULL, 'Gat 4: iemand van een ander bedrijf kan hier niet boeken');
    UPDATE voorraad_invoer_regels SET afgetikt_at = NULL WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV010', 'Gat 5: een regel die niet is afgetikt wordt niet geboekt');
    UPDATE voorraad_invoer_regels SET afgetikt_at = now(), winkel_product_id = m, ean = '8710000000017', ean_gescand = true WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV011', 'Gat 6: een barcode die niet bij het product past wordt geweigerd');
    UPDATE voorraad_invoer_regels SET winkel_product_id = NULL, concept = '{"nieuw":true}' WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV011', 'Gat 6: een nieuw bier met de barcode van een ander product wordt geweigerd');
    UPDATE voorraad_invoer_regels SET winkel_product_id = p, ean = NULL, ean_gescand = false WHERE invoer_id = o;
END $$;

-- Teruglezen: iets anders zet er stilletjes één bij.
CREATE FUNCTION public.proef_stoor() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN IF NEW.voorraad > 0 THEN NEW.voorraad := NEW.voorraad + 1; END IF; RETURN NEW; END $$;
CREATE TRIGGER zz_proef_stoor BEFORE UPDATE OF voorraad ON winkel_producten FOR EACH ROW EXECUTE FUNCTION public.proef_stoor();
SELECT pg_temp.eis(pg_temp.boek(i.id) = 'WV023' AND pg_temp.stand((SELECT id FROM winkel_producten WHERE naam = 'Gat')) IS NULL, 'Gat 7: klopt de stand na het boeken niet, dan wordt alles teruggedraaid')
  FROM voorraad_invoer i JOIN kantoor_dossiers d ON d.id = i.dossier_id WHERE d.factuurnummer = 'GAT-1';
DROP TRIGGER zz_proef_stoor ON winkel_producten;
DROP FUNCTION public.proef_stoor();

-- RLS, echt als ingelogde gebruiker.
SELECT pg_temp.eis((SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('kantoor_dossiers'::regclass, 'kantoor_dossier_bronnen'::regclass, 'kantoor_plafonds'::regclass)), 'Gat 2: RLS staat aan op dossiers, bronnen en plafonds');
SELECT pg_temp.als('00000000-0000-0000-0000-0000000000f3');
SET ROLE authenticated;
SELECT (SELECT count(*) FROM kantoor_dossiers) + (SELECT count(*) FROM kantoor_dossier_bronnen) + (SELECT count(*) FROM kantoor_plafonds) AS ander \gset
RESET ROLE;
SELECT pg_temp.als('00000000-0000-0000-0000-0000000000f2');
SET ROLE authenticated;
SELECT least((SELECT count(*) FROM kantoor_dossiers), (SELECT count(*) FROM kantoor_dossier_bronnen), (SELECT count(*) FROM kantoor_plafonds)) AS eigen \gset
RESET ROLE;
SELECT pg_temp.als('');
SELECT pg_temp.eis(:ander = 0 AND :eigen > 0, 'Gat 3: een ander bedrijf ziet niets, het eigen bedrijf wel');
SELECT pg_temp.eis(NOT has_function_privilege('anon', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE'), 'Gat 8: niet-ingelogden mogen niet boeken');
SELECT pg_temp.eis((SELECT count(*) FROM winkel_orders) = 0 AND (SELECT count(*) FROM winkel_order_regels) = 0, 'Veilig boeken: geen ordertabel geraakt');

-- ── Randen: elke controle die bij het kapotmaken eerst door geen test werd gemist ─
-- Voert sql uit als een bepaalde gebruiker en geeft de foutcode.
CREATE OR REPLACE FUNCTION pg_temp.fout_als(wie TEXT, q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN PERFORM pg_temp.als(wie); v := pg_temp.fout(q); PERFORM pg_temp.als(''); RETURN v; END $$;

DO $$
DECLARE
    org CONSTANT TEXT := '00000000-0000-0000-0000-00000000000d'; vreemd CONSTANT TEXT := '00000000-0000-0000-0000-00000000000e';
    baas CONSTANT TEXT := '00000000-0000-0000-0000-0000000000f1'; mede CONSTANT TEXT := '00000000-0000-0000-0000-0000000000f2'; ander CONSTANT TEXT := '00000000-0000-0000-0000-0000000000f3';
    d UUID; x UUID; o UUID; o2 UUID; r UUID; p UUID := pg_temp.prod('Rand'); vp UUID; vo UUID; t TEXT;
BEGIN
    -- Ander bedrijf: elke functie weigert.
    d := pg_temp.dossier('RAND-1');
    PERFORM pg_temp.eis(pg_temp.fout_als(ander, format('SELECT kantoor_dossier_plaats(%L, ''upload'', ''vreemd'', ''pdf'', 951, ''V-1'')', org)) = '42501'
        AND pg_temp.fout_als(ander, format('SELECT kantoor_dossier_leverancier(%L, %L, 951)', org, d)) = '42501'
        AND pg_temp.fout_als(ander, format('SELECT kantoor_ontvangst_controleer(%L, %L)', org, d)) = '42501'
        AND pg_temp.fout_als(ander, format('SELECT kantoor_dossier_vergelijk(%L, %L)', org, d)) = '42501',
        'Rand: iemand van een ander bedrijf wordt bij elke dossierfunctie geweigerd');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_plafond_zet(%L, %L, 1, ''factuur'', 5)', vreemd, d)) = 'P0002', 'Rand: een plafond op een dossier van een ander bedrijf kan niet');
    INSERT INTO winkel_producten (organization_id, naam) VALUES (vreemd::uuid, 'Vreemd') RETURNING id INTO vp;
    PERFORM pg_temp.eis(pg_temp.plafond(d, 1, 5, 'factuur', vp) = 'P0002', 'Rand: een product van een ander bedrijf kan niet op een plafond');
    PERFORM pg_temp.eis(pg_temp.plafond(d, 1, -1) = '22023' AND pg_temp.plafond(d, 1, 5, 'gok') = '22023', 'Rand: een negatief aantal of een onbekende bron wordt geweigerd');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_dossier_leverancier(%L, %L, 951)', org, d)) = '22023', 'Rand: een dossier dat al open is krijgt geen andere leverancier');

    -- Levering van dit bedrijf, aangeroepen onder de naam van het andere.
    PERFORM pg_temp.plafond(d, 1, 10); o := pg_temp.lever(d); r := pg_temp.regel(o, 1, p, 10, 8);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', vreemd, o)) = 'P0002'
        AND pg_temp.fout_als(ander, format('SELECT kantoor_verschil_akkoord(%L, %L, 1, 8)', vreemd, o)) = 'P0002'
        AND pg_temp.fout_als(ander, format('SELECT kantoor_regel_plafond_tik(%L, %L, 8)', vreemd, r)) = 'P0002',
        'Rand: boeken, akkoord en tik zien geen levering van een ander bedrijf');
    UPDATE voorraad_invoer_regels SET afgetikt_at = NULL WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 1, 8) = 'WV010', 'Rand: geen akkoord op een regel die nog niet is afgetikt');
    UPDATE voorraad_invoer_regels SET afgetikt_at = now() WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.akkoord(o, 7, 0) = 'WV021', 'Rand: geen akkoord op een regel zonder plafond');

    -- Akkoord op 8, dan de regel weg: dat akkoord geldt niet voor "ontbreekt".
    PERFORM pg_temp.akkoord(o, 1, 8);
    UPDATE voorraad_invoer_regels SET overslaan = true WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027', 'Rand: akkoord op 8 is geen akkoord op niets');
    -- Akkoord op niets bij de ene levering geldt niet voor de volgende.
    PERFORM pg_temp.akkoord(o, 1, 0);
    UPDATE voorraad_invoer SET status = 'verworpen' WHERE id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV008' AND pg_temp.akkoord(o, 1, 0) = 'WV008', 'Rand: een verworpen levering boekt niet en krijgt geen akkoord');
    PERFORM pg_temp.eis(pg_temp.fout_als(baas, format('SELECT kantoor_regel_plafond_tik(%L, %L, 8)', org, r)) = 'P0002', 'Rand: geen tik op een verworpen levering');
    o2 := pg_temp.lever(d);
    PERFORM pg_temp.eis(pg_temp.boek(o2) = 'WV027', 'Rand: akkoord op niets geldt alleen voor die ene levering');
    -- Zelfde aantal, andere levering.
    r := pg_temp.regel(o2, 1, p, 10, 8);
    PERFORM pg_temp.akkoord(o2, 1, 8);
    UPDATE voorraad_invoer SET status = 'verworpen' WHERE id = o2;
    o := pg_temp.lever(d); PERFORM pg_temp.regel(o, 1, p, 10, 8);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027', 'Rand: akkoord op 8 geldt niet voor een andere levering met 8');
    -- Het akkoord hoort bij de rest van dat moment.
    PERFORM pg_temp.akkoord(o, 1, 8);
    UPDATE kantoor_plafonds SET geboekt = 1 WHERE dossier_id = d;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027', 'Rand: is er intussen iets geboekt, dan geldt het oude akkoord niet meer');

    -- Regel zonder product, levering zonder dossier.
    d := pg_temp.dossier('RAND-2'); PERFORM pg_temp.plafond(d, 1, 3);
    o := pg_temp.lever(d); r := pg_temp.regel(o, 1, NULL, 3, 3); UPDATE voorraad_invoer_regels SET concept = '{}' WHERE id = r;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV009', 'Rand: een regel zonder product die geen nieuw bier is wordt geweigerd');
    INSERT INTO voorraad_invoer (organization_id, bron, status) VALUES (org::uuid, 'pdf', 'concept') RETURNING id INTO vo;
    PERFORM pg_temp.eis(pg_temp.boek(vo) = '22023', 'Rand: een levering zonder dossier boekt niet');

    -- Zonder factuurnummer telt een plafond met bron factuur niet.
    x := (kantoor_dossier_plaats(org::uuid, 'upload', 'rand-pakbon', 'pakbon', 951, NULL)->>'dossier_id')::uuid; UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = x;
    PERFORM pg_temp.plafond(x, 1, 4, 'factuur'); o := pg_temp.lever(x); PERFORM pg_temp.regel(o, 1, p, 4, 4);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV020', 'Rand: een voorlopig dossier boekt niet op een plafond uit een factuur');

    -- Na een boeking vervangt ook een betere bron het plafond niet meer.
    x := (kantoor_dossier_plaats(org::uuid, 'upload', 'rand-bestel', 'pakbon', 951, NULL)->>'dossier_id')::uuid; UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = x;
    PERFORM pg_temp.fout_als(baas, format('SELECT kantoor_dossier_los(%1$L, %2$L, ARRAY(SELECT (v->>''dossier'')::uuid FROM jsonb_array_elements(kantoor_dossier_vragen(%1$L, %2$L)) v))', org, x));
    PERFORM pg_temp.plafond(x, 1, 4, 'bestelling'); o := pg_temp.lever(x); PERFORM pg_temp.regel(o, 1, p, 4, 4); t := pg_temp.boek(o);
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.plafond(x, 1, 400, 'factuur') = 'WV028', 'Rand: na de boeking verandert ook een factuur het plafond niet meer');

    -- Koppelen.
    d := pg_temp.dossier('RAND-3');
    PERFORM pg_temp.eis(pg_temp.fout_als(mede, format('SELECT kantoor_dossier_koppel(%L, %L, %L)', org, d, x)) = '42501', 'Rand: een medewerker kan niet koppelen');
    PERFORM pg_temp.eis(pg_temp.fout_als(baas, format('SELECT kantoor_dossier_koppel(%L, %L, gen_random_uuid())', org, d)) = 'P0002', 'Rand: koppelen aan een dossier dat niet bestaat kan niet');
    PERFORM pg_temp.eis(pg_temp.fout_als(ander, format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', org, o)) = '42501', 'Rand: een ander bedrijf krijgt ook het bewijs van een geboekte levering niet te zien');
    r := (kantoor_dossier_plaats(org::uuid, 'upload', 'rand-leeg', 'pakbon', 951, NULL)->>'dossier_id')::uuid;
    PERFORM pg_temp.eis(pg_temp.fout_als(baas, format('SELECT kantoor_dossier_koppel(%L, %L, %L)', org, r, x)) = '22023', 'Rand: een pakbon zonder nummer koppel je niet als factuur');
    vo := (kantoor_dossier_plaats(org::uuid, 'upload', 'rand-952', 'pdf', 952, 'R-952')->>'dossier_id')::uuid;
    PERFORM pg_temp.eis(pg_temp.fout_als(baas, format('SELECT kantoor_dossier_koppel(%L, %L, %L)', org, vo, x)) = '22023', 'Rand: een andere leverancier koppel je niet');
    PERFORM pg_temp.eis(pg_temp.fout_als(baas, format('SELECT kantoor_dossier_koppel(%L, %L, %L)', org, (SELECT id FROM kantoor_dossiers WHERE factuurnummer = 'F-B-3'), x)) = '22023', 'Rand: een factuur waarop al geboekt is koppel je niet');

    -- De server tikt nooit namens Mathijs.
    x := (kantoor_dossier_plaats(org::uuid, 'upload', 'rand-tik', 'foto', 951, NULL)->>'dossier_id')::uuid;
    o := pg_temp.lever(x); r := pg_temp.regel(o, 1, p, NULL, 4);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_regel_plafond_tik(%L, %L, 4)', org, r)) = '42501', 'Rand: de server kan geen plafond tikken namens Mathijs');
END $$;
