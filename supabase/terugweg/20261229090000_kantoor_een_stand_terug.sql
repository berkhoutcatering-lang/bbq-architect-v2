-- Terugweg van migratie 20261229090000_kantoor_een_stand.
-- Haalt de bewaking weg. Wat door de schakelaar op schaduw is gezet, blijft op
-- schaduw: dat is de veilige kant. Alleen na akkoord van Mathijs.
BEGIN;
DROP TRIGGER IF EXISTS kantoor_stand_volg ON public.kantoor_kettingsoorten;
DROP TRIGGER IF EXISTS kantoor_stand_bewaak ON public.kantoor_dossiers;
DROP TRIGGER IF EXISTS kantoor_stand_bewaak ON public.kantoor_ketens;
DROP FUNCTION IF EXISTS public.kantoor_stand_volg();
DROP FUNCTION IF EXISTS public.kantoor_stand_bewaak();
DELETE FROM public.kantoor_kettingsoorten WHERE soort = 'levering';
COMMIT;
