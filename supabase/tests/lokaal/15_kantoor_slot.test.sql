-- Keuring 22-12: de boekfunctie zit op slot en niet-ingelogde bezoekers hebben geen rechten op de nieuwe tabellen.
\set ON_ERROR_STOP 1
\set QUIET 1
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF; RAISE NOTICE 'GESLAAGD: %', naam; END $$;

SELECT pg_temp.eis(NOT has_function_privilege('authenticated', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE'), 'Slot: een ingelogde gebruiker mag niet boeken');
SELECT pg_temp.eis(NOT has_function_privilege('anon', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE'), 'Slot: een niet-ingelogde bezoeker mag niet boeken');
SELECT pg_temp.eis(has_function_privilege('service_role', 'public.kantoor_ontvangst_boek_v2(uuid, uuid)', 'EXECUTE'), 'Slot: alleen de server houdt het recht');
SELECT pg_temp.eis(has_function_privilege('authenticated', 'public.kantoor_ontvangst_controleer(uuid, uuid)', 'EXECUTE'), 'Slot: de nacontrole blijft bruikbaar');
SELECT pg_temp.eis(NOT has_table_privilege('anon', 'public.kantoor_dossiers', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), 'Bevinding 23: anon heeft geen rechten op kantoor_dossiers');
SELECT pg_temp.eis(NOT has_table_privilege('anon', 'public.kantoor_dossier_bronnen', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'), 'Bevinding 23: anon heeft geen rechten op kantoor_dossier_bronnen');

-- Het echte slot: als ingelogde gebruiker aanroepen moet geweigerd worden.
SET ROLE authenticated;
DO $$ BEGIN
    PERFORM public.kantoor_ontvangst_boek_v2('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000');
    RAISE EXCEPTION 'MISLUKT: Slot: aanroep als ingelogde gebruiker werd niet geweigerd';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'GESLAAGD: Slot: aanroep als ingelogde gebruiker wordt geweigerd (42501)';
END $$;
RESET ROLE;
