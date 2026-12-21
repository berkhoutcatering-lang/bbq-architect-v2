-- Terugweg van blok B. Haalt alleen weg wat het voorstel toevoegde.
-- Let op: gegevens in deze tabellen gaan verloren. Maak eerst een kopie als ze gevuld zijn.
DROP TABLE IF EXISTS public.kantoor_incidenten, public.kantoor_vaste_lijst_gedaan, public.kantoor_vaste_lijst, public.kantoor_partijbesluiten, public.kantoor_metingen, public.kantoor_controleplannen,
    public.kantoor_allergeenbevestiging, public.kantoor_fiches, public.kantoor_temperaturen, public.kantoor_staplog, public.kantoor_verbruik, public.kantoor_samen_in_apparaat, public.kantoor_dagplannen,
    public.kantoor_rendementen, public.kantoor_receptversies, public.kantoor_keukeninstellingen;
DROP FUNCTION IF EXISTS public.kantoor_partijbesluit_volgorde();
DROP FUNCTION IF EXISTS public.kantoor_receptversie_vast();
DROP FUNCTION IF EXISTS public.kantoor_keuken_vast();
