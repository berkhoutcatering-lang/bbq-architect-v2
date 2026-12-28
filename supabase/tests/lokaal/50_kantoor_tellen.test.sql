-- Tests voor migratie 20270101090000_kantoor_tellen. Alleen op de lokale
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
    PERFORM set_config('request.jwt.claim.sub', CASE wie WHEN 'baas' THEN '00000000-0000-0000-0000-0000000005f1' WHEN 'mede' THEN '00000000-0000-0000-0000-0000000005f2'
        WHEN 'vreemd' THEN '00000000-0000-0000-0000-0000000005f3' ELSE '' END, true);
    PERFORM set_config('role', CASE wie WHEN 'server' THEN 'service_role' ELSE 'authenticated' END, true);
    BEGIN
        IF q ILIKE 'select%' THEN EXECUTE q INTO v; ELSE EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; v := 'rijen:' || n; END IF;
    EXCEPTION WHEN OTHERS THEN v := 'fout:' || SQLSTATE; END;
    PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.o() RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT '00000000-0000-0000-0000-0000000005a0'::uuid $$;
CREATE OR REPLACE FUNCTION pg_temp.p(n INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-0000-0000-0000000005c' || n)::uuid $$;
-- Zoals live: een ingelogde gebruiker mag weten wie hij is.
GRANT USAGE ON SCHEMA auth, private TO authenticated;
GRANT DELETE ON winkel_producten TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON voorraad_invoer, voorraad_invoer_regels TO authenticated, service_role;
INSERT INTO organizations (id, name) VALUES (pg_temp.o(), 'Tellen'), ('00000000-0000-0000-0000-0000000005b0', 'Ander');
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    (pg_temp.o(), '00000000-0000-0000-0000-0000000005f1', 'Admin', 'active'), (pg_temp.o(), '00000000-0000-0000-0000-0000000005f2', 'Medewerker', 'active'),
    ('00000000-0000-0000-0000-0000000005b0', '00000000-0000-0000-0000-0000000005f3', 'Admin', 'active');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (1501, pg_temp.o(), 'Tel Brouwerij');
INSERT INTO winkel_producten (id, organization_id, naam) VALUES (pg_temp.p(1), pg_temp.o(), 'Test Blond'), (pg_temp.p(2), pg_temp.o(), 'Test Tripel'), (pg_temp.p(3), '00000000-0000-0000-0000-0000000005b0', 'Van een ander');

-- Een dossier met zijn ketting, zoals de leesronde ze achterlaat. Geeft het dossier.
CREATE OR REPLACE FUNCTION pg_temp.dossier(nr TEXT, st TEXT DEFAULT 'open', srt TEXT DEFAULT 'inkoopfactuur') RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE d UUID;
BEGIN
    INSERT INTO kantoor_dossiers (organization_id, soort, status, leverancier_id, factuurnummer) VALUES (pg_temp.o(), srt, st, 1501, nr) RETURNING id INTO d;
    INSERT INTO kantoor_ketens (organization_id, soort, bron_type, bron_id, titel, status, plan) VALUES (pg_temp.o(), 'levering', 'kantoor_post', gen_random_uuid(), nr, 'schaduw', jsonb_build_object('dossier_id', d));
    RETURN d;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.ketting(d UUID) RETURNS UUID LANGUAGE sql AS $$ SELECT id FROM kantoor_ketens WHERE plan ->> 'dossier_id' = d::text $$;
CREATE OR REPLACE FUNCTION pg_temp.klaar(d UUID, regels TEXT, wie TEXT DEFAULT 'server', k UUID DEFAULT NULL) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(wie, format('SELECT kantoor_telling_klaarzetten(%L, %L, %L, ''Tel Brouwerij'', ''2026-12-18'', 12100, %L)', pg_temp.o(), d, COALESCE(k, pg_temp.ketting(d)), regels)) $$;
CREATE OR REPLACE FUNCTION pg_temp.regel(d UUID, n INT) RETURNS voorraad_invoer_regels LANGUAGE sql AS $$
    SELECT x FROM voorraad_invoer_regels x JOIN voorraad_invoer i ON i.id = x.invoer_id WHERE i.dossier_id = d AND x.volgorde = n $$;
CREATE OR REPLACE FUNCTION pg_temp.koppel(wie TEXT, r UUID, p UUID, f TEXT) RETURNS TEXT LANGUAGE sql AS $$
    SELECT pg_temp.als(wie, format('SELECT kantoor_koppeling_zet(%L, %L, %L, %s)', pg_temp.o(), r, p, f)) $$;

DO $$
DECLARE
    d1 UUID := pg_temp.dossier('T-1'); d2 UUID := pg_temp.dossier('T-2'); d3 UUID := pg_temp.dossier('T-3'); dx UUID; r1 UUID; i1 UUID; los UUID; t BOOLEAN;
    R CONSTANT TEXT := '[{"nr":1,"naam":"Test blond BLIK 24x33CL","code":"0001","aantal":2,"eenheid":"Tray","inhoud":24,"prijs_cents":4368,"btw_pct":21},{"nr":4,"naam":"Test tripel","code":null,"aantal":1,"eenheid":"Doos","inhoud":null,"prijs_cents":null,"btw_pct":21}]';
BEGIN
    -- Klaarzetten
    PERFORM pg_temp.eis(pg_temp.klaar(d1, R, 'baas') = 'fout:42501', 'Tellen: alleen de server zet een levering klaar');
    PERFORM pg_temp.eis(pg_temp.klaar(d1, R, 'server', pg_temp.ketting(d2)) = 'fout:22023', 'Tellen: de ketting moet bij het dossier horen');
    t := pg_temp.klaar(d1, R)::jsonb ->> 'nieuw' = 'true' AND pg_temp.klaar(d1, R)::jsonb ->> 'nieuw' = 'false';
    PERFORM pg_temp.eis(t AND (SELECT count(*) = 1 FROM voorraad_invoer WHERE dossier_id = d1), 'Tellen: twee keer klaarzetten geeft één levering');
    PERFORM pg_temp.eis((pg_temp.regel(d1, 1)).gefactureerd_aantal = 48 AND (SELECT aantal = 48 AND geboekt = 0 AND bron = 'factuur' FROM kantoor_plafonds WHERE dossier_id = d1 AND regel = 1), 'Tellen: 2 trays van 24 is 48 stuks, met een plafond');
    PERFORM pg_temp.eis((pg_temp.regel(d1, 4)).gefactureerd_aantal IS NULL AND NOT EXISTS (SELECT 1 FROM kantoor_plafonds WHERE dossier_id = d1 AND regel = 4), 'Tellen: staat de inhoud niet op de factuur, dan blijft het aantal leeg en is er geen plafond');
    PERFORM pg_temp.eis((SELECT voorraad IS NULL FROM winkel_producten WHERE id = pg_temp.p(1)) AND (SELECT status = 'concept' FROM voorraad_invoer WHERE dossier_id = d1), 'Tellen: klaarzetten raakt de voorraad niet');
    FOR dx IN SELECT pg_temp.dossier('T-8', 'voorlopig') UNION ALL SELECT pg_temp.dossier('T-9', 'open', 'creditnota') LOOP
            t := pg_temp.klaar(dx, R)::jsonb ->> 'ok' = 'false';
        PERFORM pg_temp.eis(t AND NOT EXISTS (SELECT 1 FROM voorraad_invoer WHERE dossier_id = dx), 'Tellen: een dossier met een vraag of een creditnota wordt niet geteld');
    END LOOP;
    t := pg_temp.klaar(d3, '[]')::jsonb ->> 'ok' = 'false' AND pg_temp.klaar(d3, replace(R, '"nr":4', '"nr":1')) IN ('fout:22023', 'fout:WV028');
    PERFORM pg_temp.eis(t AND NOT EXISTS (SELECT 1 FROM voorraad_invoer WHERE dossier_id = d3), 'Tellen: geen regels of dubbele regelnummers laat niets achter');

    -- Koppelen
    r1 := (pg_temp.regel(d1, 1)).id; i1 := (pg_temp.regel(d1, 1)).invoer_id;
    PERFORM pg_temp.eis(pg_temp.koppel('mede', r1, pg_temp.p(1), '24') = 'fout:42501' AND pg_temp.koppel('vreemd', r1, pg_temp.p(1), '24') = 'fout:42501' AND pg_temp.koppel('server', r1, pg_temp.p(1), '24') = 'fout:42501', 'Koppelen: alleen de eigenaar, ook de server niet');
    PERFORM pg_temp.eis(pg_temp.koppel('baas', r1, pg_temp.p(3), '24') = 'fout:P0002', 'Koppelen: een product van een ander bedrijf kan niet');
    PERFORM pg_temp.eis(pg_temp.koppel('baas', r1, pg_temp.p(1), '0') = 'fout:22023' AND pg_temp.koppel('baas', r1, pg_temp.p(1), '''NaN''') = 'fout:22023', 'Koppelen: het aantal per doos moet een echt aantal zijn');
    t := pg_temp.koppel('baas', r1, pg_temp.p(1), '24') = '1';
    PERFORM pg_temp.eis(t AND (pg_temp.regel(d1, 1)).winkel_product_id = pg_temp.p(1) AND (SELECT winkel_product_id = pg_temp.p(1) FROM kantoor_plafonds WHERE dossier_id = d1 AND regel = 1), 'Koppelen: de regel en het plafond kennen nu het product');
    t := pg_temp.koppel('baas', (pg_temp.regel(d1, 4)).id, pg_temp.p(2), '12') = '1';
    PERFORM pg_temp.eis(t AND (pg_temp.regel(d1, 4)).gefactureerd_aantal = 12 AND (SELECT aantal = 12 FROM kantoor_plafonds WHERE dossier_id = d1 AND regel = 4), 'Koppelen: zonder code op naam, en het aantal wordt nu bekend');
    PERFORM pg_temp.klaar(d2, R);
    PERFORM pg_temp.eis((pg_temp.regel(d2, 1)).winkel_product_id = pg_temp.p(1) AND (pg_temp.regel(d2, 4)).gefactureerd_aantal = 12, 'Koppelen: de volgende factuur weet het vanzelf');
    t := pg_temp.koppel('baas', r1, pg_temp.p(1), '24') = '2';
    PERFORM pg_temp.eis(t AND (SELECT count(*) = 1 FROM kantoor_artikelkoppelingen WHERE sleutel = '0001|TRAY'), 'Koppelen: nog eens hetzelfde bewaart niets dubbel');
    UPDATE kantoor_plafonds SET akkoord_invoer_id = i1, akkoord_aantal = 40 WHERE dossier_id = d1 AND regel = 1;
    t := pg_temp.koppel('baas', r1, pg_temp.p(2), '20') = '2';
    PERFORM pg_temp.eis(t AND (pg_temp.regel(d2, 1)).gefactureerd_aantal = 40 AND (SELECT aantal = 40 AND akkoord_aantal IS NULL AND winkel_product_id = pg_temp.p(2) FROM kantoor_plafonds WHERE dossier_id = d1 AND regel = 1)
        AND (SELECT count(*) = 2 AND count(*) FILTER (WHERE actief) = 1 AND count(vervallen_at) = 1 FROM kantoor_artikelkoppelingen WHERE sleutel = '0001|TRAY'), 'Koppelen: verbeteren werkt overal door, het oude blijft bewaard en een akkoord vervalt');
    UPDATE kantoor_plafonds SET geboekt = 5 WHERE dossier_id = d2 AND regel = 1;
    t := pg_temp.koppel('baas', r1, pg_temp.p(1), '24') = '1';
    PERFORM pg_temp.eis(t AND (pg_temp.regel(d2, 1)).gefactureerd_aantal = 40 AND (SELECT aantal = 40 AND geboekt = 5 FROM kantoor_plafonds WHERE dossier_id = d2 AND regel = 1), 'Koppelen: wat al geboekt is verandert nooit');
    PERFORM pg_temp.eis(pg_temp.als('baas', 'SELECT count(*) FROM kantoor_artikelkoppelingen') = 'fout:42501' AND pg_temp.als('server', 'DELETE FROM kantoor_artikelkoppelingen') = 'fout:42501', 'Koppelen: niemand schrijft of wist om de functie heen');

    -- Rechten en het slot
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET ontvangen_aantal = 48 WHERE id = %L', r1)) = 'fout:42501', 'Slot: een medewerker zonder recht telt niet');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('SELECT kantoor_recht_zet(%L, ''00000000-0000-0000-0000-0000000005f2'', ''tellen'', true)', pg_temp.o())) = 'fout:42501', 'Rechten: een medewerker geeft zichzelf geen recht');
    PERFORM pg_temp.eis(pg_temp.als('baas', format('SELECT kantoor_recht_zet(%L, ''00000000-0000-0000-0000-0000000005f3'', ''tellen'', true)', pg_temp.o())) = 'fout:P0002', 'Rechten: niet voor iemand van buiten');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_recht_zet(%L, ''00000000-0000-0000-0000-0000000005f2'', ''tellen'', true)', pg_temp.o()));
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 2, geteld_inhoud = 24, geteld_los = 0, geteld_kapot = 1, ontvangen_aantal = 47, kapot_foto = ''00000000-0000-0000-0000-0000000005a0/x.jpg'', afwijking = ''kapot'', afgetikt_at = now(), afgetikt_door = ''00000000-0000-0000-0000-0000000005f2'' WHERE id = %L', r1)) = 'rijen:1', 'Rechten: met het recht telt een medewerker wel');
    PERFORM pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET geteld_los = 1, ontvangen_aantal = 48 WHERE id = %L', r1));
    PERFORM pg_temp.eis((pg_temp.regel(d1, 1)).afgetikt_door = '00000000-0000-0000-0000-0000000005f1', 'Slot: wie telt staat er vanzelf bij');
    PERFORM pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 0, geteld_los = 11, ontvangen_aantal = 10 WHERE id = %L', r1));
    PERFORM pg_temp.eis((pg_temp.regel(d1, 1)).afgetikt_door = '00000000-0000-0000-0000-0000000005f2', 'Slot: een ander aantal komt nooit op naam van de vorige teller');
    PERFORM pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET afgetikt_door = ''00000000-0000-0000-0000-0000000005f1'' WHERE id = %L', r1));
    PERFORM pg_temp.eis((pg_temp.regel(d1, 1)).afgetikt_door = '00000000-0000-0000-0000-0000000005f2', 'Slot: je zet je telling niet op naam van een ander');
    PERFORM pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET ean = ''123'', ean_gescand = true WHERE id = %L', r1));
    PERFORM pg_temp.eis((pg_temp.regel(d1, 1)).ean = '123' AND (pg_temp.regel(d1, 1)).afgetikt_door = '00000000-0000-0000-0000-0000000005f2', 'Slot: alleen scannen verandert de teller niet');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET ontvangen_aantal = ''NaN'' WHERE id = %L', r1)) = 'fout:22023'
        AND pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = ''NaN'' WHERE id = %L', r1)) LIKE 'fout:2%', 'Slot: een aantal is een gewoon getal');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 2, geteld_inhoud = 24, geteld_los = 0, geteld_kapot = 1, ontvangen_aantal = 47, kapot_foto = NULL WHERE id = %L', r1)) = 'fout:22023'
        AND pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 2, geteld_inhoud = 24, geteld_los = 0, geteld_kapot = 1, ontvangen_aantal = 47, kapot_foto = ''ergens/x.jpg'' WHERE id = %L', r1)) = 'fout:22023', 'Slot: kapot zonder foto uit onze eigen map gaat niet');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 2, geteld_inhoud = 24, geteld_los = 0, geteld_kapot = 0, ontvangen_aantal = 40 WHERE id = %L', r1)) = 'fout:22023', 'Slot: de telling moet optellen');
    PERFORM pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET geteld_dozen = 2, geteld_los = 0, ontvangen_aantal = 47, afwijking = ''kapot'' WHERE id = %L', r1));
    PERFORM pg_temp.eis(pg_temp.als('baas', format('UPDATE voorraad_invoer_regels SET gefactureerd_aantal = 999 WHERE id = %L', r1)) = 'fout:WV031'
        AND pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET winkel_product_id = %L WHERE id = %L', pg_temp.p(2), r1)) = 'fout:WV031'
        AND pg_temp.als('mede', format('DELETE FROM voorraad_invoer_regels WHERE id = %L', r1)) = 'fout:WV031'
        AND pg_temp.als('mede', format('INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam) VALUES (%L, %L, ''erbij'')', pg_temp.o(), i1)) = 'fout:WV031'
        AND pg_temp.als('mede', format('DELETE FROM voorraad_invoer WHERE id = %L', i1)) = 'fout:WV031'
        AND pg_temp.als('baas', format('UPDATE voorraad_invoer SET status = ''verworpen'' WHERE id = %L', i1)) = 'fout:WV031', 'Slot: factuuraantal, product, regels en de levering zelf liggen vast');
    INSERT INTO voorraad_invoer (organization_id, bron, leverancier_naam) VALUES (pg_temp.o(), 'handmatig', 'Gewoon') RETURNING id INTO los;
    PERFORM pg_temp.eis(pg_temp.als('mede', format('INSERT INTO voorraad_invoer_regels (organization_id, invoer_id, bron_naam) VALUES (%L, %L, ''gewoon'')', pg_temp.o(), los)) = 'rijen:1'
        AND pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET bron_naam = ''anders'' WHERE invoer_id = %L', los)) = 'rijen:1', 'Slot: een gewone ontvangst werkt zoals altijd');
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET invoer_id = %L WHERE invoer_id = %L', i1, los)) = 'fout:WV031'
        AND pg_temp.als('mede', format('UPDATE voorraad_invoer SET dossier_id = %L WHERE id = %L', d3, los)) = 'fout:WV031'
        AND pg_temp.als('mede', format('DELETE FROM voorraad_invoer WHERE id = %L', los)) = 'rijen:1', 'Slot: een gewone ontvangst wordt nooit een levering van het kantoor, en mag nog gewoon weg');
    PERFORM pg_temp.als('baas', format('SELECT kantoor_recht_zet(%L, ''00000000-0000-0000-0000-0000000005f2'', ''tellen'', false)', pg_temp.o()));
    PERFORM pg_temp.eis(pg_temp.als('mede', format('UPDATE voorraad_invoer_regels SET ontvangen_aantal = 1 WHERE id = %L', r1)) = 'fout:42501', 'Rechten: het recht is ook weer weg te halen');
    t := pg_temp.als('server', format('UPDATE voorraad_invoer_regels SET geteld_los = 0 WHERE id = %L', r1)) = 'rijen:1' AND pg_temp.koppel('baas', r1, pg_temp.p(1), '24') = '1';
    PERFORM pg_temp.eis(t AND (pg_temp.regel(d1, 1)).afwijking = 'kapot', 'Koppelen: na het tellen klopt de afwijking nog');

    -- Bevindingen van de keurder, 22-12-2026
    UPDATE kantoor_plafonds SET akkoord_invoer_id = i1, akkoord_aantal = 47 WHERE dossier_id = d1 AND regel = 1;
    PERFORM pg_temp.koppel('baas', r1, pg_temp.p(1), '24');
    PERFORM pg_temp.eis((SELECT akkoord_aantal = 47 FROM kantoor_plafonds WHERE dossier_id = d1 AND regel = 1), 'Koppelen: hetzelfde nog eens bevestigen wist geen akkoord');
    dx := pg_temp.dossier('T-20');
    PERFORM pg_temp.klaar(dx, '[{"nr":1,"naam":"Eigen aantal","code":"0020","aantal":2,"eenheid":"Krat"}]');
    INSERT INTO kantoor_plafonds (organization_id, dossier_id, regel, bron, aantal) VALUES (pg_temp.o(), dx, 1, 'mathijs', 48);
    t := pg_temp.koppel('baas', (pg_temp.regel(dx, 1)).id, pg_temp.p(2), '20') = '1';
    PERFORM pg_temp.eis(t AND (pg_temp.regel(dx, 1)).winkel_product_id = pg_temp.p(2) AND (SELECT aantal = 48 AND bron = 'mathijs' AND winkel_product_id = pg_temp.p(2) FROM kantoor_plafonds WHERE dossier_id = dx), 'Koppelen: zette je zelf al een aantal, dan blijft dat staan en komt het product erbij');
    PERFORM pg_temp.eis(pg_temp.klaar(d3, R, 'server', pg_temp.ketting(d1)) = 'fout:22023', 'Tellen: met de ketting van een ander dossier krijg je niet diens levering');
    PERFORM pg_temp.eis(pg_temp.als('server', format('DELETE FROM winkel_producten WHERE id = %L', pg_temp.p(1))) = 'fout:23503', 'Koppelen: een gekoppeld product kan niet gewist worden');

    -- 2f: het aantal per doos hoort bij de levering
    dx := pg_temp.dossier('T-30'); d2 := pg_temp.dossier('T-31'); d3 := pg_temp.dossier('T-32');
    PERFORM pg_temp.klaar(dx, '[{"nr":1,"naam":"Wissel","code":"0030","aantal":2,"eenheid":"Doos","inhoud":12}]');
    PERFORM pg_temp.koppel('baas', (pg_temp.regel(dx, 1)).id, pg_temp.p(1), '12');
    PERFORM pg_temp.klaar(d2, '[{"nr":1,"naam":"Wissel","code":"0030","aantal":2,"eenheid":"Doos","inhoud":24}]');
    PERFORM pg_temp.eis((pg_temp.regel(d2, 1)).gefactureerd_aantal IS NULL AND (pg_temp.regel(d2, 1)).omrekening IS NULL AND (pg_temp.regel(d2, 1)).winkel_product_id = pg_temp.p(1)
        AND (pg_temp.regel(d2, 1)).concept = '{"factuur_inhoud": 24, "onthouden_inhoud": 12}' AND NOT EXISTS (SELECT 1 FROM kantoor_plafonds WHERE dossier_id = d2), 'Inhoud: vorige keer 12 en nu 24 op de factuur, dan leeg en vragen, en niets te boeken');
    PERFORM pg_temp.koppel('baas', (pg_temp.regel(d2, 1)).id, pg_temp.p(1), '24');
    PERFORM pg_temp.eis((pg_temp.regel(d2, 1)).gefactureerd_aantal = 48 AND (SELECT aantal = 48 FROM kantoor_plafonds WHERE dossier_id = d2), 'Inhoud: na het antwoord weten we het');
    PERFORM pg_temp.eis((pg_temp.regel(dx, 1)).gefactureerd_aantal = 24 AND (pg_temp.regel(dx, 1)).omrekening = 12 AND (SELECT aantal = 24 FROM kantoor_plafonds WHERE dossier_id = dx), 'Inhoud: de eerdere levering met 12 per doos blijft 12 per doos');
    PERFORM pg_temp.klaar(d3, '[{"nr":1,"naam":"Wissel","code":"0030","aantal":3,"eenheid":"Doos"}]');
    PERFORM pg_temp.eis((pg_temp.regel(d3, 1)).gefactureerd_aantal = 72, 'Inhoud: zegt de factuur niets, dan geldt wat je het laatst bevestigde');
    -- Het papier zegt steeds 24, maar er zitten er 20 in. Eén keer verbeteren is genoeg.
    PERFORM pg_temp.koppel('baas', (pg_temp.regel(d2, 1)).id, pg_temp.p(1), '20');
    dx := pg_temp.dossier('T-33');
    PERFORM pg_temp.klaar(dx, '[{"nr":1,"naam":"Wissel","code":"0030","aantal":1,"eenheid":"Doos","inhoud":24}]');
    PERFORM pg_temp.eis((pg_temp.regel(dx, 1)).gefactureerd_aantal = 20, 'Inhoud: een verbeterd aantal vraagt hij niet elke keer opnieuw');
END $$;
