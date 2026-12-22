-- Tests voor migratie 20261228090000_leveranciers_identiteit (voorstel 28-12).
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF; RAISE NOTICE 'GESLAAGD: %', naam; END $$;

INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-00000000000c', 'Test leveranciers') ON CONFLICT DO NOTHING;
INSERT INTO leveranciers (id, organization_id, naam, kvk, btw_nummer, iban)
VALUES (931, '00000000-0000-0000-0000-00000000000c', 'Testgroothandel', '1234 5678', '999999999 b01', 'nl00 test 0123 4567 89');

SELECT pg_temp.eis((SELECT btw_nummer = '999999999 b01' FROM leveranciers WHERE id = 931), 'Leveranciers: het nummer blijft bewaard zoals ingevoerd');
SELECT pg_temp.eis((SELECT kvk_norm = '12345678' AND btw_nummer_norm = '999999999B01' AND iban_norm = 'NL00TEST0123456789' FROM leveranciers WHERE id = 931),
    'Leveranciers: vergelijken zonder spaties en hoofdletters');
SELECT pg_temp.eis((SELECT count(*) = 1 FROM leveranciers WHERE organization_id = '00000000-0000-0000-0000-00000000000c' AND btw_nummer_norm = upper(regexp_replace('999999999 B01', '\s', '', 'g'))),
    'Leveranciers: het btw-nummer van de factuur vindt de leverancier');
SELECT pg_temp.eis((SELECT count(*) = 1 FROM leveranciers WHERE organization_id = '00000000-0000-0000-0000-00000000000c'
    AND btw_nummer_norm = regexp_replace(upper(regexp_replace('NL 999999999 B01', '\s', '', 'g')), '^NL', '')),
    'Leveranciers: btw-nummer met NL vooraan vindt dezelfde leverancier');
SELECT pg_temp.eis((SELECT count(*) = 0 FROM leveranciers WHERE organization_id = '00000000-0000-0000-0000-00000000000c' AND btw_nummer_norm = '888888888B01'),
    'Leveranciers: een ander nummer is niet hetzelfde');
INSERT INTO leveranciers (id, organization_id, naam) VALUES (932, '00000000-0000-0000-0000-00000000000c', 'Zonder nummers');
SELECT pg_temp.eis((SELECT kvk_norm IS NULL AND btw_nummer_norm IS NULL AND iban_norm IS NULL FROM leveranciers WHERE id = 932), 'Leveranciers: zonder nummers blijven de vergelijkvelden leeg');
SELECT pg_temp.eis((SELECT count(*) = 0 FROM information_schema.columns WHERE table_name IN ('winkel_orders', 'winkel_order_regels') AND column_name IN ('kvk', 'btw_nummer', 'iban')), 'Leveranciers: geen ordertabel geraakt');

-- Alleen de eigenaar vult of wijzigt nummers. Een ander IBAN is de bekendste factuurtruc.
INSERT INTO auth.users (id) VALUES ('00000000-0000-0000-0000-0000000003f1'), ('00000000-0000-0000-0000-0000000003f2') ON CONFLICT DO NOTHING;
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES
    ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000003f1', 'Admin', 'active'),
    ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000003f2', 'Medewerker', 'active');
CREATE OR REPLACE FUNCTION pg_temp.als(wie TEXT, q TEXT) RETURNS TEXT LANGUAGE plpgsql AS $$
DECLARE v TEXT;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', CASE wie WHEN 'baas' THEN '00000000-0000-0000-0000-0000000003f1' WHEN 'mede' THEN '00000000-0000-0000-0000-0000000003f2' ELSE '' END, true);
    IF wie = 'server' THEN PERFORM set_config('role', 'service_role', true); END IF;
    BEGIN EXECUTE q; EXCEPTION WHEN OTHERS THEN v := SQLSTATE; END;
    PERFORM set_config('role', 'none', true); PERFORM set_config('request.jwt.claim.sub', '', true);
    RETURN v;
END $$;
GRANT ALL ON leveranciers TO service_role; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO service_role;
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET iban = ''NL11TEST'' WHERE id = 931') = '42501', 'Leveranciers: een medewerker wijzigt geen rekeningnummer');
SELECT pg_temp.eis(pg_temp.als('server', 'UPDATE leveranciers SET kvk = ''1'' WHERE id = 931') = '42501', 'Leveranciers: de server (en dus AI) wijzigt geen nummers');
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET btw_nummer = NULL WHERE id = 931') = '42501', 'Leveranciers: een medewerker maakt een nummer ook niet leeg');
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET kvk = NULL, btw_nummer = NULL, iban = NULL WHERE id = 931') = '42501', 'Leveranciers: alle nummers tegelijk wissen mag een medewerker ook niet');
SELECT pg_temp.eis(pg_temp.als('mede', 'INSERT INTO leveranciers (id, organization_id, naam, iban) VALUES (933, ''00000000-0000-0000-0000-00000000000c'', ''Nep'', ''NL22TEST'')') = '42501', 'Leveranciers: een medewerker maakt geen leverancier met nummers');
SELECT pg_temp.eis((SELECT iban = 'nl00 test 0123 4567 89' AND kvk = '1234 5678' AND btw_nummer IS NOT NULL FROM leveranciers WHERE id = 931), 'Leveranciers: na die pogingen is er niets veranderd');
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET naam = ''Andere naam'', kvk = kvk, iban = iban WHERE id = 931') IS NULL
    AND pg_temp.als('mede', 'INSERT INTO leveranciers (id, organization_id, naam) VALUES (934, ''00000000-0000-0000-0000-00000000000c'', ''Gewoon'')') IS NULL
    AND pg_temp.als('server', 'UPDATE leveranciers SET naam = ''Weer anders'' WHERE id = 931') IS NULL, 'Leveranciers: al het andere blijft werken voor medewerker en server');
SELECT pg_temp.eis(pg_temp.als('baas', 'UPDATE leveranciers SET iban = ''NL33 TEST'' WHERE id = 931') IS NULL, 'Leveranciers: de eigenaar wijzigt een nummer wel');
SELECT pg_temp.eis((SELECT iban_norm = 'NL33TEST' FROM leveranciers WHERE id = 931), 'Leveranciers: het nieuwe nummer staat er en telt mee bij het vergelijken');
SELECT pg_temp.eis(NOT has_function_privilege('authenticated', 'public.leveranciers_nummers_slot()', 'EXECUTE') AND NOT has_function_privilege('anon', 'public.leveranciers_nummers_slot()', 'EXECUTE'), 'Leveranciers: het slot is niet los aan te roepen');

-- Omweg: iemand maakt zelf een organisatie (en is daar eigenaar), zet de leverancier daarheen en weer terug.
INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-0000000003e0', 'Eigen org') ON CONFLICT DO NOTHING;
INSERT INTO organization_members (organization_id, user_id, role, status) VALUES ('00000000-0000-0000-0000-0000000003e0', '00000000-0000-0000-0000-0000000003f2', 'Admin', 'active');
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET organization_id = ''00000000-0000-0000-0000-0000000003e0'', iban = ''NL44TEST'' WHERE id = 931') = '42501', 'Leveranciers: met een nieuw nummer verhuizen naar een eigen organisatie mag niet');
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET organization_id = ''00000000-0000-0000-0000-0000000003e0'' WHERE id = 931') = '42501', 'Leveranciers: een leverancier met nummers verhuizen mag ook niet zonder nieuw nummer');
SELECT pg_temp.eis(pg_temp.als('mede', 'INSERT INTO leveranciers (id, organization_id, naam, iban) VALUES (935, ''00000000-0000-0000-0000-0000000003e0'', ''Van buiten'', ''NL55TEST'')') IS NULL, 'Leveranciers: in de eigen organisatie mag dat wel');
SELECT pg_temp.eis(pg_temp.als('mede', 'UPDATE leveranciers SET organization_id = ''00000000-0000-0000-0000-00000000000c'' WHERE id = 935') = '42501', 'Leveranciers: met nummers binnenkomen vanuit een andere organisatie mag niet');
