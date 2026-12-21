-- Hulpfuncties voor de tests; bestaan alleen tijdens de testsessie.
CREATE OR REPLACE FUNCTION pg_temp.eis(ok BOOLEAN, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'MISLUKT: %', naam; END IF; RAISE NOTICE 'GESLAAGD: %', naam; END $$;
CREATE OR REPLACE FUNCTION pg_temp.weigert(q TEXT, naam TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    BEGIN EXECUTE q; EXCEPTION WHEN check_violation OR unique_violation OR not_null_violation OR invalid_parameter_value OR insufficient_privilege THEN RAISE NOTICE 'GESLAAGD: %', naam; RETURN; END;
    RAISE EXCEPTION 'MISLUKT: %', naam;
END $$;
INSERT INTO organizations (id, name) VALUES ('00000000-0000-0000-0000-0000000000d3', 'Test onderdeel 3') ON CONFLICT DO NOTHING;
\set o '\'00000000-0000-0000-0000-0000000000d3\''
-- Elke nieuwe tabel: RLS aan, en een ingelogde gebruiker komt er niet bij.
CREATE OR REPLACE FUNCTION pg_temp.dicht(tabellen TEXT[]) RETURNS BOOLEAN LANGUAGE sql AS $$
    SELECT bool_and(c.relrowsecurity AND NOT has_table_privilege('authenticated', c.oid, 'SELECT') AND NOT has_table_privilege('anon', c.oid, 'SELECT')) AND count(*) = cardinality(tabellen)
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY (tabellen) $$;
