-- Terugweg van migratie 20261221200000_kantoor_dossiers.
-- Haalt alleen weg wat die migratie toevoegde. Draai dit alleen na akkoord van
-- Mathijs, in één transactie. Gegevens in de nieuwe tabellen en kolommen gaan
-- daarbij verloren (die zijn er alleen als er al dossiers gemaakt zijn).
BEGIN;
DROP FUNCTION IF EXISTS public.kantoor_ontvangst_controleer(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_ontvangst_boek_v2(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_dossier_leverancier(UUID, UUID, INTEGER);
DROP FUNCTION IF EXISTS public.kantoor_dossier_plaats(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT);
DROP INDEX IF EXISTS public.voorraad_invoer_een_open_per_dossier;
ALTER TABLE public.voorraad_invoer DROP COLUMN IF EXISTS dossier_id;
DROP INDEX IF EXISTS public.kantoor_opdrachten_sleutel;
ALTER TABLE public.kantoor_opdrachten DROP CONSTRAINT IF EXISTS kantoor_opdracht_taak_compleet;
ALTER TABLE public.kantoor_opdrachten
    DROP COLUMN IF EXISTS bewijs,
    DROP COLUMN IF EXISTS taakstatus,
    DROP COLUMN IF EXISTS versie,
    DROP COLUMN IF EXISTS object,
    DROP COLUMN IF EXISTS taak_id,
    DROP COLUMN IF EXISTS dossier_id;
DROP TABLE IF EXISTS public.kantoor_dossier_bronnen;
DROP FUNCTION IF EXISTS public.kantoor_bron_onveranderd();
DROP TABLE IF EXISTS public.kantoor_dossiers;
COMMIT;
