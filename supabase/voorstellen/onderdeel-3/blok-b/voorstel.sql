-- ============================================================================
--  VOORSTEL, NIET UITVOEREN ZONDER AKKOORD VAN MATHIJS.
--  Kantoor, onderdeel 3, blok B: keuken.
-- ============================================================================
--  Staat bewust niet in supabase/migrations. Alleen toevoegen: zestien nieuwe
--  tabellen en drie functies. Raakt geen bestaande partij, HACCP-regel, sticker,
--  doos, voorraad of bestelling. Terugweg: terug.sql.
--
--  Grenzen, controleplannen, allergenen en de vaste lijst vult alleen Mathijs
--  in. Leeg = niet ingesteld; de software bedenkt niets.
--
--   1. kantoor_keukeninstellingen   stilte van de thermometer, kleuren van Speedy (BATCH-51, MAAK-51)
--   2. kantoor_receptversies        recept per versie (RECEPT-01)
--   3. kantoor_rendementen          echte wegingen (RECEPT-03, BATCH-06)
--   4. kantoor_dagplannen           productiedag met versie en vrijgave (MAAK-08)
--   5. kantoor_samen_in_apparaat    wat samen in één apparaat mag (MAAK-05)
--   6. kantoor_verbruik             welke partij ging erin (BATCH-02, TRACE-01)
--   7. kantoor_staplog              start en klaar per stap (BATCH-04)
--   8. kantoor_temperaturen         verloop van de thermometer (BATCH-51)
--   9. kantoor_fiches               productspecificatie per versie (KWAL-01, 02)
--  10. kantoor_allergeenbevestiging wat een mens overnam (KWAL-03)
--  11. kantoor_controleplannen      eigen plan met grenzen (KWAL-04)
--  12. kantoor_metingen             ondertekende meting (KWAL-05, 06)
--  13. kantoor_partijbesluiten      blokkeren, vrijgeven, afkeuren (KWAL-07, TRACE-03)
--  14. kantoor_vaste_lijst          schoonmaak- en meetlijst (KWAL-51)
--  15. kantoor_vaste_lijst_gedaan   wat er gedaan is
--  16. kantoor_incidenten           incident met besluit per partij (TRACE-05)
-- ============================================================================
DO $$ BEGIN IF to_regclass('public.kantoor_dossiers') IS NULL THEN RAISE EXCEPTION 'blok B: eerst onderdeel 1 (kantoor_dossiers)'; END IF; END $$;

CREATE OR REPLACE FUNCTION public.kantoor_keuken_vast() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN RAISE EXCEPTION '% verandert niet; voeg een nieuwe regel toe', TG_TABLE_NAME USING ERRCODE = '22023'; END $$;

CREATE TABLE IF NOT EXISTS public.kantoor_keukeninstellingen (
    organization_id    UUID        PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    thermometer_stil_minuten INTEGER CHECK (thermometer_stil_minuten > 0),
    speedy_kleuren     JSONB,
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.kantoor_receptversies (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    recept_id       TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    stand           TEXT        NOT NULL DEFAULT 'werk' CHECK (stand IN ('werk', 'vast')),
    geldig          BOOLEAN     NOT NULL DEFAULT false,
    ingredienten    JSONB       NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, recept_id, versie),
    CHECK (NOT geldig OR stand = 'vast')
);
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_receptversies_een_geldig ON public.kantoor_receptversies (organization_id, recept_id) WHERE geldig;
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_receptversies_een_werk ON public.kantoor_receptversies (organization_id, recept_id) WHERE stand = 'werk';
-- Een vaste receptversie houdt zijn ingrediënten. Alleen geldig of niet mag wisselen.
CREATE OR REPLACE FUNCTION public.kantoor_receptversie_vast() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    IF OLD.stand = 'vast' AND (to_jsonb(NEW) - 'geldig') IS DISTINCT FROM (to_jsonb(OLD) - 'geldig') THEN RAISE EXCEPTION 'deze receptversie staat vast; maak een werkversie' USING ERRCODE = '22023'; END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS kantoor_receptversie_vast ON public.kantoor_receptversies;
CREATE TRIGGER kantoor_receptversie_vast BEFORE UPDATE ON public.kantoor_receptversies FOR EACH ROW EXECUTE FUNCTION public.kantoor_receptversie_vast();

CREATE TABLE IF NOT EXISTS public.kantoor_rendementen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    partijnummer    TEXT        NOT NULL,
    rauw_gram       NUMERIC     CHECK (rauw_gram > 0),
    bruikbaar_gram  NUMERIC     NOT NULL CHECK (bruikbaar_gram > 0),
    porties         INTEGER     NOT NULL CHECK (porties >= 0),
    rest_gram       NUMERIC     NOT NULL DEFAULT 0 CHECK (rest_gram >= 0),
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    gemeten_at      TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS public.kantoor_dagplannen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dag             DATE        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    plan            JSONB       NOT NULL,
    conflicten      TEXT[]      NOT NULL DEFAULT '{}',
    redenen         JSONB       NOT NULL DEFAULT '{}'::jsonb,
    vrijgegeven_at  TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, dag, versie),
    CHECK (vrijgegeven_at IS NULL OR redenen ?& conflicten)
);
CREATE TABLE IF NOT EXISTS public.kantoor_samen_in_apparaat (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product_a       TEXT        NOT NULL,
    product_b       TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, product_a, product_b),
    CHECK (product_a < product_b)
);
CREATE TABLE IF NOT EXISTS public.kantoor_verbruik (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    partijnummer    TEXT        NOT NULL,
    grondstof       TEXT        NOT NULL,
    gram            NUMERIC     NOT NULL CHECK (gram > 0),
    bronpartij      TEXT        CHECK (bronpartij IS NULL OR btrim(bronpartij) <> ''),
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.kantoor_verbruik.bronpartij IS 'Overgenomen van het etiket. Leeg = de medewerker wist het niet; de batch is dan niet te herleiden.';
CREATE INDEX IF NOT EXISTS kantoor_verbruik_partij ON public.kantoor_verbruik (organization_id, partijnummer);
CREATE INDEX IF NOT EXISTS kantoor_verbruik_bron ON public.kantoor_verbruik (organization_id, bronpartij);
CREATE TABLE IF NOT EXISTS public.kantoor_staplog (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    partijnummer    TEXT        NOT NULL,
    stap_id         TEXT        NOT NULL,
    start_at        TIMESTAMPTZ NOT NULL,
    klaar_at        TIMESTAMPTZ CHECK (klaar_at IS NULL OR klaar_at >= start_at),
    afwijking       TEXT,
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    PRIMARY KEY (organization_id, partijnummer, stap_id)
);
CREATE TABLE IF NOT EXISTS public.kantoor_temperaturen (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    partijnummer    TEXT        NOT NULL,
    gemeten_at      TIMESTAMPTZ NOT NULL,
    graden          NUMERIC     NOT NULL,
    bron            TEXT        NOT NULL CHECK (bron IN ('thermometer', 'hand')),
    PRIMARY KEY (organization_id, partijnummer, gemeten_at)
);
CREATE TABLE IF NOT EXISTS public.kantoor_fiches (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    variant_id      TEXT        NOT NULL,
    leverancier_id  BIGINT      NOT NULL REFERENCES public.leveranciers(id) ON DELETE CASCADE,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    bestand         TEXT        NOT NULL,
    datum           DATE        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, variant_id, leverancier_id, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_allergeenbevestiging (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    fiche_id        UUID        NOT NULL REFERENCES public.kantoor_fiches(id) ON DELETE RESTRICT,
    allergenen      TEXT[]      NOT NULL,
    door            UUID        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.kantoor_allergeenbevestiging IS 'Alleen wat een mens van de specificatie overnam. Een rol van het kantoor of AI schrijft hier nooit. Een lege lijst betekent: bekeken, er staan geen allergenen op.';
CREATE TABLE IF NOT EXISTS public.kantoor_controleplannen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product         TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    punten          JSONB       NOT NULL CHECK (jsonb_typeof(punten) = 'array' AND jsonb_array_length(punten) > 0),
    besluit_id      TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, product, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_metingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    partijnummer    TEXT        NOT NULL,
    plan_id         UUID        NOT NULL REFERENCES public.kantoor_controleplannen(id) ON DELETE RESTRICT,
    punt_id         TEXT        NOT NULL,
    waarde          NUMERIC,
    apparaat        TEXT,
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    gemeten_at      TIMESTAMPTZ NOT NULL,
    CHECK (waarde IS NULL OR btrim(coalesce(apparaat, '')) <> '')
);
CREATE TABLE IF NOT EXISTS public.kantoor_partijbesluiten (
    id              BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    partijnummer    TEXT        NOT NULL,
    wat             TEXT        NOT NULL CHECK (wat IN ('geblokkeerd', 'onderzoeken', 'vrijgeven', 'afkeuren')),
    reden           TEXT,
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    besluit_id      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (wat = 'geblokkeerd' OR btrim(coalesce(besluit_id, '')) <> ''),
    CHECK (wat NOT IN ('geblokkeerd', 'afkeuren') OR btrim(coalesce(reden, '')) <> '')
);
COMMENT ON TABLE public.kantoor_partijbesluiten IS 'Iedereen mag blokkeren. Vrijgeven, onderzoeken en afkeuren vraagt een besluit van Mathijs. Geen regel = de partij staat apart.';
-- Na afkeuren komt er niets meer: een afgekeurde partij komt niet terug.
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_partijbesluiten_een_afkeur ON public.kantoor_partijbesluiten (organization_id, partijnummer) WHERE wat = 'afkeuren';
CREATE OR REPLACE FUNCTION public.kantoor_partijbesluit_volgorde() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text || NEW.partijnummer));
    IF EXISTS (SELECT 1 FROM public.kantoor_partijbesluiten WHERE organization_id = NEW.organization_id AND partijnummer = NEW.partijnummer AND wat = 'afkeuren') THEN RAISE EXCEPTION 'deze partij is afgekeurd' USING ERRCODE = '22023'; END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS kantoor_partijbesluit_volgorde ON public.kantoor_partijbesluiten;
CREATE TRIGGER kantoor_partijbesluit_volgorde BEFORE INSERT ON public.kantoor_partijbesluiten FOR EACH ROW EXECUTE FUNCTION public.kantoor_partijbesluit_volgorde();

CREATE TABLE IF NOT EXISTS public.kantoor_vaste_lijst (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    vanaf           DATE        NOT NULL,
    taken           JSONB       NOT NULL,
    besluit_id      TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_vaste_lijst_gedaan (
    lijst_id   UUID        NOT NULL REFERENCES public.kantoor_vaste_lijst(id) ON DELETE RESTRICT,
    taak_id    TEXT        NOT NULL,
    dag        DATE        NOT NULL,
    door       TEXT        NOT NULL CHECK (btrim(door) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (lijst_id, taak_id, dag)
);
CREATE TABLE IF NOT EXISTS public.kantoor_incidenten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    aanleiding      TEXT        NOT NULL,
    partijen        TEXT[]      NOT NULL CHECK (cardinality(partijen) > 0),
    besluiten       JSONB       NOT NULL DEFAULT '{}'::jsonb,
    stappen         JSONB       NOT NULL DEFAULT '[]'::jsonb,
    gesloten_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (gesloten_at IS NULL OR besluiten ?& partijen)
);

DO $$ DECLARE t TEXT; BEGIN
    FOREACH t IN ARRAY ARRAY['kantoor_keukeninstellingen', 'kantoor_receptversies', 'kantoor_rendementen', 'kantoor_dagplannen', 'kantoor_samen_in_apparaat', 'kantoor_verbruik', 'kantoor_staplog', 'kantoor_temperaturen', 'kantoor_fiches', 'kantoor_allergeenbevestiging', 'kantoor_controleplannen', 'kantoor_metingen', 'kantoor_partijbesluiten', 'kantoor_vaste_lijst', 'kantoor_vaste_lijst_gedaan', 'kantoor_incidenten'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['kantoor_rendementen', 'kantoor_verbruik', 'kantoor_temperaturen', 'kantoor_fiches', 'kantoor_allergeenbevestiging', 'kantoor_controleplannen', 'kantoor_metingen', 'kantoor_partijbesluiten', 'kantoor_vaste_lijst', 'kantoor_vaste_lijst_gedaan'] LOOP
        EXECUTE format('REVOKE UPDATE, DELETE ON public.%I FROM service_role', t);
        EXECUTE format('DROP TRIGGER IF EXISTS kantoor_vast ON public.%I', t);
        EXECUTE format('CREATE TRIGGER kantoor_vast BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.kantoor_keuken_vast()', t);
    END LOOP;
END $$;
