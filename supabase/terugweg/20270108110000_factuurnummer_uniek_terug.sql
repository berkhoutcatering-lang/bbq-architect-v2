-- Terugweg van 20270108110000_factuurnummer_uniek.sql. Er gaan geen gegevens verloren.
BEGIN;
DROP INDEX IF EXISTS public.facturen_org_nummer_unique;
COMMIT;
