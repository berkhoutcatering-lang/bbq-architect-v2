-- Tests voor migratie 20270105090000_kantoor_schap. Alleen op de lokale test-Postgres;
-- zie draai.sh. Alle gegevens verzonnen.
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
    PERFORM set_config('request.jwt.claim.sub', CASE wie WHEN 'baas' THEN '00000000-0000-0000-0000-0000000008f1' WHEN 'mede' THEN '00000000-0000-0000-0000-0000000008f2'
        WHEN 'vreemd' THEN '00000000-0000-0000-0000-0000000008f3' ELSE '' END, true);
    PERFORM set_config('role', CASE wie WHEN 'server' THEN 'service_role' WHEN 'niemand' THEN 'anon' ELSE 'authenticated' END, true);
    BEGIN
        IF q ILIKE 'select%' THEN EXECUTE q INTO v; ELSE EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; v := 'rijen:' || n; END IF;
    EXCEPTION WHEN OTHERS THEN v := 'fout:' || SQLSTATE; END;
    PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.o() RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT '00000000-0000-0000-0000-0000000008a0'::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.p(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000085' || lpad(n::text, 2, '0'))::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.a(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000086' || lpad(n::text, 2, '0'))::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.l(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000087' || lpad(n::text, 2, '0'))::uuid $$;
GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON voorraad_invoer, voorraad_invoer_regels TO authenticated, service_role;
INSERT INTO organizations (id, name) VALUES (pg_temp.o(), 'Schap'), ('00000000-0000-0000-0000-0000000008b0', 'Ander');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    (pg_temp.o(), '00000000-0000-0000-0000-0000000008f1', 'Admin', 'active'), (pg_temp.o(), '00000000-0000-0000-0000-0000000008f2', 'Medewerker', 'active'),
    ('00000000-0000-0000-0000-0000000008b0', '00000000-0000-0000-0000-0000000008f3', 'Admin', 'active');
INSERT INTO leveranciers (id, organization_id, naam) SELECT 1800 + n, pg_temp.o(), 'Schapbrouwerij ' || n FROM generate_series(1, 19) n;
INSERT INTO opslag_locaties (id, organization_id, code, naam, soort, parent_id) VALUES (pg_temp.l(1), pg_temp.o(), 'WINKEL', 'Winkel', 'ruimte', NULL), (pg_temp.l(2), pg_temp.o(), 'KOELCEL', 'Koelcel', 'ruimte', NULL),
    (pg_temp.l(3), '00000000-0000-0000-0000-0000000008b0', 'BIER', 'Bier van een ander', 'afdeling', NULL);
INSERT INTO opslag_locaties (id, organization_id, code, naam, soort, parent_id) VALUES (pg_temp.l(4), pg_temp.o(), 'BIER', 'Speciaalbier', 'afdeling', pg_temp.l(1)), (pg_temp.l(5), pg_temp.o(), 'KAST', 'Kast bij de deur', 'kast', pg_temp.l(1)),
    (pg_temp.l(6), pg_temp.o(), 'PLANK', 'Plank in de koelcel', 'plank', pg_temp.l(2));

CREATE OR REPLACE FUNCTION pg_temp.post(n TEXT, lev INT) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE v JSONB; p UUID;
BEGIN
    p := (kantoor_post_ontvang(pg_temp.o(), 'gmail:' || n, 'mail', 'test@voorbeeld.nl', '2027-01-10', n || '.pdf', 'pdf', md5(n) || md5(n), true, 'gmail:' || n) ->> 'id')::uuid;
    v := kantoor_post_plaats_op(pg_temp.o(), p, lev, n, 'test', 'inkoopfactuur', '[]', '2027-01-05');
    INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan, modus) VALUES (pg_temp.o(), 'levering', 'kantoor_post', p, n, 'schaduw', jsonb_build_object('dossier_id', v ->> 'dossier_id'), 'echt');
    RETURN (v ->> 'dossier_id')::uuid;
END $$;
-- Regels in het kort: [["naam", "artikelnummer", btw, inhoud], …]. Altijd 2 dozen voor € 24,00; zonder inhoud zitten er 12 in: 24 stuks, € 2,00 per stuk.
CREATE OR REPLACE FUNCTION pg_temp.klaar(d UUID, regels JSONB) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('server', format('SELECT kantoor_telling_klaarzetten(%L, %L, %L, ''Schapbrouwerij'', ''2027-01-05'', 12100, %L)', pg_temp.o(), d, (SELECT id FROM kantoor_ketens WHERE plan ->> 'dossier_id' = d::text LIMIT 1),
        (SELECT jsonb_agg(jsonb_build_object('nr', nr, 'naam', e ->> 0, 'code', e ->> 1, 'btw_pct', (e ->> 2)::int, 'aantal', 2, 'eenheid', 'Doos', 'inhoud', COALESCE((e ->> 3)::int, 12), 'prijs_cents', 2400)) FROM jsonb_array_elements(regels) WITH ORDINALITY x(e, nr)))) $$;
CREATE OR REPLACE FUNCTION pg_temp.regel(d UUID, n INT) RETURNS voorraad_invoer_regels LANGUAGE sql AS $$
    SELECT x FROM voorraad_invoer_regels x JOIN voorraad_invoer i ON i.id = x.invoer_id WHERE i.dossier_id = d AND i.status <> 'verworpen' AND x.volgorde = n $$;
CREATE OR REPLACE FUNCTION pg_temp.inv(d UUID) RETURNS UUID LANGUAGE sql AS $$ SELECT id FROM voorraad_invoer WHERE dossier_id = d AND status <> 'verworpen' $$;
CREATE OR REPLACE FUNCTION pg_temp.koppel(d UUID, n INT, p UUID, f INT DEFAULT 12) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('baas', format('SELECT kantoor_koppeling_zet(%L, %L, %L, %s)', pg_temp.o(), (pg_temp.regel(d, n)).id, p, f)) $$;
CREATE OR REPLACE FUNCTION pg_temp.nieuw(d UUID, n INT, naam TEXT, type TEXT DEFAULT 'bier', pct NUMERIC DEFAULT NULL, wie TEXT DEFAULT 'baas', f INT DEFAULT 12) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(wie, format('SELECT kantoor_regel_nieuw(%L, %L, %L, %L, %L, %L)', pg_temp.o(), (pg_temp.regel(d, n)).id, naam, type, f, pct)) $$;
CREATE OR REPLACE FUNCTION pg_temp.tel(d UUID, n INT, stuks INT DEFAULT 24) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 0, geteld_los = %s, geteld_kapot = 0, ontvangen_aantal = %s, afgetikt_at = now() WHERE id = %L', stuks, stuks, (pg_temp.regel(d, n)).id)) $$;
CREATE OR REPLACE FUNCTION pg_temp.boek(d UUID) RETURNS TEXT LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_temp.tel(d, x.volgorde) FROM voorraad_invoer_regels x WHERE x.invoer_id = pg_temp.inv(d) AND x.ontvangen_aantal IS NULL;
    RETURN pg_temp.als('server', format('SELECT kantoor_ontvangst_boek_v2(%L, %L)', pg_temp.o(), pg_temp.inv(d)));
END $$;
-- Een regel van het voorstel, zoals schap.ts hem maakt. extra wint van de standaard. Naam en soort van een nieuw product vult vraag() in.
CREATE OR REPLACE FUNCTION pg_temp.wil(n INT, p UUID, prijs INT, extra JSONB DEFAULT '{}') RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_build_object('regel', n, 'soort', CASE WHEN p IS NULL THEN 'nieuw' ELSE 'bekend' END, 'naam', (SELECT naam FROM winkel_producten WHERE id = p), 'type', (SELECT type FROM winkel_producten WHERE id = p), 'product_id', p, 'inkoop_cents', 200, 'prijs_cents', prijs, 'btw_pct', 21,
        'statiegeld_cents', 15, 'afdeling_id', pg_temp.l(4), 'alcohol_pct', NULL, 'foto_id', NULL, 'mist', '[]'::jsonb, 'open', '["barcode"]'::jsonb,
        'oud', (SELECT jsonb_build_object('inkoop_cents', inkoop_excl_cents, 'prijs_cents', winkelprijs_incl_cents, 'actief', actief) FROM winkel_producten WHERE id = p)) || extra $$;
-- De vraag "Naar het schap", zoals schapServer.ts hem stelt. Geeft de taak.
CREATE OR REPLACE FUNCTION pg_temp.vraag(d UUID, regels JSONB, ronde INT DEFAULT 1) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE t UUID; o UUID := pg_temp.o();
BEGIN
    SELECT COALESCE(jsonb_agg(CASE WHEN e ->> 'naam' IS NULL THEN COALESCE(e || (SELECT jsonb_build_object('naam', COALESCE(x.concept ->> 'naam', x.bron_naam), 'type', COALESCE(x.concept ->> 'type', 'bier'))
        FROM pg_temp.regel(d, (e ->> 'regel')::int) x WHERE x.id IS NOT NULL), e) ELSE e END), '[]') INTO regels FROM jsonb_array_elements(regels) e;
    PERFORM kantoor_taken_maak(o, d, jsonb_build_array(jsonb_build_object('taak_id', 'SCHAP-01', 'team', 'T04', 'object', 'schap#' || ronde, 'voorgangers', '[]'::jsonb)));
    SELECT id INTO t FROM kantoor_opdrachten WHERE dossier_id = d AND object = 'schap#' || ronde;
    PERFORM kantoor_taak_zet(o, t, 'gereed', 'bezig', 'rol'); PERFORM kantoor_taak_zet(o, t, 'bezig', 'controle_nodig', 'rol', '{"x":1}');
    PERFORM kantoor_besluit_vraag(o, t, 'schap', 'kantoor_schap', 'Naar het schap?', jsonb_build_object('invoer_id', pg_temp.inv(d), 'regels', regels), NULL, 'vandaag', NULL);
    RETURN t;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.ja(t UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als('baas', format('SELECT kantoor_besluit_tik(%L, %L, %s)', pg_temp.o(), k.id, k.versie)) FROM kantoor_keuzes k WHERE k.opdracht_id = t ORDER BY versie DESC LIMIT 1 $$;
CREATE OR REPLACE FUNCTION pg_temp.zet(t UUID, wie TEXT DEFAULT 'server', org UUID DEFAULT pg_temp.o()) RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_schap_zet(%L, %L)', org, t)) $$;
-- Vraag, ja en uitvoeren in één keer.
CREATE OR REPLACE FUNCTION pg_temp.schap(d UUID, regels JSONB, ronde INT DEFAULT 1) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE t UUID := pg_temp.vraag(d, regels, ronde);
BEGIN PERFORM pg_temp.ja(t); RETURN pg_temp.zet(t); END $$;
CREATE OR REPLACE FUNCTION pg_temp.onthoud(d UUID, wie TEXT DEFAULT 'server') RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_nieuw_onthoud(%L, %L)', pg_temp.o(), pg_temp.inv(d))) $$;
-- De regels zoals de app ze leest vlak voor het boeken, en boeken zoals de app het doet.
CREATE OR REPLACE FUNCTION pg_temp.gezien(d UUID) RETURNS JSONB LANGUAGE sql AS $$
    SELECT jsonb_agg(jsonb_build_object('regel', volgorde, 'product', winkel_product_id, 'factor', omrekening) ORDER BY volgorde, id) FROM voorraad_invoer_regels WHERE invoer_id = pg_temp.inv(d) $$;
CREATE OR REPLACE FUNCTION pg_temp.samen(d UUID, gezien JSONB, wie TEXT DEFAULT 'server') RETURNS TEXT LANGUAGE sql AS $$ SELECT pg_temp.als(wie, format('SELECT kantoor_levering_boek(%L, %L, %L)', pg_temp.o(), pg_temp.inv(d), gezien)) $$;
CREATE OR REPLACE FUNCTION pg_temp.prod(id_ UUID) RETURNS winkel_producten LANGUAGE sql AS $$ SELECT x FROM winkel_producten x WHERE id = id_ $$;
CREATE OR REPLACE FUNCTION pg_temp.art(id_ UUID) RETURNS winkel_artikelen LANGUAGE sql AS $$ SELECT x FROM winkel_artikelen x WHERE id = id_ $$;
CREATE OR REPLACE FUNCTION pg_temp.taak(t UUID) RETURNS TEXT LANGUAGE sql AS $$ SELECT taakstatus FROM kantoor_opdrachten WHERE id = t $$;
-- Alles wat het schap kan raken, in één vingerafdruk. Gelijk = er is niets gebeurd.
CREATE OR REPLACE FUNCTION pg_temp.foto() RETURNS TEXT LANGUAGE sql AS $$
    SELECT md5(concat((SELECT string_agg(x::text, '|' ORDER BY id) FROM winkel_producten x), (SELECT string_agg(x::text, '|' ORDER BY id) FROM winkel_artikelen x), (SELECT string_agg(x::text, '|' ORDER BY id) FROM winkel_artikel_slots x),
        (SELECT string_agg(x::text, '|' ORDER BY id) FROM winkel_plaatsingen x), (SELECT string_agg(x::text, '|' ORDER BY id) FROM kantoor_opdrachten x))) $$;
-- Eén geval op zichzelf: vraag, ja, dan verandert er iets, dan pas uitvoeren. Daarna is alles weer zoals het was. kijk = wat je na afloop wilt weten; zonder kijk het antwoord.
CREATE OR REPLACE FUNCTION pg_temp.geval(d UUID, regels JSONB, verander TEXT DEFAULT NULL, kijk TEXT DEFAULT NULL, eerst TEXT DEFAULT NULL) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE t UUID; f TEXT; u TEXT;
BEGIN
    BEGIN
        IF eerst IS NOT NULL THEN EXECUTE eerst; END IF;
        t := pg_temp.vraag(d, regels, 90); PERFORM pg_temp.ja(t);
        IF verander IS NOT NULL THEN EXECUTE verander; END IF;
        IF (SELECT status FROM voorraad_invoer WHERE id = pg_temp.inv(d)) = 'concept' THEN u := pg_temp.boek(d); IF u LIKE 'fout%' THEN RAISE EXCEPTION 'boeken: %', u USING ERRCODE = 'ZZ001'; END IF; END IF;
        f := pg_temp.foto(); u := pg_temp.zet(t);
        IF u LIKE 'fout%' AND pg_temp.foto() <> f THEN u := 'half gedaan: ' || u; ELSIF u LIKE '{%' AND kijk IS NOT NULL THEN EXECUTE kijk INTO u; END IF;
        RAISE EXCEPTION '%', COALESCE(u, 'niets') USING ERRCODE = 'ZZ001';
    EXCEPTION WHEN SQLSTATE 'ZZ001' THEN u := SQLERRM; END;
    RETURN u;
END $$;
-- Waarom de enige regel bleef staan.
CREATE OR REPLACE FUNCTION pg_temp.mist(u TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT CASE WHEN u LIKE '{%' THEN (SELECT string_agg(m, ',') FROM jsonb_array_elements_text(u::jsonb #> '{overgeslagen,0,mist}') m) ELSE u END $$;

-- De kassa telt elke wijziging, zoals live. Hier zonder het WHEN van de echte triggers (dat spaart alleen werk).
CREATE CONSTRAINT TRIGGER trg_winkel_cv_artikel AFTER INSERT OR UPDATE OR DELETE ON winkel_artikelen DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.winkel_catalogus_versie_omhoog('artikel');
CREATE CONSTRAINT TRIGGER trg_winkel_cv_product AFTER INSERT OR UPDATE OR DELETE ON winkel_producten DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.winkel_catalogus_versie_omhoog('product');
CREATE CONSTRAINT TRIGGER trg_winkel_cv_slots AFTER INSERT OR UPDATE OR DELETE ON winkel_artikel_slots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.winkel_catalogus_versie_omhoog('slot');

-- Wat er al in de winkel stond.
INSERT INTO winkel_producten (id, organization_id, naam, type, winkelprijs_incl_cents, inkoop_excl_cents, btw_pct, actief, statiegeld_cents, slug, pagina_status) VALUES
    (pg_temp.p(1), pg_temp.o(), 'Schap Blond', 'bier', 350, 180, 21, true, 15, 'schap-blond', 'live'), (pg_temp.p(2), pg_temp.o(), 'Schap Tripel', 'bier', 400, 190, 21, false, 0, NULL, 'geen'),
    (pg_temp.p(3), pg_temp.o(), 'Schap Dubbel', 'bier', 380, 190, 21, true, 15, 'schap-dubbel', 'concept'), (pg_temp.p(4), pg_temp.o(), 'Schap Quadrupel', 'bier', 450, 190, 21, true, 15, 'schap-quadrupel', 'geen'),
    (pg_temp.p(5), pg_temp.o(), 'Schap Weizen', 'bier', 300, 190, 21, true, 15, 'schap-weizen', 'geen'), (pg_temp.p(6), pg_temp.o(), 'Schapkaas', 'kaas', 300, 190, 9, true, 0, NULL, 'geen'),
    (pg_temp.p(7), pg_temp.o(), 'Schap Saison', 'bier', 300, 190, 21, true, 15, 'schap-saison', 'geen'), (pg_temp.p(8), pg_temp.o(), 'Schap Porter', 'bier', 300, 190, 21, true, 15, NULL, 'geen');
UPDATE winkel_producten SET alcohol = false, alcohol_pct = 0.3 WHERE id = pg_temp.p(1);
UPDATE winkel_producten SET eenheid = 'gram', prijs_per = 100 WHERE id = pg_temp.p(6);
INSERT INTO winkel_artikelen (id, organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen, toonbank_groep) VALUES
    (pg_temp.a(1), pg_temp.o(), 'schap-blond', 'Schap Blond', 350, 21, true, true, '{webshop,toonbank}', 'Oud vak'),
    (pg_temp.a(2), pg_temp.o(), 'kistje', 'Kistje met drie', 1500, 21, true, true, '{webshop,toonbank}', 'Pakketten'), (pg_temp.a(3), pg_temp.o(), 'zes-blond', 'Zes Blond', 1900, 21, true, false, '{toonbank}', 'Pakketten'),
    (pg_temp.a(4), pg_temp.o(), 'dubbel-a', 'Dubbel', 380, 21, true, false, '{toonbank}', 'Bier'), (pg_temp.a(5), pg_temp.o(), 'dubbel-b', 'Dubbel nog eens', 380, 21, true, false, '{toonbank}', 'Bier'),
    (pg_temp.a(6), pg_temp.o(), 'schap-quadrupel', 'Schap Quadrupel', 450, 21, false, true, '{webshop}', NULL),
    (pg_temp.a(7), pg_temp.o(), 'schap-saison', 'Iets heel anders', 900, 9, true, true, '{webshop}', NULL),
    (pg_temp.a(8), pg_temp.o(), 'porter-oud', 'Porter oud', 250, 21, false, false, '{toonbank}', 'Bier'), (pg_temp.a(9), pg_temp.o(), 'porter-nu', 'Porter', 300, 21, true, false, '{toonbank}', 'Bier');
-- Eén fles in een kadodoos, aan de kassa gemaakt, en een artikel dat alleen voor events is.
INSERT INTO winkel_artikelen (id, organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen, toonbank_gebeurtenis_id) VALUES
    (pg_temp.a(10), pg_temp.o(), 'pakket-een-fles', 'Kado voor de buurman', 950, 21, true, false, '{toonbank}', gen_random_uuid()), (pg_temp.a(11), pg_temp.o(), 'tripel-event', 'Tripel op locatie', 550, 21, true, false, '{event}', NULL);
INSERT INTO winkel_artikel_slots (organization_id, artikel_id, volgorde, slot_type, naam, hoeveelheid, standaard_product_id) VALUES
    (pg_temp.o(), pg_temp.a(10), 1, 'bier', 'Tripel', 1, pg_temp.p(2)), (pg_temp.o(), pg_temp.a(11), 1, 'bier', 'Tripel', 1, pg_temp.p(2)),
    (pg_temp.o(), pg_temp.a(1), 1, 'bier', 'Blond', 1, pg_temp.p(1)), (pg_temp.o(), pg_temp.a(2), 1, 'bier', 'Blond', 1, pg_temp.p(1)), (pg_temp.o(), pg_temp.a(2), 2, 'bier', 'Tripel', 1, pg_temp.p(2)),
    (pg_temp.o(), pg_temp.a(3), 1, 'bier', 'Blond', 6, pg_temp.p(1)), (pg_temp.o(), pg_temp.a(4), 1, 'bier', 'Dubbel', 1, pg_temp.p(3)), (pg_temp.o(), pg_temp.a(5), 1, 'bier', 'Dubbel', 1, pg_temp.p(3)),
    (pg_temp.o(), pg_temp.a(6), 1, 'bier', 'Quadrupel', 1, pg_temp.p(4)), (pg_temp.o(), pg_temp.a(8), 1, 'bier', 'Porter', 1, pg_temp.p(8)), (pg_temp.o(), pg_temp.a(9), 1, 'bier', 'Porter', 1, pg_temp.p(8));
INSERT INTO winkel_plaatsingen (organization_id, product_id, locatie_id, rol) VALUES (pg_temp.o(), pg_temp.p(1), pg_temp.l(5), 'verkoop'), (pg_temp.o(), pg_temp.p(1), pg_temp.l(4), 'reserve');

-- ── "Dit is een nieuw product" en onthouden ──
DO $$
DECLARE a UUID; b UUID; c UUID; d UUID; x voorraad_invoer_regels; u TEXT; w TEXT; p UUID;
BEGIN
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    a := pg_temp.post('N-1', 1801); b := pg_temp.post('N-2', 1801);
    PERFORM pg_temp.klaar(a, '[["Nieuw blond 33cl","71",21],["Nieuw tripel 33cl","72",21]]'); PERFORM pg_temp.klaar(b, '[["Nieuw blond 33cl","71",21]]');
    PERFORM pg_temp.koppel(a, 1, pg_temp.p(1));
    PERFORM pg_temp.eis((pg_temp.regel(b, 1)).winkel_product_id = pg_temp.p(1), 'Koppelen: werkt nog als voorheen, ook op de andere open levering');
    PERFORM pg_temp.eis(pg_temp.nieuw(a, 1, 'Nieuw', wie => 'mede') = 'fout:42501' AND pg_temp.nieuw(a, 1, 'Nieuw', wie => 'vreemd') = 'fout:42501' AND pg_temp.nieuw(a, 1, 'Nieuw', wie => 'server') = 'fout:42501'
        AND pg_temp.nieuw(a, 1, 'Nieuw', wie => 'niemand') = 'fout:42501', 'Nieuw: alleen de eigenaar zegt dat iets nieuw is');
    PERFORM pg_temp.eis(pg_temp.nieuw(a, 1, '  ') = 'fout:22023' AND pg_temp.nieuw(a, 1, NULL) = 'fout:22023' AND pg_temp.nieuw(a, 1, repeat('x', 121)) = 'fout:22023' AND pg_temp.nieuw(a, 1, 'Nieuw', 'limonade') = 'fout:22023'
        AND pg_temp.nieuw(a, 1, 'Nieuw', NULL) = 'fout:22023' AND pg_temp.nieuw(a, 1, 'Nieuw', f => 0) = 'fout:22023' AND pg_temp.nieuw(a, 1, 'Nieuw', f => NULL) = 'fout:22023' AND pg_temp.nieuw(a, 1, 'Nieuw', pct => 100) = 'fout:22023'
        AND pg_temp.nieuw(a, 1, 'Nieuw', pct => -1) = 'fout:22023', 'Nieuw: zonder naam, soort, aantal of met een raar percentage gaat het niet door');
    u := pg_temp.nieuw(a, 1, '  Nieuw   Blond ', pct => 6.5); x := pg_temp.regel(a, 1);
    PERFORM pg_temp.eis(u = '24' AND x.winkel_product_id IS NULL AND x.omrekening = 12 AND x.gefactureerd_aantal = 24 AND x.plek = 'winkel' AND x.voorstel = 'geen'
        AND x.concept @> '{"nieuw": true, "naam": "Nieuw Blond", "type": "bier", "alcohol_pct": 6.5}', 'Nieuw: de regel weet dat het een nieuw product is, het aantal op de factuur is 24 stuks');
    PERFORM pg_temp.eis((SELECT aantal = 24 AND winkel_product_id IS NULL FROM kantoor_plafonds WHERE dossier_id = a AND regel = 1), 'Nieuw: het plafond is 24 stuks en hoort nog bij geen product');
    PERFORM pg_temp.eis(NOT EXISTS (SELECT 1 FROM winkel_producten WHERE naam = 'Nieuw Blond'), 'Nieuw: er is nog geen product gemaakt');
    PERFORM pg_temp.eis(NOT EXISTS (SELECT 1 FROM kantoor_artikelkoppelingen WHERE leverancier_id = 1801 AND actief) AND (pg_temp.regel(b, 1)).winkel_product_id = pg_temp.p(1), 'Nieuw: de oude koppeling vervalt, een andere open levering verandert niet zomaar mee');
    PERFORM pg_temp.koppel(a, 1, pg_temp.p(2)); x := pg_temp.regel(a, 1);
    PERFORM pg_temp.eis(x.winkel_product_id = pg_temp.p(2) AND NOT x.concept ?| ARRAY['nieuw', 'nieuw_door', 'naam', 'type', 'alcohol_pct'] AND x.concept ? 'factuur_inhoud', 'Nieuw: alsnog koppelen haalt "nieuw" er weer af');
    PERFORM pg_temp.nieuw(a, 1, 'Nieuw Blond', pct => 6.5); PERFORM pg_temp.nieuw(a, 1, 'Nieuw Blond');
    PERFORM pg_temp.eis(NOT (pg_temp.regel(a, 1)).concept ? 'alcohol_pct', 'Nieuw: een percentage dat je weghaalt, blijft niet hangen');
    PERFORM pg_temp.nieuw(a, 1, 'Nieuw Blond', pct => 6.5); PERFORM pg_temp.nieuw(b, 1, 'Nieuw Blond');
    PERFORM pg_temp.koppel(a, 2, pg_temp.p(2));

    PERFORM pg_temp.eis(pg_temp.onthoud(a) = 'fout:WV050', 'Onthouden: pas na het boeken');
    u := pg_temp.boek(a); p := (pg_temp.regel(a, 1)).winkel_product_id;
    PERFORM pg_temp.eis(u LIKE '{%' AND (pg_temp.prod(p)).naam = 'Nieuw Blond' AND NOT (pg_temp.prod(p)).actief AND (pg_temp.prod(p)).winkelprijs_incl_cents IS NULL AND (pg_temp.prod(p)).voorraad = 24, 'Boeken: het nieuwe product staat er, nog niet te koop (' || u || ')');
    PERFORM pg_temp.eis(pg_temp.nieuw(a, 1, 'Nieuw Blond') = 'fout:P0002', 'Nieuw: na het boeken kan het niet meer');
    PERFORM pg_temp.eis(pg_temp.onthoud(a, 'baas') = 'fout:42501' AND pg_temp.onthoud(a, 'mede') = 'fout:42501' AND pg_temp.onthoud(a, 'niemand') = 'fout:42501', 'Onthouden: alleen de server');
    PERFORM pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_nieuw_onthoud(''00000000-0000-0000-0000-0000000008b0'', %L)', pg_temp.inv(a))) = 'fout:P0002', 'Onthouden: niet voor een ander bedrijf');
    u := pg_temp.onthoud(a); w := pg_temp.onthoud(a);
    PERFORM pg_temp.eis(u = '1' AND w = '0' AND (SELECT count(*) = 1 AND bool_and(actief AND winkel_product_id = p AND factor = 12 AND bevestigd_door = '00000000-0000-0000-0000-0000000008f1') FROM kantoor_artikelkoppelingen
        WHERE leverancier_id = 1801 AND sleutel LIKE '71|%' AND winkel_product_id = p), 'Onthouden: het artikel hoort nu bij het nieuwe product; nog eens doet niets (' || u || ', ' || w || ')');
    PERFORM pg_temp.eis((pg_temp.regel(b, 1)).winkel_product_id = p AND NOT (pg_temp.regel(b, 1)).concept ? 'nieuw' AND (SELECT winkel_product_id = p FROM kantoor_plafonds WHERE dossier_id = b AND regel = 1), 'Onthouden: dezelfde fles op een andere open levering wordt geen tweede product');
    PERFORM pg_temp.boek(b);
    PERFORM pg_temp.eis((SELECT count(*) = 1 FROM winkel_producten WHERE naam = 'Nieuw Blond') AND (pg_temp.prod(p)).voorraad = 48, 'Onthouden: de tweede levering telt op bij hetzelfde product');
    c := pg_temp.post('N-3', 1801); PERFORM pg_temp.klaar(c, '[["Nieuw blond 33cl","71",21]]');
    PERFORM pg_temp.eis((pg_temp.regel(c, 1)).winkel_product_id = p AND (pg_temp.regel(c, 1)).omrekening = 12, 'Onthouden: de volgende factuur herkent hem vanzelf');
    PERFORM pg_temp.koppel(c, 1, pg_temp.p(2));
    PERFORM pg_temp.eis(pg_temp.onthoud(a) = '0' AND (SELECT winkel_product_id = pg_temp.p(2) FROM kantoor_artikelkoppelingen WHERE leverancier_id = 1801 AND sleutel LIKE '71|%' AND actief), 'Onthouden: koos Mathijs daarna iets anders, dan wint dat');

    d := pg_temp.post('N-4', 1802); PERFORM pg_temp.klaar(d, '[["Dubbel op papier","80",21],["Dubbel op papier","80",21]]');
    PERFORM pg_temp.eis(pg_temp.nieuw(d, 1, 'Twee keer') = 'fout:WV053' AND NOT (pg_temp.regel(d, 1)).concept ? 'nieuw', 'Nieuw: hetzelfde artikel twee keer op een levering wordt nooit twee producten');
END $$;

-- ── Boeken en onthouden in één stap ──
DO $$
DECLARE a UUID; b UUID; g JSONB; h JSONB; u TEXT; w TEXT; p UUID;
BEGIN
    a := pg_temp.post('E-1', 1802); b := pg_temp.post('E-2', 1802);
    PERFORM pg_temp.klaar(a, '[["Tweeling 33cl","95",21]]'); PERFORM pg_temp.klaar(b, '[["Tweeling 33cl","95",21]]');
    PERFORM pg_temp.nieuw(a, 1, 'Tweeling'); PERFORM pg_temp.nieuw(b, 1, 'Tweeling'); PERFORM pg_temp.tel(a, 1); PERFORM pg_temp.tel(b, 1);
    g := pg_temp.gezien(a); h := pg_temp.gezien(b);
    PERFORM pg_temp.eis(pg_temp.samen(a, g, 'baas') = 'fout:42501' AND pg_temp.samen(a, g, 'mede') = 'fout:42501' AND pg_temp.samen(a, g, 'niemand') = 'fout:42501', 'Boeken en onthouden: alleen de server');
    PERFORM pg_temp.eis(pg_temp.als('server', format('SELECT kantoor_levering_boek(''00000000-0000-0000-0000-0000000008b0'', %L, %L)', pg_temp.inv(a), g)) = 'fout:P0002', 'Boeken en onthouden: niet voor een ander bedrijf');
    PERFORM pg_temp.eis(pg_temp.samen(a, NULL) = 'fout:WV055' AND pg_temp.samen(a, '[]') = 'fout:WV055' AND (SELECT status FROM voorraad_invoer WHERE id = pg_temp.inv(a)) = 'concept', 'Boeken en onthouden: zonder de regels van nu gebeurt er niets');
    u := pg_temp.samen(a, g); p := (pg_temp.regel(a, 1)).winkel_product_id;
    PERFORM pg_temp.eis(u LIKE '{%' AND (pg_temp.prod(p)).voorraad = 24 AND EXISTS (SELECT 1 FROM kantoor_artikelkoppelingen WHERE winkel_product_id = p AND actief), 'Boeken en onthouden: geboekt, en het artikel is meteen bekend (' || u || ')');
    PERFORM pg_temp.eis((pg_temp.regel(b, 1)).winkel_product_id = p AND pg_temp.samen(b, h) = 'fout:WV055' AND (pg_temp.prod(p)).voorraad = 24, 'Boeken en onthouden: de tweede levering hangt nu aan dat product, en boekt pas na opnieuw kijken');
    u := pg_temp.samen(b, pg_temp.gezien(b)); w := pg_temp.samen(b, h);
    PERFORM pg_temp.eis(u LIKE '{%' AND w LIKE '%"al_geboekt": true%' AND (SELECT count(*) = 1 FROM winkel_producten WHERE naam = 'Tweeling') AND (pg_temp.prod(p)).voorraad = 48, 'Boeken en onthouden: twee leveringen met hetzelfde nieuwe bier is één product, en nog eens boeken doet niets');
    /* Kan het onthouden niet, dan is er ook niet geboekt. */
    a := pg_temp.post('E-3', 1802); PERFORM pg_temp.klaar(a, '[["Los 33cl","96",21]]'); PERFORM pg_temp.nieuw(a, 1, 'Los'); PERFORM pg_temp.tel(a, 1);
    UPDATE voorraad_invoer_regels SET concept = concept || '{"nieuw_door": "geen nummer"}' WHERE invoer_id = pg_temp.inv(a);
    u := pg_temp.samen(a, pg_temp.gezien(a));
    PERFORM pg_temp.eis(u LIKE 'fout:%' AND (SELECT status FROM voorraad_invoer WHERE id = pg_temp.inv(a)) = 'concept' AND NOT EXISTS (SELECT 1 FROM winkel_producten WHERE naam = 'Los'), 'Boeken en onthouden: lukt het onthouden niet, dan is er niets geboekt (' || u || ')');
END $$;

-- ── Naar het schap: een nieuw product ──
DO $$
DECLARE d UUID; t UUID; t2 UUID; u TEXT; v JSONB; f TEXT; p UUID; q UUID; r UUID; s UUID; e UUID; a winkel_artikelen; x winkel_producten; w JSONB;
BEGIN
    d := pg_temp.post('S-1', 1803);
    PERFORM pg_temp.klaar(d, '[["Hopje 33cl","1",21],["Zak","2",21],["Hopje nul","3",9],["Zonder statiegeld","4",21],["Van alles leeg","5",21]]');
    PERFORM pg_temp.nieuw(d, 1, 'Bière ''t Hopje & Co.'); PERFORM pg_temp.nieuw(d, 2, 'Draagtas', 'verpakking'); PERFORM pg_temp.nieuw(d, 3, 'Hopje Nul', pct => 0.3);
    PERFORM pg_temp.nieuw(d, 4, 'Zonder Statiegeld', pct => 8); PERFORM pg_temp.nieuw(d, 5, 'Van Alles Leeg');
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, NULL, 425), pg_temp.wil(2, NULL, 50, '{"statiegeld_cents": 0}'), pg_temp.wil(3, NULL, 300, '{"btw_pct": 9, "alcohol_pct": 0.3}'),
        pg_temp.wil(4, NULL, 400, '{"statiegeld_cents": null}'), pg_temp.wil(5, NULL, NULL, '{"btw_pct": null, "statiegeld_cents": null, "afdeling_id": null}')));
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV046', 'Schap: zonder ja gebeurt er niets');
    PERFORM pg_temp.ja(t);
    PERFORM pg_temp.eis(pg_temp.taak(t) = 'goedgekeurd' AND pg_temp.zet(t) = 'fout:WV050' AND pg_temp.taak(t) = 'goedgekeurd', 'Schap: niet geboekt is niet op het schap, het ja blijft liggen');
    PERFORM pg_temp.boek(d); SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED;
    f := pg_temp.foto();
    PERFORM pg_temp.eis(pg_temp.zet(t, 'baas') = 'fout:42501' AND pg_temp.zet(t, 'mede') = 'fout:42501' AND pg_temp.zet(t, 'vreemd') = 'fout:42501' AND pg_temp.zet(t, 'niemand') = 'fout:42501', 'Schap: alleen de server mag dit aanroepen');
    PERFORM pg_temp.eis(pg_temp.zet(t, 'server', '00000000-0000-0000-0000-0000000008b0') = 'fout:P0002' AND pg_temp.zet(gen_random_uuid()) = 'fout:P0002' AND pg_temp.foto() = f, 'Schap: niet voor een ander bedrijf');
    u := pg_temp.zet(t); PERFORM pg_temp.eis(u LIKE '{%', 'Schap: het lukt (' || left(u, 90) || ')'); v := u::jsonb;
    PERFORM pg_temp.eis(v ->> 'al_gedaan' = 'false' AND jsonb_array_length(v -> 'regels') = 3 AND v -> 'overgeslagen' = '[{"regel": 4, "mist": ["statiegeld"]}, {"regel": 5, "mist": ["btw", "plek", "prijs", "statiegeld"]}]',
        'Schap: wat compleet is gaat door, wat leeg is blijft staan met de reden');
    p := (pg_temp.regel(d, 1)).winkel_product_id; q := (pg_temp.regel(d, 2)).winkel_product_id; r := (pg_temp.regel(d, 3)).winkel_product_id; s := (pg_temp.regel(d, 4)).winkel_product_id; e := (pg_temp.regel(d, 5)).winkel_product_id;
    x := pg_temp.prod(p); a := pg_temp.art((v -> 'regels' -> 0 ->> 'artikel_id')::uuid);
    PERFORM pg_temp.eis((x.winkelprijs_incl_cents, x.btw_pct, x.statiegeld_cents, x.actief, x.slug, x.pagina_status) = (425, 21, 15, true, 'biere-t-hopje-en-co', 'concept'), 'Schap nieuw: prijs, btw en statiegeld staan op het product, de sitepagina is een concept');
    PERFORM pg_temp.eis((a.prijs_cents, a.btw_pct, a.actief, a.publiek, a.kanalen, a.toonbank_groep, a.slug, a.naam, a.verkoop_per) = (425, 21, true, false, ARRAY['toonbank'], 'Speciaalbier', 'biere-t-hopje-en-co', 'Bière ''t Hopje & Co.', 'stuk'),
        'Schap nieuw: het kassa-artikel heeft dezelfde prijs en hetzelfde adres, alleen op de toonbank');
    PERFORM pg_temp.eis((SELECT count(*) = 1 AND bool_and(standaard_product_id = p AND hoeveelheid = 1 AND eenheid = 'stuk' AND slot_type = 'bier') FROM winkel_artikel_slots WHERE artikel_id = a.id)
        AND (SELECT count(*) = 1 AND bool_and(locatie_id = pg_temp.l(4) AND rol = 'verkoop') FROM winkel_plaatsingen WHERE product_id = p), 'Schap nieuw: één vak met één fles, en een plek in de winkel');
    PERFORM pg_temp.eis(x.ean IS NULL AND x.allergenen IS NULL AND x.ingredienten IS NULL AND x.foto IS NULL AND x.foto_url IS NULL AND x.alcohol_pct IS NULL AND x.voorraad = 24, 'Schap nieuw: barcode, allergenen en foto blijven leeg, de voorraad verandert niet');
    PERFORM pg_temp.eis(x.alcohol AND a.alcohol AND NOT (pg_temp.prod(q)).alcohol AND NOT (pg_temp.prod(r)).alcohol AND (pg_temp.prod(r)).alcohol_pct = 0.3 AND NOT (SELECT bool_or(z.alcohol) FROM winkel_artikelen z WHERE z.naam IN ('Draagtas', 'Hopje Nul')),
        'Schap 18+: onbekend bier telt als alcohol, een tas en 0,3% niet');
    PERFORM pg_temp.eis((pg_temp.prod(q)).statiegeld_cents = 0 AND (pg_temp.prod(q)).actief AND NOT (pg_temp.prod(s)).actief AND (pg_temp.prod(s)).winkelprijs_incl_cents IS NULL AND NOT (pg_temp.prod(e)).actief
        AND NOT EXISTS (SELECT 1 FROM winkel_artikel_slots WHERE standaard_product_id IN (s, e)), 'Schap statiegeld: 0 is geen statiegeld en gaat door, onbekend wacht');
    PERFORM pg_temp.eis((SELECT taakstatus = 'uitgevoerd' AND bewijs -> 'uitgevoerd' = v - 'al_gedaan' FROM kantoor_opdrachten WHERE id = t)
        AND v -> 'regels' -> 0 -> 'voor' @> '{"prijs_cents": null, "actief": false, "artikel": null, "afdeling_id": null}' AND v -> 'regels' -> 0 -> 'na' @> '{"prijs_cents": 425, "actief": true, "artikel": {"prijs_cents": 425}}', 'Schap: voor en na staan als bewijs op de taak');
    f := pg_temp.foto(); w := pg_temp.zet(t)::jsonb;
    PERFORM pg_temp.eis(w = v || '{"al_gedaan": true}' AND pg_temp.foto() = f, 'Schap twee keer: hetzelfde antwoord, en er is niets bijgekomen');
    -- De regel die wachtte, in een volgende ronde. Het product bestaat nu, dus "bekend".
    t2 := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(4, s, 400, '{"alcohol_pct": 8}')), 2); PERFORM pg_temp.ja(t2); v := pg_temp.zet(t2)::jsonb;
    PERFORM pg_temp.eis((pg_temp.prod(s)).actief AND (pg_temp.prod(s)).alcohol_pct = 8 AND v -> 'overgeslagen' = '[]' AND (SELECT count(*) = 1 FROM winkel_artikel_slots WHERE standaard_product_id = s), 'Schap: een regel die wachtte gaat in de volgende ronde alsnog');
    PERFORM pg_temp.eis(pg_temp.schap(d, '[]', 3) = 'fout:22023' AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(9, NULL, 400)), 4) = 'fout:22023'
        AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 400), pg_temp.wil(5, NULL, 500)), 5) = 'fout:22023', 'Schap: een leeg voorstel, een vreemde regel of dezelfde regel twee keer wordt geweigerd');
    PERFORM pg_temp.eis(pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 0)), 6)::jsonb #>> '{overgeslagen,0,mist}' = '["prijs"]' AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 400, '{"btw_pct": 0}')), 7)::jsonb #>> '{overgeslagen,0,mist}' = '["btw"]'
        AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 400, jsonb_build_object('afdeling_id', pg_temp.l(6)))), 8)::jsonb #>> '{overgeslagen,0,mist}' = '["plek"]'
        AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 400, jsonb_build_object('afdeling_id', pg_temp.l(3)))), 9)::jsonb #>> '{overgeslagen,0,mist}' = '["plek"]'
        AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 400, '{"mist": ["prijs"]}')), 10)::jsonb #>> '{overgeslagen,0,mist}' = '["prijs"]'
        AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(5, NULL, 400, '{"statiegeld_cents": "15"}')), 11)::jsonb #>> '{overgeslagen,0,mist}' = '["statiegeld"]' AND NOT (pg_temp.prod(e)).actief,
        'Schap: prijs 0, btw 0, een plek in de keuken of van een ander, en "gaat niet mee" uit het voorstel houden de regel tegen');
END $$;

-- ── Naar het schap: producten die er al waren ──
DO $$
DECLARE d UUID; e UUID; t UUID; u TEXT; v JSONB; f TEXT; k TEXT; x winkel_producten; a winkel_artikelen;
BEGIN
    d := pg_temp.post('B-1', 1804);
    PERFORM pg_temp.klaar(d, '[["Blond","1",21],["Tripel","2",21],["Dubbel","3",21],["Quadrupel","4",21],["Weizen","5",21],["Kaas","6",9],["Saison","7",21],["Porter","8",21]]');
    PERFORM pg_temp.koppel(d, n, pg_temp.p(n)) FROM generate_series(1, 8) n;
    -- Het voorstel is van vóór het boeken: daarna is de oude inkoopprijs weg.
    t := pg_temp.vraag(d, (SELECT jsonb_agg(pg_temp.wil(n, pg_temp.p(n), 500 + n, CASE WHEN n = 6 THEN '{"btw_pct": 9}' ELSE '{}' END::jsonb)) FROM generate_series(1, 8) n)); PERFORM pg_temp.ja(t);
    PERFORM pg_temp.tel(d, 5, 0);
    PERFORM pg_temp.als('baas', format('SELECT kantoor_verschil_akkoord(%L, %L, 5, 0)', pg_temp.o(), pg_temp.inv(d)));
    u := pg_temp.boek(d); SELECT md5(string_agg(z::text, '|' ORDER BY z.id)) INTO k FROM winkel_artikelen z WHERE z.id IN (pg_temp.a(2), pg_temp.a(3), pg_temp.a(4), pg_temp.a(5), pg_temp.a(7), pg_temp.a(10), pg_temp.a(11));
    v := pg_temp.zet(t)::jsonb;
    PERFORM pg_temp.eis((SELECT string_agg(z ->> 'regel', ',') FROM jsonb_array_elements(v -> 'regels') z) = '1,2,4,8' AND v -> 'overgeslagen' = '[{"regel": 3, "mist": ["artikel"]}, {"regel": 5, "mist": ["niet_geleverd"]}, {"regel": 6, "mist": ["gewicht"]}, {"regel": 7, "mist": ["slug"]}]',
        'Schap bekend: twee kassa-artikelen, niets geleverd, op gewicht en een bezet adres blijven staan (' || COALESCE(v ->> 'overgeslagen', u) || ')');
    x := pg_temp.prod(pg_temp.p(1)); a := pg_temp.art(pg_temp.a(1));
    PERFORM pg_temp.eis((x.winkelprijs_incl_cents, x.pagina_status, x.slug, x.alcohol) = (501, 'live', 'schap-blond', false) AND (a.prijs_cents, a.actief, a.publiek, a.kanalen, a.toonbank_groep) = (501, true, true, ARRAY['webshop', 'toonbank'], 'Speciaalbier'),
        'Schap bekend: de nieuwe prijs staat op het product en op de kassa, live blijft live');
    PERFORM pg_temp.eis(v -> 'regels' -> 0 -> 'voor' @> '{"prijs_cents": 350, "artikel": {"prijs_cents": 350, "groep": "Oud vak"}}' AND v -> 'regels' -> 0 ->> 'artikel_id' = pg_temp.a(1)::text AND (SELECT count(*) = 2 FROM winkel_artikelen WHERE naam LIKE '%Blond%' AND id::text LIKE '%0086%'),
        'Schap bekend: er komt geen tweede artikel, en de oude prijs staat in het bewijs');
    PERFORM pg_temp.eis((SELECT array_agg(locatie_id::text || rol ORDER BY rol) FROM winkel_plaatsingen WHERE product_id = pg_temp.p(1)) = ARRAY[pg_temp.l(4) || 'reserve', pg_temp.l(4) || 'verkoop'], 'Schap bekend: het product verhuist naar de gekozen plek, de reserve blijft');
    PERFORM pg_temp.eis((SELECT md5(string_agg(z::text, '|' ORDER BY z.id)) = k FROM winkel_artikelen z WHERE z.id IN (pg_temp.a(2), pg_temp.a(3), pg_temp.a(4), pg_temp.a(5), pg_temp.a(7), pg_temp.a(10), pg_temp.a(11))), 'Schap: een pakket, een sixpack, een kadopakket met één fles, een event-artikel en het artikel van iets anders blijven precies zoals ze waren');
    x := pg_temp.prod(pg_temp.p(2)); a := pg_temp.art((v -> 'regels' -> 1 ->> 'artikel_id')::uuid);
    PERFORM pg_temp.eis((x.winkelprijs_incl_cents, x.actief, x.slug, x.pagina_status, x.statiegeld_cents) = (502, true, 'schap-tripel', 'concept', 15) AND (a.slug, a.prijs_cents, a.kanalen) = ('schap-tripel', 502, ARRAY['toonbank']), 'Schap bekend zonder eigen artikel: het krijgt er een, met hetzelfde adres');
    a := pg_temp.art(pg_temp.a(6));
    PERFORM pg_temp.eis((a.prijs_cents, a.actief, a.publiek, a.kanalen) = (504, true, false, ARRAY['webshop', 'toonbank']) AND (SELECT count(*) = 1 FROM winkel_artikel_slots WHERE standaard_product_id = pg_temp.p(4)), 'Schap: een webshop-artikel dat uit stond gaat aan op de toonbank en niet op de site; geen tweede met hetzelfde adres');
    PERFORM pg_temp.eis((pg_temp.art(pg_temp.a(9))).prijs_cents = 508 AND (pg_temp.art(pg_temp.a(8))).prijs_cents = 250 AND NOT (pg_temp.art(pg_temp.a(8))).actief AND (pg_temp.prod(pg_temp.p(8))).slug = 'porter-nu', 'Schap: van twee artikelen telt het enige dat aan staat, het andere blijft uit en houdt zijn eigen prijs');

    -- Intussen veranderd.
    d := pg_temp.post('B-2', 1805); PERFORM pg_temp.klaar(d, '[["Blond","1",21],["Tripel","2",21]]'); PERFORM pg_temp.koppel(d, n, pg_temp.p(n)) FROM generate_series(1, 2) n; PERFORM pg_temp.boek(d);
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(1), 600), pg_temp.wil(2, pg_temp.p(2), 610))); PERFORM pg_temp.ja(t);
    UPDATE winkel_producten SET winkelprijs_incl_cents = 555 WHERE id = pg_temp.p(2); f := pg_temp.foto(); u := pg_temp.zet(t);
    PERFORM pg_temp.eis(u = 'fout:WV051' AND pg_temp.foto() = f AND pg_temp.taak(t) = 'goedgekeurd' AND (pg_temp.prod(pg_temp.p(1))).winkelprijs_incl_cents = 501, 'Schap: is één prijs intussen veranderd, dan gebeurt er niets, ook niet met de andere (' || u || ')');
    UPDATE winkel_producten SET winkelprijs_incl_cents = 502, actief = false WHERE id = pg_temp.p(2);
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV051', 'Schap: intussen uit het assortiment gehaald: opnieuw vragen');
    UPDATE winkel_producten SET actief = true WHERE id = pg_temp.p(2);
    UPDATE winkel_artikelen SET prijs_cents = 520 WHERE id = pg_temp.a(1);
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV051', 'Schap: iemand paste de prijs op de kassa aan: opnieuw vragen');
    -- Kantoor legt opnieuw voor, met wat er nu staat.
    PERFORM kantoor_besluit_wijzig(pg_temp.o(), t, 'Naar het schap?', jsonb_build_object('invoer_id', pg_temp.inv(d), 'regels', jsonb_build_array(pg_temp.wil(1, pg_temp.p(1), 600), pg_temp.wil(2, pg_temp.p(2), 610))));
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV046' AND pg_temp.taak(t) = 'verouderd', 'Schap: het oude ja telt niet meer na een nieuw voorstel');
    SELECT id INTO t FROM kantoor_opdrachten WHERE dossier_id = d AND object = 'schap#1' AND versie = 2;
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV046', 'Schap: het nieuwe voorstel vraagt een nieuw ja');
    PERFORM pg_temp.ja(t);
    u := pg_temp.zet(t);
    PERFORM pg_temp.eis(u LIKE '{%' AND (pg_temp.art(pg_temp.a(1))).prijs_cents = 600 AND (pg_temp.prod(pg_temp.p(2))).winkelprijs_incl_cents = 610, 'Schap: na het nieuwe ja klopt het weer (' || left(u, 40) || ')');
    PERFORM pg_temp.eis(pg_temp.schap(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(2), 600)), 2) = 'fout:WV051' AND pg_temp.schap(d, jsonb_build_array(pg_temp.wil(1, NULL, 600)), 3) = 'fout:WV051', 'Schap: een ander product dan op de levering, of "nieuw" terwijl het er al was, wordt geweigerd');

    -- Hetzelfde product op twee regels.
    e := pg_temp.post('B-3', 1806); PERFORM pg_temp.klaar(e, '[["Tripel fles","21",21],["Tripel blik","22",21]]'); PERFORM pg_temp.koppel(e, 1, pg_temp.p(2)); PERFORM pg_temp.koppel(e, 2, pg_temp.p(2)); PERFORM pg_temp.boek(e);
    f := pg_temp.foto(); t := pg_temp.vraag(e, jsonb_build_array(pg_temp.wil(1, pg_temp.p(2), 620), pg_temp.wil(2, pg_temp.p(2), 630))); PERFORM pg_temp.ja(t);
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV054' AND (pg_temp.prod(pg_temp.p(2))).winkelprijs_incl_cents = 610, 'Schap: twee regels met een andere prijs voor hetzelfde product: niets gebeurt');
    PERFORM pg_temp.eis(pg_temp.geval(e, jsonb_build_array(pg_temp.wil(1, pg_temp.p(2), 620), pg_temp.wil(2, pg_temp.p(1), 620))) = 'fout:WV051' AND pg_temp.geval(e, jsonb_build_array(pg_temp.wil(1, pg_temp.p(2), 620), pg_temp.wil(2, pg_temp.p(2), 620, '{"inkoop_cents": 150}'))) = 'fout:WV051',
        'Schap: ook de tweede regel moet nog kloppen met de kaart');
    v := pg_temp.schap(e, jsonb_build_array(pg_temp.wil(1, pg_temp.p(2), 620), pg_temp.wil(2, pg_temp.p(2), 620)), 2)::jsonb;
    PERFORM pg_temp.eis(jsonb_array_length(v -> 'regels') = 2 AND v #> '{regels,0,na}' = v #> '{regels,1,na}' AND (SELECT count(*) = 1 FROM winkel_artikel_slots s JOIN winkel_artikelen z ON z.id = s.artikel_id WHERE s.standaard_product_id = pg_temp.p(2) AND z.id NOT IN (pg_temp.a(2), pg_temp.a(10), pg_temp.a(11))), 'Schap: twee regels met dezelfde prijs: één keer gezet');

    -- Op de site mag geen drank zonder percentage: dan blijft de regel staan in plaats van dat de hele levering blijft hangen.
    UPDATE winkel_producten SET alcohol_pct = 6 WHERE id = pg_temp.p(1); UPDATE winkel_producten SET alcohol = true, pagina_status = 'live' WHERE id = pg_temp.p(1);
    UPDATE winkel_producten SET alcohol = false, alcohol_pct = NULL WHERE id = pg_temp.p(1);
    v := pg_temp.schap(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(1), 650)), 4)::jsonb;
    PERFORM pg_temp.eis(v #>> '{overgeslagen,0,mist}' = '["alcoholpercentage"]' AND (pg_temp.prod(pg_temp.p(1))).pagina_status = 'live' AND (pg_temp.prod(pg_temp.p(1))).winkelprijs_incl_cents = 600, 'Schap: live op de site en geen percentage bekend: eerst dat invullen');
    v := pg_temp.schap(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(1), 650, '{"alcohol_pct": 6.2}')), 5)::jsonb;
    PERFORM pg_temp.eis((pg_temp.prod(pg_temp.p(1))).alcohol AND (pg_temp.art(pg_temp.a(1))).alcohol AND (pg_temp.prod(pg_temp.p(1))).winkelprijs_incl_cents = 650, 'Schap: met het percentage erbij gaat het door, 18+ staat op product en kassa');
END $$;

-- ── Adressen, storing, schaduw en terugdraaien ──
DO $$
DECLARE d UUID; t UUID; u TEXT; v JSONB; f TEXT; p UUID; q UUID;
BEGIN
    PERFORM pg_temp.eis(kantoor_schap_slug(pg_temp.o(), 'Kistje') = 'kistje-2' AND kantoor_schap_slug('00000000-0000-0000-0000-0000000008b0', 'Kistje') = 'kistje' AND kantoor_schap_slug(pg_temp.o(), '★ !') = 'product'
        AND kantoor_schap_slug(pg_temp.o(), 'Crème Brûlée’s – 33 cl') = 'creme-brulees-33-cl' AND length(kantoor_schap_slug(pg_temp.o(), repeat('ab ', 60))) <= 80 AND kantoor_schap_slug(pg_temp.o(), repeat('ab ', 60)) !~ '-$', 'Adres: zelfde vorm als de app maakt, en nooit een dat al bezet is');
    d := pg_temp.post('X-1', 1807); PERFORM pg_temp.klaar(d, '[["Kistje bier","1",21],["Kistje bier twee","2",21]]'); PERFORM pg_temp.nieuw(d, 1, 'Kistje'); PERFORM pg_temp.nieuw(d, 2, 'KISTJE!');
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, NULL, 425), pg_temp.wil(2, NULL, 435))); PERFORM pg_temp.ja(t); PERFORM pg_temp.boek(d);
    p := (pg_temp.regel(d, 1)).winkel_product_id; q := (pg_temp.regel(d, 2)).winkel_product_id;
    -- Halverwege gaat het mis: het tweede product krijgt geen plek.
    EXECUTE format('CREATE FUNCTION public.proef_stuk() RETURNS TRIGGER LANGUAGE plpgsql AS $f$ BEGIN IF NEW.product_id = %L THEN RAISE EXCEPTION ''stroom weg'' USING ERRCODE = ''57P01''; END IF; RETURN NEW; END $f$', q);
    CREATE TRIGGER proef_stuk BEFORE INSERT ON winkel_plaatsingen FOR EACH ROW EXECUTE FUNCTION public.proef_stuk();
    f := pg_temp.foto(); u := pg_temp.zet(t);
    PERFORM pg_temp.eis(u = 'fout:57P01' AND pg_temp.foto() = f AND NOT (pg_temp.prod(p)).actief AND pg_temp.taak(t) = 'goedgekeurd', 'Storing halverwege: ook het eerste product staat er niet half op, het ja ligt er nog');
    DROP TRIGGER proef_stuk ON winkel_plaatsingen; DROP FUNCTION public.proef_stuk();
    -- Iets anders zet stilletjes een andere prijs op de kassa.
    CREATE FUNCTION public.proef_prijs() RETURNS TRIGGER LANGUAGE plpgsql AS $f$ BEGIN NEW.prijs_cents := NEW.prijs_cents + 1; RETURN NEW; END $f$;
    CREATE TRIGGER proef_prijs BEFORE INSERT OR UPDATE ON winkel_artikelen FOR EACH ROW EXECUTE FUNCTION public.proef_prijs();
    u := pg_temp.zet(t);
    PERFORM pg_temp.eis(u = 'fout:WV052' AND pg_temp.foto() = f, 'Teruglezen: staat er een andere prijs op de kassa dan goedgekeurd, dan gaat alles terug (' || u || ')');
    CREATE OR REPLACE FUNCTION public.proef_prijs() RETURNS TRIGGER LANGUAGE plpgsql AS $f$ BEGIN NEW.btw_pct := 9; RETURN NEW; END $f$;
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV052' AND pg_temp.foto() = f, 'Teruglezen: ook bij een andere btw op de kassa');
    DROP TRIGGER proef_prijs ON winkel_artikelen; DROP FUNCTION public.proef_prijs();
    v := pg_temp.zet(t)::jsonb;
    PERFORM pg_temp.eis(v ->> 'al_gedaan' = 'false' AND (pg_temp.prod(p)).slug = 'kistje-2' AND (pg_temp.prod(q)).slug = 'kistje-3' AND (SELECT count(*) = 2 FROM winkel_artikelen WHERE slug IN ('kistje-2', 'kistje-3')), 'Storing voorbij: nog eens aanroepen maakt het af, elk met een eigen adres');

    -- Schaduw en de vorige echt-periode.
    d := pg_temp.post('X-2', 1808); PERFORM pg_temp.klaar(d, '[["Weizen","5",21]]'); PERFORM pg_temp.koppel(d, 1, pg_temp.p(5)); PERFORM pg_temp.boek(d);
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(5), 333))); PERFORM pg_temp.ja(t);
    UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'levering'; f := pg_temp.foto();
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV026' AND pg_temp.foto() = f, 'Schaduw: er wordt niets op het schap gezet');
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV026' AND (pg_temp.prod(pg_temp.p(5))).winkelprijs_incl_cents = 300, 'Schaduw: een ja van voor uit en weer aan telt niet meer');
    UPDATE kantoor_dossiers SET modus = 'echt' WHERE id = d;
    PERFORM pg_temp.eis(pg_temp.schap(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(5), 333)), 2) = 'fout:WV026' AND (pg_temp.prod(pg_temp.p(5))).winkelprijs_incl_cents = 300, 'Schaduw: ook een nieuw ja helpt niet als de telling zelf uit een eerdere periode is');
    UPDATE kantoor_kettingsoorten SET modus = 'schaduw' WHERE soort = 'levering';
    d := pg_temp.post('X-3', 1808); PERFORM pg_temp.klaar(d, '[["Weizen","5",21]]');
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(5), 333))); PERFORM pg_temp.ja(t);
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:WV026', 'Schaduw: een levering die in schaduw begon komt nooit op het schap');

    -- Een ander besluit, en een voorstel over een andere levering.
    d := pg_temp.post('X-4', 1809); PERFORM pg_temp.klaar(d, '[["Weizen","5",21]]'); PERFORM pg_temp.koppel(d, 1, pg_temp.p(5));
    PERFORM kantoor_taken_maak(pg_temp.o(), d, '[{"taak_id":"VERSCHIL-01","team":"T04","object":"regel:1#1","voorgangers":[]}]');
    SELECT id INTO t FROM kantoor_opdrachten WHERE dossier_id = d AND object = 'regel:1#1'; PERFORM kantoor_taak_zet(pg_temp.o(), t, 'gereed', 'bezig', 'rol'); PERFORM kantoor_taak_zet(pg_temp.o(), t, 'bezig', 'controle_nodig', 'rol', '{"x":1}');
    PERFORM kantoor_besluit_vraag(pg_temp.o(), t, 'verschil_akkoord', 'kantoor_verschil_akkoord', 'Klopt dit?', jsonb_build_object('invoer_id', pg_temp.inv(d), 'regel', 1, 'geteld', 3, 'regels', jsonb_build_array(pg_temp.wil(1, pg_temp.p(5), 333))), NULL, 'vandaag', NULL);
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:P0002' AND (SELECT stand IS NULL FROM kantoor_keuzes WHERE opdracht_id = t), 'Schap: een ander besluit kan hier niet doorheen, en bewaart geen stand');
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, pg_temp.p(5), 333))); PERFORM pg_temp.ja(t);
    PERFORM kantoor_besluit_wijzig(pg_temp.o(), t, 'x', jsonb_build_object('invoer_id', (SELECT i.id FROM voorraad_invoer i JOIN kantoor_dossiers z ON z.id = i.dossier_id WHERE z.leverancier_id = 1807), 'regels', jsonb_build_array(pg_temp.wil(1, pg_temp.p(5), 333))));
    SELECT id INTO t FROM kantoor_opdrachten WHERE dossier_id = d AND object = 'schap#1' AND versie = 2; PERFORM pg_temp.ja(t);
    PERFORM pg_temp.eis(pg_temp.zet(t) = 'fout:P0002', 'Schap: een voorstel over een andere levering wordt geweigerd');
    -- Telling teruggedraaid: de vraag over het schap vervalt mee.
    PERFORM pg_temp.als('baas', format('SELECT kantoor_dossier_terug(%L, %L)', pg_temp.o(), d));
    PERFORM pg_temp.eis((SELECT bool_and(taakstatus = 'verouderd') FROM kantoor_opdrachten WHERE dossier_id = d) AND pg_temp.zet(t) IN ('fout:WV046', 'fout:P0002'), 'Terugdraaien: ook de vraag over het schap vervalt');
END $$;

-- ── Het ja geldt voor wat op de kaart stond, en voor niets anders ──
INSERT INTO winkel_producten (id, organization_id, naam, type, winkelprijs_incl_cents, inkoop_excl_cents, btw_pct, actief, statiegeld_cents, slug, pagina_status, alcohol, alcohol_pct) VALUES
    (pg_temp.p(11), pg_temp.o(), 'Merk Blond', 'bier', 400, 190, 21, true, 15, 'merk-blond', 'geen', true, 6), (pg_temp.p(12), pg_temp.o(), 'Merk Bruin', 'bier', 400, 190, 21, true, 15, 'merk-bruin', 'geen', true, NULL),
    (pg_temp.p(13), pg_temp.o(), 'Merk Wit', 'bier', 400, 190, 21, true, 15, 'merk-wit', 'geen', true, NULL), (pg_temp.p(14), pg_temp.o(), 'Merk Zwart', 'bier', 400, 190, 21, true, 15, NULL, 'geen', true, NULL),
    (pg_temp.p(15), pg_temp.o(), 'Merk Rood', 'bier', 400, 190, 21, true, 15, 'merk-rood', 'geen', true, NULL), (pg_temp.p(16), pg_temp.o(), 'Merk Live', 'bier', 400, 190, 21, true, 15, 'merk-live', 'live', true, 6);
INSERT INTO winkel_artikelen (id, organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen, alcohol, btw_verdeling) VALUES
    (pg_temp.a(21), pg_temp.o(), 'merk-blond', 'Merk Blond', 400, 21, true, true, '{webshop,toonbank}', true, '{"9": 100}'), (pg_temp.a(22), pg_temp.o(), 'blond-koker', 'Blond in een koker', 950, 9, true, true, '{webshop}', false, '{"9": 100}'),
    (pg_temp.a(23), pg_temp.o(), 'blond-site', 'Blond los', 400, 21, true, true, '{webshop}', true, NULL), (pg_temp.a(24), pg_temp.o(), 'blond-leeg', 'Blond nog zonder prijs', NULL, 21, false, true, '{webshop}', true, NULL),
    (pg_temp.a(25), pg_temp.o(), 'blond-persoon', 'Blond per persoon', 400, 21, true, true, '{webshop,toonbank}', true, NULL), (pg_temp.a(26), pg_temp.o(), 'blond-gram', 'Blond per gram', 400, 21, true, true, '{webshop,toonbank}', true, NULL),
    (pg_temp.a(27), pg_temp.o(), 'bruin-koker', 'Bruin in een koker', 900, 21, true, true, '{webshop}', true, NULL), (pg_temp.a(28), pg_temp.o(), 'wit-a', 'Wit', 400, 21, true, true, '{webshop}', true, NULL),
    (pg_temp.a(29), pg_temp.o(), 'wit-b', 'Wit nog eens', NULL, 21, false, true, '{webshop}', true, NULL), (pg_temp.a(30), pg_temp.o(), 'merk-rood', 'Zwart', 400, 21, true, false, '{toonbank}', true, NULL),
    (pg_temp.a(31), pg_temp.o(), 'iets-anders', 'Iets anders', 700, 21, true, true, '{webshop}', true, NULL), (pg_temp.a(32), pg_temp.o(), 'merk-live', 'Merk Live', 400, 21, true, true, '{webshop,toonbank}', true, NULL);
INSERT INTO winkel_artikel_slots (organization_id, artikel_id, volgorde, slot_type, naam, hoeveelheid, eenheid, per, standaard_product_id)
    SELECT pg_temp.o(), pg_temp.a(z.a), 1, 'bier', 'Fles', 1, z.eenheid, z.per, pg_temp.p(z.p) FROM (VALUES (21, 11, 'stuk', 'stuk'), (22, 11, 'stuk', 'stuk'), (23, 11, 'stuk', 'stuk'), (24, 11, 'stuk', 'stuk'), (25, 11, 'stuk', 'persoon'), (26, 11, 'gram', 'stuk'),
        (27, 12, 'stuk', 'stuk'), (28, 13, 'stuk', 'stuk'), (29, 13, 'stuk', 'stuk'), (30, 14, 'stuk', 'stuk'), (32, 16, 'stuk', 'stuk')) z(a, p, eenheid, per);
INSERT INTO winkel_plaatsingen (organization_id, product_id, locatie_id, rol) SELECT pg_temp.o(), pg_temp.p(n), pg_temp.l(4), 'verkoop' FROM generate_series(11, 16) n;

DO $$
DECLARE d UUID; e UUID; r JSONB; n JSONB; u TEXT; w TEXT; z TEXT; p UUID;
BEGIN
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    -- Tussen het ja en het boeken.
    d := pg_temp.post('J-1', 1811); PERFORM pg_temp.klaar(d, '[["Hopje Goud","1",21],["Blond","2",21]]'); PERFORM pg_temp.nieuw(d, 1, 'Hopje Goud', pct => 5); PERFORM pg_temp.koppel(d, 2, pg_temp.p(11));
    n := jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 5}')); r := jsonb_build_array(pg_temp.wil(2, pg_temp.p(11), 425));
    PERFORM pg_temp.eis(pg_temp.geval(d, n || r) LIKE '{%', 'Ja: verandert er niets, dan gaat het gewoon door');
    PERFORM pg_temp.eis(pg_temp.geval(d, n, format('SELECT pg_temp.nieuw(%L, 1, ''Heel Andere Wijn'', ''bier'', 5)', d)) = 'fout:WV051' AND pg_temp.geval(d, n, format('SELECT pg_temp.nieuw(%L, 1, ''Hopje Goud'', ''wijn'', 5)', d)) = 'fout:WV051',
        'Ja op een nieuw product: een andere naam of een andere soort is een ander product, opnieuw vragen');
    -- alcohol_bron = wat er bij Uitpakken stond toen het gevraagd werd.
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 6.5, "alcohol_bron": 5}')), NULL, format('SELECT p.alcohol_pct::text FROM winkel_producten p WHERE p.id = (pg_temp.regel(%L, 1)).winkel_product_id', d)) = '6.50'
        AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 6.5, "alcohol_bron": 5}')), format('SELECT pg_temp.nieuw(%L, 1, ''Hopje Goud'', ''bier'', 9)', d)) = 'fout:WV051'
        AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 9, "alcohol_bron": 5}')), format('SELECT pg_temp.nieuw(%L, 1, ''Hopje Goud'', ''bier'', 9)', d)) = 'fout:WV051'
        AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 6.5, "alcohol_bron": null}')), format('SELECT pg_temp.nieuw(%L, 1, ''Hopje Goud'', ''bier'')', d)) LIKE '{%'
        AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 6.5, "alcohol_bron": null}'))) = 'fout:WV051',
        'Ja op een nieuw product: verbeterde Mathijs het percentage op de kaart, dan geldt zijn ja; veranderde het bij Uitpakken, dan opnieuw vragen');
    PERFORM pg_temp.eis(pg_temp.geval(d, n, format('SELECT pg_temp.nieuw(%L, 1, ''Hopje Goud'', ''bier'', 5, f => 4), pg_temp.tel(%1$L, 1, 8)', d)) = 'fout:WV051' AND pg_temp.geval(d, r, format('SELECT pg_temp.koppel(%L, 2, pg_temp.p(11), 4), pg_temp.tel(%1$L, 2, 8)', d)) = 'fout:WV051',
        'Ja: een ander aantal per doos is een andere inkoop en een andere marge, bij nieuw en bij bekend');
    PERFORM pg_temp.eis(pg_temp.geval(d, n, format('SELECT pg_temp.koppel(%L, 1, pg_temp.p(12))', d)) = 'fout:WV051' AND pg_temp.geval(d, r, format('SELECT pg_temp.nieuw(%L, 2, ''Merk Blond'')', d)) = 'fout:WV051'
        AND pg_temp.geval(d, r, format('SELECT pg_temp.koppel(%L, 2, pg_temp.p(12))', d)) = 'fout:WV051'
        AND pg_temp.geval(d, n, format('INSERT INTO winkel_producten (id, organization_id, naam, type, btw_pct, actief) VALUES (%L, %L, ''Hopje Goud'', ''bier'', 21, false); SELECT pg_temp.koppel(%L, 1, %1$L)', pg_temp.p(19), pg_temp.o(), d)) = 'fout:WV051', 'Ja: hoort de regel intussen bij een ander product, dan geldt het niet meer');
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(2, pg_temp.p(11), 425, '{"inkoop_cents": 199}'))) = 'fout:WV051' AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(2, pg_temp.p(11), 425, '{"inkoop_cents": null}'))) = 'fout:WV051'
        AND pg_temp.geval(d, r, format('UPDATE voorraad_invoer_regels SET bron_prijs_cents = NULL WHERE id = %L', (pg_temp.regel(d, 2)).id)) = 'fout:WV051'
        AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(2, pg_temp.p(11), 425, '{"inkoop_cents": null}')), NULL, NULL, format('UPDATE voorraad_invoer_regels SET bron_prijs_cents = NULL WHERE id = %L', (pg_temp.regel(d, 2)).id)) LIKE '{%',
        'Ja: de inkoop op de kaart is die van de regel; onbekend is alleen gelijk aan onbekend');
    PERFORM pg_temp.eis(pg_temp.geval(d, r, 'UPDATE kantoor_keuzes SET stand = NULL') = 'fout:WV051', 'Ja: is niet bewaard hoe het erbij stond, dan vraagt het kantoor opnieuw');

    -- Na het boeken: wat Mathijs zelf verandert, wint.
    PERFORM pg_temp.boek(d); p := (pg_temp.regel(d, 1)).winkel_product_id;
    SELECT string_agg(w.wat || ' ' || q.u, ', ') INTO u FROM (VALUES ('prijs', 'winkel_producten SET winkelprijs_incl_cents = 410'), ('uit', 'winkel_producten SET actief = false'), ('statiegeld', 'winkel_producten SET statiegeld_cents = 25'), ('btw', 'winkel_producten SET btw_pct = 9'),
        ('pct', 'winkel_producten SET alcohol_pct = 7'), ('18+', 'winkel_producten SET alcohol = false')) w(wat, doe), LATERAL (SELECT pg_temp.geval(d, r, format('UPDATE %s WHERE id = %L', w.doe, pg_temp.p(11))) AS u) q WHERE q.u <> 'fout:WV051';
    PERFORM pg_temp.eis(u IS NULL, 'Na het ja: prijs, uit, btw, statiegeld of percentage van het product veranderd: opnieuw vragen (' || COALESCE(u, 'alle zes') || ')');
    SELECT string_agg(w.wat || ' ' || q.u, ', ') INTO u FROM (VALUES ('prijs', 21, 'prijs_cents = 410'), ('uit', 21, 'actief = false'), ('btw', 21, 'btw_pct = 9'), ('van de kassa', 21, 'kanalen = ''{webshop}'''), ('andere prijs', 22, 'prijs_cents = 425')) w(wat, n, doe),
        LATERAL (SELECT pg_temp.geval(d, r, format('UPDATE winkel_artikelen SET %s WHERE id = %L', w.doe, pg_temp.a(w.n))) AS u) q WHERE q.u <> 'fout:WV051';
    PERFORM pg_temp.eis(u IS NULL, 'Na het ja: het kassa-artikel uitgezet, van de kassa gehaald, of prijs of btw veranderd: opnieuw vragen (' || COALESCE(u, 'alle vijf') || ')');
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(2, pg_temp.p(11), 350)), format('UPDATE winkel_artikelen SET prijs_cents = 400 WHERE id = %L', pg_temp.a(21)), NULL, format('UPDATE winkel_artikelen SET prijs_cents = 350 WHERE id = %L', pg_temp.a(21))) = 'fout:WV051',
        'Na het ja: ook als de kassaprijs toevallig op de prijs van het product komt');
    PERFORM pg_temp.eis(pg_temp.geval(d, r, format('UPDATE winkel_plaatsingen SET locatie_id = pg_temp.l(5) WHERE product_id = %L', pg_temp.p(11))) = 'fout:WV051', 'Na het ja: staat het product intussen ergens anders, dan opnieuw vragen');
    PERFORM pg_temp.eis(pg_temp.geval(d, r, format('SELECT set_config(''app.winkel_logboek'', ''aan'', true); UPDATE winkel_producten SET voorraad = voorraad - 3, bewaren = ''koel'' WHERE id = %L', pg_temp.p(11))) LIKE '{%', 'Na het ja: er wordt intussen iets verkocht, dat verandert niets aan het ja');
    SELECT string_agg(w.doe || ' ' || q.u, ', ') INTO u FROM (VALUES ('winkelprijs_incl_cents = 500'), ('statiegeld_cents = 25'), ('btw_pct = 9'), ('alcohol_pct = 12'), ('actief = true'), ('naam = ''Hopje Zilver'''), ('type = ''wijn''')) w(doe),
        LATERAL (SELECT pg_temp.geval(d, n, format('UPDATE winkel_producten SET %s WHERE id = %L', w.doe, p)) AS u) q WHERE q.u <> 'fout:WV051';
    PERFORM pg_temp.eis(u IS NULL AND pg_temp.geval(d, n, format('INSERT INTO winkel_plaatsingen (organization_id, product_id, locatie_id) VALUES (%L, %L, %L)', pg_temp.o(), p, pg_temp.l(5))) = 'fout:WV051'
        AND pg_temp.geval(d, n, format('INSERT INTO winkel_artikelen (id, organization_id, slug, naam, kanalen) VALUES (%L, %L, ''zelf-gemaakt'', ''Zelf gemaakt'', ''{toonbank}''); INSERT INTO winkel_artikel_slots (organization_id, artikel_id, slot_type, naam, hoeveelheid, standaard_product_id) VALUES (%2$L, %1$L, ''bier'', ''x'', 1, %3$L)', pg_temp.a(39), pg_temp.o(), p)) = 'fout:WV051',
        'Na het ja op een nieuw product: vulde Mathijs het na het boeken zelf al in, dan wint dat (' || COALESCE(u, 'alle negen') || ')');

    -- Een ander artikel met dezelfde fles.
    z := format('SELECT string_agg(concat_ws('':'', right(id::text, 2), prijs_cents, btw_pct, actief, publiek, alcohol, btw_verdeling), '' '' ORDER BY id) FROM winkel_artikelen WHERE id BETWEEN %L AND %L', pg_temp.a(21), pg_temp.a(26));
    u := pg_temp.geval(d, r, NULL, z);
    PERFORM pg_temp.eis(u = '21:425:21:t:t:t 22:950:9:t:t:f:{"9": 100} 23:425:21:t:t:t 24:21:f:t:t 25:400:21:t:t:t 26:400:21:t:t:t',
        'Prijs: het kassa-artikel en het webshop-artikel met dezelfde prijs gaan mee; een koker met een eigen prijs, een artikel zonder prijs, per persoon en per gram blijven precies zoals ze waren (' || u || ')');
    u := pg_temp.geval(d, r, NULL, format('SELECT concat_ws('' '', j ->> ''voor'', ''|'', j ->> ''na'') FROM (SELECT jsonb_build_object(''voor'', (SELECT string_agg(concat(m ->> ''naam'', '' '', m ->> ''prijs_cents''), '','') FROM jsonb_array_elements(g #> ''{voor,andere_artikelen}'') m), ''na'',
        (SELECT string_agg(concat(m ->> ''naam'', '' '', m ->> ''prijs_cents''), '','') FROM jsonb_array_elements(g #> ''{na,andere_artikelen}'') m)) AS j FROM kantoor_opdrachten o, LATERAL (SELECT o.bewijs #> ''{uitgevoerd,regels,0}'' AS g) h WHERE o.dossier_id = %L AND o.object = ''schap#90'') k', d));
    PERFORM pg_temp.eis(u = 'Blond in een koker 950,Blond los 400,Blond nog zonder prijs  | Blond in een koker 950,Blond los 425,Blond nog zonder prijs ', 'Prijs: het bewijs noemt ook de andere artikelen van dit product, met voor en na (' || u || ')');
    -- Fles en koker staan allebei aan op de kassa.
    w := format('UPDATE winkel_artikelen SET kanalen = ''{webshop,toonbank}'' WHERE id = %L', pg_temp.a(22));
    PERFORM pg_temp.eis(pg_temp.geval(d, r, NULL, z, w) LIKE '21:425:21:t:% 22:950:9:t:t:f:%', 'Artikel: staan de fles en een koker allebei aan, dan krijgt de fles de prijs en houdt de koker de zijne');
    PERFORM pg_temp.eis(pg_temp.mist(pg_temp.geval(d, r, NULL, NULL, w || format('; UPDATE winkel_artikelen SET prijs_cents = 410 WHERE id = %L', pg_temp.a(21)))) = 'artikel'
        AND pg_temp.mist(pg_temp.geval(d, r, NULL, NULL, w || format('; UPDATE winkel_artikelen SET prijs_cents = 400 WHERE id = %L', pg_temp.a(22)))) = 'artikel'
        AND pg_temp.mist(pg_temp.geval(d, r, NULL, NULL, w || format('; UPDATE winkel_artikelen SET actief = false WHERE id IN (%L, %L)', pg_temp.a(21), pg_temp.a(22)))) = 'artikel',
        'Artikel: heeft geen van beide de prijs van het product, of allebei, of staan ze uit: niet gokken');
    PERFORM pg_temp.eis(pg_temp.geval(d, r, NULL, z, format('UPDATE winkel_artikelen SET prijs_cents = 350 WHERE id IN (%L, %L)', pg_temp.a(21), pg_temp.a(23))) LIKE '21:425:%23:425:%', 'Prijs: ook wie de oude kassaprijs had gaat mee, al stond er op het product iets anders');
    PERFORM pg_temp.eis(pg_temp.geval(d, r, format($x$CREATE FUNCTION public.proef_mee() RETURNS TRIGGER LANGUAGE plpgsql AS $f$ BEGIN IF NEW.id = %L THEN NEW.prijs_cents := OLD.prijs_cents; END IF; RETURN NEW; END $f$;
        CREATE TRIGGER proef_mee BEFORE UPDATE ON winkel_artikelen FOR EACH ROW EXECUTE FUNCTION public.proef_mee()$x$, pg_temp.a(23))) = 'fout:WV052', 'Teruglezen: ook het artikel dat meegaat moet de nieuwe prijs echt hebben');
END $$;

-- ── Welk artikel, en niets vanzelf op de site ──
DO $$
DECLARE d UUID; u TEXT; w TEXT; g TEXT; k JSONB;
BEGIN
    d := pg_temp.post('J-2', 1812); PERFORM pg_temp.klaar(d, '[["Bruin","12",21],["Wit","13",21],["Zwart","14",21],["Rood","15",21],["Live","16",21]]'); PERFORM pg_temp.koppel(d, n, pg_temp.p(11 + n)) FROM generate_series(1, 5) n; PERFORM pg_temp.boek(d);
    k := jsonb_build_array(pg_temp.wil(1, pg_temp.p(12), 425));
    PERFORM pg_temp.eis(pg_temp.geval(d, k, NULL, format('SELECT string_agg(concat_ws('':'', a.naam, a.prijs_cents, a.publiek, a.kanalen), '' '' ORDER BY a.prijs_cents) FROM winkel_artikelen a JOIN winkel_artikel_slots s ON s.artikel_id = a.id WHERE s.standaard_product_id = %L', pg_temp.p(12)))
        = 'Merk Bruin:425:f:{toonbank} Bruin in een koker:900:t:{webshop}', 'Artikel: staat er alleen een koker met een eigen prijs op de webshop, dan krijgt de fles een eigen kassa-artikel');
    PERFORM pg_temp.eis(pg_temp.mist(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(2, pg_temp.p(13), 425)))) = 'artikel', 'Artikel: twee webshop-artikelen die het allebei kunnen zijn: niet gokken');
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(3, pg_temp.p(14), 425)), NULL, format('SELECT slug FROM winkel_producten WHERE id = %L', pg_temp.p(14))) = 'merk-zwart', 'Adres: is dat van het artikel al van een ander product, dan krijgt dit product een eigen adres');
    PERFORM pg_temp.eis(pg_temp.mist(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(4, pg_temp.p(15), 425)))) = 'slug', 'Adres: hangt aan het adres van dit product een ander artikel, dan blijft de regel staan');
    w := format('UPDATE winkel_artikelen SET slug = ''rood-vrij'' WHERE id = %L', pg_temp.a(30));
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(4, pg_temp.p(15), 425)), NULL, NULL, w) LIKE '%"overgeslagen": []%'
        AND pg_temp.mist(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(4, pg_temp.p(15), 425)), NULL, NULL, w || format('; UPDATE winkel_artikelen SET website_slug = ''merk-rood'' WHERE id = %L', pg_temp.a(31)))) = 'slug', 'Adres: ook als dat andere artikel het alleen op de website gebruikt');

    k := jsonb_build_array(pg_temp.wil(5, pg_temp.p(16), 425)); g := format('SELECT concat_ws('':'', a.prijs_cents, a.actief, a.publiek, p.pagina_status) FROM winkel_artikelen a, winkel_producten p WHERE a.id = %L AND p.id = %L', pg_temp.a(32), pg_temp.p(16));
    PERFORM pg_temp.eis(pg_temp.geval(d, k, NULL, g) = '425:t:t:live', 'Site: wat al te koop was blijft te koop, met de nieuwe prijs');
    SELECT string_agg(q.u, ', ') INTO u FROM (VALUES ('winkel_artikelen SET actief = false', pg_temp.a(32)), ('winkel_artikelen SET prijs_cents = NULL', pg_temp.a(32)), ('winkel_artikelen SET kanalen = ''{event}''', pg_temp.a(32))) v(doe, id),
        LATERAL (SELECT pg_temp.mist(pg_temp.geval(d, k, NULL, NULL, format('UPDATE %s WHERE id = %L', v.doe, v.id))) AS u) q WHERE q.u NOT IN ('site', 'site,slug');
    PERFORM pg_temp.eis(u IS NULL AND pg_temp.mist(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(5, pg_temp.p(16), 425) || '{"oud": {"prijs_cents": 400, "actief": false}}'), NULL, NULL, format('UPDATE winkel_producten SET actief = false WHERE id = %L', pg_temp.p(16)))) = 'site',
        'Site: staat de pagina live maar is het daar niet te koop, dan zet dit ja het niet stilletjes te koop (' || COALESCE(u, 'alle vier') || ')');
    w := format('UPDATE winkel_producten SET pagina_status = ''concept'' WHERE id = %L; UPDATE winkel_artikelen SET %%s WHERE id = %L', pg_temp.p(16), pg_temp.a(32));
    PERFORM pg_temp.eis(pg_temp.mist(pg_temp.geval(d, k, NULL, NULL, format(w, 'website_slug = ''live-los'', actief = false'))) = 'site' AND pg_temp.mist(pg_temp.geval(d, k, NULL, NULL, format(w, 'website_slug = ''live-los'', prijs_cents = NULL'))) = 'site'
        AND pg_temp.geval(d, k, NULL, g, format(w, 'website_slug = ''live-los''')) = '425:t:t:concept', 'Site: hetzelfde voor een artikel met een eigen adres op de website');
    PERFORM pg_temp.eis(pg_temp.geval(d, k, NULL, g, format(w, 'actief = false')) = '425:t:f:concept' AND pg_temp.geval(d, k, NULL, g, format(w, 'prijs_cents = NULL')) = '425:t:f:concept' AND pg_temp.geval(d, k, NULL, g, format(w, 'publiek = false')) = '425:t:f:concept',
        'Site: een artikel dat uit stond of geen prijs had gaat aan op de kassa, en niet op de site');
END $$;

-- ── Grenzen: statiegeld, prijs, 18+ en de plek ──
DO $$
DECLARE d UUID; e UUID; u TEXT; z TEXT; k TEXT; p UUID;
BEGIN
    d := pg_temp.post('J-3', 1813); PERFORM pg_temp.klaar(d, '[["Grens bier","1",21],["Grens doos","2",21],["Grens zuur","3",9],["Live","16",21]]'); PERFORM pg_temp.nieuw(d, 1, 'Grens Bier'); PERFORM pg_temp.nieuw(d, 2, 'Grens Doos', 'doos'); PERFORM pg_temp.nieuw(d, 3, 'Grens Zuur', 'zuur');
    PERFORM pg_temp.koppel(d, 4, pg_temp.p(16)); PERFORM pg_temp.boek(d); p := (pg_temp.regel(d, 1)).winkel_product_id;
    PERFORM pg_temp.eis((SELECT string_agg(pg_temp.mist(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, g.x)))), ' ' ORDER BY g.nr) FROM (VALUES (1, '{"statiegeld_cents": -1}'::jsonb), (2, '{"statiegeld_cents": 10001}'), (3, '{"statiegeld_cents": 7.5}'), (4, '{"prijs_cents": 399.5}'), (5, '{"prijs_cents": 10000000}'),
        (6, '{"prijs_cents": -400}')) g(nr, x)) = 'statiegeld statiegeld statiegeld prijs prijs prijs', 'Grenzen: negatief of te hoog statiegeld, een halve cent en een rare prijs gaan niet mee');
    z := 'SELECT concat(p.alcohol, a.alcohol, '' '', a.toonbank_groep) FROM winkel_producten p JOIN winkel_artikel_slots s ON s.standaard_product_id = p.id JOIN winkel_artikelen a ON a.id = s.artikel_id WHERE p.id = %L';
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 0.5}')), NULL, format(z, p)) = 'ff Speciaalbier' AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, '{"alcohol_pct": 0.6}')), NULL, format(z, p)) = 'tt Speciaalbier', '18+: tot en met 0,5% niet, daarboven wel');
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(2, NULL, 425)), NULL, format(z, (pg_temp.regel(d, 2)).winkel_product_id)) = 'tt Speciaalbier' AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(3, NULL, 425, '{"btw_pct": 9, "statiegeld_cents": 0}')), NULL, format(z, (pg_temp.regel(d, 3)).winkel_product_id)) = 'ff Speciaalbier',
        '18+: in een nieuwe doos kan drank zitten en dan blijft het aan, een pot zuur niet');
    UPDATE winkel_producten SET alcohol = true, actief = true, winkelprijs_incl_cents = 300 WHERE id = (pg_temp.regel(d, 3)).winkel_product_id;
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(3, (pg_temp.regel(d, 3)).winkel_product_id, 425, '{"btw_pct": 9, "statiegeld_cents": 0}')), NULL, format(z, (pg_temp.regel(d, 3)).winkel_product_id)) = 'tt Speciaalbier', '18+: zette Mathijs het zelf aan op een product dat te koop is, dan blijft het aan');
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(1, NULL, 425, jsonb_build_object('afdeling_id', pg_temp.l(5)))), NULL, format(z, p)) = 'tt Kast bij de deur', 'Plek: een kast in de winkel mag ook, en is dan de groep op de kassa');
    k := 'SELECT alcohol_pct::text FROM winkel_producten WHERE id = ' || quote_literal(pg_temp.p(16));
    PERFORM pg_temp.eis(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(4, pg_temp.p(16), 425)), NULL, k) = '6.00' AND pg_temp.geval(d, jsonb_build_array(pg_temp.wil(4, pg_temp.p(16), 425, '{"alcohol_pct": 14.99}')), NULL, k) = '14.99'
        AND pg_temp.mist(pg_temp.geval(d, jsonb_build_array(pg_temp.wil(4, pg_temp.p(16), 425, '{"alcohol_pct": 15}')))) = 'alcoholpercentage', '18+: een bekend percentage blijft staan als de kaart er geen noemt; vanaf 15% mag het niet op de site');

    -- Koppelen en onthouden.
    e := pg_temp.post('J-4', 1814); PERFORM pg_temp.klaar(e, '[["Doos van zes","7",21,6]]'); d := pg_temp.post('J-5', 1814); PERFORM pg_temp.klaar(d, '[["Doos van zes","7",21]]');
    PERFORM pg_temp.nieuw(d, 1, 'Uit Een Doos'); PERFORM pg_temp.boek(d); PERFORM pg_temp.onthoud(d);
    PERFORM pg_temp.eis((pg_temp.regel(e, 1)).winkel_product_id IS NULL AND (pg_temp.regel(d, 1)).winkel_product_id IS NOT NULL, 'Onthouden: ligt er nog een levering met een ander aantal per doos, dan blijft dat een vraag');
    e := pg_temp.post('J-6', 1815); PERFORM pg_temp.klaar(e, '[["Tekort","8",21]]'); PERFORM pg_temp.koppel(e, 1, pg_temp.p(12)); PERFORM pg_temp.tel(e, 1, 20); PERFORM pg_temp.als('baas', format('SELECT kantoor_verschil_akkoord(%L, %L, 1, 20)', pg_temp.o(), pg_temp.inv(e)));
    u := (SELECT concat(akkoord_aantal, ' ', (SELECT count(*) FROM kantoor_artikelkoppelingen WHERE leverancier_id = 1815 AND actief)) FROM kantoor_plafonds WHERE dossier_id = e AND regel = 1); PERFORM pg_temp.nieuw(e, 1, 'Toch Nieuw');
    PERFORM pg_temp.eis(u = '20 1' AND (SELECT akkoord_aantal IS NULL AND winkel_product_id IS NULL FROM kantoor_plafonds WHERE dossier_id = e AND regel = 1) AND NOT EXISTS (SELECT 1 FROM kantoor_artikelkoppelingen WHERE leverancier_id = 1815 AND actief),
        'Nieuw: een akkoord op het verschil gold voor het andere product en vervalt, net als de onthouden koppeling (' || u || ')');
END $$;

-- De kassa ziet per keer één nieuwe versie van de catalogus, niet één per product.
DO $$
DECLARE d UUID; t UUID;
BEGIN
    d := pg_temp.post('V-1', 1809); PERFORM pg_temp.klaar(d, '[["Versie een","91",21],["Versie twee","92",21]]'); PERFORM pg_temp.nieuw(d, 1, 'Versie een'); PERFORM pg_temp.nieuw(d, 2, 'Versie twee'); PERFORM pg_temp.boek(d);
    t := pg_temp.vraag(d, jsonb_build_array(pg_temp.wil(1, NULL, 425), pg_temp.wil(2, NULL, 435))); PERFORM pg_temp.ja(t);
    CREATE TEMP TABLE versie AS SELECT t AS taak, 0::bigint AS voor;
END $$;
UPDATE versie SET voor = (SELECT v.versie FROM winkel_catalogus_versie v WHERE v.organization_id = pg_temp.o());
SELECT kantoor_schap_zet(pg_temp.o(), (SELECT taak FROM versie)) \g /dev/null
DO $$ BEGIN PERFORM pg_temp.eis((SELECT v.versie = z.voor + 1 FROM winkel_catalogus_versie v, versie z WHERE v.organization_id = pg_temp.o()), 'Kassa: twee producten in één keer is één nieuwe versie van de catalogus'); END $$;

-- ── Rechten ──
DO $$ BEGIN
    PERFORM pg_temp.eis((SELECT bool_and(p.prosecdef AND array_to_string(p.proconfig, ',') = 'search_path=public, pg_temp') AND count(*) = 11 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
        AND p.proname IN ('kantoor_regel_koppel', 'kantoor_koppeling_zet', 'kantoor_regel_nieuw', 'kantoor_nieuw_onthoud', 'kantoor_levering_boek', 'kantoor_schap_eigen', 'kantoor_schap_slug', 'kantoor_schap_stand', 'kantoor_schap_zet', 'kantoor_besluit_rij', 'kantoor_telling_weg')), 'Rechten: elke functie heeft een vast zoekpad');
    PERFORM pg_temp.eis(NOT EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN (VALUES ('anon'), ('authenticated'), ('service_role')) r(rol) WHERE p.pronamespace = 'public'::regnamespace
        AND p.proname IN ('kantoor_regel_koppel', 'kantoor_koppeling_zet', 'kantoor_regel_nieuw', 'kantoor_nieuw_onthoud', 'kantoor_levering_boek', 'kantoor_schap_eigen', 'kantoor_schap_slug', 'kantoor_schap_stand', 'kantoor_schap_zet', 'kantoor_besluit_rij', 'kantoor_telling_weg')
        AND has_function_privilege(r.rol, p.oid, 'EXECUTE') AND (p.proname, r.rol) NOT IN (('kantoor_koppeling_zet', 'authenticated'), ('kantoor_regel_nieuw', 'authenticated'), ('kantoor_nieuw_onthoud', 'service_role'), ('kantoor_levering_boek', 'service_role'), ('kantoor_schap_zet', 'service_role'), ('kantoor_telling_weg', 'service_role'))),
        'Rechten: verder kan niemand bij deze functies');
END $$;
