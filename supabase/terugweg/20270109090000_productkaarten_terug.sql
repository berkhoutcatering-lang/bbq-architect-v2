-- Terugweg van 20270109090000_productkaarten.sql.
-- Let op: hiermee verdwijnen de productkaarten en de recepturen voor het etiket.
-- Wat al op een etiket staat (winkel_producten) blijft staan. De code werkt ook zonder deze tabellen.
-- Alleen draaien als het moet, en alleen door of met Mathijs.
BEGIN;
DROP FUNCTION IF EXISTS public.winkel_etiket_zetten(UUID, TEXT[], TEXT[], TEXT[], TEXT[]);
DROP FUNCTION IF EXISTS public.etiket_onderdelen_zetten(UUID, BIGINT, JSONB);
DROP TABLE IF EXISTS public.winkel_etiketten;
DROP TABLE IF EXISTS public.etiket_onderdelen;
DROP TABLE IF EXISTS public.productkaarten;
COMMIT;
