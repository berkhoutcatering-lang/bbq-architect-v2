-- Terugweg van blok D. Haalt alleen weg wat het voorstel toevoegde.
-- Let op: gegevens in deze tabellen gaan verloren. Maak eerst een kopie als ze gevuld zijn.
DROP TABLE IF EXISTS public.kantoor_cadeauherinneringen, public.kantoor_ideeen, public.kantoor_quizvragen, public.kantoor_gastselecties, public.kantoor_eventverslagen, public.kantoor_restanten, public.kantoor_meerwerk, public.kantoor_retouren, public.kantoor_diensten, public.kantoor_reistijden, public.kantoor_beloftes, public.kantoor_escalaties, public.kantoor_verzendingen, public.kantoor_klantakkoorden, public.kantoor_offerteversies, public.kantoor_dieetafspraken, public.kantoor_briefings;
DROP FUNCTION IF EXISTS public.kantoor_akkoord_geldig();
DROP FUNCTION IF EXISTS public.kantoor_klant_vast();
