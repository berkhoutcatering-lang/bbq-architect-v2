-- Terugweg van 20270107100000_kantoor_publiceren.sql.
-- Zet eerst de schakelaar 'publiceren' op schaduw en de app terug. Hiermee verdwijnen de etiketten-lijst, de
-- gevonden winkelprijzen en de keuringen; producten, prijzen en foto's in de winkel blijven zoals ze zijn.
BEGIN;
DELETE FROM public.kantoor_kettingsoorten WHERE soort = 'publiceren';
DROP TABLE IF EXISTS public.kantoor_keuringen;
DROP TABLE IF EXISTS public.winkel_prijsbronnen;
DROP TABLE IF EXISTS public.studio_etiketten;
COMMIT;
