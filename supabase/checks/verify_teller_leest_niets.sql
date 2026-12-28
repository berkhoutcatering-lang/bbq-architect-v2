-- ═══════════════════════════════════════════════════════════════════════════
--  Wat kan iemand met een inlog die nergens lid is? Dus ook wie alleen telt.
--
--  ALLEEN LEZEN (één SELECT). Veilig op live. Draaien vóór de eerste teller, en
--  na elke migratie die een tabel, view, functie of regel toevoegt:
--
--    npx supabase db query --linked -o table -f supabase/checks/verify_teller_leest_niets.sql
--
--  Waarom op live: dat een teller geen enkele tabel kan lezen, volgt niet uit de
--  repo. In de migraties staan tabellen zonder rijbeveiliging, en op live is een
--  deel daarvan met de hand dichtgezet. Alleen live geeft het echte antwoord.
--
--  Uitkomst: LEK moet leeg zijn voordat er een teller bij komt. BEKIJKEN is iets
--  wat deze vraag niet zelf kan beoordelen: lees de regel of functie na. GOED is
--  bekend en mag. De kijk op een regel of functie is op tekst: hij zoekt of het
--  lidmaatschap erin voorkomt, niet of het klopt.
-- ═══════════════════════════════════════════════════════════════════════════
WITH lid(patroon) AS (VALUES ('organization_members|user_org_ids|current_org_id|is_member_with_role|current_role_in_org|vereis_org|vereis_admin|kantoor_is_eigenaar')),
-- Bekend en in orde. Komt er iets bij, zet dan erachter waarom.
bekend(naam, waarom) AS (VALUES
    ('allergens', 'vaste lijst, geen gegevens van een bedrijf'),
    ('gn_maten', 'vaste lijst, geen gegevens van een bedrijf'),
    ('meat_taxonomy', 'vaste lijst, geen gegevens van een bedrijf'),
    ('changelog_entries', 'wat er nieuw is in de app'),
    ('kantoor_tel_org', 'geeft een teller alleen zijn eigen bedrijf'),
    ('kantoor_is_levering', 'zegt alleen ja of nee bij een id dat je al kent')
),
tabellen AS (
    SELECT 'tabel zonder rijbeveiliging' AS soort, c.oid::regclass::text AS wat, c.relname::text AS naam,
           concat_ws(', ', CASE WHEN has_table_privilege('authenticated', c.oid, 'SELECT') THEN 'lezen' END, CASE WHEN has_table_privilege('authenticated', c.oid, 'INSERT') THEN 'toevoegen' END,
               CASE WHEN has_table_privilege('authenticated', c.oid, 'UPDATE') THEN 'wijzigen' END, CASE WHEN has_table_privilege('authenticated', c.oid, 'DELETE') THEN 'wissen' END) AS uitleg, 'LEK' AS oordeel
      FROM pg_class c
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity AND has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
),
regels AS (
    SELECT 'regel zonder lidmaatschap', p.schemaname || '.' || p.tablename || ' / ' || p.policyname, p.tablename::text, p.cmd || ': ' || left(regexp_replace(p.regel, '\s+', ' ', 'g'), 200),
           CASE WHEN p.regel IN ('false', '(auth.role() = ''service_role''::text)') OR p.cmd = 'ALL' AND p.regel = '(auth.role() = ''service_role''::text)(auth.role() = ''service_role''::text)' THEN 'GOED'
                WHEN p.regel ~ '^(\(user_id = (auth\.uid\(\)|\( SELECT auth\.uid\(\) AS uid\))\))+$' THEN 'GOED'
                WHEN p.schemaname = 'storage' AND p.cmd = 'SELECT' AND p.regel = '(bucket_id = ''brand-assets''::text)' THEN 'GOED'
                WHEN p.regel IN ('true', 'truetrue') OR p.schemaname = 'storage' AND p.regel ~ 'auth\.role\(\) = ''authenticated''' THEN 'LEK'
                ELSE 'BEKIJKEN' END
      FROM (SELECT *, COALESCE(qual, '') || COALESCE(with_check, '') AS regel FROM pg_policies) p, lid
     WHERE p.schemaname IN ('public', 'storage') AND p.roles && ARRAY['public', 'authenticated']::NAME[] AND p.permissive = 'PERMISSIVE' AND p.regel !~ lid.patroon
),
-- Een view zonder security_invoker, en elke gematerialiseerde view, kijkt langs de rijbeveiliging heen.
views AS (
    SELECT CASE c.relkind WHEN 'm' THEN 'gematerialiseerde view' ELSE 'view met rechten van de eigenaar' END, c.oid::regclass::text, c.relname::text, 'lezen',
           CASE WHEN pg_get_viewdef(c.oid) ~ lid.patroon THEN 'BEKIJKEN' ELSE 'LEK' END
      FROM pg_class c, lid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('v', 'm') AND has_table_privilege('authenticated', c.oid, 'SELECT')
       AND (c.relkind = 'm' OR NOT COALESCE(c.reloptions, '{}') && ARRAY['security_invoker=true', 'security_invoker=on', 'security_invoker=1'])
),
functies AS (
    SELECT 'functie zonder lidmaatschap', p.oid::regprocedure::text, p.proname::text, 'draait met de rechten van de database', 'BEKIJKEN'
      FROM pg_proc p, lid
     WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
       AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND p.prosrc !~ lid.patroon
),
alles AS (SELECT * FROM tabellen UNION ALL SELECT * FROM regels UNION ALL SELECT * FROM views UNION ALL SELECT * FROM functies)
SELECT oordeel, soort, wat, uitleg
  FROM (SELECT CASE WHEN b.naam IS NOT NULL AND a.uitleg !~ 'toevoegen|wijzigen|wissen|ALL:|INSERT:|UPDATE:|DELETE:' THEN 'GOED' ELSE a.oordeel END AS oordeel, a.soort, a.wat, concat_ws(' · ', a.uitleg, b.waarom) AS uitleg
          FROM alles a LEFT JOIN bekend b ON b.naam = a.naam) x
 ORDER BY array_position(ARRAY['LEK', 'BEKIJKEN', 'GOED'], oordeel), soort, wat;
