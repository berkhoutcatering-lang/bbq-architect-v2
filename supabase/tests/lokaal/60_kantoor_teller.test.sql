-- Tests voor migratie 20270104090000_kantoor_teller. Alleen op de lokale
-- test-Postgres; zie draai.sh. Alle gegevens verzonnen. Laat niets achter: alles
-- staat in één transactie die aan het eind wordt teruggedraaid.
\set ON_ERROR_STOP 1
\set QUIET 1
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF;
    RAISE NOTICE 'GESLAAGD: %', naam;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.wie(w TEXT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$
    SELECT ('00000000-0000-0000-0000-0000000007f' || CASE w WHEN 'baas' THEN 1 WHEN 'mede' THEN 2 WHEN 'vreemd' THEN 3 WHEN 'teller' THEN 4 WHEN 'pit' THEN 5 WHEN 'ex' THEN 6 END)::uuid $$;
-- Geeft de uitkomst, of 'fout:<code>' met alles wat Postgres erbij zegt.
CREATE OR REPLACE FUNCTION pg_temp.zegt(w TEXT, q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT; n BIGINT; d TEXT; h TEXT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', COALESCE(pg_temp.wie(w)::text, ''), true);
    PERFORM set_config('role', CASE w WHEN 'server' THEN 'service_role' WHEN 'anon' THEN 'anon' ELSE 'authenticated' END, true);
    BEGIN
        IF q ILIKE 'select%' THEN EXECUTE q INTO v; ELSE EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; v := 'rijen:' || n; END IF;
    EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS d = PG_EXCEPTION_DETAIL, h = PG_EXCEPTION_HINT; v := concat_ws(' | ', 'fout:' || SQLSTATE, SQLERRM, d, h); END;
    PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.als(w TEXT, q TEXT) RETURNS TEXT LANGUAGE sql AS $$ SELECT split_part(pg_temp.zegt(w, q), ' | ', 1) $$;
CREATE OR REPLACE FUNCTION pg_temp.o() RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT '00000000-0000-0000-0000-0000000007a0'::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.b() RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT '00000000-0000-0000-0000-0000000007b0'::uuid $$;

INSERT INTO organizations (id, name) VALUES (pg_temp.o(), 'Teller'), (pg_temp.b(), 'Ander');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    (pg_temp.o(), pg_temp.wie('baas'), 'Admin', 'active'), (pg_temp.o(), pg_temp.wie('mede'), 'Medewerker', 'active'), (pg_temp.o(), pg_temp.wie('pit'), 'Pitmaster', 'active'),
    (pg_temp.o(), pg_temp.wie('ex'), 'Medewerker', 'inactive'), (pg_temp.b(), pg_temp.wie('vreemd'), 'Admin', 'active');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (1701, pg_temp.o(), 'Teller Brouwerij'), (1702, pg_temp.b(), 'Andere Brouwerij');
INSERT INTO winkel_producten (organization_id, naam, inkoop_excl_cents) VALUES (pg_temp.o(), 'Teller Blond', 182);
INSERT INTO bonnen (organization_id, leverancier_id, totaal) VALUES (pg_temp.o(), 1701, 121.00);

-- Zoals live: wie ingelogd is weet wie hij is, en alleen een actief lid ziet iets. voorraad_invoer
-- en de kantoortabellen hebben die regel hier al uit hun migratie; deze drie komen uit een stub.
GRANT USAGE ON SCHEMA auth, private TO authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON voorraad_invoer, voorraad_invoer_regels TO authenticated, service_role;
DO $$ DECLARE t TEXT; BEGIN
    FOREACH t IN ARRAY ARRAY['winkel_producten', 'bonnen', 'organization_members'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY zoals_live ON public.%I USING (organization_id IN (SELECT private.user_org_ids()))', t);
    END LOOP;
END $$;

-- Een factuur die klaarstaat om te tellen: 2 trays van 24, met een prijs erop. Geeft de regel.
CREATE OR REPLACE FUNCTION pg_temp.levering(org UUID, lev INT, nr TEXT) RETURNS voorraad_invoer_regels LANGUAGE plpgsql AS $$
DECLARE d UUID; k UUID; r voorraad_invoer_regels%ROWTYPE;
BEGIN
    INSERT INTO kantoor_dossiers (organization_id, soort, status, leverancier_id, factuurnummer) VALUES (org, 'inkoopfactuur', 'open', lev, nr) RETURNING id INTO d;
    INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan) VALUES (org, 'levering', 'kantoor_post', gen_random_uuid(), nr, 'schaduw', jsonb_build_object('dossier_id', d)) RETURNING id INTO k;
    PERFORM kantoor_telling_klaarzetten(org, d, k, 'Brouwerij', '2027-01-04', 987654, '[{"nr":1,"naam":"Teller blond 24x33CL","code":"0001","aantal":2,"eenheid":"Tray","inhoud":24,"prijs_cents":456789,"btw_pct":21}]');
    SELECT x.* INTO r FROM voorraad_invoer_regels x JOIN voorraad_invoer i ON i.id = x.invoer_id WHERE i.dossier_id = d;
    RETURN r;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.tel(w TEXT, r voorraad_invoer_regels, velden TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(w, format('SELECT kantoor_tel_zet(%L, %L, %L)', r.invoer_id, r.id, velden)) $$;
CREATE OR REPLACE FUNCTION pg_temp.nu(r voorraad_invoer_regels) RETURNS voorraad_invoer_regels LANGUAGE sql AS $$ SELECT * FROM voorraad_invoer_regels WHERE id = r.id $$;
-- Lezen via een functie: een losse subvraag in dezelfde opdracht ziet nog de stand van ervoor.
CREATE OR REPLACE FUNCTION pg_temp.rij(u TEXT) RETURNS kantoor_rechten LANGUAGE sql AS $$ SELECT * FROM kantoor_rechten WHERE organization_id = pg_temp.o() AND user_id = pg_temp.wie(u) $$;
CREATE OR REPLACE FUNCTION pg_temp.recht(w TEXT, u TEXT, aan BOOLEAN) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(w, format('SELECT kantoor_recht_zet(%L, %L, ''tellen'', %L)', pg_temp.o(), pg_temp.wie(u), aan)) $$;
-- Alles hier is één transactie, dus now() staat stil. Zonder tijd is de uitnodiging van net erna.
CREATE OR REPLACE FUNCTION pg_temp.erbij(w TEXT, u TEXT, door TEXT, sinds TIMESTAMPTZ DEFAULT now() + interval '1 second') RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(w, format('SELECT kantoor_teller_erbij(%L, %L, %L, %L)', pg_temp.o(), pg_temp.wie(u), pg_temp.wie(door), sinds)) $$;
CREATE OR REPLACE FUNCTION pg_temp.mag(w TEXT) RETURNS BOOLEAN LANGUAGE sql AS $$ SELECT pg_temp.als(w, format('SELECT kantoor_mag_tellen(%L)', pg_temp.o()))::boolean $$;

DO $$
DECLARE
    O CONSTANT UUID := pg_temp.o();
    a voorraad_invoer_regels%ROWTYPE; c voorraad_invoer_regels%ROWTYPE; x voorraad_invoer_regels%ROWTYPE;
    los UUID; t TEXT; v TEXT; ok BOOLEAN; n INT := 0; w TEXT;
    GOED CONSTANT TEXT := '{"geteld_dozen":2,"geteld_inhoud":24,"geteld_los":0,"geteld_kapot":0,"kapot_foto":null,"ontvangen_aantal":48,"afwijking":null,"afwijking_notitie":null}';
    FOTO CONSTANT TEXT := pg_temp.o() || '/kantoor/11111111-2222-4333-8444-555555555555.jpg';
BEGIN
    a := pg_temp.levering(O, 1701, 'TL-1'); c := pg_temp.levering(O, 1701, 'TL-2'); x := pg_temp.levering(pg_temp.b(), 1702, 'TL-9');

    -- Erbij zetten
    PERFORM pg_temp.eis(NOT pg_temp.mag('teller') AND pg_temp.als('teller', 'SELECT kantoor_tel_org()') IS NULL AND pg_temp.tel('teller', a, GOED) = 'fout:42501', 'Teller: een inlog zonder recht telt niets');
    PERFORM pg_temp.eis(pg_temp.erbij('teller', 'teller', 'baas') = 'fout:42501' AND pg_temp.erbij('baas', 'teller', 'baas') = 'fout:42501' AND pg_temp.erbij('anon', 'teller', 'baas') = 'fout:42501', 'Teller: alleen de server zet er een teller bij');
    PERFORM pg_temp.eis(pg_temp.erbij('server', 'teller', 'mede') = 'fout:42501' AND pg_temp.erbij('server', 'teller', 'vreemd') = 'fout:42501' AND pg_temp.erbij('server', 'teller', 'ex') = 'fout:42501', 'Teller: alleen op uitnodiging van de eigenaar van dit bedrijf');
    PERFORM pg_temp.eis(pg_temp.erbij('server', 'mede', 'baas') = 'fout:23505' AND (pg_temp.rij('mede')).user_id IS NULL AND (pg_temp.rij('teller')).user_id IS NULL, 'Teller: wie al lid is wordt geen teller zonder prijzen');
    PERFORM pg_temp.eis(pg_temp.erbij('server', 'teller', 'baas') = '' AND (pg_temp.rij('teller')).actief AND (pg_temp.rij('teller')).alleen AND (pg_temp.rij('teller')).gezet_door = pg_temp.wie('baas'), 'Teller: na de uitnodiging staat hij erbij, met wie dat deed');
    PERFORM pg_temp.eis(pg_temp.mag('teller') AND pg_temp.als('teller', 'SELECT kantoor_tel_org()') = O::text, 'Teller: hij mag tellen, en de database weet voor wie');
    PERFORM pg_temp.eis((SELECT bool_and(pg_temp.als(p, 'SELECT kantoor_tel_org()') IS NULL) FROM unnest(ARRAY['baas', 'mede', 'pit', 'ex', 'vreemd']) p), 'Teller: een gewoon lid is geen teller');
    PERFORM pg_temp.eis(pg_temp.als('anon', 'SELECT kantoor_tel_org()') = 'fout:42501' AND pg_temp.tel('anon', a, GOED) = 'fout:42501' AND pg_temp.tel('server', a, GOED) = 'fout:42501', 'Teller: zonder inlog kan er niets, ook de server telt niet namens iemand');

    -- Lezen: niets
    FOR t IN SELECT c2.relname FROM pg_class c2 WHERE c2.relnamespace = 'public'::regnamespace AND c2.relkind = 'r' AND c2.relrowsecurity ORDER BY 1 LOOP
        v := pg_temp.als('teller', format('SELECT count(*) FROM public.%I', t)); n := n + 1;
        IF v NOT IN ('0', 'fout:42501') THEN RAISE EXCEPTION 'MISLUKT: Teller: leest % rijen uit %', v, t; END IF;
    END LOOP;
    PERFORM pg_temp.eis(n > 15 AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY['voorraad_invoer', 'voorraad_invoer_regels', 'winkel_producten', 'bonnen', 'organization_members', 'kantoor_rechten', 'kantoor_plafonds', 'kantoor_dossiers']) q
        WHERE NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || q)::regclass)), 'Teller: met een losse aanroep leest hij niets uit een tabel met rijbeveiliging');
    FOREACH w IN ARRAY ARRAY['mede', 'pit'] LOOP
        PERFORM pg_temp.eis((SELECT bool_and(pg_temp.als(w, 'SELECT count(*) FROM ' || q)::int > 0) FROM unnest(ARRAY['voorraad_invoer', 'voorraad_invoer_regels', 'winkel_producten', 'bonnen', 'organization_members']) q), 'Lid: ' || w || ' ziet precies wat hij altijd zag');
    END LOOP;

    -- Rechtstreeks schrijven: niets
    PERFORM pg_temp.eis(pg_temp.als('teller', format('UPDATE voorraad_invoer_regels SET ontvangen_aantal = 1 WHERE id = %L', a.id)) = 'rijen:0' AND pg_temp.als('teller', format('DELETE FROM voorraad_invoer_regels WHERE id = %L', a.id)) = 'rijen:0'
        AND pg_temp.als('teller', format('UPDATE voorraad_invoer SET status = ''verworpen'' WHERE id = %L', a.invoer_id)) = 'rijen:0'
        AND pg_temp.als('teller', format('INSERT INTO voorraad_invoer (organization_id, bron) VALUES (%L, ''handmatig'')', O)) = 'fout:42501'
        AND pg_temp.als('teller', format('INSERT INTO organization_members (organization_id, user_id) VALUES (%L, %L)', O, pg_temp.wie('teller'))) = 'fout:42501'
        AND pg_temp.nu(a) IS NOT DISTINCT FROM a, 'Teller: een losse aanroep verandert niets');

    -- Tellen
    PERFORM pg_temp.eis(pg_temp.tel('teller', a, GOED) = '' AND (pg_temp.nu(a)).ontvangen_aantal = 48 AND (pg_temp.nu(a)).geteld_dozen = 2, 'Tellen: een regel tellen werkt');
    PERFORM pg_temp.eis((pg_temp.nu(a)).afgetikt_door = pg_temp.wie('teller') AND (pg_temp.nu(a)).afgetikt_at IS NOT NULL, 'Tellen: wie telde staat er vanzelf bij');
    PERFORM pg_temp.eis((to_jsonb(pg_temp.nu(a)) - ARRAY['geteld_dozen', 'geteld_inhoud', 'geteld_los', 'geteld_kapot', 'ontvangen_aantal', 'afgetikt_at', 'afgetikt_door']) = (to_jsonb(a) - ARRAY['geteld_dozen', 'geteld_inhoud', 'geteld_los', 'geteld_kapot', 'ontvangen_aantal', 'afgetikt_at', 'afgetikt_door']), 'Tellen: verder verandert er niets aan de regel');
    PERFORM pg_temp.eis(pg_temp.tel('teller', a, '{"geteld_dozen":null,"geteld_inhoud":null,"geteld_los":null,"geteld_kapot":null,"ontvangen_aantal":null}') = '' AND (pg_temp.nu(a)).ontvangen_aantal IS NULL AND (pg_temp.nu(a)).afgetikt_door IS NULL AND (pg_temp.nu(a)).afgetikt_at IS NULL, 'Tellen: een telling terugzetten kan ook');
    PERFORM pg_temp.eis((SELECT bool_and(pg_temp.tel('teller', a, format('{%s}', f)) = 'fout:WV031') FROM unnest(ARRAY['"bron_prijs_cents":1', '"winkel_product_id":null', '"gefactureerd_aantal":1', '"overslaan":true', '"bron_naam":"x"', '"concept":{}',
        '"afgetikt_door":"' || pg_temp.wie('baas') || '"', '"afgetikt_at":null', '"organization_id":"' || pg_temp.b() || '"', '"invoer_id":null', '"id":null', '"ontvangen_aantal":48,"plek":"winkel"', '"bestaat_niet":1']) f), 'Tellen: prijs, product, factuuraantal en wie telde verander je niet');
    PERFORM pg_temp.eis(pg_temp.tel('teller', a, '{"ean":"8712345678906"}') = 'fout:42501' AND pg_temp.tel('teller', a, '{"ean_gescand":true}') = 'fout:42501' AND (pg_temp.nu(a)).ean IS NULL, 'Tellen: een barcode zet hij er niet op');
    PERFORM pg_temp.eis(pg_temp.tel('baas', a, '{"ean":"8712345678906","ean_gescand":true}') = '' AND (pg_temp.nu(a)).ean = '8712345678906' AND (pg_temp.nu(a)).afgetikt_door IS NULL, 'Tellen: de eigenaar wel, en dat is geen telling');
    PERFORM pg_temp.eis((SELECT bool_and(pg_temp.tel('teller', a, f) = 'fout:22023') FROM unnest(ARRAY['[]', '"x"', 'null', '1']) f) AND pg_temp.als('teller', format('SELECT kantoor_tel_zet(%L, %L, NULL)', a.invoer_id, a.id)) = 'fout:22023', 'Tellen: onzin wordt geweigerd');

    -- Dezelfde telregels als het slot
    PERFORM pg_temp.eis(pg_temp.tel('teller', a, '{"geteld_dozen":2,"geteld_inhoud":24,"geteld_los":0,"geteld_kapot":0,"ontvangen_aantal":40}') = 'fout:22023', 'Tellen: de telling moet optellen');
    PERFORM pg_temp.eis((SELECT bool_and(pg_temp.tel('teller', a, format('{"geteld_dozen":2,"geteld_inhoud":24,"geteld_los":0,"geteld_kapot":1,"ontvangen_aantal":47,"afwijking":"kapot","kapot_foto":%s}', f)) = 'fout:22023')
        FROM unnest(ARRAY['null', '"ergens/x.jpg"', '"' || O || '/bonnen/x.jpg"', '"' || O || '/kantoor/../bonnen/x.jpg"', '"' || replace(FOTO, O::text, pg_temp.b()::text) || '"']) f), 'Tellen: kapot zonder foto, of met een andere foto van het bedrijf, gaat niet');
    PERFORM pg_temp.eis(pg_temp.tel('teller', a, format('{"geteld_dozen":2,"geteld_inhoud":24,"geteld_los":0,"geteld_kapot":1,"ontvangen_aantal":47,"afwijking":"kapot","kapot_foto":"%s"}', FOTO)) = '' AND (pg_temp.nu(a)).kapot_foto = FOTO, 'Tellen: kapot met de foto die net gemaakt is wel');
    -- Een fout van Postgres zelf laat normaal de hele rij zien, met de prijs (456789) erbij.
    FOR v IN SELECT pg_temp.zegt('teller', format('SELECT kantoor_tel_zet(%L, %L, %L)', a.invoer_id, a.id, f)) FROM unnest(ARRAY['{"geteld_dozen":-1}', '{"geteld_dozen":"NaN"}', '{"geteld_inhoud":0}', '{"ontvangen_aantal":-5}', '{"ontvangen_aantal":"Infinity"}',
        '{"afwijking":"verzonnen"}', '{"geteld_los":"veel"}', '{"geteld_los":1e200000}', '{"ontvangen_aantal":{"a":1}}']) f LOOP
        IF v NOT LIKE 'fout:2%' OR v LIKE '%456789%' OR v LIKE '%Failing row%' THEN RAISE EXCEPTION 'MISLUKT: Tellen: de foutmelding zegt te veel: %', v; END IF;
    END LOOP;
    PERFORM pg_temp.eis(true, 'Tellen: een onmogelijk aantal wordt geweigerd, en de foutmelding verklapt geen prijs');
    PERFORM pg_temp.eis((pg_temp.nu(a)).ontvangen_aantal = 47, 'Tellen: na een weigering staat de vorige telling er nog');
    PERFORM pg_temp.eis(COALESCE(current_setting('app.kantoor_telt', true), '') = '' AND pg_temp.als('server', format('UPDATE voorraad_invoer_regels SET voorstel = ''geen'' WHERE id = %L', a.id)) = 'rijen:1', 'Tellen: daarna werkt de server weer zoals altijd');

    -- Welke levering
    PERFORM pg_temp.eis(pg_temp.tel('teller', x, GOED) = 'fout:42501' AND (pg_temp.nu(x)).ontvangen_aantal IS NULL, 'Tellen: niet bij een ander bedrijf');
    PERFORM pg_temp.eis(pg_temp.als('teller', format('SELECT kantoor_tel_zet(gen_random_uuid(), %L, %L)', a.id, GOED)) = 'fout:42501', 'Tellen: bestaat de levering niet, dan is het antwoord hetzelfde');
    PERFORM pg_temp.eis(pg_temp.als('teller', format('SELECT kantoor_tel_zet(%L, %L, %L)', a.invoer_id, c.id, GOED)) = 'fout:P0002' AND pg_temp.als('teller', format('SELECT kantoor_tel_zet(%L, %L, %L)', a.invoer_id, x.id, GOED)) = 'fout:P0002'
        AND (pg_temp.nu(c)).ontvangen_aantal IS NULL, 'Tellen: de regel moet bij de levering horen');
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_naam) VALUES (O, 'handmatig', 'Gewoon') RETURNING id INTO los;
    INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam) VALUES (O, los, 'gewoon') RETURNING * INTO x;
    PERFORM pg_temp.eis(pg_temp.tel('teller', x, '{"ontvangen_aantal":1}') = 'fout:WV031', 'Tellen: een gewone ontvangst is niet van het kantoor');
    ok := (pg_temp.als('baas', format('SELECT kantoor_dossier_terug(%L, %L)', O, (SELECT dossier_id FROM voorraad_invoer WHERE id = c.invoer_id)))::jsonb ->> 'telling_weg')::boolean;
    PERFORM pg_temp.eis(ok AND pg_temp.tel('teller', c, GOED) = 'fout:WV037' AND pg_temp.tel('baas', c, GOED) = 'fout:WV037'
        AND pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET geteld_los = 1, ontvangen_aantal = 1 WHERE id = %L', c.id)) = 'fout:WV037' AND (pg_temp.nu(c)).ontvangen_aantal IS NULL, 'Tellen: op een teruggedraaide telling telt niemand meer, ook de eigenaar niet');

    -- Aan en uit
    PERFORM pg_temp.eis(pg_temp.recht('teller', 'teller', true) = 'fout:42501' AND pg_temp.recht('mede', 'teller', false) = 'fout:42501' AND pg_temp.recht('vreemd', 'teller', false) = 'fout:42501', 'Aan en uit: alleen de eigenaar');
    PERFORM pg_temp.eis(pg_temp.recht('baas', 'vreemd', true) = 'fout:P0002', 'Aan en uit: niet voor iemand van buiten die nooit is uitgenodigd');
    PERFORM pg_temp.eis(pg_temp.recht('baas', 'teller', false) = '' AND NOT pg_temp.mag('teller') AND pg_temp.als('teller', 'SELECT kantoor_tel_org()') IS NULL AND pg_temp.tel('teller', a, GOED) = 'fout:42501' AND (pg_temp.nu(a)).ontvangen_aantal = 47, 'Aan en uit: uitgezet is meteen buiten, wat hij telde blijft staan');
    PERFORM pg_temp.eis((SELECT bool_and(pg_temp.erbij('server', 'teller', 'baas', s) = 'fout:42501') FROM unnest(ARRAY[now() - interval '1 day', now(), NULL]) s) AND NOT pg_temp.mag('teller') AND NOT (pg_temp.rij('teller')).actief, 'Aan en uit: een uitnodiging van voor het uitzetten zet hem niet weer aan');
    PERFORM pg_temp.eis(pg_temp.erbij('server', 'teller', 'baas') = '' AND pg_temp.mag('teller') AND pg_temp.erbij('server', 'teller', 'baas', now() - interval '1 day') = '' AND pg_temp.recht('baas', 'teller', false) = '', 'Aan en uit: een nieuwe uitnodiging wel, en wie al telt kan een oude gerust nog eens openen');
    PERFORM pg_temp.eis(pg_temp.recht('baas', 'teller', true) = '' AND pg_temp.mag('teller') AND (pg_temp.rij('teller')).alleen AND pg_temp.als('teller', 'SELECT count(*) FROM voorraad_invoer') = '0', 'Aan en uit: weer aan is weer alleen tellen, nog steeds zonder prijzen');

    -- Leden houden wat ze hadden
    INSERT INTO kantoor_rechten (organization_id, user_id, recht, actief, gezet_door) VALUES (O, pg_temp.wie('ex'), 'tellen', true, pg_temp.wie('baas'));
    PERFORM pg_temp.eis(NOT pg_temp.mag('ex') AND pg_temp.als('ex', 'SELECT kantoor_tel_org()') IS NULL AND pg_temp.tel('ex', a, GOED) = 'fout:42501', 'Lid: een vertrokken medewerker met een oud recht blijft buiten');
    PERFORM pg_temp.eis(pg_temp.mag('baas') AND NOT pg_temp.mag('mede') AND NOT pg_temp.mag('pit') AND NOT pg_temp.mag('vreemd') AND pg_temp.tel('mede', a, GOED) = 'fout:42501', 'Lid: zonder recht telt een medewerker nog steeds niet, de eigenaar altijd');
    ok := pg_temp.recht('baas', 'mede', true) = '' AND NOT (pg_temp.rij('mede')).alleen;
    PERFORM pg_temp.eis(ok AND pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 1, geteld_inhoud = 24, geteld_los = 0, geteld_kapot = 0, kapot_foto = NULL, afwijking = NULL, ontvangen_aantal = 24 WHERE id = %L', a.id)) = 'rijen:1'
        AND (pg_temp.nu(a)).afgetikt_door = pg_temp.wie('mede') AND pg_temp.tel('mede', a, GOED) = '', 'Lid: met het recht telt een medewerker zoals voorheen');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET ean = ''8712345678999'' WHERE id = %L', a.id)) = 'fout:42501' AND pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET ean = ''8712345678999'' WHERE id = %L', a.id)) = 'rijen:1', 'Lid: een barcode koppelt alleen de eigenaar');
    PERFORM pg_temp.eis(pg_temp.als('pit', format('UPDATE voorraad_invoer_regels SET bron_naam = ''anders'' WHERE id = %L', x.id)) = 'rijen:1' AND pg_temp.als('mede', format('DELETE FROM voorraad_invoer WHERE id = %L', los)) = 'rijen:1', 'Lid: een gewone ontvangst werkt zoals altijd');

    -- Een teller die lid wordt, en weer weggaat
    INSERT INTO organization_members (organization_id, user_id, role, status) VALUES (O, pg_temp.wie('teller'), 'Medewerker', 'active');
    PERFORM pg_temp.eis(pg_temp.mag('teller') AND pg_temp.als('teller', 'SELECT kantoor_tel_org()') IS NULL AND pg_temp.als('teller', 'SELECT count(*) FROM bonnen') = '1', 'Teller wordt lid: dan geldt het lidmaatschap');
    UPDATE organization_members SET status = 'inactive' WHERE organization_id = O AND user_id = pg_temp.wie('teller');
    PERFORM pg_temp.eis(NOT pg_temp.mag('teller') AND pg_temp.tel('teller', a, GOED) = 'fout:42501', 'Teller werd lid en is weg: hij telt niet meer');
    PERFORM pg_temp.eis(pg_temp.erbij('server', 'teller', 'baas', now() - interval '1 day') = 'fout:42501' AND NOT pg_temp.mag('teller'), 'Teller werd lid en is weg: een oude uitnodiging brengt hem niet terug');
    PERFORM pg_temp.eis(pg_temp.erbij('server', 'teller', 'baas') = '' AND pg_temp.mag('teller') AND pg_temp.als('teller', 'SELECT kantoor_tel_org()') = O::text AND pg_temp.als('teller', 'SELECT count(*) FROM bonnen') = '0', 'Teller: opnieuw uitgenodigd telt hij weer, zonder prijzen');

    -- Geboekt is geboekt
    PERFORM set_config('app.kantoor_boekt', a.invoer_id::text, true);
    UPDATE kantoor_kettingsoorten SET modus = 'echt' WHERE soort = 'levering';
    UPDATE voorraad_invoer SET ketting_id = NULL WHERE id = a.invoer_id;
    UPDATE voorraad_invoer SET status = 'geboekt' WHERE id = a.invoer_id;
    PERFORM pg_temp.eis(pg_temp.tel('teller', a, GOED) = 'fout:WV008', 'Tellen: op een geboekte levering niet meer');
END $$;
ROLLBACK;
