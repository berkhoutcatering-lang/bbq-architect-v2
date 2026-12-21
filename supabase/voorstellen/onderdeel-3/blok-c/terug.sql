-- Terugweg van blok C. Haalt alleen weg wat het voorstel toevoegde.
-- Let op: gegevens in deze tabellen gaan verloren. Maak eerst een kopie als ze gevuld zijn.
DROP TABLE IF EXISTS public.kantoor_apparaatmeldingen, public.kantoor_inwerken, public.kantoor_reviews_gezien, public.kantoor_seovoorstellen, public.kantoor_zoekcijfers, public.kantoor_sitebevindingen, public.kantoor_shootplannen;
DROP FUNCTION IF EXISTS public.kantoor_site_vast();
