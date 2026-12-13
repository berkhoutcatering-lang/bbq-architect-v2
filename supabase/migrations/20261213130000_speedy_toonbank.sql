-- ════════════════════════════════════════════════════════════════════════════
--  Speedy System ↔ Toonbank
-- ════════════════════════════════════════════════════════════════════════════
--
--  Een Speedy-product kan aan één artikel op de Toonbank hangen
--  (winkel_artikelen). Daarmee werkt een prijswijziging in Speedy door naar
--  de kassa, en zien we per product wat er de laatste week verkocht is
--  (toonbank_bon_regels.artikel_id).
--
--  - speedy_producten.artikel_id: optioneel; een artikel hoort bij hooguit
--    één Speedy-product. Verdwijnt het artikel, dan blijft het product staan.
--  - De bewaak-trigger controleert nu ook dat het artikel van dezelfde
--    organisatie is.
--  - Een index op toonbank_bon_regels.artikel_id voor de verkooptelling.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.speedy_producten
    ADD COLUMN IF NOT EXISTS artikel_id UUID REFERENCES public.winkel_artikelen(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.speedy_producten.artikel_id IS
    'Het artikel op de Toonbank (winkel_artikelen) waar dit product aan hangt; leeg = nog niet op de Toonbank.';

CREATE UNIQUE INDEX IF NOT EXISTS speedy_producten_artikel_uniek
    ON public.speedy_producten (artikel_id) WHERE artikel_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS toonbank_bon_regels_artikel_idx
    ON public.toonbank_bon_regels (artikel_id) WHERE artikel_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.speedy_bewaken()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF TG_TABLE_NAME = 'speedy_producten' THEN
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

DROP TRIGGER IF EXISTS trg_speedy_producten_bewaken ON public.speedy_producten;
CREATE TRIGGER trg_speedy_producten_bewaken
    BEFORE INSERT OR UPDATE OF organization_id, grondstof_id, artikel_id ON public.speedy_producten
    FOR EACH ROW EXECUTE FUNCTION private.speedy_bewaken();
