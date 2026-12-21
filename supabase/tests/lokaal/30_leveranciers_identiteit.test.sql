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
