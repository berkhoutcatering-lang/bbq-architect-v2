-- ============================================================================
--  VOORSTEL, NIET UITVOEREN ZONDER AKKOORD VAN MATHIJS.
--  Kantoor, onderdeel 3, blok C: beeld, site en mensen.
-- ============================================================================
--  Staat bewust niet in supabase/migrations. Alleen toevoegen: zeven nieuwe
--  tabellen en één functie. Raakt geen bestaande post, site, product of order.
--  Er staat geen sleutel en geen wachtwoord in. Terugweg: terug.sql.
--
--   1. kantoor_shootplannen     maandplan met zijn besluit (CAMP-51)
--   2. kantoor_sitebevindingen  punt met link en bewijs (CAMP-53, SEO-51)
--   3. kantoor_zoekcijfers      cijfers van Google per week, vast (SEO-52)
--   4. kantoor_seovoorstellen   oud en nieuw naast elkaar (SEO-53)
--   5. kantoor_reviews_gezien   zodat een review één keer gemeld wordt (SEO-54)
--   6. kantoor_inwerken         uitleg en proeftelling per medewerker (KENNIS-54)
--   7. kantoor_apparaatmeldingen storing of onderhoud (RIT-06)
-- ============================================================================
DO $$ BEGIN IF to_regclass('public.kantoor_dossiers') IS NULL THEN RAISE EXCEPTION 'blok C: eerst onderdeel 1 (kantoor_dossiers)'; END IF; END $$;

CREATE OR REPLACE FUNCTION public.kantoor_site_vast() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN RAISE EXCEPTION '% verandert niet; voeg een nieuwe regel toe', TG_TABLE_NAME USING ERRCODE = '22023'; END $$;

CREATE TABLE IF NOT EXISTS public.kantoor_shootplannen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    maand           DATE        NOT NULL CHECK (extract(day FROM maand) = 1),
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    shoots          JSONB       NOT NULL CHECK (jsonb_typeof(shoots) = 'array' AND jsonb_array_length(shoots) = 2),
    besluit_id      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, maand, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_sitebevindingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    url             TEXT        NOT NULL CHECK (btrim(url) <> ''),
    wat             TEXT        NOT NULL CHECK (btrim(wat) <> ''),
    bewijs          TEXT        NOT NULL CHECK (btrim(bewijs) <> ''),
    bron            TEXT        NOT NULL CHECK (bron IN ('software', 'ai')),
    opgelost_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_sitebevindingen_een_open ON public.kantoor_sitebevindingen (organization_id, url, wat) WHERE opgelost_at IS NULL;
CREATE TABLE IF NOT EXISTS public.kantoor_zoekcijfers (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    van             DATE        NOT NULL,
    tot             DATE        NOT NULL,
    regels          JSONB       NOT NULL,
    niet_opgenomen  JSONB       NOT NULL DEFAULT '[]'::jsonb,
    opgehaald_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, van, tot),
    CHECK (tot >= van)
);
CREATE TABLE IF NOT EXISTS public.kantoor_seovoorstellen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    url             TEXT        NOT NULL,
    veld            TEXT        NOT NULL CHECK (veld IN ('titel', 'omschrijving', 'tekst')),
    oud             TEXT        NOT NULL,
    nieuw           TEXT        NOT NULL CHECK (btrim(nieuw) <> ''),
    besluit         TEXT        CHECK (besluit IN ('ja', 'nee')),
    besluit_id      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (nieuw <> oud),
    CHECK ((besluit IS NULL) = (besluit_id IS NULL))
);
CREATE TABLE IF NOT EXISTS public.kantoor_reviews_gezien (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    review_id       TEXT        NOT NULL,
    gezien_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, review_id)
);
CREATE TABLE IF NOT EXISTS public.kantoor_inwerken (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    medewerker      TEXT        NOT NULL CHECK (btrim(medewerker) <> ''),
    schermen        JSONB       NOT NULL,
    proef_totaal    INTEGER     CHECK (proef_totaal >= 0),
    proef_verwacht  INTEGER     CHECK (proef_verwacht >= 0),
    ingewerkt_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, medewerker),
    CHECK (ingewerkt_at IS NULL OR (proef_totaal IS NOT NULL AND proef_verwacht IS NOT NULL AND proef_totaal = proef_verwacht))
);
CREATE TABLE IF NOT EXISTS public.kantoor_apparaatmeldingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    apparaat        TEXT        NOT NULL CHECK (btrim(apparaat) <> ''),
    soort           TEXT        NOT NULL CHECK (soort IN ('storing', 'onderhoud')),
    tekst           TEXT        NOT NULL,
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    eigenaar        TEXT,
    opgelost_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$ DECLARE t TEXT; BEGIN
    FOREACH t IN ARRAY ARRAY['kantoor_shootplannen', 'kantoor_sitebevindingen', 'kantoor_zoekcijfers', 'kantoor_seovoorstellen', 'kantoor_reviews_gezien', 'kantoor_inwerken', 'kantoor_apparaatmeldingen'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['kantoor_zoekcijfers', 'kantoor_reviews_gezien'] LOOP
        EXECUTE format('REVOKE UPDATE, DELETE ON public.%I FROM service_role', t);
        EXECUTE format('DROP TRIGGER IF EXISTS kantoor_vast ON public.%I', t);
        EXECUTE format('CREATE TRIGGER kantoor_vast BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.kantoor_site_vast()', t);
    END LOOP;
END $$;
