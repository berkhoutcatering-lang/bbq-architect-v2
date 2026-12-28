-- Inbraakproeven van de aparte keurder (22-12-2026): elke manier waarop de
-- eerste versie van de reparatie nog te omzeilen was. Alles verzonnen.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF; RAISE NOTICE 'GESLAAGD: %', naam; END $$;
CREATE OR REPLACE FUNCTION pg_temp.fout(q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN EXECUTE q; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE; END $$;

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-00000000001d', 'Test inbraak'), ('00000000-0000-0000-0000-00000000001e', 'Buren');
INSERT INTO voorraad_plekken (organization_id, soort, naam) VALUES ('00000000-0000-0000-0000-00000000001d', 'winkel', 'Winkel');
INSERT INTO leveranciers (id, organization_id, naam) SELECT 1000 + n, '00000000-0000-0000-0000-00000000001d', 'Lev ' || n FROM generate_series(1, 20) n;
INSERT INTO leveranciers (id, organization_id, naam) VALUES (1099, '00000000-0000-0000-0000-00000000001e', 'Lev buren');
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000001f1'), ('00000000-0000-0000-0000-0000000001f2');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    ('00000000-0000-0000-0000-00000000001d', '00000000-0000-0000-0000-0000000001f1', 'Admin', 'active'),
    ('00000000-0000-0000-0000-00000000001d', '00000000-0000-0000-0000-0000000001f2', 'Medewerker', 'active');

-- Voert q uit als wie ('' = server) en geeft de foutcode; $1 in q is de organisatie.
CREATE OR REPLACE FUNCTION pg_temp.als(wie TEXT, q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', CASE wie WHEN 'baas' THEN '00000000-0000-0000-0000-0000000001f1' WHEN 'mede' THEN '00000000-0000-0000-0000-0000000001f2' ELSE '' END, false);
    v := pg_temp.fout(replace(q, 'ORG', '''00000000-0000-0000-0000-00000000001d'''));
    PERFORM set_config('request.jwt.claim.sub', '', false);
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.prod(n TEXT) RETURNS UUID LANGUAGE sql AS $$ INSERT INTO winkel_producten (organization_id, naam) VALUES ('00000000-0000-0000-0000-00000000001d', n) RETURNING id $$;
CREATE OR REPLACE FUNCTION pg_temp.plaats(id TEXT, soort TEXT, lev INTEGER, nr TEXT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v UUID;
BEGIN
    v := (kantoor_dossier_plaats('00000000-0000-0000-0000-00000000001d', 'upload', id, soort, lev, nr)->>'dossier_id')::uuid;
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE kantoor_dossiers.id = v; RETURN v;
END $$;
-- Plafond (als p_bron er is) plus een levering met één regel.
CREATE OR REPLACE FUNCTION pg_temp.lever(d UUID, p UUID, plaf NUMERIC, ontv NUMERIC, p_bron TEXT DEFAULT 'factuur') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE o UUID;
BEGIN
    IF p_bron IS NOT NULL THEN PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000001d', d, 1, p_bron, plaf); END IF;
    INSERT INTO voorraad_invoer (organization_id, bron, status, dossier_id) VALUES ('00000000-0000-0000-0000-00000000001d', 'pdf', 'concept', d) RETURNING id INTO o;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, winkel_product_id, omrekening, gefactureerd_aantal, ontvangen_aantal, afgetikt_at)
    VALUES ('00000000-0000-0000-0000-00000000001d', o, 1, 'Regel 1', p, 1, plaf, ontv, now());
    RETURN o;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.boek(o UUID, wie TEXT DEFAULT '') RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_ontvangst_boek_v2(ORG, %L)', o)) $$;
CREATE OR REPLACE FUNCTION pg_temp.los(d UUID, wie TEXT DEFAULT 'baas') RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_dossier_los(ORG, %1$L, ARRAY(SELECT (v->>''dossier'')::uuid FROM jsonb_array_elements(kantoor_dossier_vragen(ORG, %1$L)) v))', d)) $$;
CREATE OR REPLACE FUNCTION pg_temp.stand(p UUID) RETURNS NUMERIC LANGUAGE sql AS $$ SELECT voorraad FROM winkel_producten WHERE id = p $$;

-- 1. Dezelfde levering via pakbon én factuur.
DO $$
DECLARE p UUID := pg_temp.prod('I1'); f UUID; b UUID; b2 UUID; o UUID; o2 UUID;
BEGIN
    f := pg_temp.plaats('i1f', 'pdf', 1001, 'I1'); PERFORM pg_temp.eis(pg_temp.boek(pg_temp.lever(f, p, 48, 48)) IS NULL, 'Inbraak 1: de factuur wordt geboekt (48)');
    b := pg_temp.plaats('i1p', 'pakbon', 1001, NULL); o := pg_temp.lever(b, p, 48, 48, 'pakbon');
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV030' AND pg_temp.stand(p) = 48, 'Inbraak 1: de pakbon van een al geboekte factuur wordt een vraag, stand blijft 48');
    PERFORM pg_temp.eis(pg_temp.los(b, 'mede') = '42501' AND pg_temp.los(b, '') = '42501' AND pg_temp.boek(o) = 'WV030', 'Inbraak 1: medewerker en server kunnen die vraag niet beantwoorden');
    PERFORM pg_temp.eis(pg_temp.los(b) IS NULL AND pg_temp.boek(o) IS NULL AND pg_temp.stand(p) = 96, 'Inbraak 1: zegt Mathijs "andere levering", dan mag het wel');
    b2 := pg_temp.plaats('i1p2', 'pakbon', 1001, NULL); o := pg_temp.lever(b2, p, 5, 5, 'pakbon');
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV030', 'Inbraak 1: een tweede pakbon is een nieuwe vraag');

    -- Allebei al geplaatst, dan pas boeken.
    p := pg_temp.prod('I1b');
    b := pg_temp.plaats('i1bp', 'pakbon', 1002, NULL); f := pg_temp.plaats('i1bf', 'pdf', 1002, 'I1B');
    o := pg_temp.lever(b, p, 48, 48, 'pakbon'); o2 := pg_temp.lever(f, p, 48, 48);
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.boek(o2) = 'WV030' AND pg_temp.stand(p) = 48, 'Inbraak 1: eerst allebei geplaatst, dan geboekt = tweede stopt, 48');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b)) IS NULL AND pg_temp.boek(o2) = 'WV025', 'Inbraak 1: na koppelen boekt de factuur nooit zelf');
    -- Ja, een andere levering: de factuur mag open, en de vraag komt niet terug.
    b2 := pg_temp.plaats('i1ce', 'pdf', 1002, 'I1X');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = b2) = 'voorlopig', 'Slotkeuring: kent de gekoppelde factuur het product niet, dan blijft de volgende een vraag');
    PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000001d', f, 1, 'factuur', 48, p);
    f := pg_temp.plaats('i1cf', 'pdf', 1002, 'I1C');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = f) = 'open', 'Inbraak 1: is de pakbon gekoppeld, dan geen vraag bij de volgende factuur');

    -- Pakbon zonder leverancier.
    p := pg_temp.prod('I1d');
    b := pg_temp.plaats('i1dp', 'pakbon', NULL, NULL); o := pg_temp.lever(b, p, 48, 48, 'pakbon');
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV020', 'Inbraak 1: zonder bevestigde leverancier wordt er niet geboekt');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(ORG, %L, 1003)', b)) IS NULL AND pg_temp.boek(o) IS NULL AND pg_temp.stand(p) = 48, 'Inbraak 1: een pakbon krijgt later alsnog een leverancier en mag dan boeken');
END $$;

-- 2 en 8. Leverancier bevestigen en post plaatsen.
DO $$
DECLARE p UUID := pg_temp.prod('I2'); d UUID; x UUID; y JSONB;
BEGIN
    d := pg_temp.plaats('i2', 'pdf', 1004, 'I2'); PERFORM pg_temp.boek(pg_temp.lever(d, p, 48, 48));
    x := pg_temp.plaats('i2b', 'pdf', NULL, 'I2');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('SELECT kantoor_dossier_leverancier(ORG, %L, 1005)', x)) = '42501', 'Inbraak 2: een medewerker bevestigt geen leverancier');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_leverancier(ORG, %L, 1099)', x)) = 'P0002', 'Inbraak 2: een leverancier van een ander bedrijf kan niet');
    PERFORM pg_temp.eis(pg_temp.als('', 'SELECT kantoor_dossier_plaats(ORG, ''upload'', ''i2v'', ''pdf'', 1099, ''Z'')') = 'P0002', 'Inbraak 2: ook niet bij direct plaatsen');
    PERFORM kantoor_dossier_leverancier('00000000-0000-0000-0000-00000000001d', x, 1004);
    y := kantoor_dossier_leverancier('00000000-0000-0000-0000-00000000001d', x, 1005);
    PERFORM pg_temp.eis((y->>'ok')::bool AND (SELECT vraag IS NULL FROM kantoor_dossiers WHERE id = x), 'Inbraak 2: na de juiste leverancier is de oude vraag weg');
    PERFORM pg_temp.eis(pg_temp.als('mede', 'SELECT kantoor_dossier_plaats(ORG, ''mail'', ''i8'', ''pdf'', 1005, ''ZZZ'')') = '42501' AND NOT EXISTS (SELECT 1 FROM kantoor_dossier_bronnen WHERE bron_id = 'i8'),
        'Inbraak 8: een medewerker kan geen post op een eigen dossier zetten');
END $$;

-- 3. Zelf in het logboek schrijven verstopt geen tekort.
DO $$
DECLARE p UUID := pg_temp.prod('I3'); d UUID; o UUID; c JSONB;
BEGIN
    d := pg_temp.plaats('i3', 'pdf', 1006, 'I3'); o := pg_temp.lever(d, p, 48, 40);
    PERFORM pg_temp.als('mede', format('SELECT winkel_muteer_voorraad(ORG, %L, ''telling'', 0)', p));
    PERFORM pg_temp.eis(pg_temp.als('mede', format('SELECT winkel_muteer_voorraad(ORG, %L, ''ontvangst'', 8, p_idempotency_key => %L)', p, 'kantoor:' || d || ':r1:px')) IS NULL
        AND pg_temp.boek(o) = 'WV027', 'Inbraak 3: een zelfgeschreven logboekregel telt niet mee, 40 van 48 blijft een verschil');
    c := kantoor_ontvangst_controleer('00000000-0000-0000-0000-00000000001d', d);
    PERFORM pg_temp.eis(NOT (c->>'ok')::bool AND jsonb_array_length(c->'logboek_wijkt_af') = 1, 'Inbraak 3: de nacontrole meldt de zelfgeschreven regel');
END $$;

-- 5. De server is Mathijs niet.
DO $$
DECLARE d UUID;
BEGIN
    d := pg_temp.plaats('i5', 'pdf', 1007, 'I5');
    PERFORM pg_temp.eis(pg_temp.als('', format('SELECT kantoor_plafond_zet(ORG, %L, 1, ''mathijs'', 40)', d)) = '42501', 'Inbraak 5: de server kan geen plafond zetten met bron Mathijs');
END $$;

-- 6 en de oude boekfuncties: een dossierlevering gaat alleen via boek_v2 dicht.
DO $$
DECLARE p UUID := pg_temp.prod('I6'); d UUID; o UUID; l UUID; t TEXT;
BEGIN
    d := pg_temp.plaats('i6', 'pdf', 1008, 'I6'); o := pg_temp.lever(d, p, 48, 48);
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'' WHERE id = %L', o)) = 'WV031', 'Inbraak 6: een medewerker kan een levering niet zelf op geboekt zetten');
    UPDATE voorraad_invoer_regels SET plek = 'winkel', aantal = 96 WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('SELECT voorraad_invoer_boeken(ORG, %L)', o)) = 'WV031' AND pg_temp.stand(p) IS NULL, 'Inbraak 6: de oude boekfunctie weigert een levering met een dossier');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET dossier_id = NULL WHERE id = %L', o)) = 'WV031', 'Inbraak 6: een medewerker kan het dossier er niet afhalen');
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand(p) = 48, 'Inbraak 6: de goede weg werkt daarna gewoon (48)');
    PERFORM set_config('app.kantoor_boekt', '', true);
    INSERT INTO voorraad_invoer (organization_id, bron) VALUES ('00000000-0000-0000-0000-00000000001d', 'handmatig') RETURNING id INTO l;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam, plek, winkel_product_id, aantal) VALUES ('00000000-0000-0000-0000-00000000001d', l, 'Los', 'winkel', p, 2);
    t := pg_temp.als('mede', format('SELECT voorraad_invoer_boeken(ORG, %L)', l));
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.stand(p) = 50, 'Bestaand: een gewone levering zonder dossier boekt de oude functie zoals altijd');
END $$;

-- 7. Lijkende nummers.
DO $$
DECLARE a UUID; b UUID; c UUID; t TEXT;
BEGIN
    PERFORM pg_temp.plaats('i7a', 'pdf', 1009, 'F5-5'); b := pg_temp.plaats('i7b', 'pdf', 1009, 'F-55'); c := pg_temp.plaats('i7c', 'pdf', 1009, 'F-55');
    PERFORM pg_temp.eis((SELECT count(*) FROM kantoor_dossiers WHERE id IN (b, c) AND status = 'voorlopig') = 2, 'Inbraak 7: ook een nummer waar nog een vraag over openstaat telt mee');
    PERFORM pg_temp.plaats('i7d', 'pdf', 1010, 'F-010'); a := pg_temp.plaats('i7e', 'pdf', 1010, 'F-10');
    PERFORM pg_temp.plaats('i7f', 'pdf', 1010, '2026/0012'); b := pg_temp.plaats('i7g', 'pdf', 1010, '2026/12');
    PERFORM pg_temp.plaats('i7h', 'pdf', 1010, '2027-012'); c := pg_temp.plaats('i7i', 'pdf', 1010, '2027012');
    PERFORM pg_temp.eis((SELECT count(*) FROM kantoor_dossiers WHERE id IN (a, b, c) AND status = 'voorlopig' AND vraag LIKE '%lijkt op%') = 3, 'Inbraak 7: voorloopnullen midden in het nummer zijn een vraag');
    t := pg_temp.los(a);
    PERFORM pg_temp.eis(t IS NULL AND (SELECT status = 'open' AND vraag IS NULL FROM kantoor_dossiers WHERE id = a), 'Inbraak 7: Mathijs zegt "andere factuur" = dossier open');
    PERFORM pg_temp.plaats('i7k', 'pdf', 1014, 'K5'); b := pg_temp.plaats('i7l', 'pdf', 1014, 'K5-0'); c := pg_temp.plaats('i7m', 'pdf', 1014, 'K51');
    PERFORM pg_temp.eis((SELECT count(*) FROM kantoor_dossiers WHERE id IN (b, c) AND status = 'open') = 2, 'Inbraak 7: K5, K5-0 en K51 zijn gewoon andere facturen');
    a := pg_temp.plaats('i7j', 'pdf', NULL, 'F-77');
    PERFORM pg_temp.eis(pg_temp.los(a) = '22023', 'Inbraak 7: zonder bevestigde leverancier valt er niets te beantwoorden');
END $$;

-- 9. Vergelijken op het vaste plafond.
DO $$
DECLARE p UUID := pg_temp.prod('I9'); b UUID; f UUID; o UUID; v JSONB;
BEGIN
    b := pg_temp.plaats('i9p', 'pakbon', 1011, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 46, 46, 'pakbon'));
    f := pg_temp.plaats('i9f', 'pdf', 1011, 'I9'); o := pg_temp.lever(f, p, 48, 0);
    UPDATE voorraad_invoer_regels SET gefactureerd_aantal = 46 WHERE invoer_id = o;
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    v := kantoor_dossier_vergelijk('00000000-0000-0000-0000-00000000001d', b);
    PERFORM pg_temp.eis((v->'verschillen'->0->>'verschil')::numeric = 2, 'Inbraak 9: het gefactureerde aantal in de levering aanpassen verstopt het verschil niet');
END $$;

-- Laag: product na akkoord, lege levering, extra regels na boeking.
DO $$
DECLARE p UUID := pg_temp.prod('I12'); q UUID := pg_temp.prod('I12b'); d UUID; o UUID; t TEXT;
BEGIN
    d := pg_temp.plaats('i12', 'pdf', 1012, 'I12'); o := pg_temp.lever(d, p, 48, 40);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_verschil_akkoord(ORG, %L, 1, 40)', o));
    UPDATE voorraad_invoer_regels SET winkel_product_id = q WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV027', 'Inbraak 12: na het akkoord een ander product kiezen = weer stop');
    UPDATE voorraad_invoer_regels SET winkel_product_id = p WHERE invoer_id = o; t := pg_temp.boek(o);
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.als('', format('SELECT kantoor_plafond_zet(ORG, %L, 2, ''factuur'', 48)', d)) = 'WV028', 'Inbraak 13: na de eerste boeking komen er geen factuurregels meer bij');
    d := pg_temp.plaats('i11', 'pdf', 1013, 'I11'); o := pg_temp.lever(d, p, 48, 48, NULL); UPDATE voorraad_invoer_regels SET overslaan = true WHERE invoer_id = o;
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV021', 'Inbraak 11: zonder plafonds gaat een lege levering niet op geboekt');
END $$;
SELECT pg_temp.eis(NOT has_function_privilege('anon', 'public.kantoor_dossier_los(uuid, uuid, uuid[])', 'EXECUTE'), 'Inbraak: een bezoeker kan geen vraag beantwoorden');

-- Het antwoord van Mathijs geldt naar twee kanten, en alleen een actieve eigenaar telt.
DO $$
DECLARE p UUID := pg_temp.prod('I15'); b UUID; f UUID; o UUID; t TEXT;
BEGIN
    b := pg_temp.plaats('i15p', 'pakbon', 1015, NULL); o := pg_temp.lever(b, p, 10, 8, 'pakbon');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_verschil_akkoord(ORG, %L, 1, 8)', o)); PERFORM pg_temp.boek(o);
    f := pg_temp.plaats('i15f', 'pdf', 1015, 'I15');
    UPDATE organization_members SET status = 'inactive' WHERE user_id = '00000000-0000-0000-0000-0000000001f1';
    PERFORM pg_temp.eis(pg_temp.los(f) = '42501', 'Inbraak 15: een eigenaar die niet meer actief is mag niets');
    UPDATE organization_members SET status = 'active' WHERE user_id = '00000000-0000-0000-0000-0000000001f1';
    PERFORM pg_temp.los(f); t := pg_temp.boek(pg_temp.lever(f, p, 5, 5));
    PERFORM pg_temp.eis(t IS NULL, 'Inbraak 15: na "andere levering" boekt de factuur');
    PERFORM pg_temp.eis(pg_temp.boek(pg_temp.lever(b, p, 10, 2, 'pakbon')) IS NULL AND pg_temp.stand(p) = 15, 'Inbraak 15: de nalevering op de pakbon stelt die vraag niet nog eens');
END $$;

-- ── Tweede keuring ─────────────────────────────────────────────────────────
DO $$
DECLARE p UUID := pg_temp.prod('J1'); b UUID; f UUID; f1 UUID; x UUID; o UUID; t TEXT;
BEGIN
    -- Tweede foto van een pakbon die al aan een factuur hangt.
    b := pg_temp.plaats('j1p', 'pakbon', 1016, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 48, 46 + 2, 'pakbon'));
    f1 := pg_temp.plaats('j1voor', 'pdf', 1017, 'los');
    f := pg_temp.plaats('j1f', 'pdf', 1016, 'F-1'); PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000001d', f, 1, 'factuur', 48, p);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    x := pg_temp.plaats('j1p2', 'foto', 1016, NULL);
    PERFORM pg_temp.eis(pg_temp.boek(pg_temp.lever(x, p, 48, 48, 'pakbon')) = 'WV030' AND pg_temp.stand(p) = 48, 'Tweede keuring 1: een tweede foto van een gekoppelde pakbon blijft een vraag, 48');
    f1 := pg_temp.plaats('j1f1', 'pdf', 1016, 'F1');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = f1) = 'voorlopig', 'Tweede keuring 2: F1 lijkt op de gekoppelde F-1 = vraag');

    -- F1 stond al open voordat F-1 aan de pakbon werd gekoppeld.
    p := pg_temp.prod('J2');
    f1 := pg_temp.plaats('j2f1', 'pdf', 1018, 'G1'); b := pg_temp.plaats('j2p', 'pakbon', 1018, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 48, 48, 'pakbon'));
    f := pg_temp.plaats('j2f', 'pdf', 1018, 'G-1'); PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000001d', f, 1, 'factuur', 48, p); PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    PERFORM pg_temp.eis(pg_temp.boek(pg_temp.lever(f1, p, 48, 48)) = 'WV030' AND pg_temp.stand(p) = 48, 'Tweede keuring 2: G1 boekt niet nadat G-1 aan de pakbon is gekoppeld');
END $$;
DO $$
DECLARE p UUID := pg_temp.prod('J3'); a UUID; b UUID; f UUID; n JSONB; o UUID; t TEXT;
BEGIN
    -- Antwoorden geldt alleen voor wat Mathijs zag.
    a := pg_temp.plaats('j3a', 'pdf', 1019, 'A-7'); b := pg_temp.plaats('j3p', 'pakbon', 1019, NULL); f := pg_temp.plaats('j3b', 'pdf', 1019, 'A7');
    PERFORM pg_temp.boek(pg_temp.lever(b, p, 48, 48, 'pakbon'));
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_los(ORG, %L, ARRAY[%L]::uuid[])', f, a));
    PERFORM pg_temp.eis((SELECT status = 'voorlopig' AND vraag LIKE 'hoort factuur%' FROM kantoor_dossiers WHERE id = f)
        AND pg_temp.boek(pg_temp.lever(f, p, 48, 48)) = 'WV020' AND pg_temp.stand(p) = 48, 'Tweede keuring 3: "anders dan A-7" beantwoordt niet ook de vraag over de pakbon');
    PERFORM pg_temp.eis(jsonb_array_length(kantoor_dossier_vragen('00000000-0000-0000-0000-00000000001d', f)) = 1, 'Tweede keuring 3: het scherm krijgt alle vragen die nog openstaan');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_los(ORG, %L, ARRAY[%L]::uuid[])', f, gen_random_uuid())) = '22023'
        AND pg_temp.als('baas', format('SELECT kantoor_dossier_los(ORG, %L, NULL)', f)) = '22023', 'Tweede keuring 3: een antwoord op een vraag die er niet is wordt geweigerd');
END $$;
DO $$
DECLARE p UUID := pg_temp.prod('J4'); d UUID; o UUID; l UUID; f UUID; b UUID; t TEXT; i INTEGER;
BEGIN
    d := pg_temp.plaats('j4', 'pdf', 1020, 'J4');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('INSERT INTO voorraad_invoer (organization_id, bron, status, dossier_id) VALUES (ORG, ''pdf'', ''geboekt'', %L)', d)) = 'WV031', 'Tweede keuring 4: ook niet als geboekt invoegen');
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, factuurnummer) VALUES ('00000000-0000-0000-0000-00000000001d', 'pdf', 1020, 'J-4') RETURNING id INTO l;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer SET status = ''geboekt'', dossier_id = %L WHERE id = %L', d, l)) = 'WV031'
        AND pg_temp.als('mede', format('UPDATE voorraad_invoer SET dossier_id = %L WHERE id = %L', d, l)) = 'WV031', 'Tweede keuring 4: een gewone levering aan een dossier hangen kan niet');
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam, plek, winkel_product_id, aantal) VALUES ('00000000-0000-0000-0000-00000000001d', l, 'J4', 'winkel', p, 48);
    PERFORM pg_temp.als('mede', format('SELECT voorraad_invoer_boeken(ORG, %L)', l));
    o := pg_temp.lever(d, p, 48, 48);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV030' AND pg_temp.stand(p) = 48, 'Tweede keuring 5: al geboekt langs de oude weg met hetzelfde nummer = vraag');
    PERFORM pg_temp.los(d); t := pg_temp.boek(o);
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.stand(p) = 96, 'Tweede keuring 5: "andere factuur" werkt daar ook');
    -- Hetzelfde bier zelf ingevoerd bij een andere leverancier: het product telt, welk nummer en welke kaart er ook bij staat.
    d := pg_temp.plaats('j6x', 'pdf', 1007, '2026-100'); o := pg_temp.lever(d, p, 5, 5);
    PERFORM pg_temp.eis(pg_temp.boek(o) = 'WV030' AND pg_temp.stand(p) = 96, 'Tweede keuring 6: hetzelfde product net zelf ingevoerd bij een ander = vraag');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_los(ORG, %L, ARRAY[%L]::uuid[])', d, l));
    PERFORM pg_temp.eis(pg_temp.boek(o) IS NULL AND pg_temp.stand(p) = 101, 'Tweede keuring 6: een keer nee en hij boekt');
    p := pg_temp.prod('J6');
    -- Gewone weken: facturen achter elkaar, en een nalevering op een gekoppelde pakbon.
    PERFORM pg_temp.eis(pg_temp.boek(pg_temp.lever(pg_temp.plaats('j6a', 'pdf', 1007, '2026-101'), p, 5, 5)) IS NULL
        AND pg_temp.boek(pg_temp.lever(pg_temp.plaats('j6b', 'pdf', 1007, '2026-102'), p, 5, 5)) IS NULL, 'Tweede keuring 6: wekelijkse facturen boeken zonder extra vraag');
    INSERT INTO leveranciers (id, organization_id, naam) VALUES (1021, '00000000-0000-0000-0000-00000000001d', 'Lev 21');
    b := pg_temp.plaats('j6p', 'pakbon', 1021, NULL); o := pg_temp.lever(b, p, 10, 8, 'pakbon');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_verschil_akkoord(ORG, %L, 1, 8)', o)); PERFORM pg_temp.boek(o);
    f := pg_temp.plaats('j6f', 'pdf', 1021, '2026-201'); PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000001d', f, 1, 'factuur', 10, p); PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    t := pg_temp.boek(pg_temp.lever(pg_temp.plaats('j6g', 'pdf', 1021, '2026-202'), p, 5, 5));
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.boek(pg_temp.lever(b, p, 10, 2, 'pakbon')) IS NULL, 'Tweede keuring 6: nalevering op een gekoppelde pakbon, na de volgende factuur, geeft geen extra vraag');
    -- Precies hetzelfde nummer: nette weigering.
    b := pg_temp.plaats('j7p', 'pakbon', 1021, NULL); d := (SELECT id FROM kantoor_dossiers WHERE factuurnummer = '2026-202');
    INSERT INTO kantoor_dossiers (organization_id, status, leverancier_id, factuurnummer) VALUES ('00000000-0000-0000-0000-00000000001d', 'voorlopig', 1021, '2026-202') RETURNING id INTO f;
    PERFORM pg_temp.eis(pg_temp.los(f) = 'WV024' AND pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b)) = 'WV024', 'Tweede keuring 7: precies hetzelfde nummer geeft een nette weigering');
END $$;
SELECT pg_temp.eis(NOT has_table_privilege('service_role', 'public.kantoor_plafonds', 'INSERT,UPDATE,DELETE,TRUNCATE'), 'Tweede keuring 8: ook de server kan geen akkoord in de tabel schrijven');

DO $$
DECLARE a UUID; f UUID; b UUID; q TEXT; p UUID := pg_temp.prod('J9');
BEGIN
    INSERT INTO leveranciers (id, organization_id, naam) VALUES (1022, '00000000-0000-0000-0000-00000000001d', 'Lev 22');
    a := pg_temp.plaats('j9a', 'pdf', 1022, 'S-1'); f := pg_temp.plaats('j9b', 'pdf', 1022, 'S1');
    INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000001f9'); INSERT INTO organization_members (organization_id, user_id, role, status) VALUES ('00000000-0000-0000-0000-00000000001e', '00000000-0000-0000-0000-0000000001f9', 'Admin', 'active');
    PERFORM set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000001f9', false);
    q := pg_temp.fout(format('SELECT kantoor_dossier_vragen(%L, %L)', '00000000-0000-0000-0000-00000000001d', f));
    PERFORM set_config('request.jwt.claim.sub', '', false);
    PERFORM pg_temp.eis(q = '42501', 'Rand: een ander bedrijf leest de vragen niet');
    q := format('SELECT kantoor_dossier_los(ORG, %L, ARRAY[%L]::uuid[])', f, a);
    UPDATE kantoor_dossiers SET status = 'gestopt' WHERE id = f;
    PERFORM pg_temp.eis(pg_temp.als('baas', q) = '22023', 'Rand: een gestopt dossier gaat met een antwoord niet weer open');
    UPDATE kantoor_dossiers SET status = 'voorlopig' WHERE id = f;
    UPDATE organization_members SET status = 'inactive' WHERE user_id = '00000000-0000-0000-0000-0000000001f1';
    PERFORM pg_temp.eis(pg_temp.als('baas', q) = '42501', 'Rand: een eigenaar die niet meer actief is beantwoordt geen vraag');
    UPDATE organization_members SET status = 'active' WHERE user_id = '00000000-0000-0000-0000-0000000001f1';
    INSERT INTO leveranciers (id, organization_id, naam) VALUES (1023, '00000000-0000-0000-0000-00000000001d', 'Lev 23');
    b := pg_temp.plaats('j9p', 'pakbon', 1023, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 5, 5, 'pakbon'));
    f := pg_temp.plaats('j9f', 'pdf', 1023, 'S-9'); PERFORM kantoor_plafond_zet('00000000-0000-0000-0000-00000000001d', f, 1, 'factuur', 5, p); PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    PERFORM pg_temp.eis(kantoor_dossier_vragen('00000000-0000-0000-0000-00000000001d', b) = '[]'::jsonb, 'Rand: een pakbon stelt geen vraag over zijn eigen factuur');
END $$;

-- ── Derde keuring ──────────────────────────────────────────────────────────
DO $$
DECLARE org CONSTANT UUID := '00000000-0000-0000-0000-00000000001d'; p UUID := pg_temp.prod('K1'); q UUID := pg_temp.prod('K1b'); b UUID; f UUID; g UUID; h UUID; o UUID; t TEXT;
BEGIN
    INSERT INTO leveranciers (id, organization_id, naam) SELECT 1030 + n, org, 'Lev ' || (30 + n) FROM generate_series(1, 6) n;
    -- Eén levering, twee facturen.
    b := pg_temp.plaats('k1p', 'pakbon', 1031, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 48, 48, 'pakbon'));
    f := pg_temp.plaats('k1a', 'pdf', 1031, 'K-100'); PERFORM kantoor_plafond_zet(org, f, 1, 'factuur', 24, p); PERFORM kantoor_plafond_zet(org, f, 2, 'factuur', 24, q);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    g := pg_temp.plaats('k1b', 'pdf', 1031, 'K-200');
    PERFORM pg_temp.eis((SELECT status = 'voorlopig' AND vraag LIKE 'hoort factuur%' FROM kantoor_dossiers WHERE id = g)
        AND pg_temp.boek(pg_temp.lever(g, p, 24, 24)) = 'WV020' AND pg_temp.stand(p) = 48, 'Derde keuring 1: dekt de eerste factuur maar 24 van de 48, dan is de tweede factuur een vraag');
    PERFORM kantoor_plafond_zet(org, g, 1, 'factuur', 24, p);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', g, b));
    h := pg_temp.plaats('k1c', 'pdf', 1031, 'K-300');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = h) = 'open', 'Derde keuring 1: dekken twee facturen samen alles, dan is de volgende gewoon open');
    -- Eerst gekoppeld, dan pas de pakbon boeken; de tweede factuur is al geboekt.
    b := pg_temp.plaats('k2p', 'pakbon', 1032, NULL); o := pg_temp.lever(b, p, 48, 48, 'pakbon');
    f := pg_temp.plaats('k2a', 'pdf', 1032, 'L-100'); PERFORM kantoor_plafond_zet(org, f, 1, 'factuur', 24, p);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    t := pg_temp.boek(pg_temp.lever(pg_temp.plaats('k2b', 'pdf', 1032, 'L-200'), p, 24, 24));
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.boek(o) = 'WV030', 'Derde keuring 1: andersom, een half gedekte pakbon na een geboekte factuur, is ook een vraag');
    -- Oude weg met nummer, daarna de pakbon zonder nummer; en andersom.
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id, factuurnummer) VALUES (org, 'pdf', 1033, 'OUD-1') RETURNING id INTO o;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam, plek, winkel_product_id, aantal) VALUES (org, o, 'Oud', 'winkel', p, 1);
    PERFORM voorraad_invoer_boeken(org, o);
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_id) VALUES (org, 'handmatig', 1034) RETURNING id INTO o;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam, plek, winkel_product_id, aantal) VALUES (org, o, 'Oud', 'winkel', p, 1);
    PERFORM voorraad_invoer_boeken(org, o);
    PERFORM pg_temp.eis(pg_temp.boek(pg_temp.lever(pg_temp.plaats('k3p', 'pakbon', 1033, NULL), p, 1, 1, 'pakbon')) = 'WV030', 'Derde keuring 2: de pakbon van een langs de oude weg geboekte factuur is een vraag');
    h := pg_temp.plaats('k3f', 'pdf', 1034, 'NIEUW-1');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = h) = 'voorlopig', 'Derde keuring 2: een met de hand geboekte levering zonder nummer ook');
    h := pg_temp.plaats('k3g', 'pdf', 1033, 'NIEUW-2');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = h) = 'open', 'Derde keuring 2: een ander nummer dan de oude boeking is geen vraag');
    -- Geen ketting van koppelingen.
    b := pg_temp.plaats('k5p', 'pakbon', 1035, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 1, 1, 'pakbon'));
    f := pg_temp.plaats('k5a', 'pdf', 1035, 'BB9'); g := pg_temp.plaats('k5b', 'pdf', 1035, 'AA1'); h := pg_temp.plaats('k5c', 'pdf', 1035, 'CC3');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', g, f)) = '22023', 'Derde keuring 3: koppelen aan een factuur die zelf gekoppeld is kan niet');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', h, g)) IS NULL
        AND pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', g, b)) = '22023', 'Derde keuring 3: ook niet in de andere volgorde');
END $$;

-- Slotkeuring: een medewerker kan niet doen alsof een factuur de hele levering dekt.
DO $$
DECLARE org CONSTANT UUID := '00000000-0000-0000-0000-00000000001d'; a UUID := pg_temp.prod('W3a'); c UUID := pg_temp.prod('W3b'); b UUID; f UUID; g UUID; o UUID; r INTEGER;
BEGIN
    b := pg_temp.plaats('w3p', 'pakbon', 1036, NULL); PERFORM kantoor_plafond_zet(org, b, 2, 'pakbon', 24, c);
    o := pg_temp.lever(b, a, 24, 24, 'pakbon');
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, winkel_product_id, omrekening, ontvangen_aantal, afgetikt_at) VALUES (org, o, 2, 'Regel 2', c, 1, 24, now());
    PERFORM pg_temp.boek(o);
    f := pg_temp.plaats('w3f', 'pdf', 1036, 'W-100'); PERFORM kantoor_plafond_zet(org, f, 1, 'factuur', 24, a); PERFORM kantoor_plafond_zet(org, f, 2, 'factuur', 24);
    INSERT INTO voorraad_invoer (organization_id, bron, dossier_id) VALUES (org, 'pdf', f) RETURNING id INTO o;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam) VALUES (org, o, 2, 'Iets anders');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', f, b));
    PERFORM pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET winkel_product_id = %L WHERE invoer_id = %L', c, o));
    g := pg_temp.plaats('w3g', 'pdf', 1036, 'W-200');
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = g) = 'voorlopig' AND pg_temp.boek(pg_temp.lever(g, c, 24, 24)) = 'WV020' AND pg_temp.stand(c) = 24,
        'Slotkeuring: een product invullen op de leveringsregel dekt niets, stand blijft 24');
END $$;

-- Een onbekend product mag later worden aangevuld, maar niet gewisseld, en niet na het boeken.
DO $$
DECLARE org CONSTANT UUID := '00000000-0000-0000-0000-00000000001d'; a UUID := pg_temp.prod('AV1'); c UUID := pg_temp.prod('AV2'); d UUID; o UUID; t TEXT;
BEGIN
    INSERT INTO leveranciers (id, organization_id, naam) VALUES (1040, org, 'Lev 40');
    d := pg_temp.plaats('av1', 'pdf', 1040, 'AV-1'); PERFORM kantoor_plafond_zet(org, d, 1, 'factuur', 10);
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_plafond_zet(%L, %L, 1, ''factuur'', 12, %L)', org, d, a)) = 'WV028', 'Aanvullen: het aantal gaat niet mee omhoog');
    PERFORM kantoor_plafond_zet(org, d, 1, 'factuur', 10, a);
    PERFORM pg_temp.eis((SELECT winkel_product_id = a AND aantal = 10 FROM kantoor_plafonds WHERE dossier_id = d), 'Aanvullen: een onbekend product wordt ingevuld, het aantal blijft 10');
    PERFORM pg_temp.eis(pg_temp.fout(format('SELECT kantoor_plafond_zet(%L, %L, 1, ''factuur'', 10, %L)', org, d, c)) = 'WV028', 'Aanvullen: een bekend product wisselen kan niet');
END $$;

-- Een factuur waarvan de vraag vanzelf vervalt, blijft niet eeuwig wachten.
DO $$
DECLARE org CONSTANT UUID := '00000000-0000-0000-0000-00000000001d'; p UUID := pg_temp.prod('VW'); b UUID; u1 UUID; u2 UUID; q TEXT; t TEXT;
BEGIN
    INSERT INTO leveranciers (id, organization_id, naam) VALUES (1041, org, 'Lev 41');
    b := pg_temp.plaats('vwp', 'pakbon', 1041, NULL); PERFORM pg_temp.boek(pg_temp.lever(b, p, 48, 48, 'pakbon'));
    u1 := pg_temp.plaats('vw1', 'pdf', 1041, 'VW-100'); PERFORM kantoor_plafond_zet(org, u1, 1, 'factuur', 48, p);
    u2 := pg_temp.plaats('vw2', 'pdf', 1041, 'VW-200');
    q := format('SELECT kantoor_dossier_los(ORG, %L, ARRAY[]::uuid[])', u2);
    PERFORM pg_temp.eis(pg_temp.als('baas', q) = '22023', 'Vastzitten: staat er nog een vraag open, dan opent een leeg antwoord niets');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_koppel(ORG, %L, %L)', u1, b));
    PERFORM pg_temp.eis((SELECT status FROM kantoor_dossiers WHERE id = u2) = 'voorlopig' AND kantoor_dossier_vragen(org, u2) = '[]'::jsonb
        AND pg_temp.als('mede', q) = '42501', 'Vastzitten: een medewerker opent de wachtende factuur niet');
    t := pg_temp.als('baas', q);
    PERFORM pg_temp.eis(t IS NULL AND (SELECT status = 'open' AND vraag IS NULL FROM kantoor_dossiers WHERE id = u2), 'Vastzitten: is er geen vraag meer, dan opent Mathijs de factuur');
    t := pg_temp.boek(pg_temp.lever(u2, p, 10, 10));
    PERFORM pg_temp.eis(t IS NULL AND pg_temp.stand(p) = 58, 'Vastzitten: daarna boekt die factuur gewoon');
END $$;
