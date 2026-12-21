-- Terugweg van blok A. Haalt alleen weg wat het voorstel toevoegde.
-- Let op: gegevens in deze tabellen gaan verloren. Maak eerst een kopie als ze gevuld zijn.
DROP TABLE IF EXISTS public.kantoor_bestelconcepten, public.kantoor_regel_log, public.kantoor_vaste_regels, public.kantoor_telstaten, public.kantoor_geen_rit, public.kantoor_stukken,
    public.kantoor_maandversies, public.kantoor_posten, public.kantoor_bankkoppelingen, public.kantoor_bankregels, public.kantoor_geldverplaatsingen, public.kantoor_geldinstellingen;
DROP FUNCTION IF EXISTS public.kantoor_regel_vast();
