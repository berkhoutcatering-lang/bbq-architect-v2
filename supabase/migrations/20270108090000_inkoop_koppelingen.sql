-- ════════════════════════════════════════════════════════════════════════════
--  Inkoopcijfers: onthouden welk winkelproduct bij een bonregel hoort.
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--  Alleen toevoegen. De code werkt ook zonder deze migratie: prijzen overnemen kan dan gewoon,
--  maar een keuze wordt niet onthouden.
--  Terugweg: supabase/terugweg/20270108090000_inkoop_koppelingen_terug.sql
--
--  Los van kantoor_artikelkoppelingen: die hoort bij leveringen (altijd een bekende leverancier en een
--  aantal stuks) en mag alleen door de boekfuncties beschreven worden.
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';
CREATE TABLE IF NOT EXISTS public.winkel_inkoop_koppelingen (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    -- "nr:12" (leveranciersnummer) of "naam:proefslagerij" als de bon geen nummer heeft.
    leverancier_sleutel TEXT        NOT NULL CHECK (btrim(leverancier_sleutel) <> '' AND length(leverancier_sleutel) <= 300),
    regel_sleutel       TEXT        NOT NULL CHECK (btrim(regel_sleutel) <> '' AND length(regel_sleutel) <= 300),
    -- Leeg = "dit is geen winkelproduct": dan komt de regel niet meer als voorstel terug.
    winkel_product_id   UUID        REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    bevestigd_door      UUID        NOT NULL DEFAULT auth.uid(),
    bevestigd_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, leverancier_sleutel, regel_sleutel)
);
CREATE INDEX IF NOT EXISTS winkel_inkoop_koppelingen_product_idx ON public.winkel_inkoop_koppelingen (winkel_product_id);
COMMENT ON TABLE public.winkel_inkoop_koppelingen IS
    'Inkoopcijfers: welk winkelproduct hoort bij deze regel van deze leverancier. Gezet door een mens, nooit door het kantoor zelf.';

ALTER TABLE public.winkel_inkoop_koppelingen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS winkel_inkoop_koppelingen_select ON public.winkel_inkoop_koppelingen;
CREATE POLICY winkel_inkoop_koppelingen_select ON public.winkel_inkoop_koppelingen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS winkel_inkoop_koppelingen_insert ON public.winkel_inkoop_koppelingen;
CREATE POLICY winkel_inkoop_koppelingen_insert ON public.winkel_inkoop_koppelingen FOR INSERT TO authenticated
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND bevestigd_door = (SELECT auth.uid())
        AND (winkel_product_id IS NULL OR EXISTS (SELECT 1 FROM public.winkel_producten p WHERE p.id = winkel_product_id AND p.organization_id = winkel_inkoop_koppelingen.organization_id)));
DROP POLICY IF EXISTS winkel_inkoop_koppelingen_update ON public.winkel_inkoop_koppelingen;
CREATE POLICY winkel_inkoop_koppelingen_update ON public.winkel_inkoop_koppelingen FOR UPDATE TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()))
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND bevestigd_door = (SELECT auth.uid())
        AND (winkel_product_id IS NULL OR EXISTS (SELECT 1 FROM public.winkel_producten p WHERE p.id = winkel_product_id AND p.organization_id = winkel_inkoop_koppelingen.organization_id)));

REVOKE ALL ON TABLE public.winkel_inkoop_koppelingen FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.winkel_inkoop_koppelingen TO authenticated, service_role;
