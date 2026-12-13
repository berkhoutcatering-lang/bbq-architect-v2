-- ════════════════════════════════════════════════════════════════════════════
--  Speedy System — prijzen van de leverancier en eigen regels
-- ════════════════════════════════════════════════════════════════════════════
--
--  1. Een grondstof kan aan één product uit de leverancierscatalogus hangen
--     (supplier_products). Daarmee zien we wanneer de leverancier een andere
--     kiloprijs heeft dan wij in Speedy hebben staan. De prijs wordt nooit
--     vanzelf overgenomen: dat doet de gebruiker met één klik.
--     - supplier_product_id: optioneel; verdwijnt het leveranciersproduct,
--       dan blijft de grondstof staan.
--     - gemelde_prijs_cents: de kiloprijs van de leverancier waarover al een
--       melding is gestuurd, zodat dezelfde wijziging maar één keer in de bel
--       komt.
--
--  2. speedy_instellingen: per organisatie het uurloon en de minimale marge
--     per tak. Geen rij = de standaard (€ 15 per uur, 50/55/50/50 procent).
--
--  De bewaak-trigger controleert nu ook dat het leveranciersproduct van
--  dezelfde organisatie is.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Grondstof ↔ leveranciersproduct ──────────────────────────────────────

ALTER TABLE public.speedy_grondstoffen
    ADD COLUMN IF NOT EXISTS supplier_product_id BIGINT REFERENCES public.supplier_products(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS gemelde_prijs_cents INTEGER CHECK (gemelde_prijs_cents IS NULL OR gemelde_prijs_cents >= 0);
COMMENT ON COLUMN public.speedy_grondstoffen.supplier_product_id IS
    'Het product in de leverancierscatalogus (supplier_products) waar deze grondstof aan hangt; leeg = niet gekoppeld.';
COMMENT ON COLUMN public.speedy_grondstoffen.gemelde_prijs_cents IS
    'Kiloprijs van de leverancier waarover al een melding is gestuurd; voorkomt dubbele meldingen.';

CREATE INDEX IF NOT EXISTS speedy_grondstoffen_supplier_product_idx
    ON public.speedy_grondstoffen (supplier_product_id) WHERE supplier_product_id IS NOT NULL;

-- ── 2. Instellingen per organisatie ─────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.speedy_instellingen (
    organization_id       UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    uurloon_cents         INTEGER NOT NULL DEFAULT 1500 CHECK (uurloon_cents BETWEEN 0 AND 20000),
    min_marge_basis_pct   INTEGER NOT NULL DEFAULT 50 CHECK (min_marge_basis_pct BETWEEN 0 AND 95),
    min_marge_plus_pct    INTEGER NOT NULL DEFAULT 55 CHECK (min_marge_plus_pct BETWEEN 0 AND 95),
    min_marge_smoker_pct  INTEGER NOT NULL DEFAULT 50 CHECK (min_marge_smoker_pct BETWEEN 0 AND 95),
    min_marge_inkoop_pct  INTEGER NOT NULL DEFAULT 50 CHECK (min_marge_inkoop_pct BETWEEN 0 AND 95),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.speedy_instellingen IS
    'Speedy System: uurloon en minimale marge per tak, per organisatie. Geen rij = de standaard.';

DROP TRIGGER IF EXISTS trg_speedy_instellingen_updated ON public.speedy_instellingen;
CREATE TRIGGER trg_speedy_instellingen_updated BEFORE UPDATE ON public.speedy_instellingen
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.speedy_instellingen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS speedy_instellingen_select ON public.speedy_instellingen;
DROP POLICY IF EXISTS speedy_instellingen_insert ON public.speedy_instellingen;
DROP POLICY IF EXISTS speedy_instellingen_update ON public.speedy_instellingen;
DROP POLICY IF EXISTS speedy_instellingen_delete ON public.speedy_instellingen;
CREATE POLICY speedy_instellingen_select ON public.speedy_instellingen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
CREATE POLICY speedy_instellingen_insert ON public.speedy_instellingen FOR INSERT TO authenticated
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()));
CREATE POLICY speedy_instellingen_update ON public.speedy_instellingen FOR UPDATE TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()))
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()));
CREATE POLICY speedy_instellingen_delete ON public.speedy_instellingen FOR DELETE TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
REVOKE ALL ON public.speedy_instellingen FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.speedy_instellingen TO authenticated, service_role;

-- ── 3. Bewaken: ook het leveranciersproduct hoort bij de organisatie ────────

CREATE OR REPLACE FUNCTION private.speedy_bewaken()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_TABLE_NAME = 'speedy_grondstoffen' THEN
        IF NEW.supplier_product_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.supplier_products sp
             WHERE sp.id = NEW.supplier_product_id AND sp.organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'Leveranciersproduct hoort niet bij deze organisatie' USING ERRCODE = '42501';
        END IF;
    ELSIF TG_TABLE_NAME = 'speedy_producten' THEN
        IF NEW.grondstof_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.speedy_grondstoffen g
             WHERE g.id = NEW.grondstof_id AND g.organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'Grondstof hoort niet bij deze organisatie' USING ERRCODE = '42501';
        END IF;
        IF NEW.artikel_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.winkel_artikelen a
             WHERE a.id = NEW.artikel_id AND a.organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'Artikel hoort niet bij deze organisatie' USING ERRCODE = '42501';
        END IF;
    ELSIF TG_TABLE_NAME = 'speedy_product_bouwstenen' THEN
        IF NOT EXISTS (SELECT 1 FROM public.speedy_producten p
                        WHERE p.id = NEW.product_id AND p.organization_id = NEW.organization_id)
           OR NOT EXISTS (SELECT 1 FROM public.speedy_bouwstenen b
                        WHERE b.id = NEW.bouwsteen_id AND b.organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'Product of bouwsteen hoort niet bij deze organisatie' USING ERRCODE = '42501';
        END IF;
    ELSIF TG_TABLE_NAME = 'speedy_plan' THEN
        IF NOT EXISTS (SELECT 1 FROM public.speedy_producten p
                        WHERE p.id = NEW.product_id AND p.organization_id = NEW.organization_id) THEN
            RAISE EXCEPTION 'Product hoort niet bij deze organisatie' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.speedy_bewaken() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_speedy_grondstoffen_bewaken ON public.speedy_grondstoffen;
CREATE TRIGGER trg_speedy_grondstoffen_bewaken
    BEFORE INSERT OR UPDATE OF organization_id, supplier_product_id ON public.speedy_grondstoffen
    FOR EACH ROW EXECUTE FUNCTION private.speedy_bewaken();
