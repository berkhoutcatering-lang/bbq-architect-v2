-- Tests voor blok C. Alleen op een eigen Postgres (draai.sh). Alles is verzonnen.
\set ON_ERROR_STOP 1
\i supabase/voorstellen/onderdeel-3/hulp.sql
SELECT pg_temp.weigert($q$INSERT INTO kantoor_shootplannen (organization_id, maand, versie, shoots) VALUES ('00000000-0000-0000-0000-0000000000d3', '2027-01-01', 1, '[{}]')$q$, 'CAMP-51: een plan heeft precies twee shoots');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_sitebevindingen (organization_id, url, wat, bewijs, bron) VALUES ('00000000-0000-0000-0000-0000000000d3', '/a', 'kapot', '', 'ai')$q$, 'CAMP-53: een punt zonder bewijs kan niet');
INSERT INTO kantoor_sitebevindingen (organization_id, url, wat, bewijs, bron) VALUES (:o, '/a', 'geen omschrijving', 'leeg', 'software');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_sitebevindingen (organization_id, url, wat, bewijs, bron) VALUES ('00000000-0000-0000-0000-0000000000d3', '/a', 'geen omschrijving', 'leeg', 'software')$q$, 'SEO-51: hetzelfde punt staat maar één keer open');
INSERT INTO kantoor_zoekcijfers (organization_id, van, tot, regels) VALUES (:o, '2027-01-04', '2027-01-10', '[]');
SELECT pg_temp.weigert($q$UPDATE kantoor_zoekcijfers SET regels = '[1]'$q$, 'SEO-52: cijfers van Google veranderen niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_seovoorstellen (organization_id, url, veld, oud, nieuw, besluit) VALUES ('00000000-0000-0000-0000-0000000000d3', '/a', 'titel', 'a', 'b', 'ja')$q$, 'SEO-53: ja zonder besluitnummer kan niet');
INSERT INTO kantoor_reviews_gezien (organization_id, review_id) VALUES (:o, 'r1');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_reviews_gezien (organization_id, review_id) VALUES ('00000000-0000-0000-0000-0000000000d3', 'r1')$q$, 'SEO-54: een review wordt één keer gemeld');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_inwerken (organization_id, medewerker, schermen, proef_totaal, proef_verwacht, ingewerkt_at) VALUES ('00000000-0000-0000-0000-0000000000d3', 'Hulp', '[]', 24, 48, now())$q$, 'KENNIS-54: een foute proeftelling is niet ingewerkt');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_inwerken (organization_id, medewerker, schermen, ingewerkt_at) VALUES ('00000000-0000-0000-0000-0000000000d3', 'Hulp', '[]', now())$q$, 'KENNIS-54: zonder proeftelling is niet ingewerkt');
INSERT INTO kantoor_apparaatmeldingen (organization_id, apparaat, soort, tekst, door) VALUES (:o, 'vacuümmachine', 'storing', 'trekt niet', 'Jan');
SELECT pg_temp.eis((SELECT eigenaar IS NULL FROM kantoor_apparaatmeldingen), 'RIT-06: een onbekende eigenaar blijft leeg');
SELECT pg_temp.eis(pg_temp.dicht(ARRAY['kantoor_shootplannen', 'kantoor_sitebevindingen', 'kantoor_zoekcijfers', 'kantoor_seovoorstellen', 'kantoor_reviews_gezien', 'kantoor_inwerken', 'kantoor_apparaatmeldingen']), 'alle zeven tabellen zijn dicht voor gewone gebruikers');
