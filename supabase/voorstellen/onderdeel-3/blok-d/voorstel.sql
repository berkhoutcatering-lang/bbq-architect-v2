-- ============================================================================
--  VOORSTEL, NIET UITVOEREN ZONDER AKKOORD VAN MATHIJS.
--  Kantoor, onderdeel 3, blok D: klant en catering.
-- ============================================================================
--  Staat bewust niet in supabase/migrations. Alleen toevoegen: zeventien
--  nieuwe tabellen en twee functies. Raakt geen bestaande offerte, factuur,
--  event, mail, urenregistratie of order. Een verwijzing daarnaar is tekst,
--  geen harde koppeling. Klantgegevens staan hier in; daarom zijn alle
--  tabellen dicht voor gewone gebruikers. Terugweg: terug.sql.
--
--  Niet dubbel gebouwd: uren blijven in time_logs, de paklijst in
--  event_checklist_items, gangen in courses, facturen in facturen.
--
--   1. kantoor_briefings            gelezen aanvraag met plek per veld (VRAAG-02)
--   2. kantoor_dieetafspraken       gemelde wens en wat Mathijs bevestigde (OFFERTE-02)
--   3. kantoor_offerteversies       elke offerte per versie, vast (OFFERTE-04)
--   4. kantoor_klantakkoorden       akkoord van de klant op precies één versie (OFFERTE-07)
--   5. kantoor_verzendingen         bewijs per klik van Mathijs (OFFERTE-06, UITFACT-04, KLANT-05)
--   6. kantoor_escalaties           melding over ziek, vreemd voorwerp of allergie (KLANT-03)
--   7. kantoor_beloftes             wat er beloofd is en wanneer (KLANT-06)
--   8. kantoor_reistijden           reistijd die Mathijs bevestigde (VRAAG-04, RIT-03)
--   9. kantoor_diensten             conceptrooster en de reactie erop (BEZET-02, 04)
--  10. kantoor_retouren             wat meeging en terugkwam (RIT-05)
--  11. kantoor_meerwerk             extra werk met of zonder akkoord (SERVICE-03, UITFACT-02)
--  12. kantoor_restanten            wat terugkwam, zonder vrijgave (SERVICE-04)
--  13. kantoor_eventverslagen       afgerond event (SERVICE-05)
--  14. kantoor_gastselecties        wat een gast mag zien, per versie (BELEEF-01, 06)
--  15. kantoor_quizvragen           vraag met bronpassage (BELEEF-03, 04)
--  16. kantoor_ideeen               hooguit één idee per dag (IDEE-51)
--  17. kantoor_cadeauherinneringen  één herinnering per moment (IDEE-54)
-- ============================================================================
DO $$ BEGIN IF to_regclass('public.kantoor_dossiers') IS NULL THEN RAISE EXCEPTION 'blok D: eerst onderdeel 1 (kantoor_dossiers)'; END IF; END $$;

CREATE OR REPLACE FUNCTION public.kantoor_klant_vast() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN RAISE EXCEPTION '% verandert niet; voeg een nieuwe regel toe', TG_TABLE_NAME USING ERRCODE = '22023'; END $$;

CREATE TABLE IF NOT EXISTS public.kantoor_briefings (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    bron_id         TEXT        NOT NULL CHECK (btrim(bron_id) <> ''),
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    velden          JSONB       NOT NULL,
    niet_gevonden   TEXT[]      NOT NULL DEFAULT '{}',
    dieetregels     TEXT[]      NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, bron_id, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_dieetafspraken (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    offerte_id      TEXT        NOT NULL,
    wens            TEXT        NOT NULL CHECK (btrim(wens) <> ''),
    aantal          INTEGER     CHECK (aantal > 0),
    kan             BOOLEAN,
    alternatief     TEXT,
    besluit_id      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((kan IS NULL) = (besluit_id IS NULL))
);
CREATE TABLE IF NOT EXISTS public.kantoor_offerteversies (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    offerte_id      TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    inhoud          JSONB       NOT NULL,
    verschil        JSONB       NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, offerte_id, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_klantakkoorden (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    offerte_id      TEXT        NOT NULL,
    versie          INTEGER     NOT NULL,
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    op              TIMESTAMPTZ NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, offerte_id, versie),
    FOREIGN KEY (organization_id, offerte_id, versie) REFERENCES public.kantoor_offerteversies (organization_id, offerte_id, versie) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS public.kantoor_verzendingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    soort           TEXT        NOT NULL CHECK (soort IN ('offerte', 'factuur', 'bericht')),
    stuk_id         TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    poging          INTEGER     NOT NULL DEFAULT 1 CHECK (poging >= 1),
    aan             TEXT        NOT NULL CHECK (btrim(aan) <> ''),
    tekst           TEXT        NOT NULL CHECK (btrim(tekst) <> ''),
    klik_id         TEXT        NOT NULL CHECK (btrim(klik_id) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, soort, stuk_id, versie, poging)
);
CREATE TABLE IF NOT EXISTS public.kantoor_escalaties (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    bericht_id      TEXT        NOT NULL,
    wat             TEXT[]      NOT NULL CHECK (cardinality(wat) > 0),
    passage         TEXT        NOT NULL,
    producten       TEXT[]      NOT NULL DEFAULT '{}',
    gezien_at       TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, bericht_id)
);
CREATE TABLE IF NOT EXISTS public.kantoor_beloftes (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    klant           TEXT        NOT NULL,
    wat             TEXT        NOT NULL CHECK (btrim(wat) <> ''),
    uiterlijk       DATE,
    gemeld_at       TIMESTAMPTZ,
    afgehandeld_at  TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.kantoor_reistijden (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    van             TEXT        NOT NULL,
    naar            TEXT        NOT NULL,
    minuten         INTEGER     NOT NULL CHECK (minuten > 0),
    besluit_id      TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, van, naar)
);
CREATE TABLE IF NOT EXISTS public.kantoor_diensten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_ref       TEXT,
    dag             DATE        NOT NULL,
    van             TIME        NOT NULL,
    tot             TIME        NOT NULL,
    rol             TEXT        NOT NULL,
    naam            TEXT,
    versie          INTEGER     NOT NULL DEFAULT 1 CHECK (versie >= 1),
    stand           TEXT        NOT NULL DEFAULT 'concept' CHECK (stand IN ('concept', 'bevestigd', 'geweigerd')),
    reactie_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (stand = 'concept' OR (naam IS NOT NULL AND reactie_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS public.kantoor_retouren (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_ref       TEXT        NOT NULL,
    stuk            TEXT        NOT NULL,
    mee             INTEGER     NOT NULL CHECK (mee > 0),
    terug           INTEGER     CHECK (terug >= 0),
    kapot           INTEGER     CHECK (kapot >= 0),
    weg             INTEGER     CHECK (weg >= 0),
    door            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, event_ref, stuk),
    CHECK (coalesce(terug, 0) + coalesce(kapot, 0) + coalesce(weg, 0) <= mee)
);
CREATE TABLE IF NOT EXISTS public.kantoor_meerwerk (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_ref       TEXT        NOT NULL,
    wat             TEXT        NOT NULL CHECK (btrim(wat) <> ''),
    aantal          NUMERIC     NOT NULL CHECK (aantal > 0),
    prijs_cents     INTEGER     NOT NULL,
    akkoord_van     TEXT        CHECK (btrim(akkoord_van) <> ''),
    akkoord_at      TIMESTAMPTZ,
    factuur_ref     TEXT,
    door            TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((akkoord_van IS NULL) = (akkoord_at IS NULL)),
    CHECK (factuur_ref IS NULL OR akkoord_van IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS public.kantoor_restanten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_ref       TEXT        NOT NULL,
    product         TEXT        NOT NULL,
    gram            NUMERIC     NOT NULL CHECK (gram > 0),
    partijnummer    TEXT,
    besluit         TEXT,
    besluit_id      TEXT,
    door            TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((besluit IS NULL) = (besluit_id IS NULL))
);
CREATE TABLE IF NOT EXISTS public.kantoor_eventverslagen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    event_ref       TEXT        NOT NULL,
    geleverd        TEXT        NOT NULL CHECK (btrim(geleverd) <> ''),
    incidenten      TEXT[]      NOT NULL DEFAULT '{}',
    afspraken       TEXT[]      NOT NULL DEFAULT '{}',
    open_punten     TEXT[]      NOT NULL DEFAULT '{}',
    besluit_id      TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, event_ref)
);
CREATE TABLE IF NOT EXISTS public.kantoor_gastselecties (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    code            TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    onderdelen      JSONB       NOT NULL CHECK (jsonb_typeof(onderdelen) = 'array' AND jsonb_array_length(onderdelen) > 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, code, versie)
);
CREATE TABLE IF NOT EXISTS public.kantoor_quizvragen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    vraag           TEXT        NOT NULL,
    antwoord        TEXT        NOT NULL,
    uitleg          TEXT        NOT NULL,
    bron_url        TEXT        NOT NULL CHECK (btrim(bron_url) <> ''),
    passage         TEXT        NOT NULL,
    jaargang        INTEGER,
    stand           TEXT        NOT NULL DEFAULT 'concept' CHECK (stand IN ('concept', 'te keuren', 'valt af', 'vrijgegeven')),
    besluit_id      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (position(lower(antwoord) in lower(passage)) > 0),
    CHECK (stand <> 'vrijgegeven' OR besluit_id IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS public.kantoor_ideeen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dag             DATE        NOT NULL,
    tekst           TEXT        NOT NULL CHECK (btrim(tekst) <> ''),
    bron            TEXT        NOT NULL CHECK (btrim(bron) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, dag)
);
CREATE TABLE IF NOT EXISTS public.kantoor_cadeauherinneringen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    moment          TEXT        NOT NULL,
    datum           DATE        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, moment, datum)
);

-- Een akkoord telt alleen op de versie die nu geldt (OFFERTE-07).
CREATE OR REPLACE FUNCTION public.kantoor_akkoord_geldig() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(NEW.organization_id::text || NEW.offerte_id));
    IF NEW.versie IS DISTINCT FROM (SELECT max(versie) FROM public.kantoor_offerteversies WHERE organization_id = NEW.organization_id AND offerte_id = NEW.offerte_id) THEN RAISE EXCEPTION 'dit akkoord hoort niet bij de geldige versie' USING ERRCODE = '22023'; END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS kantoor_akkoord_geldig ON public.kantoor_klantakkoorden;
CREATE TRIGGER kantoor_akkoord_geldig BEFORE INSERT ON public.kantoor_klantakkoorden FOR EACH ROW EXECUTE FUNCTION public.kantoor_akkoord_geldig();

DO $$ DECLARE t TEXT; BEGIN
    FOREACH t IN ARRAY ARRAY['kantoor_briefings', 'kantoor_dieetafspraken', 'kantoor_offerteversies', 'kantoor_klantakkoorden', 'kantoor_verzendingen', 'kantoor_escalaties', 'kantoor_beloftes', 'kantoor_reistijden', 'kantoor_diensten', 'kantoor_retouren', 'kantoor_meerwerk', 'kantoor_restanten', 'kantoor_eventverslagen', 'kantoor_gastselecties', 'kantoor_quizvragen', 'kantoor_ideeen', 'kantoor_cadeauherinneringen'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['kantoor_briefings', 'kantoor_offerteversies', 'kantoor_klantakkoorden', 'kantoor_verzendingen', 'kantoor_eventverslagen', 'kantoor_gastselecties', 'kantoor_ideeen', 'kantoor_cadeauherinneringen'] LOOP
        EXECUTE format('REVOKE UPDATE, DELETE ON public.%I FROM service_role', t);
        EXECUTE format('DROP TRIGGER IF EXISTS kantoor_vast ON public.%I', t);
        EXECUTE format('CREATE TRIGGER kantoor_vast BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.kantoor_klant_vast()', t);
    END LOOP;
END $$;
