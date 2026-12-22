-- Terugweg van voorstel.sql. Haalt alleen weg wat het voorstel toevoegde.
-- Let op: gegevens in deze tabellen gaan verloren. Maak eerst een kopie als ze gevuld zijn.
DROP FUNCTION IF EXISTS public.kantoor_prijs_activeer(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, TEXT[], DATE, TEXT, NUMERIC, INTEGER, UUID);
ALTER TABLE public.kantoor_concepten DROP COLUMN IF EXISTS dossier_id;
ALTER TABLE public.studio_fotos DROP COLUMN IF EXISTS product_id, DROP COLUMN IF EXISTS verpakkingsversie;
ALTER TABLE public.studio_bronnen DROP COLUMN IF EXISTS product_id, DROP COLUMN IF EXISTS verpakkingsversie;
DROP TABLE IF EXISTS public.kantoor_grenzen, public.kantoor_claim_bewijzen, public.kantoor_claims, public.kantoor_koppelingen, public.kantoor_rechten,
    public.kantoor_regels, public.kantoor_regelvoorstellen, public.kantoor_correcties, public.kantoor_publicaties, public.kantoor_prijsversies;
DROP FUNCTION IF EXISTS public.kantoor_prijsversie_vast();
