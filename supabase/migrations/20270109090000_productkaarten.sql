-- ════════════════════════════════════════════════════════════════════════════
--  Productkaarten: ingekocht product met allergenen → receptuur → etiket.
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--  Alleen toevoegen: drie nieuwe tabellen en twee functies. Bestaande tabellen en gegevens blijven zoals ze zijn.
--  De code werkt ook zonder deze migratie: dan zegt het scherm dat de database nog niet klaar is.
--  Terugweg: supabase/terugweg/20270109090000_productkaarten_terug.sql
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';

-- Wat er op de verpakking van een ingekocht product staat. Bevestigd door een mens, nooit door AI.
CREATE TABLE IF NOT EXISTS public.productkaarten (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam                TEXT        NOT NULL CHECK (btrim(naam) <> '' AND length(naam) <= 200),
    -- Zo heet het op het eigen etiket: "honing-mosterdsaus".
    etiketnaam          TEXT        NOT NULL CHECK (btrim(etiketnaam) <> '' AND length(etiketnaam) <= 120),
    leverancier         TEXT        CHECK (length(leverancier) <= 120),
    artikelnummer       TEXT        CHECK (length(artikelnummer) <= 60),
    supplier_product_id BIGINT      REFERENCES public.supplier_products(id) ON DELETE SET NULL,
    component_id        BIGINT      REFERENCES public.components(id) ON DELETE SET NULL,
    -- Zoals op de verpakking. Leeg = één ingrediënt, dan telt de etiketnaam.
    ingredienten        TEXT        CHECK (length(ingredienten) <= 4000),
    bevat               TEXT[]      NOT NULL DEFAULT '{}',
    kan_bevatten        TEXT[]      NOT NULL DEFAULT '{}',
    bron_soort          TEXT        CHECK (bron_soort IN ('productpagina', 'verpakking', 'leverancier', 'puur')),
    bron_url            TEXT        CHECK (bron_url ~ '^https://' AND length(bron_url) <= 1000),
    -- Leeg = nog niet nagekeken. Dan zegt een leeg vak bij "bevat" niets.
    bevestigd_at        TIMESTAMPTZ,
    bevestigd_door      UUID,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT productkaarten_bevestigd_heel CHECK ((bevestigd_at IS NULL) = (bevestigd_door IS NULL)),
    CONSTRAINT productkaarten_bevestigd_bron CHECK (bevestigd_at IS NULL OR bron_soort IS NOT NULL),
    -- Gelijk aan ALLERGEENWOORDEN in src/lib/etiket/allergenen.ts.
    CONSTRAINT productkaarten_woorden CHECK ((bevat || kan_bevatten) <@ ARRAY[
        'gluten', 'schaaldieren', 'ei', 'vis', 'pinda', 'soja', 'melk', 'noten', 'selderij', 'mosterd', 'sesam', 'sulfiet', 'lupine', 'weekdieren',
        'tarwe', 'rogge', 'gerst', 'haver', 'spelt', 'kamut',
        'amandel', 'hazelnoot', 'walnoot', 'cashewnoot', 'pecannoot', 'paranoot', 'pistachenoot', 'macadamianoot'])
);
CREATE INDEX IF NOT EXISTS productkaarten_org_idx ON public.productkaarten (organization_id, naam);
CREATE UNIQUE INDEX IF NOT EXISTS productkaarten_artikel_uniek ON public.productkaarten (supplier_product_id, organization_id) WHERE supplier_product_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS productkaarten_component_uniek ON public.productkaarten (component_id, organization_id) WHERE component_id IS NOT NULL;
COMMENT ON TABLE public.productkaarten IS 'Ingekocht product met ingrediënten en allergenen zoals op de verpakking, met bron en wie het bevestigde. Nooit door AI gevuld.';

-- De regels van een receptuur: van een winkelproduct (wat er een etiket krijgt) of van een eigen bouwsteen (rub, saus).
CREATE TABLE IF NOT EXISTS public.etiket_onderdelen (
    id                     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id        UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    winkel_product_id      UUID        REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    component_id           BIGINT      REFERENCES public.components(id) ON DELETE CASCADE,
    volgorde               INTEGER     NOT NULL CHECK (volgorde >= 0),
    naam                   TEXT        NOT NULL CHECK (btrim(naam) <> '' AND length(naam) <= 200),
    gram                   NUMERIC     CHECK (gram > 0 AND gram <= 1000000),
    -- Hooguit één van de twee. Allebei leeg = er is nog geen product gekozen; het etiket is dan niet compleet.
    productkaart_id        UUID        REFERENCES public.productkaarten(id) ON DELETE RESTRICT,
    onderdeel_component_id BIGINT      REFERENCES public.components(id) ON DELETE RESTRICT,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT etiket_onderdelen_een_ouder CHECK (num_nonnulls(winkel_product_id, component_id) = 1),
    CONSTRAINT etiket_onderdelen_een_bron CHECK (num_nonnulls(productkaart_id, onderdeel_component_id) <= 1),
    CONSTRAINT etiket_onderdelen_niet_zichzelf CHECK (component_id IS DISTINCT FROM onderdeel_component_id OR component_id IS NULL)
);
CREATE INDEX IF NOT EXISTS etiket_onderdelen_org_idx ON public.etiket_onderdelen (organization_id);
CREATE INDEX IF NOT EXISTS etiket_onderdelen_product_idx ON public.etiket_onderdelen (winkel_product_id, volgorde) WHERE winkel_product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS etiket_onderdelen_component_idx ON public.etiket_onderdelen (component_id, volgorde) WHERE component_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS etiket_onderdelen_kaart_idx ON public.etiket_onderdelen (productkaart_id) WHERE productkaart_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS etiket_onderdelen_gebruikt_idx ON public.etiket_onderdelen (onderdeel_component_id) WHERE onderdeel_component_id IS NOT NULL;
COMMENT ON TABLE public.etiket_onderdelen IS 'Receptuur voor het etiket: welke producten en eigen bouwstenen er in een winkelproduct of bouwsteen zitten.';

-- Wat er het laatst uit de receptuur op het etiket is gezet. Is het etiket daarna met de hand veranderd, dan overschrijft de app het niet.
CREATE TABLE IF NOT EXISTS public.winkel_etiketten (
    winkel_product_id UUID        PRIMARY KEY REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    organization_id   UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    ingredienten      TEXT[]      NOT NULL,
    allergenen        TEXT[]      NOT NULL,
    gezet_door        UUID        NOT NULL DEFAULT auth.uid(),
    gezet_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS winkel_etiketten_org_idx ON public.winkel_etiketten (organization_id);
COMMENT ON TABLE public.winkel_etiketten IS 'Het laatste etiket dat uit de receptuur kwam, met wie het zette. De kassa leest zelf winkel_producten.';

ALTER TABLE public.productkaarten ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etiket_onderdelen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.winkel_etiketten ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS productkaarten_select ON public.productkaarten;
CREATE POLICY productkaarten_select ON public.productkaarten FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS productkaarten_insert ON public.productkaarten;
CREATE POLICY productkaarten_insert ON public.productkaarten FOR INSERT TO authenticated
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND (bevestigd_door IS NULL OR bevestigd_door = (SELECT auth.uid()))
        AND (supplier_product_id IS NULL OR EXISTS (SELECT 1 FROM public.supplier_products s WHERE s.id = supplier_product_id AND s.organization_id = productkaarten.organization_id))
        AND (component_id IS NULL OR EXISTS (SELECT 1 FROM public.components c WHERE c.id = component_id AND c.organization_id = productkaarten.organization_id)));
DROP POLICY IF EXISTS productkaarten_update ON public.productkaarten;
CREATE POLICY productkaarten_update ON public.productkaarten FOR UPDATE TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()))
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND (bevestigd_door IS NULL OR bevestigd_door = (SELECT auth.uid()))
        AND (supplier_product_id IS NULL OR EXISTS (SELECT 1 FROM public.supplier_products s WHERE s.id = supplier_product_id AND s.organization_id = productkaarten.organization_id))
        AND (component_id IS NULL OR EXISTS (SELECT 1 FROM public.components c WHERE c.id = component_id AND c.organization_id = productkaarten.organization_id)));

DROP POLICY IF EXISTS etiket_onderdelen_select ON public.etiket_onderdelen;
CREATE POLICY etiket_onderdelen_select ON public.etiket_onderdelen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS etiket_onderdelen_insert ON public.etiket_onderdelen;
CREATE POLICY etiket_onderdelen_insert ON public.etiket_onderdelen FOR INSERT TO authenticated
    WITH CHECK (organization_id IN (SELECT private.user_org_ids())
        AND (winkel_product_id IS NULL OR EXISTS (SELECT 1 FROM public.winkel_producten p WHERE p.id = winkel_product_id AND p.organization_id = etiket_onderdelen.organization_id))
        AND (component_id IS NULL OR EXISTS (SELECT 1 FROM public.components c WHERE c.id = etiket_onderdelen.component_id AND c.organization_id = etiket_onderdelen.organization_id))
        AND (productkaart_id IS NULL OR EXISTS (SELECT 1 FROM public.productkaarten k WHERE k.id = productkaart_id AND k.organization_id = etiket_onderdelen.organization_id))
        AND (onderdeel_component_id IS NULL OR EXISTS (SELECT 1 FROM public.components c WHERE c.id = onderdeel_component_id AND c.organization_id = etiket_onderdelen.organization_id)));
DROP POLICY IF EXISTS etiket_onderdelen_delete ON public.etiket_onderdelen;
CREATE POLICY etiket_onderdelen_delete ON public.etiket_onderdelen FOR DELETE TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

DROP POLICY IF EXISTS winkel_etiketten_select ON public.winkel_etiketten;
CREATE POLICY winkel_etiketten_select ON public.winkel_etiketten FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS winkel_etiketten_insert ON public.winkel_etiketten;
CREATE POLICY winkel_etiketten_insert ON public.winkel_etiketten FOR INSERT TO authenticated
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND gezet_door = (SELECT auth.uid())
        AND EXISTS (SELECT 1 FROM public.winkel_producten p WHERE p.id = winkel_product_id AND p.organization_id = winkel_etiketten.organization_id));
DROP POLICY IF EXISTS winkel_etiketten_update ON public.winkel_etiketten;
CREATE POLICY winkel_etiketten_update ON public.winkel_etiketten FOR UPDATE TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()))
    WITH CHECK (organization_id IN (SELECT private.user_org_ids()) AND gezet_door = (SELECT auth.uid())
        AND EXISTS (SELECT 1 FROM public.winkel_producten p WHERE p.id = winkel_product_id AND p.organization_id = winkel_etiketten.organization_id));

REVOKE ALL ON TABLE public.productkaarten, public.etiket_onderdelen, public.winkel_etiketten FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.productkaarten TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.etiket_onderdelen TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.winkel_etiketten TO authenticated;
-- De achtergrondtaken mogen meelezen, niet schrijven: een allergeen komt altijd van een mens.
GRANT SELECT ON TABLE public.productkaarten, public.etiket_onderdelen, public.winkel_etiketten TO service_role;

-- Een receptuur in één keer vervangen: of alle regels staan er, of de oude blijven staan.
CREATE OR REPLACE FUNCTION public.etiket_onderdelen_zetten(p_winkel_product UUID, p_component BIGINT, p_regels JSONB)
RETURNS INTEGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v_org UUID;
    v_aantal INTEGER;
BEGIN
    IF num_nonnulls(p_winkel_product, p_component) <> 1 THEN
        RAISE EXCEPTION 'Kies een winkelproduct of een bouwsteen' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(p_regels) IS DISTINCT FROM 'array' OR jsonb_array_length(p_regels) > 60 THEN
        RAISE EXCEPTION 'Ongeldige receptuur' USING ERRCODE = '22023';
    END IF;
    -- De rij op slot: twee keer tegelijk opslaan geeft nooit een mengsel.
    IF p_winkel_product IS NOT NULL THEN
        SELECT p.organization_id INTO v_org FROM public.winkel_producten p WHERE p.id = p_winkel_product FOR UPDATE;
    ELSE
        SELECT c.organization_id INTO v_org FROM public.components c WHERE c.id = p_component FOR UPDATE;
    END IF;
    IF v_org IS NULL THEN
        RAISE EXCEPTION 'Niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    DELETE FROM public.etiket_onderdelen o
     WHERE o.organization_id = v_org AND (o.winkel_product_id = p_winkel_product OR o.component_id = p_component);
    INSERT INTO public.etiket_onderdelen (organization_id, winkel_product_id, component_id, volgorde, naam, gram, productkaart_id, onderdeel_component_id)
    SELECT v_org, p_winkel_product, p_component, (r.nr - 1)::INTEGER, btrim(r.regel->>'naam'), (r.regel->>'gram')::NUMERIC,
           (r.regel->>'kaart_id')::UUID, (r.regel->>'component_id')::BIGINT
      FROM jsonb_array_elements(p_regels) WITH ORDINALITY AS r(regel, nr);
    GET DIAGNOSTICS v_aantal = ROW_COUNT;
    RETURN v_aantal;
END $$;

-- Het etiket op het winkelproduct zetten, waar de kassa het leest, en onthouden wat er gezet is.
-- p_oud_* is wat het scherm zag: is het intussen veranderd, dan gebeurt er niets en komt er false terug.
CREATE OR REPLACE FUNCTION public.winkel_etiket_zetten(
    p_winkel_product UUID, p_ingredienten TEXT[], p_allergenen TEXT[], p_oud_ingredienten TEXT[], p_oud_allergenen TEXT[])
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
    v_org UUID;
BEGIN
    IF p_ingredienten IS NULL OR p_allergenen IS NULL THEN
        RAISE EXCEPTION 'Een etiket heeft ingrediënten en allergenen nodig' USING ERRCODE = '22023';
    END IF;
    UPDATE public.winkel_producten p SET ingredienten = p_ingredienten, allergenen = p_allergenen
     WHERE p.id = p_winkel_product
       AND COALESCE(p.ingredienten, '{}') = COALESCE(p_oud_ingredienten, '{}')
       AND COALESCE(p.allergenen, '{}') = COALESCE(p_oud_allergenen, '{}')
    RETURNING p.organization_id INTO v_org;
    IF v_org IS NULL THEN RETURN false; END IF;
    INSERT INTO public.winkel_etiketten AS e (winkel_product_id, organization_id, ingredienten, allergenen, gezet_door, gezet_at)
    VALUES (p_winkel_product, v_org, p_ingredienten, p_allergenen, auth.uid(), now())
    ON CONFLICT (winkel_product_id) DO UPDATE
       SET ingredienten = EXCLUDED.ingredienten, allergenen = EXCLUDED.allergenen, gezet_door = EXCLUDED.gezet_door, gezet_at = EXCLUDED.gezet_at;
    RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.etiket_onderdelen_zetten(UUID, BIGINT, JSONB) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.winkel_etiket_zetten(UUID, TEXT[], TEXT[], TEXT[], TEXT[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.etiket_onderdelen_zetten(UUID, BIGINT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.winkel_etiket_zetten(UUID, TEXT[], TEXT[], TEXT[], TEXT[]) TO authenticated;
