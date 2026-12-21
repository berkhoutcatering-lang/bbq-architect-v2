-- Tests voor blok B. Alleen op een eigen Postgres (draai.sh). Alles is verzonnen.
\set ON_ERROR_STOP 1
\i supabase/voorstellen/onderdeel-3/hulp.sql
INSERT INTO kantoor_receptversies (organization_id, recept_id, versie, stand, geldig, ingredienten) VALUES (:o, 'pp', 1, 'vast', true, '[]'), (:o, 'pp', 2, 'werk', false, '[]');
UPDATE kantoor_receptversies SET ingredienten = '[1]' WHERE versie = 2;
SELECT pg_temp.weigert($q$UPDATE kantoor_receptversies SET ingredienten = '[1]' WHERE versie = 1$q$, 'RECEPT-01: een vaste versie verandert niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_receptversies (organization_id, recept_id, versie, ingredienten) VALUES ('00000000-0000-0000-0000-0000000000d3', 'pp', 3, '[]')$q$, 'RECEPT-01: hooguit één werkversie');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_dagplannen (organization_id, dag, versie, plan, conflicten, vrijgegeven_at) VALUES ('00000000-0000-0000-0000-0000000000d3', '2027-01-12', 1, '{}', ARRAY['Yoder dubbel'], now())$q$, 'MAAK-08: een open conflict houdt de vrijgave tegen');
INSERT INTO kantoor_dagplannen (organization_id, dag, versie, plan, conflicten, redenen, vrijgegeven_at) VALUES (:o, '2027-01-12', 1, '{}', ARRAY['Yoder dubbel'], '{"Yoder dubbel": "past samen"}', now());
SELECT pg_temp.eis(true, 'MAAK-08: met een reden per conflict kan het wel');
INSERT INTO kantoor_verbruik (organization_id, partijnummer, grondstof, gram, bronpartij, door) VALUES (:o, 'PP-1', 'schouder', 20000, NULL, 'Jan');
SELECT pg_temp.eis((SELECT bronpartij IS NULL FROM kantoor_verbruik), 'BATCH-02: een onbekende partij blijft leeg');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_controleplannen (organization_id, product, versie, punten, besluit_id) VALUES ('00000000-0000-0000-0000-0000000000d3', 'bakje', 1, '[{"id": "a"}]', '')$q$, 'KWAL-04: een plan zonder besluit van Mathijs kan niet');
INSERT INTO kantoor_controleplannen (organization_id, product, versie, punten, besluit_id) VALUES (:o, 'bakje', 1, '[{"id": "a"}]', 'b-1');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_metingen (organization_id, partijnummer, plan_id, punt_id, waarde, door, gemeten_at) SELECT organization_id, 'PP-1', id, 'a', 15, 'Jan', now() FROM kantoor_controleplannen$q$, 'KWAL-05: een waarde zonder apparaat kan niet');
INSERT INTO kantoor_partijbesluiten (organization_id, partijnummer, wat, reden, door) VALUES (:o, 'PP-1', 'geblokkeerd', 'niet gemeten', 'Jan');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_partijbesluiten (organization_id, partijnummer, wat, door) VALUES ('00000000-0000-0000-0000-0000000000d3', 'PP-1', 'vrijgeven', 'Jan')$q$, 'KWAL-07: vrijgeven zonder besluit van Mathijs kan niet');
INSERT INTO kantoor_partijbesluiten (organization_id, partijnummer, wat, reden, door, besluit_id) VALUES (:o, 'PP-1', 'afkeuren', 'niet goed', 'Mathijs', 'b-2');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_partijbesluiten (organization_id, partijnummer, wat, reden, door, besluit_id) VALUES ('00000000-0000-0000-0000-0000000000d3', 'PP-1', 'vrijgeven', 'toch', 'Mathijs', 'b-3')$q$, 'KWAL-07: een afgekeurde partij komt niet terug');
SELECT pg_temp.weigert($q$UPDATE kantoor_partijbesluiten SET reden = 'x'$q$, 'KWAL-07: een besluit verandert niet');
SELECT pg_temp.weigert($q$INSERT INTO kantoor_incidenten (organization_id, aanleiding, partijen, besluiten, gesloten_at) VALUES ('00000000-0000-0000-0000-0000000000d3', 'x', ARRAY['PP-1', 'PP-2'], '{"PP-1": "afgekeurd"}', now())$q$, 'TRACE-05: sluiten zonder besluit per partij kan niet');
SELECT pg_temp.eis(pg_temp.dicht(ARRAY['kantoor_keukeninstellingen', 'kantoor_receptversies', 'kantoor_rendementen', 'kantoor_dagplannen', 'kantoor_samen_in_apparaat', 'kantoor_verbruik', 'kantoor_staplog', 'kantoor_temperaturen', 'kantoor_fiches', 'kantoor_allergeenbevestiging', 'kantoor_controleplannen', 'kantoor_metingen', 'kantoor_partijbesluiten', 'kantoor_vaste_lijst', 'kantoor_vaste_lijst_gedaan', 'kantoor_incidenten']), 'Beveiliging: alle zestien tabellen dicht voor gebruikers');
SELECT pg_temp.eis(NOT has_table_privilege('service_role', 'kantoor_allergeenbevestiging', 'UPDATE'), 'Beveiliging: een bevestigd allergeen is niet stil te wijzigen');
