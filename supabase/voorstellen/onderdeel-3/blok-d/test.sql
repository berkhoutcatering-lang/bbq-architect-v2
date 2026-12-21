-- Tests voor blok D. Alleen op een eigen Postgres (draai.sh). Alles is verzonnen.
\set ON_ERROR_STOP 1
\i supabase/voorstellen/onderdeel-3/hulp.sql
INSERT INTO kantoor_offerteversies (organization_id, offerte_id, versie, inhoud) VALUES (:o, 'OF-1', 1, '{"gasten": 50}'), (:o, 'OF-1', 2, '{"gasten": 60}');
SELECT pg_temp.weigert($q$UPDATE kantoor_offerteversies SET inhoud = '{}' WHERE versie = 1$q$, 'OFFERTE-04: een oude versie verandert niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_klantakkoorden (organization_id, offerte_id, versie, door, op) VALUES ('00000000-0000-0000-0000-0000000000d3', 'OF-1', 1, 'Klant', now())$q$, 'OFFERTE-07: akkoord op een oude versie telt niet');
INSERT INTO kantoor_klantakkoorden (organization_id, offerte_id, versie, door, op) VALUES (:o, 'OF-1', 2, 'Klant', now());
SELECT pg_temp.eis((SELECT count(*) = 1 FROM kantoor_klantakkoorden), 'OFFERTE-07: akkoord op de geldige versie staat erin');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_dieetafspraken (organization_id, offerte_id, wens, kan) VALUES ('00000000-0000-0000-0000-0000000000d3', 'OF-1', 'vegetarisch', true)$q$, 'OFFERTE-02: bevestigen zonder besluit van Mathijs kan niet');
INSERT INTO kantoor_verzendingen (organization_id, soort, stuk_id, versie, aan, tekst, klik_id) VALUES (:o, 'factuur', 'F-1', 1, 'k@voorbeeld.test', 'x', 'klik-1');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_verzendingen (organization_id, soort, stuk_id, versie, aan, tekst, klik_id) VALUES ('00000000-0000-0000-0000-0000000000d3', 'factuur', 'F-1', 1, 'k@voorbeeld.test', 'x', 'klik-2')$q$, 'UITFACT-04: twee keer versturen kan niet zonder nieuwe poging');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_verzendingen (organization_id, soort, stuk_id, versie, aan, tekst, klik_id) VALUES ('00000000-0000-0000-0000-0000000000d3', 'bericht', 'B-1', 1, 'k@voorbeeld.test', 'x', '')$q$, 'KLANT-05: versturen zonder klik kan niet');
INSERT INTO kantoor_escalaties (organization_id, bericht_id, wat, passage) VALUES (:o, 'm1', ARRAY['ziek'], 'werd ziek');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_escalaties (organization_id, bericht_id, wat, passage) VALUES ('00000000-0000-0000-0000-0000000000d3', 'm1', ARRAY['ziek'], 'werd ziek')$q$, 'KLANT-03: één melding per bericht');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_reistijden (organization_id, van, naar, minuten, besluit_id) VALUES ('00000000-0000-0000-0000-0000000000d3', 'a', 'b', 45, '')$q$, 'RIT-03: een reistijd zonder besluit kan niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_diensten (organization_id, dag, van, tot, rol, naam, stand) VALUES ('00000000-0000-0000-0000-0000000000d3', '2027-06-12', '12:00', '18:00', 'winkel', 'Jan', 'bevestigd')$q$, 'BEZET-04: bevestigd zonder reactie kan niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_retouren (organization_id, event_ref, stuk, mee, terug) VALUES ('00000000-0000-0000-0000-0000000000d3', 'E', 'bak', 3, 4)$q$, 'RIT-05: er kan niet meer terug dan er meeging');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_meerwerk (organization_id, event_ref, wat, aantal, prijs_cents, factuur_ref, door) VALUES ('00000000-0000-0000-0000-0000000000d3', 'E', 'extra gasten', 10, 3000, 'F-1', 'Jan')$q$, 'UITFACT-02: meerwerk zonder akkoord komt niet op een factuur');
INSERT INTO kantoor_restanten (organization_id, event_ref, product, gram, door) VALUES (:o, 'E', 'pulled pork', 3000, 'Jan');
SELECT pg_temp.eis((SELECT partijnummer IS NULL AND besluit IS NULL FROM kantoor_restanten), 'SERVICE-04: een onbekende partij blijft leeg, zonder vrijgave');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_gastselecties (organization_id, code, versie, onderdelen) VALUES ('00000000-0000-0000-0000-0000000000d3', 'D-1', 1, '[]')$q$, 'BELEEF-01: een lege selectie kan niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_quizvragen (organization_id, vraag, antwoord, uitleg, bron_url, passage) VALUES ('00000000-0000-0000-0000-0000000000d3', 'v', 'stout', 'u', 'https://voorbeeld.test', 'Stijl: tripel')$q$, 'BELEEF-04: een antwoord dat niet in de passage staat kan niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_quizvragen (organization_id, vraag, antwoord, uitleg, bron_url, passage, stand) VALUES ('00000000-0000-0000-0000-0000000000d3', 'v', 'tripel', 'u', 'https://voorbeeld.test', 'Stijl: tripel', 'vrijgegeven')$q$, 'BELEEF-04: vrijgeven zonder besluit kan niet');
INSERT INTO kantoor_ideeen (organization_id, dag, tekst, bron) VALUES (:o, '2027-01-11', 'x', 'cijfers r1');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_ideeen (organization_id, dag, tekst, bron) VALUES ('00000000-0000-0000-0000-0000000000d3', '2027-01-11', 'y', 'cijfers r2')$q$, 'IDEE-51: hooguit één idee per dag');
INSERT INTO kantoor_cadeauherinneringen (organization_id, moment, datum) VALUES (:o, 'Vaderdag', '2027-06-20');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_cadeauherinneringen (organization_id, moment, datum) VALUES ('00000000-0000-0000-0000-0000000000d3', 'Vaderdag', '2027-06-20')$q$, 'IDEE-54: één herinnering per moment');
SELECT pg_temp.eis(pg_temp.dicht(ARRAY['kantoor_briefings', 'kantoor_dieetafspraken', 'kantoor_offerteversies', 'kantoor_klantakkoorden', 'kantoor_verzendingen', 'kantoor_escalaties', 'kantoor_beloftes', 'kantoor_reistijden', 'kantoor_diensten', 'kantoor_retouren', 'kantoor_meerwerk', 'kantoor_restanten', 'kantoor_eventverslagen', 'kantoor_gastselecties', 'kantoor_quizvragen', 'kantoor_ideeen', 'kantoor_cadeauherinneringen']), 'alle zeventien tabellen zijn dicht voor gewone gebruikers');
