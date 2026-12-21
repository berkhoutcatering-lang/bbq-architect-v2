-- ============================================================================
--  VOORSTEL, NIET UITVOEREN ZONDER AKKOORD VAN MATHIJS.
--  Kantoor, onderdeel 3, blok A: geld en voorraad.
-- ============================================================================
--  Staat bewust niet in supabase/migrations. Alleen toevoegen: twaalf nieuwe
--  tabellen en één functie. Raakt geen bestellingen, betalingen, kassa,
--  voorraad of bestaande boekhoudtabellen. Terugweg: terug.sql.
--
--   1. kantoor_geldinstellingen    de keuzes B12, B13 en B14, en termijnen; leeg = niet ingesteld
--   2. kantoor_geldverplaatsingen  geld van plek naar plek (DAG-52, 53)
--   3. kantoor_bankregels          bankregels met eigen rekening en banknummer (BANK-01)
--   4. kantoor_bankkoppelingen     wat Mathijs bevestigde (BANK-02)
--   5. kantoor_posten              open posten met vervaldatum (GELD-01 t/m 05)
--   6. kantoor_maandversies        gesloten, heropend, controle nodig (BANK-51, 52)
--   7. kantoor_stukken             pakket, btw-concept, jaaroverzicht per versie (BANK-06, GELD-51, 52)
--   8. kantoor_geen_rit            "geen rit nodig" van Mathijs (GELD-53)
--   9. kantoor_telstaten           telling met begin en einde (STAND-05, 06)
--  10. kantoor_vaste_regels        regel met verplichte einddatum (BESLUIT-52, ONTV-52)
--  11. kantoor_regel_log           elke toepassing van zo'n regel
--  12. kantoor_bestelconcepten     bestelling als concept (INKOOP-05, 06, 07)
--
--  Waarom een eigen banktabel: bank_transacties heeft een unieke sleutel die twee
--  gelijke betalingen zonder nummer tot één maakt. Die tabel blijft zoals hij is.
-- ============================================================================
DO $$ BEGIN
    IF to_regclass('public.kantoor_dossiers') IS NULL OR to_regclass('public.leveranciers') IS NULL THEN RAISE EXCEPTION 'blok A: eerst onderdeel 1 (kantoor_dossiers)'; END IF;
END $$;

-- Historie verandert niet: een fout krijgt een nieuwe regel.
CREATE OR REPLACE FUNCTION public.kantoor_regel_vast() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN RAISE EXCEPTION '% verandert niet; voeg een nieuwe regel toe', TG_TABLE_NAME USING ERRCODE = '22023'; END $$;

CREATE TABLE IF NOT EXISTS public.kantoor_geldinstellingen (
    organization_id            UUID        PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    medewerker_verplaatsingen  TEXT[]      NOT NULL DEFAULT ARRAY['lade>kluis'],
    maand_dicht_met_verschil   BOOLEAN     NOT NULL DEFAULT true,
    eigen_rekeningen           TEXT[]      NOT NULL DEFAULT '{}',
    onderweg_termijn_dagen     INTEGER     CHECK (onderweg_termijn_dagen > 0),
    bestel_wachtdagen          INTEGER     CHECK (bestel_wachtdagen > 0),
    datum_dichtbij_dagen       INTEGER     CHECK (datum_dichtbij_dagen > 0),
    pinvelden_bevestigd        BOOLEAN     NOT NULL DEFAULT false,
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.kantoor_geldinstellingen IS 'B12, B13, B14 en termijnen. Alleen Mathijs vult dit in. Leeg = niet ingesteld.';

CREATE TABLE IF NOT EXISTS public.kantoor_geldverplaatsingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    nr              INTEGER     NOT NULL CHECK (nr > 0),
    sleutel         TEXT        NOT NULL,
    van             TEXT        NOT NULL CHECK (van IN ('lade', 'kluis', 'onderweg', 'bank', 'buiten')),
    naar            TEXT        NOT NULL CHECK (naar IN ('lade', 'kluis', 'onderweg', 'buiten')),
    cents           INTEGER     NOT NULL CHECK (cents > 0),
    reden           TEXT        NOT NULL CHECK (reden IN ('afromen naar de kluis', 'storten', 'wisselgeld halen', 'uitgave met bon', 'privé', 'ontvangen voor een kadobon')),
    bon_id          TEXT,
    gaf             TEXT,
    nam             TEXT,
    door            TEXT        NOT NULL CHECK (btrim(door) <> ''),
    op              DATE        NOT NULL,
    draait_terug    UUID        UNIQUE REFERENCES public.kantoor_geldverplaatsingen(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, nr),
    UNIQUE (organization_id, sleutel),
    CHECK (van <> naar),
    CHECK (reden <> 'uitgave met bon' OR bon_id IS NOT NULL),
    CHECK (draait_terug IS NOT NULL OR van IN ('bank', 'buiten') OR btrim(coalesce(gaf, '')) <> ''),
    CHECK (draait_terug IS NOT NULL OR naar = 'buiten' OR btrim(coalesce(nam, '')) <> '')
);
COMMENT ON COLUMN public.kantoor_geldverplaatsingen.naar IS 'Naar de bank heet onderweg. Pas de bankregel zelf bewijst dat het er is.';

CREATE TABLE IF NOT EXISTS public.kantoor_bankregels (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    bestand_hash    TEXT        NOT NULL,
    regelnr         INTEGER     NOT NULL CHECK (regelnr > 0),
    rekening        TEXT        NOT NULL CHECK (btrim(rekening) <> ''),
    banknummer      TEXT,
    datum           DATE        NOT NULL,
    cents           BIGINT      NOT NULL CHECK (cents <> 0),
    tegenrekening   TEXT,
    naam            TEXT,
    omschrijving    TEXT        NOT NULL DEFAULT '',
    status          TEXT        NOT NULL DEFAULT 'uniek' CHECK (status IN ('uniek', 'mogelijk_dubbel', 'dubbel')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, bestand_hash, regelnr)
);
-- Hetzelfde banknummer kan maar één keer als uniek staan. Zonder nummer mag gelijk naast gelijk.
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_bankregels_nummer ON public.kantoor_bankregels (organization_id, rekening, banknummer) WHERE banknummer IS NOT NULL AND status = 'uniek';
CREATE INDEX IF NOT EXISTS kantoor_bankregels_datum ON public.kantoor_bankregels (organization_id, datum);

CREATE TABLE IF NOT EXISTS public.kantoor_bankkoppelingen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    bankregel_id    UUID        NOT NULL REFERENCES public.kantoor_bankregels(id) ON DELETE RESTRICT,
    soort           TEXT        NOT NULL CHECK (soort IN ('document', 'storting', 'intern')),
    doel_id         TEXT        NOT NULL,
    cents           BIGINT      NOT NULL CHECK (cents > 0),
    besluit_id      TEXT        NOT NULL CHECK (btrim(besluit_id) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (bankregel_id, soort, doel_id)
);

CREATE TABLE IF NOT EXISTS public.kantoor_posten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dossier_id      UUID        NOT NULL UNIQUE REFERENCES public.kantoor_dossiers(id) ON DELETE RESTRICT,
    totaal_incl_cents INTEGER   NOT NULL,
    factuurdatum    DATE        NOT NULL,
    vervaldatum     DATE        CHECK (vervaldatum IS NULL OR vervaldatum >= factuurdatum),
    blokkade        TEXT,
    iban_nagevraagd TEXT,
    betaald_op      DATE,
    gesloten_door   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((betaald_op IS NULL) = (gesloten_door IS NULL))
);
COMMENT ON COLUMN public.kantoor_posten.vervaldatum IS 'Leeg = onbekend: de betaaltermijn van de leverancier is niet ingevuld.';

CREATE TABLE IF NOT EXISTS public.kantoor_maandversies (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    maand           TEXT        NOT NULL CHECK (maand ~ '^\d{4}-(0[1-9]|1[0-2])$'),
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    stand           TEXT        NOT NULL CHECK (stand IN ('gesloten', 'heropend', 'controle nodig')),
    controle        JSONB,
    redenen         JSONB       NOT NULL DEFAULT '{}'::jsonb,
    reden           TEXT,
    correcties      TEXT[]      NOT NULL DEFAULT '{}',
    door            TEXT        NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, maand, versie),
    CHECK (stand <> 'gesloten' OR controle IS NOT NULL),
    CHECK (stand <> 'heropend' OR btrim(coalesce(reden, '')) <> '')
);

CREATE TABLE IF NOT EXISTS public.kantoor_stukken (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    soort           TEXT        NOT NULL CHECK (soort IN ('pakket', 'btw', 'jaaroverzicht', 'weekrapport')),
    periode         TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    inhoud          JSONB       NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, soort, periode, versie)
);

CREATE TABLE IF NOT EXISTS public.kantoor_geen_rit (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    activiteit_id   TEXT        NOT NULL,
    reden           TEXT        NOT NULL CHECK (btrim(reden) <> ''),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, activiteit_id)
);

CREATE TABLE IF NOT EXISTS public.kantoor_telstaten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    plek            TEXT        NOT NULL,
    teller          TEXT        NOT NULL,
    start_at        TIMESTAMPTZ NOT NULL,
    einde_at        TIMESTAMPTZ CHECK (einde_at IS NULL OR einde_at >= start_at),
    regels          JSONB       NOT NULL,
    onderbrekingen  JSONB       NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.kantoor_telstaten.einde_at IS 'Leeg = telling niet af. Zo''n telling verandert de stand niet.';

CREATE TABLE IF NOT EXISTS public.kantoor_vaste_regels (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    soort           TEXT        NOT NULL,
    versie          INTEGER     NOT NULL CHECK (versie >= 1),
    reden           TEXT        NOT NULL CHECK (btrim(reden) <> ''),
    vanaf           DATE        NOT NULL,
    tot             DATE        NOT NULL,
    uit_op          DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, soort, versie),
    CHECK (tot >= vanaf)
);
CREATE UNIQUE INDEX IF NOT EXISTS kantoor_vaste_regels_een_aan ON public.kantoor_vaste_regels (organization_id, soort) WHERE uit_op IS NULL;
CREATE TABLE IF NOT EXISTS public.kantoor_regel_log (
    regel_id   UUID        NOT NULL REFERENCES public.kantoor_vaste_regels(id) ON DELETE RESTRICT,
    dossier_id UUID        NOT NULL REFERENCES public.kantoor_dossiers(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (regel_id, dossier_id)
);

CREATE TABLE IF NOT EXISTS public.kantoor_bestelconcepten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    leverancier_id  BIGINT      REFERENCES public.leveranciers(id) ON DELETE SET NULL,
    versie          INTEGER     NOT NULL DEFAULT 1 CHECK (versie >= 1),
    regels          JSONB       NOT NULL,
    tekst           TEXT        NOT NULL,
    leverdatum      DATE        NOT NULL,
    verwacht_op     DATE,
    verstuurd_at    TIMESTAMPTZ,
    referentie      TEXT,
    bevestiging     JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (verstuurd_at IS NOT NULL OR (bevestiging IS NULL AND verwacht_op IS NULL))
);
COMMENT ON TABLE public.kantoor_bestelconcepten IS 'Mathijs verstuurt zelf en tikt Verstuurd. Zonder die tik wordt er geen levering verwacht.';

DO $$ DECLARE t TEXT; BEGIN
    FOREACH t IN ARRAY ARRAY['kantoor_geldinstellingen', 'kantoor_geldverplaatsingen', 'kantoor_bankregels', 'kantoor_bankkoppelingen', 'kantoor_posten', 'kantoor_maandversies', 'kantoor_stukken', 'kantoor_geen_rit', 'kantoor_telstaten', 'kantoor_vaste_regels', 'kantoor_regel_log', 'kantoor_bestelconcepten'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['kantoor_geldverplaatsingen', 'kantoor_bankkoppelingen', 'kantoor_maandversies', 'kantoor_stukken', 'kantoor_regel_log'] LOOP
        EXECUTE format('REVOKE UPDATE, DELETE ON public.%I FROM service_role', t);
        EXECUTE format('DROP TRIGGER IF EXISTS kantoor_vast ON public.%I', t);
        EXECUTE format('CREATE TRIGGER kantoor_vast BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.kantoor_regel_vast()', t);
    END LOOP;
END $$;
