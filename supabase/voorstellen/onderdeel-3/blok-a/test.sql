-- Tests voor blok A. Alleen op een eigen Postgres (draai.sh). Alles is verzonnen.
\set ON_ERROR_STOP 1
\i supabase/voorstellen/onderdeel-3/hulp.sql
CREATE OR REPLACE FUNCTION pg_temp.geld(nr INT, s TEXT, van TEXT, naar TEXT, c INT, reden TEXT, bon TEXT DEFAULT NULL) RETURNS TEXT LANGUAGE sql AS $$
    SELECT format('INSERT INTO kantoor_geldverplaatsingen (organization_id, nr, sleutel, van, naar, cents, reden, bon_id, gaf, nam, door, op) VALUES (%L, %s, %L, %L, %L, %s, %L, %L, ''Jan'', ''Jan'', ''Jan'', ''2027-01-09'')', '00000000-0000-0000-0000-0000000000d3', nr, s, van, naar, c, reden, bon) $$;
DO $$ BEGIN EXECUTE pg_temp.geld(1, 'k1', 'lade', 'kluis', 70000, 'afromen naar de kluis'); END $$;
SELECT pg_temp.weigert(pg_temp.geld(2, 'k1', 'lade', 'kluis', 70000, 'afromen naar de kluis'), 'DAG-52: dezelfde verplaatsing kan geen tweede keer');
SELECT pg_temp.weigert(pg_temp.geld(2, 'k2', 'lade', 'kluis', 0, 'afromen naar de kluis'), 'DAG-52: zonder bedrag niet');
SELECT pg_temp.weigert(pg_temp.geld(2, 'k2', 'kluis', 'bank', 100, 'storten'), 'DAG-52: op de bank komt geld alleen via een bankregel');
SELECT pg_temp.weigert(pg_temp.geld(2, 'k2', 'lade', 'buiten', 100, 'uitgave met bon'), 'DAG-52: een uitgave zonder bon kan niet');
SELECT pg_temp.weigert('UPDATE kantoor_geldverplaatsingen SET cents = 1', 'DAG-52: een verplaatsing verandert niet');

INSERT INTO kantoor_bankregels (organization_id, bestand_hash, regelnr, rekening, datum, cents, omschrijving) VALUES (:o, 'h1', 1, 'NL00EIGEN', '2027-01-05', -8500, 'zelfde'), (:o, 'h1', 2, 'NL00EIGEN', '2027-01-05', -8500, 'zelfde');
SELECT pg_temp.eis((SELECT count(*) = 2 FROM kantoor_bankregels), 'BANK-01: twee gelijke betalingen zonder nummer blijven er twee');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_bankregels (organization_id, bestand_hash, regelnr, rekening, datum, cents) VALUES ('00000000-0000-0000-0000-0000000000d3', 'h1', 1, 'NL00EIGEN', '2027-01-05', -8500)$q$, 'BANK-01: hetzelfde bestand opnieuw voegt niets toe');
INSERT INTO kantoor_bankregels (organization_id, bestand_hash, regelnr, rekening, banknummer, datum, cents) VALUES (:o, 'h2', 1, 'NL00EIGEN', 'T1', '2027-01-05', -100);
SELECT pg_temp.weigert($q$INSERT INTO kantoor_bankregels (organization_id, bestand_hash, regelnr, rekening, banknummer, datum, cents) VALUES ('00000000-0000-0000-0000-0000000000d3', 'h3', 1, 'NL00EIGEN', 'T1', '2027-01-05', -100)$q$, 'BANK-01: hetzelfde banknummer kan niet twee keer als uniek');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_bankkoppelingen (organization_id, bankregel_id, soort, doel_id, cents, besluit_id) SELECT organization_id, id, 'document', 'f1', 100, ' ' FROM kantoor_bankregels WHERE banknummer = 'T1'$q$, 'BANK-02: koppelen zonder besluit kan niet');

INSERT INTO kantoor_maandversies (organization_id, maand, versie, stand, controle, door) VALUES (:o, '2026-12', 1, 'gesloten', '{}', 'Mathijs'), (:o, '2026-12', 2, 'controle nodig', NULL, 'het systeem');
SELECT pg_temp.eis((SELECT count(*) = 2 FROM kantoor_maandversies), 'BANK-52: versie 1 blijft naast versie 2 bestaan');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_maandversies (organization_id, maand, versie, stand, door) VALUES ('00000000-0000-0000-0000-0000000000d3', '2026-11', 1, 'gesloten', 'Mathijs')$q$, 'BANK-52: sluiten zonder controlelijst kan niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_maandversies (organization_id, maand, versie, stand, door) VALUES ('00000000-0000-0000-0000-0000000000d3', '2026-12', 3, 'heropend', 'Mathijs')$q$, 'BANK-52: heropenen zonder reden kan niet');
SELECT pg_temp.weigert($q$UPDATE kantoor_maandversies SET door = 'x'$q$, 'BANK-52: een versie verandert niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_vaste_regels (organization_id, soort, versie, reden, vanaf) VALUES ('00000000-0000-0000-0000-0000000000d3', 'x', 1, 'r', '2027-01-01')$q$, 'BESLUIT-52: zonder einddatum niet op te slaan');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_bestelconcepten (organization_id, regels, tekst, leverdatum, verwacht_op) VALUES ('00000000-0000-0000-0000-0000000000d3', '[]', 't', '2027-01-12', '2027-01-12')$q$, 'INKOOP-06: zonder Verstuurd wordt er geen levering verwacht');
INSERT INTO kantoor_geldinstellingen (organization_id) VALUES (:o);
SELECT pg_temp.eis((SELECT medewerker_verplaatsingen = ARRAY['lade>kluis'] AND maand_dicht_met_verschil AND onderweg_termijn_dagen IS NULL AND NOT pinvelden_bevestigd FROM kantoor_geldinstellingen), 'B12, B13, B14: veilige keuzes, termijnen leeg');
SELECT pg_temp.eis(pg_temp.dicht(ARRAY['kantoor_geldinstellingen', 'kantoor_geldverplaatsingen', 'kantoor_bankregels', 'kantoor_bankkoppelingen', 'kantoor_posten', 'kantoor_maandversies', 'kantoor_stukken', 'kantoor_geen_rit', 'kantoor_telstaten', 'kantoor_vaste_regels', 'kantoor_regel_log', 'kantoor_bestelconcepten']), 'Beveiliging: alle twaalf tabellen dicht voor gebruikers');
SELECT pg_temp.eis(NOT has_table_privilege('service_role', 'kantoor_geldverplaatsingen', 'DELETE'), 'Beveiliging: historie is niet te wissen');
