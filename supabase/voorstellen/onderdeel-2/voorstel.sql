-- ============================================================================
--  VOORSTEL, NIET UITVOEREN ZONDER AKKOORD VAN MATHIJS.
--  Kantoor, onderdeel 2: van telling tot prijs, kassa, schap en site.
-- ============================================================================
--  Staat bewust niet in supabase/migrations. Alleen toevoegen: tien nieuwe
--  tabellen, een paar lege kolommen op kantoortabellen en één functie. Raakt
--  geen bestellingen, reserveringen, betalingen, kassa, voorraad of winkelprijs.
--  Terugweg: terug.sql. Test: draai.sh op een eigen Postgres.
--
--  1. kantoor_prijsversies        prijs per versie, met kostprijs en statiegeld (PRIJS-03, 07, 52)
--  2. kantoor_publicaties         wat waar is aangeboden, met versies en bewijs (KASSA-07, 08, WEB-05, 06, ETIKET-04)
--  3. kantoor_correcties          correcties van Mathijs (KENNIS-51)
--  4. kantoor_regelvoorstellen    één voorstel per patroon (KENNIS-51, 52)
--  5. kantoor_regels              vaste regels met versie en geldigheid (KENNIS-52, 53)
--  6. kantoor_rechten             wat een medewerker mag; vrijgeven kan er niet in (SYNC-54)
--  7. kantoor_koppelingen         verloopdatum en waarschuwtermijn (SYNC-51)
--  8. kantoor_claims + bewijzen   tekort en wat al is afgehandeld (VERSCHIL-04, 05)
--  9. kantoor_grenzen             instellingen die alleen Mathijs invult; leeg = niet ingesteld
--  Kolommen: studio_bronnen en studio_fotos krijgen product en verpakkingsversie
--  (FOTO-01, 07); kantoor_concepten krijgt het dossier.
--
--  Alle nieuwe tabellen: RLS aan, geen policies. Alleen de server leest en schrijft.
-- ============================================================================
DO $$ BEGIN
    IF to_regclass('public.kantoor_dossiers') IS NULL OR to_regclass('public.kantoor_kettingsoorten') IS NULL OR to_regclass('public.winkel_producten') IS NULL
       OR to_regclass('public.personeel') IS NULL OR to_regclass('public.studio_fotos') IS NULL OR to_regclass('public.kantoor_concepten') IS NULL THEN
        RAISE EXCEPTION 'onderdeel 2: eerst onderdeel 1 (kantoor_dossiers), kantoor, studio, winkel en personeel';
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.kantoor_prijsversies (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product_id       UUID        NOT NULL REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    dossier_id       UUID        REFERENCES public.kantoor_dossiers(id) ON DELETE SET NULL,
    versie           INTEGER     NOT NULL CHECK (versie >= 1),
    sleutel          TEXT        NOT NULL,
    prijs_incl_cents INTEGER     NOT NULL CHECK (prijs_incl_cents > 0),
    btw_pct          INTEGER     NOT NULL CHECK (btw_pct IN (0, 9, 21)),
    kostprijs_cents  NUMERIC     CHECK (kostprijs_cents IS NULL OR kostprijs_cents > 0),
    kosten_onbekend  TEXT[]      NOT NULL DEFAULT '{}',
    statiegeld_cents INTEGER     CHECK (statiegeld_cents IS NULL OR statiegeld_cents >= 0),
    kanalen          TEXT[]      NOT NULL CHECK (cardinality(kanalen) > 0 AND kanalen <@ ARRAY['toonbank', 'webshop', 'event']),
    vanaf            DATE        NOT NULL,
    tot              DATE        CHECK (tot IS NULL OR tot >= vanaf),
    besluit_id       TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (product_id, versie),
    UNIQUE (organization_id, sleutel)
);
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_prijsversies_een_geldig ON public.kantoor_prijsversies (product_id) WHERE tot IS NULL;
COMMENT ON COLUMN public.kantoor_prijsversies.statiegeld_cents IS 'Leeg = onbekend, 0 = geen statiegeld. winkel_producten.statiegeld_cents kan dat verschil niet bewaren.';

-- Een prijsversie verandert nooit; hij krijgt alleen één keer een einddatum.
CREATE OR REPLACE FUNCTION public.kantoor_prijsversie_vast() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD.tot IS NOT NULL OR NEW.tot IS NULL OR (to_jsonb(NEW) - 'tot') IS DISTINCT FROM (to_jsonb(OLD) - 'tot') THEN
        RAISE EXCEPTION 'een prijsversie verandert niet; maak een nieuwe' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS kantoor_prijsversie_vast ON public.kantoor_prijsversies;
CREATE TRIGGER kantoor_prijsversie_vast BEFORE UPDATE ON public.kantoor_prijsversies FOR EACH ROW EXECUTE FUNCTION public.kantoor_prijsversie_vast();

CREATE TABLE IF NOT EXISTS public.kantoor_publicaties (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product_id       UUID        NOT NULL REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    prijsversie_id   UUID        REFERENCES public.kantoor_prijsversies(id) ON DELETE SET NULL,
    kanaal           TEXT        NOT NULL CHECK (kanaal IN ('kassa', 'webshop', 'schapkaart', 'experience')),
    sleutel          TEXT        NOT NULL,
    artikelversie    INTEGER     NOT NULL CHECK (artikelversie >= 1),
    beeld_id         UUID        REFERENCES public.studio_fotos(id) ON DELETE SET NULL,
    catalogus_versie BIGINT,
    status           TEXT        NOT NULL CHECK (status IN ('uitvoering_onzeker', 'uitgevoerd', 'bevestigd', 'teruggedraaid')),
    besluit_id       TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    bewijs           JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, sleutel)
);
CREATE INDEX IF NOT EXISTS kantoor_publicaties_product ON public.kantoor_publicaties (product_id, kanaal, created_at DESC);

CREATE TABLE IF NOT EXISTS public.kantoor_correcties (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    onderwerp       TEXT        NOT NULL,
    patroon         TEXT        NOT NULL,
    van             TEXT        NOT NULL,
    naar            TEXT        NOT NULL,
    reden           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kantoor_correcties_patroon ON public.kantoor_correcties (organization_id, onderwerp, patroon);

CREATE TABLE IF NOT EXISTS public.kantoor_regelvoorstellen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    sleutel         TEXT        NOT NULL,
    onderwerp       TEXT        NOT NULL,
    tekst           TEXT        NOT NULL,
    aanleiding      UUID[]      NOT NULL CHECK (cardinality(aanleiding) > 0),
    status          TEXT        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'goedgekeurd', 'afgewezen')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    besloten_at     TIMESTAMPTZ,
    UNIQUE (organization_id, sleutel)
);

CREATE TABLE IF NOT EXISTS public.kantoor_regels (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    voorstel_id      UUID        REFERENCES public.kantoor_regelvoorstellen(id) ON DELETE SET NULL,
    onderwerp        TEXT        NOT NULL,
    versie           INTEGER     NOT NULL CHECK (versie >= 1),
    tekst            TEXT        NOT NULL,
    vanaf            DATE        NOT NULL,
    tot              DATE        CHECK (tot IS NULL OR tot >= vanaf),
    actief           BOOLEAN     NOT NULL DEFAULT true,
    teruggenomen_at  TIMESTAMPTZ CHECK (teruggenomen_at IS NULL OR NOT actief),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, onderwerp, versie)
);
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_regels_een_actief ON public.kantoor_regels (organization_id, onderwerp) WHERE actief;

CREATE TABLE IF NOT EXISTS public.kantoor_rechten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    personeel_id    UUID        NOT NULL REFERENCES public.personeel(id) ON DELETE CASCADE,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    rechten         TEXT[]      NOT NULL DEFAULT '{}' CHECK (rechten <@ ARRAY['tellen', 'afronden', 'blokkeren', 'prijzen_zien']),
    vanaf           DATE        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (personeel_id, versie)
);
COMMENT ON TABLE public.kantoor_rechten IS 'Wat een medewerker mag, per versie. Vrijgeven staat er niet bij: dat doet alleen Mathijs.';

CREATE TABLE IF NOT EXISTS public.kantoor_koppelingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam            TEXT        NOT NULL,
    verloopt_op     DATE,
    waarschuw_dagen INTEGER     CHECK (waarschuw_dagen IS NULL OR waarschuw_dagen > 0),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, naam)
);
COMMENT ON TABLE public.kantoor_koppelingen IS 'Alleen naam, verloopdatum en termijn. Nooit een sleutel of wachtwoord.';

CREATE TABLE IF NOT EXISTS public.kantoor_claims (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dossier_id      UUID        NOT NULL REFERENCES public.kantoor_dossiers(id) ON DELETE CASCADE,
    regel           TEXT        NOT NULL,
    aantal          INTEGER     NOT NULL CHECK (aantal > 0),
    keuze           TEXT        CHECK (keuze IS NULL OR keuze IN ('nalevering', 'credit', 'later')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (dossier_id, regel)
);
CREATE TABLE IF NOT EXISTS public.kantoor_claim_bewijzen (
    claim_id   UUID        NOT NULL REFERENCES public.kantoor_claims(id) ON DELETE CASCADE,
    bewijs_id  TEXT        NOT NULL,
    soort      TEXT        NOT NULL CHECK (soort IN ('nalevering', 'credit')),
    aantal     INTEGER     NOT NULL CHECK (aantal > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (claim_id, bewijs_id)
);

CREATE TABLE IF NOT EXISTS public.kantoor_grenzen (
    organization_id          UUID        PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    tablet_wachttijd_sec     INTEGER     CHECK (tablet_wachttijd_sec > 0),
    alcohol_korting_max_pct  NUMERIC     CHECK (alcohol_korting_max_pct BETWEEN 0 AND 100),
    foto_scherpte_min        NUMERIC     CHECK (foto_scherpte_min >= 0),
    foto_helderheid_min      NUMERIC     CHECK (foto_helderheid_min BETWEEN 0 AND 255),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.kantoor_grenzen IS 'Alleen Mathijs vult dit in. Leeg = niet ingesteld; de software bedenkt nooit zelf een grens.';

ALTER TABLE public.studio_bronnen ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES public.winkel_producten(id) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS verpakkingsversie INTEGER CHECK (verpakkingsversie >= 1);
ALTER TABLE public.studio_fotos   ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES public.winkel_producten(id) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS verpakkingsversie INTEGER CHECK (verpakkingsversie >= 1);
ALTER TABLE public.kantoor_concepten ADD COLUMN IF NOT EXISTS dossier_id UUID REFERENCES public.kantoor_dossiers(id) ON DELETE SET NULL;

DO $$ DECLARE t TEXT; BEGIN
    FOREACH t IN ARRAY ARRAY['kantoor_prijsversies', 'kantoor_publicaties', 'kantoor_correcties', 'kantoor_regelvoorstellen', 'kantoor_regels', 'kantoor_rechten', 'kantoor_koppelingen', 'kantoor_claims', 'kantoor_claim_bewijzen', 'kantoor_grenzen'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    END LOOP;
END $$;

-- PRIJS-07: één nieuwe prijsversie per sleutel. Leest de stand uit
-- kantoor_kettingsoorten (de enige plek); in schaduw schrijft hij niets.
-- Verandert winkel_producten en winkel_artikelen niet: dat is een latere stap.
CREATE OR REPLACE FUNCTION public.kantoor_prijs_activeer(
    p_org UUID, p_product UUID, p_soort TEXT, p_sleutel TEXT, p_prijs_incl_cents INTEGER, p_btw_pct INTEGER, p_kanalen TEXT[], p_vanaf DATE, p_besluit TEXT,
    p_kostprijs_cents NUMERIC DEFAULT NULL, p_statiegeld_cents INTEGER DEFAULT NULL, p_dossier UUID DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_oud public.kantoor_prijsversies%ROWTYPE; v_nieuw public.kantoor_prijsversies%ROWTYPE; v_versie INTEGER;
BEGIN
    PERFORM 1 FROM public.winkel_producten WHERE id = p_product AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'product niet gevonden' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO v_nieuw FROM public.kantoor_prijsversies WHERE organization_id = p_org AND sleutel = p_sleutel;
    IF FOUND THEN RETURN jsonb_build_object('status', 'uitgevoerd', 'bestond', true, 'prijsversie_id', v_nieuw.id, 'versie', v_nieuw.versie); END IF;
    IF COALESCE((SELECT modus FROM public.kantoor_kettingsoorten WHERE soort = p_soort), 'schaduw') <> 'echt' THEN
        RETURN jsonb_build_object('status', 'schaduw');
    END IF;
    SELECT * INTO v_oud FROM public.kantoor_prijsversies WHERE product_id = p_product AND tot IS NULL;
    IF v_oud.id IS NOT NULL THEN UPDATE public.kantoor_prijsversies SET tot = GREATEST(p_vanaf, vanaf) WHERE id = v_oud.id; END IF;
    SELECT COALESCE(max(versie), 0) + 1 INTO v_versie FROM public.kantoor_prijsversies WHERE product_id = p_product;
    INSERT INTO public.kantoor_prijsversies (organization_id, product_id, dossier_id, versie, sleutel, prijs_incl_cents, btw_pct, kostprijs_cents, statiegeld_cents, kanalen, vanaf, besluit_id)
    VALUES (p_org, p_product, p_dossier, v_versie, p_sleutel, p_prijs_incl_cents, p_btw_pct, p_kostprijs_cents, p_statiegeld_cents, p_kanalen, p_vanaf, p_besluit) RETURNING * INTO v_nieuw;
    RETURN jsonb_build_object('status', 'uitgevoerd', 'bestond', false, 'prijsversie_id', v_nieuw.id, 'versie', v_versie, 'vorige_cents', v_oud.prijs_incl_cents);
END $$;
REVOKE ALL ON FUNCTION public.kantoor_prijs_activeer(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, TEXT[], DATE, TEXT, NUMERIC, INTEGER, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_prijs_activeer(UUID, UUID, TEXT, TEXT, INTEGER, INTEGER, TEXT[], DATE, TEXT, NUMERIC, INTEGER, UUID) TO service_role;
