-- ════════════════════════════════════════════════════════════════════════════
--  Speedy System: vlees uit de vriezer, opgewaardeerd per stuk
-- ════════════════════════════════════════════════════════════════════════════
--
--  Het idee (13-12-2026): een paar goedkope grondstoffen uit de vriezer
--  (nek, buik, kip, gehakt), per stuk van 100 g, opgewaardeerd met vaste
--  bouwstenen (smaken, kaas, spek, pekel, rub) tot producten in vier takken:
--  basis, plus, smoker en inkoop. De kostprijs en marge rekent de code uit
--  (src/lib/speedy/rekenen.ts); de souschef mag alleen ideeën aandragen.
--
--  Vijf tabellen, allemaal van de organisatie, lezen en schrijven via RLS:
--    speedy_grondstoffen         wat er in de vriezer ligt, met prijs per kg
--    speedy_bouwstenen           smaak, vulling, wikkel … met kosten per stuk
--    speedy_producten            het product: tak, grondstof, gram, prijs
--    speedy_product_bouwstenen   welke bouwstenen in een product zitten
--    speedy_plan                 hoeveel stuks van welk product op welke dag
--
--  Een trigger bewaakt dat alles wat aan elkaar hangt van dezelfde
--  organisatie is.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Tabellen ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.speedy_grondstoffen (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam                TEXT NOT NULL CHECK (char_length(btrim(naam)) BETWEEN 1 AND 80),
    leverancier         TEXT CHECK (leverancier IS NULL OR char_length(leverancier) <= 80),
    prijs_per_kg_cents  INTEGER NOT NULL CHECK (prijs_per_kg_cents BETWEEN 0 AND 100000),
    prijs_datum         DATE,
    notitie             TEXT CHECK (notitie IS NULL OR char_length(notitie) <= 500),
    actief              BOOLEAN NOT NULL DEFAULT true,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, naam)
);
COMMENT ON TABLE public.speedy_grondstoffen IS
    'Speedy System: grondstoffen uit de vriezer (nek, buik, kip, gehakt …), prijs per kg ex btw.';

CREATE TABLE IF NOT EXISTS public.speedy_bouwstenen (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id        UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam                   TEXT NOT NULL CHECK (char_length(btrim(naam)) BETWEEN 1 AND 80),
    soort                  TEXT NOT NULL CHECK (soort IN ('smaak', 'vulling', 'wikkel', 'pekel', 'rub', 'korst', 'overig')),
    kosten_per_stuk_cents  INTEGER NOT NULL DEFAULT 0 CHECK (kosten_per_stuk_cents BETWEEN 0 AND 10000),
    herkomst               TEXT NOT NULL DEFAULT 'zelf' CHECK (herkomst IN ('zelf', 'inkoop')),
    notitie                TEXT CHECK (notitie IS NULL OR char_length(notitie) <= 500),
    actief                 BOOLEAN NOT NULL DEFAULT true,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, naam)
);
COMMENT ON TABLE public.speedy_bouwstenen IS
    'Speedy System: bouwstenen om op te waarderen (smaak, vulling, wikkel, pekel, rub, korst), kosten per stuk ex btw.';

CREATE TABLE IF NOT EXISTS public.speedy_producten (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam                TEXT NOT NULL CHECK (char_length(btrim(naam)) BETWEEN 1 AND 80),
    tak                 TEXT NOT NULL CHECK (tak IN ('basis', 'plus', 'smoker', 'inkoop')),
    status              TEXT NOT NULL DEFAULT 'idee' CHECK (status IN ('idee', 'test', 'actief', 'gestopt')),
    grondstof_id        UUID REFERENCES public.speedy_grondstoffen(id) ON DELETE RESTRICT,
    gram_rauw           INTEGER NOT NULL DEFAULT 100 CHECK (gram_rauw BETWEEN 0 AND 2000),
    verpakking_cents    INTEGER NOT NULL DEFAULT 5 CHECK (verpakking_cents BETWEEN 0 AND 1000),
    prijs_incl_cents    INTEGER NOT NULL CHECK (prijs_incl_cents BETWEEN 1 AND 100000),
    btw_pct             NUMERIC(4,1) NOT NULL DEFAULT 9 CHECK (btw_pct IN (0, 9, 21)),
    seconden_per_stuk   INTEGER NOT NULL DEFAULT 15 CHECK (seconden_per_stuk BETWEEN 0 AND 3600),
    thuis_bereiden      TEXT CHECK (thuis_bereiden IS NULL OR char_length(thuis_bereiden) <= 120),
    notitie             TEXT CHECK (notitie IS NULL OR char_length(notitie) <= 1000),
    bron                TEXT NOT NULL DEFAULT 'zelf' CHECK (bron IN ('zelf', 'souschef')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, naam)
);
COMMENT ON TABLE public.speedy_producten IS
    'Speedy System: producten per stuk. Kostprijs = grondstof x gram + bouwstenen + verpakking (code, niet de AI).';
COMMENT ON COLUMN public.speedy_producten.gram_rauw IS 'Gram grondstof per stuk, rauw en inclusief snijverlies of rookverlies.';

CREATE INDEX IF NOT EXISTS speedy_producten_org_idx ON public.speedy_producten (organization_id, tak, status);

CREATE TABLE IF NOT EXISTS public.speedy_product_bouwstenen (
    product_id       UUID NOT NULL REFERENCES public.speedy_producten(id) ON DELETE CASCADE,
    bouwsteen_id     UUID NOT NULL REFERENCES public.speedy_bouwstenen(id) ON DELETE RESTRICT,
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    aantal           NUMERIC(5,2) NOT NULL DEFAULT 1 CHECK (aantal > 0 AND aantal <= 20),
    PRIMARY KEY (product_id, bouwsteen_id)
);
COMMENT ON TABLE public.speedy_product_bouwstenen IS
    'Speedy System: welke bouwstenen in een product zitten; aantal = hoeveel porties van die bouwsteen per stuk.';

CREATE INDEX IF NOT EXISTS speedy_product_bouwstenen_bouwsteen_idx ON public.speedy_product_bouwstenen (bouwsteen_id);

CREATE TABLE IF NOT EXISTS public.speedy_plan (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    datum            DATE NOT NULL,
    product_id       UUID NOT NULL REFERENCES public.speedy_producten(id) ON DELETE CASCADE,
    stuks            INTEGER NOT NULL CHECK (stuks BETWEEN 0 AND 5000),
    gemaakt          INTEGER NOT NULL DEFAULT 0 CHECK (gemaakt BETWEEN 0 AND 5000),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, datum, product_id)
);
COMMENT ON TABLE public.speedy_plan IS
    'Speedy System: dagplan. Hoeveel stuks per product; daaruit rekent de code wat er de dag ervoor uit de vriezer moet.';


-- ── 2. Bewaken: alles van dezelfde organisatie ──────────────────────────────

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
    BEFORE INSERT OR UPDATE OF organization_id, grondstof_id ON public.speedy_producten
    FOR EACH ROW EXECUTE FUNCTION private.speedy_bewaken();

DROP TRIGGER IF EXISTS trg_speedy_product_bouwstenen_bewaken ON public.speedy_product_bouwstenen;
CREATE TRIGGER trg_speedy_product_bouwstenen_bewaken
    BEFORE INSERT OR UPDATE ON public.speedy_product_bouwstenen
    FOR EACH ROW EXECUTE FUNCTION private.speedy_bewaken();

DROP TRIGGER IF EXISTS trg_speedy_plan_bewaken ON public.speedy_plan;
CREATE TRIGGER trg_speedy_plan_bewaken
    BEFORE INSERT OR UPDATE OF organization_id, product_id ON public.speedy_plan
    FOR EACH ROW EXECUTE FUNCTION private.speedy_bewaken();

DROP TRIGGER IF EXISTS trg_speedy_grondstoffen_updated ON public.speedy_grondstoffen;
CREATE TRIGGER trg_speedy_grondstoffen_updated BEFORE UPDATE ON public.speedy_grondstoffen
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_speedy_bouwstenen_updated ON public.speedy_bouwstenen;
CREATE TRIGGER trg_speedy_bouwstenen_updated BEFORE UPDATE ON public.speedy_bouwstenen
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_speedy_producten_updated ON public.speedy_producten;
CREATE TRIGGER trg_speedy_producten_updated BEFORE UPDATE ON public.speedy_producten
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_speedy_plan_updated ON public.speedy_plan;
CREATE TRIGGER trg_speedy_plan_updated BEFORE UPDATE ON public.speedy_plan
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ── 3. RLS: leden van de organisatie lezen en schrijven ─────────────────────

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['speedy_grondstoffen', 'speedy_bouwstenen', 'speedy_producten', 'speedy_product_bouwstenen', 'speedy_plan']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (organization_id IN (SELECT private.user_org_ids()))', t || '_select', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (organization_id IN (SELECT private.user_org_ids()))', t || '_insert', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (organization_id IN (SELECT private.user_org_ids())) WITH CHECK (organization_id IN (SELECT private.user_org_ids()))', t || '_update', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (organization_id IN (SELECT private.user_org_ids()))', t || '_delete', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated, service_role', t);
    END LOOP;
END $$;
