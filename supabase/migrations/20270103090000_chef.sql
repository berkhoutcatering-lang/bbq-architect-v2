-- ============================================================================
-- De digitale chef: productdossier, partijen, proeven, bronnen en besluiten.
--
-- Alleen draaien na akkoord van Mathijs, in één transactie met lock_timeout 3s.
-- Terugweg: supabase/terugweg/20270103090000_chef_terug.sql
--
-- Er komen alleen nieuwe tabellen bij, allemaal met chef_ ervoor. Geen enkele
-- bestaande tabel verandert. Verwijzingen naar componenten, gerechten,
-- materieel en productiepartijen hebben daarom bewust geen foreign key: anders
-- kan daar straks iets niet meer weg. Bij het invoeren wordt wel gekeken of ze
-- bestaan en van dezelfde organisatie zijn.
--
-- Wat vastligt, ligt in de database vast, niet alleen op het scherm:
--   chef_vast            deze regel verandert nooit meer; verbeteren is een nieuwe regel
--   versies, proeven     alleen de toegestane stappen
--   chef_sleutels        welke code welke variant is; niet te lezen zolang er geproefd wordt
--
-- Verwijzingen tussen de cheftabellen gaan mee weg (CASCADE), maar alleen als de hele
-- organisatie weg gaat: elk ander verwijderen houdt de bewaking hieronder tegen.
--
-- Meldingen met code P0001 zijn in gewoon Nederlands en mogen zo op het scherm.
-- ============================================================================
SET LOCAL lock_timeout = '3s';

-- ── Tabellen ────────────────────────────────────────────────────────────────
CREATE TABLE public.chef_producten (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam TEXT NOT NULL CHECK (btrim(naam) <> '' AND length(naam) <= 80),
    belofte TEXT, kanaal TEXT,
    gerecht_id UUID, component_id BIGINT,
    status TEXT NOT NULL DEFAULT 'actief' CHECK (status IN ('actief', 'later', 'gestopt')),
    volgorde INTEGER NOT NULL DEFAULT 100,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id)
);
CREATE UNIQUE INDEX chef_producten_naam ON public.chef_producten (organization_id, lower(naam));

CREATE TABLE public.chef_versies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, product_id UUID NOT NULL,
    nummer INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'concept' CHECK (status IN ('concept', 'vastgelegd')),
    vorige_id UUID, reden TEXT,
    basis_gram NUMERIC(12,3) CHECK (basis_gram > 0),
    stappen JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(stappen) = 'array'),
    verpakking TEXT, route TEXT, kanaal TEXT, thuis TEXT,
    vastgelegd_at TIMESTAMPTZ,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id), UNIQUE (product_id, nummer),
    FOREIGN KEY (organization_id, product_id) REFERENCES public.chef_producten (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, vorige_id) REFERENCES public.chef_versies (organization_id, id) ON DELETE CASCADE
);
COMMENT ON COLUMN public.chef_versies.stappen IS 'Kopie van de werkwijze op het moment van vastleggen; geen verwijzing, want recipe_steps verandert later.';

CREATE TABLE public.chef_versieregels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, versie_id UUID NOT NULL,
    volgorde INTEGER NOT NULL DEFAULT 0,
    naam TEXT NOT NULL CHECK (btrim(naam) <> ''),
    component_id BIGINT,
    ruw TEXT, eenheid TEXT NOT NULL DEFAULT 'g' CHECK (eenheid IN ('g', 'kg', 'ml', 'l', 'stuks')),
    gram NUMERIC(12,3) CHECK (gram >= 0),
    basis TEXT NOT NULL DEFAULT 'rauw_vlees' CHECK (basis IN ('rauw_vlees', 'totale_mix', 'saus', 'gaar_vlees', 'verkoopmassa')),
    fase TEXT, functie TEXT,
    schaalregel TEXT NOT NULL DEFAULT 'lineair' CHECK (schaalregel IN ('lineair', 'per_bak', 'per_oppervlakte', 'per_run', 'opnieuw_beproeven')),
    zout_per_100g NUMERIC(6,3) CHECK (zout_per_100g BETWEEN 0 AND 100),
    -- Alleen aan als iemand de samenstelling zelf van het etiket heeft gelezen.
    etiket_gelezen BOOLEAN NOT NULL DEFAULT false,
    ontbreekt TEXT CHECK (ontbreekt IN ('niet_vermeld', 'nog_te_meten', 'onbekend_na_controle', 'niet_van_toepassing', 'ongeldig', 'geweigerd')),
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (gram IS NOT NULL OR ontbreekt IS NOT NULL),
    FOREIGN KEY (organization_id, versie_id) REFERENCES public.chef_versies (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_versieregels_versie ON public.chef_versieregels (organization_id, versie_id, volgorde);

CREATE TABLE public.chef_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, versie_id UUID NOT NULL,
    nummer TEXT NOT NULL DEFAULT '',
    is_fictief BOOLEAN NOT NULL DEFAULT false,
    dag DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/Amsterdam')::date,
    materieel_id INTEGER, apparaat TEXT, stand TEXT, positie TEXT, belading TEXT,
    grondstof_partij TEXT, productie_partij_id UUID,
    status TEXT NOT NULL DEFAULT 'bezig' CHECK (status IN ('bezig', 'klaar', 'ingetrokken')),
    ingetrokken_reden TEXT,
    sleutel UUID NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (status <> 'ingetrokken' OR btrim(coalesce(ingetrokken_reden, '')) <> ''),
    UNIQUE (organization_id, id), UNIQUE (organization_id, sleutel), UNIQUE (organization_id, nummer),
    FOREIGN KEY (organization_id, versie_id) REFERENCES public.chef_versies (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_runs_versie ON public.chef_runs (organization_id, versie_id);

CREATE TABLE public.chef_proeven (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, product_id UUID NOT NULL,
    titel TEXT NOT NULL CHECK (btrim(titel) <> ''),
    vraag TEXT NOT NULL CHECK (btrim(vraag) <> ''),
    beslissing TEXT, hoofdmaat TEXT NOT NULL CHECK (btrim(hoofdmaat) <> ''),
    gelijk_houden TEXT, stopregel TEXT,
    schaal TEXT NOT NULL DEFAULT 'nul-zes@1' CHECK (schaal IN ('nul-zes@1', 'nul-vijf@1', 'een-vijf@1')),
    is_fictief BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'concept' CHECK (status IN ('concept', 'bezig', 'onthuld', 'besloten', 'gestopt')),
    status_reden TEXT, gestart_at TIMESTAMPTZ, onthuld_at TIMESTAMPTZ,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id),
    FOREIGN KEY (organization_id, product_id) REFERENCES public.chef_producten (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_proeven_product ON public.chef_proeven (organization_id, product_id);

CREATE TABLE public.chef_varianten (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, proef_id UUID NOT NULL,
    letter TEXT NOT NULL CHECK (letter ~ '^[A-F]$'),
    naam TEXT NOT NULL CHECK (btrim(naam) <> ''),
    is_referentie BOOLEAN NOT NULL DEFAULT false,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id), UNIQUE (proef_id, letter), UNIQUE (organization_id, proef_id, id),
    FOREIGN KEY (organization_id, proef_id) REFERENCES public.chef_proeven (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE public.chef_porties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, run_id UUID NOT NULL, proef_id UUID,
    volgnummer INTEGER NOT NULL, code TEXT NOT NULL,
    bestemming TEXT, bestemming_at TIMESTAMPTZ,
    sleutel UUID NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id), UNIQUE (run_id, code), UNIQUE (run_id, volgnummer),
    FOREIGN KEY (organization_id, run_id) REFERENCES public.chef_runs (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, proef_id) REFERENCES public.chef_proeven (organization_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX chef_porties_proefcode ON public.chef_porties (proef_id, code) WHERE proef_id IS NOT NULL;
CREATE INDEX chef_porties_sleutel ON public.chef_porties (organization_id, sleutel);

CREATE TABLE public.chef_sleutels (
    portie_id UUID PRIMARY KEY,
    organization_id UUID NOT NULL, proef_id UUID NOT NULL, variant_id UUID NOT NULL,
    FOREIGN KEY (organization_id, portie_id) REFERENCES public.chef_porties (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, proef_id, variant_id) REFERENCES public.chef_varianten (organization_id, proef_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_sleutels_proef ON public.chef_sleutels (organization_id, proef_id, variant_id);
COMMENT ON TABLE public.chef_sleutels IS 'Welke code welke variant is. Niemand leest dit rechtstreeks, alleen via chef_sleutel(), en niet tijdens het proeven.';

CREATE TABLE public.chef_afstamming (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    van_run_id UUID, van_portie_id UUID, naar_run_id UUID NOT NULL,
    gram NUMERIC(12,3) NOT NULL CHECK (gram > 0),
    sleutel UUID NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(van_run_id, van_portie_id) = 1),
    UNIQUE (organization_id, sleutel),
    FOREIGN KEY (organization_id, van_run_id) REFERENCES public.chef_runs (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, van_portie_id) REFERENCES public.chef_porties (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, naar_run_id) REFERENCES public.chef_runs (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_afstamming_van ON public.chef_afstamming (organization_id, van_run_id);
CREATE INDEX chef_afstamming_vanportie ON public.chef_afstamming (organization_id, van_portie_id);
CREATE INDEX chef_afstamming_naar ON public.chef_afstamming (organization_id, naar_run_id);
COMMENT ON TABLE public.chef_afstamming IS 'Een partij die (deels) uit een andere partij of portie komt. Splitsen over bakjes staat al in chef_porties.run_id.';

CREATE TABLE public.chef_metingen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, run_id UUID NOT NULL, portie_id UUID,
    moment TEXT NOT NULL CHECK (moment IN ('ingekocht', 'rauw_in', 'gaar', 'jus', 'jus_terug', 'saus_erbij', 'snijrest', 'kern',
        'vullen', 'voor_opwarmen', 'na_opwarmen', 'uitgelekt', 'gemaakt', 'afgekeurd', 'grondstof', 'arbeid', 'energie', 'verpakking_stuk')),
    grootheid TEXT NOT NULL CHECK (grootheid IN ('gewicht', 'temperatuur', 'aantal', 'bedrag')),
    ruw TEXT NOT NULL, getal NUMERIC(14,4) NOT NULL CHECK (getal >= 0 OR grootheid = 'temperatuur'),
    eenheid TEXT NOT NULL,
    bruto_netto TEXT CHECK (bruto_netto IN ('bruto', 'netto')),
    tarra_gram NUMERIC(12,3) CHECK (tarra_gram >= 0),
    -- Berekend door de database uit getal, eenheid en tarra.
    waarde NUMERIC(14,4), netto_gram NUMERIC(12,3),
    methode TEXT, notitie TEXT,
    gemeten_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_fictief BOOLEAN NOT NULL DEFAULT false,
    herstelt_id UUID UNIQUE, reden TEXT,
    invoer_seconden INTEGER CHECK (invoer_seconden BETWEEN 0 AND 86400),
    sleutel UUID NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (CASE grootheid WHEN 'gewicht' THEN eenheid IN ('g', 'kg') AND bruto_netto IS NOT NULL WHEN 'temperatuur' THEN eenheid = 'C'
        WHEN 'aantal' THEN eenheid = 'stuks' ELSE eenheid = 'cent' END),
    CHECK (herstelt_id IS NULL OR btrim(coalesce(reden, '')) <> ''),
    UNIQUE (organization_id, id), UNIQUE (organization_id, sleutel),
    FOREIGN KEY (organization_id, run_id) REFERENCES public.chef_runs (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, portie_id) REFERENCES public.chef_porties (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, herstelt_id) REFERENCES public.chef_metingen (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_metingen_run ON public.chef_metingen (organization_id, run_id);
CREATE INDEX chef_metingen_portie ON public.chef_metingen (organization_id, portie_id);

CREATE TABLE public.chef_voorspellingen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, proef_id UUID NOT NULL, variant_id UUID,
    wie TEXT NOT NULL DEFAULT 'mathijs' CHECK (wie IN ('mathijs', 'chef')),
    verwachting TEXT NOT NULL CHECK (btrim(verwachting) <> ''),
    waarom TEXT, weerlegging TEXT,
    zeker_procent INTEGER CHECK (zeker_procent BETWEEN 0 AND 100),
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, proef_id) REFERENCES public.chef_proeven (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, proef_id, variant_id) REFERENCES public.chef_varianten (organization_id, proef_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_voorspellingen_proef ON public.chef_voorspellingen (organization_id, proef_id);

CREATE TABLE public.chef_beoordelingen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, proef_id UUID NOT NULL, portie_id UUID NOT NULL,
    proever TEXT NOT NULL CHECK (btrim(proever) <> '' AND length(proever) <= 30),
    volgorde INTEGER NOT NULL CHECK (volgorde > 0),
    schaal TEXT NOT NULL DEFAULT '',
    score INTEGER, defect TEXT, tweede_hap TEXT CHECK (tweede_hap IN ('ja', 'nee', 'twijfel')),
    herkend BOOLEAN NOT NULL DEFAULT false,
    profiel JSONB CHECK (profiel IS NULL OR jsonb_typeof(profiel) = 'object'),
    geen_oordeel TEXT,
    sleutel UUID NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK ((score IS NULL) = (geen_oordeel IS NOT NULL)),
    UNIQUE (organization_id, sleutel),
    FOREIGN KEY (organization_id, proef_id) REFERENCES public.chef_proeven (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, portie_id) REFERENCES public.chef_porties (organization_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX chef_beoordelingen_eenmaal ON public.chef_beoordelingen (proef_id, portie_id, lower(proever));

CREATE TABLE public.chef_besluiten (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, product_id UUID NOT NULL, proef_id UUID UNIQUE,
    uitkomst TEXT NOT NULL CHECK (uitkomst IN ('door', 'aanpassen', 'alleen_vers', 'stoppen')),
    reden TEXT NOT NULL CHECK (btrim(reden) <> ''), volgende TEXT,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, product_id) REFERENCES public.chef_producten (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, proef_id) REFERENCES public.chef_proeven (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_besluiten_product ON public.chef_besluiten (organization_id, product_id);

CREATE TABLE public.chef_standen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, product_id UUID NOT NULL,
    onderdeel TEXT NOT NULL CHECK (onderdeel IN ('grondstof', 'bereiding', 'verpakking', 'eindgebruik', 'foutcorrectie')),
    stand INTEGER NOT NULL CHECK (stand BETWEEN 0 AND 3),
    reden TEXT NOT NULL CHECK (btrim(reden) <> ''),
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, product_id) REFERENCES public.chef_producten (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_standen_product ON public.chef_standen (organization_id, product_id, onderdeel, created_at DESC);

CREATE TABLE public.chef_controles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, versie_id UUID NOT NULL,
    soort TEXT NOT NULL CHECK (soort IN ('proces', 'houdbaarheid', 'allergenen', 'etiket', 'verpakking')),
    status TEXT NOT NULL CHECK (status IN ('goed', 'afgekeurd', 'ingetrokken')),
    onderbouwing TEXT NOT NULL CHECK (length(btrim(onderbouwing)) >= 10),
    beoordeeld_door TEXT NOT NULL CHECK (btrim(beoordeeld_door) <> ''),
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, versie_id) REFERENCES public.chef_versies (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_controles_versie ON public.chef_controles (organization_id, versie_id, soort, created_at DESC);
COMMENT ON TABLE public.chef_controles IS 'Laatste regel per soort telt; geen regel is open. Hangt aan de versie: een andere bak, saus of route is een nieuwe versie en begint dus weer open.';

CREATE TABLE public.chef_afwijkingen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, run_id UUID NOT NULL, portie_id UUID,
    fase TEXT NOT NULL, wat TEXT NOT NULL CHECK (btrim(wat) <> ''), verwacht TEXT,
    ernst TEXT NOT NULL CHECK (ernst IN ('klein', 'groot')),
    veiligheid BOOLEAN NOT NULL DEFAULT false, blokkeert BOOLEAN NOT NULL DEFAULT false,
    oorzaken JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(oorzaken) = 'array'),
    maatregel TEXT, sluiting TEXT, afgesloten_at TIMESTAMPTZ,
    sleutel UUID NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (NOT veiligheid OR blokkeert),
    CHECK (afgesloten_at IS NULL OR (btrim(coalesce(sluiting, '')) <> '' AND btrim(coalesce(maatregel, '')) <> '')),
    UNIQUE (organization_id, sleutel),
    FOREIGN KEY (organization_id, run_id) REFERENCES public.chef_runs (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, portie_id) REFERENCES public.chef_porties (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_afwijkingen_run ON public.chef_afwijkingen (organization_id, run_id);

CREATE TABLE public.chef_bronnen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    code TEXT NOT NULL CHECK (btrim(code) <> ''), versie INTEGER NOT NULL DEFAULT 1 CHECK (versie > 0),
    soort TEXT NOT NULL CHECK (soort IN ('recept', 'dossier', 'onderzoek', 'overheid', 'eigen', 'boek')),
    titel TEXT NOT NULL CHECK (btrim(titel) <> ''), auteur TEXT, url TEXT CHECK (url IS NULL OR url ~ '^https://'),
    geraadpleegd_op DATE, familie TEXT, inhoud_hash TEXT NOT NULL,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id), UNIQUE (organization_id, code, versie)
);

CREATE TABLE public.chef_passages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, bron_id UUID NOT NULL,
    nr INTEGER NOT NULL, vindplaats TEXT NOT NULL, tekst TEXT NOT NULL CHECK (btrim(tekst) <> ''),
    soort TEXT NOT NULL CHECK (soort IN ('B', 'H', 'M', 'S')),
    sterkte TEXT NOT NULL CHECK (sterkte IN ('groen', 'oranje', 'geen', 'officieel', 'eigen')),
    bevestigd BOOLEAN NOT NULL DEFAULT false,
    dier TEXT, bereiding TEXT, beperking TEXT, trefwoorden TEXT NOT NULL DEFAULT '',
    zoek TSVECTOR GENERATED ALWAYS AS (to_tsvector('pg_catalog.dutch'::regconfig, tekst || ' ' || trefwoorden || ' ' || vindplaats)) STORED,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, id), UNIQUE (bron_id, nr),
    CHECK (sterkte <> 'geen' OR soort = 'H'),
    FOREIGN KEY (organization_id, bron_id) REFERENCES public.chef_bronnen (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_passages_zoek ON public.chef_passages USING gin (zoek);
CREATE INDEX chef_passages_org ON public.chef_passages (organization_id);

CREATE TABLE public.chef_beweringen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL, product_id UUID NOT NULL, passage_id UUID NOT NULL,
    verhouding TEXT NOT NULL CHECK (verhouding IN ('steunt', 'beperkt', 'spreekt_tegen')),
    tekst TEXT NOT NULL CHECK (btrim(tekst) <> ''),
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, product_id) REFERENCES public.chef_producten (organization_id, id) ON DELETE CASCADE,
    FOREIGN KEY (organization_id, passage_id) REFERENCES public.chef_passages (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_beweringen_product ON public.chef_beweringen (organization_id, product_id);

CREATE TABLE public.chef_vragen (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product_id UUID, vraag TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('goed', 'afgekeurd', 'veiligheid', 'grens')),
    bewijs JSONB NOT NULL DEFAULT '[]', antwoord JSONB, keuring JSONB NOT NULL DEFAULT '[]',
    model TEXT, kosten_cent NUMERIC(10,4) NOT NULL DEFAULT 0, seconden NUMERIC(8,1),
    oordeel TEXT CHECK (oordeel IN ('goed', 'fout')), oordeel_tekst TEXT,
    door UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (organization_id, product_id) REFERENCES public.chef_producten (organization_id, id) ON DELETE CASCADE
);
CREATE INDEX chef_vragen_org ON public.chef_vragen (organization_id, created_at DESC);

-- ── Bewaking ────────────────────────────────────────────────────────────────
-- Alle functies hieronder draaien als eigenaar met een leeg zoekpad en zien dus elke
-- organisatie. Daarom kijkt elke functie eerst of het van dezelfde organisatie is.

/* Weg mag alleen als de hele organisatie weg is. */
CREATE FUNCTION public.chef_org_weg(p_org UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT NOT EXISTS (SELECT 1 FROM public.organizations WHERE id = p_org)
$$;

CREATE FUNCTION public.chef_vast() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'DELETE' AND public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Dit ligt vast en verandert niet meer. Verbeter het met een nieuwe regel.' USING ERRCODE = 'P0001';
END $$;

/* Wie en wanneer komen van de server, nooit uit de invoer. */
CREATE FUNCTION public.chef_stempel() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    NEW.door := coalesce(auth.uid(), NEW.door);
    NEW.created_at := clock_timestamp();
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_product_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.component_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.components WHERE id = NEW.component_id AND organization_id = NEW.organization_id) THEN
        RAISE EXCEPTION 'Dit component is niet gevonden.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.gerecht_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.gerechten WHERE id = NEW.gerecht_id AND organization_id = NEW.organization_id) THEN
        RAISE EXCEPTION 'Dit gerecht is niet gevonden.' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.organization_id <> OLD.organization_id THEN RAISE EXCEPTION 'De organisatie ligt vast.' USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_versie_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_laatste RECORD;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'concept' OR public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Een vastgelegde versie kan niet weg.' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'INSERT' THEN
        PERFORM 1 FROM public.chef_producten WHERE id = NEW.product_id AND organization_id = NEW.organization_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Dit product is niet gevonden.' USING ERRCODE = 'P0001'; END IF;
        IF EXISTS (SELECT 1 FROM public.chef_versies WHERE product_id = NEW.product_id AND status = 'concept') THEN
            RAISE EXCEPTION 'Er staat al een concept open. Maak dat eerst af.' USING ERRCODE = 'P0001';
        END IF;
        SELECT id, nummer INTO v_laatste FROM public.chef_versies WHERE product_id = NEW.product_id ORDER BY nummer DESC LIMIT 1;
        NEW.nummer := coalesce(v_laatste.nummer, 0) + 1;
        NEW.vorige_id := v_laatste.id;
        NEW.status := 'concept'; NEW.vastgelegd_at := NULL;
        IF NEW.nummer > 1 AND btrim(coalesce(NEW.reden, '')) = '' THEN
            RAISE EXCEPTION 'Zeg erbij waarom er een nieuwe versie komt.' USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
    END IF;
    IF OLD.status = 'vastgelegd' THEN RAISE EXCEPTION 'Deze versie ligt vast. Maak een nieuwe versie.' USING ERRCODE = 'P0001'; END IF;
    IF (NEW.id, NEW.organization_id, NEW.product_id, NEW.nummer) IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.product_id, OLD.nummer)
       OR NEW.vorige_id IS DISTINCT FROM OLD.vorige_id THEN
        RAISE EXCEPTION 'Nummer en herkomst van een versie liggen vast.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status = 'vastgelegd' THEN
        IF NOT EXISTS (SELECT 1 FROM public.chef_versieregels WHERE versie_id = NEW.id) THEN
            RAISE EXCEPTION 'Er staat nog geen enkele regel in deze versie.' USING ERRCODE = 'P0001';
        END IF;
        NEW.vastgelegd_at := clock_timestamp();
    ELSE NEW.vastgelegd_at := NULL;
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_versieregel_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_status TEXT; v_rij public.chef_versieregels := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
    IF TG_OP = 'DELETE' AND public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
    IF TG_OP = 'UPDATE' AND (NEW.versie_id, NEW.organization_id) IS DISTINCT FROM (OLD.versie_id, OLD.organization_id) THEN
        RAISE EXCEPTION 'Een regel hoort bij één versie.' USING ERRCODE = 'P0001';
    END IF;
    SELECT status INTO v_status FROM public.chef_versies WHERE id = v_rij.versie_id AND organization_id = v_rij.organization_id FOR SHARE;
    IF v_status = 'vastgelegd' THEN RAISE EXCEPTION 'Deze versie ligt vast. Maak een nieuwe versie.' USING ERRCODE = 'P0001'; END IF;
    IF TG_OP <> 'DELETE' AND NEW.component_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.components WHERE id = NEW.component_id AND organization_id = NEW.organization_id) THEN
        RAISE EXCEPTION 'Dit component is niet gevonden.' USING ERRCODE = 'P0001';
    END IF;
    RETURN v_rij;
END $$;

CREATE FUNCTION public.chef_run_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v RECORD; n INTEGER;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Een partij kan niet weg; trek hem in.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.materieel_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.materieel WHERE id = NEW.materieel_id AND organization_id = NEW.organization_id) AND TG_OP = 'INSERT' THEN
        RAISE EXCEPTION 'Dit apparaat is niet gevonden.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.productie_partij_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.productie_partij_id IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.productie_partijen WHERE id = NEW.productie_partij_id AND organization_id = NEW.organization_id) THEN
        RAISE EXCEPTION 'Deze productiepartij is niet gevonden.' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'INSERT' THEN
        SELECT s.status, s.product_id, p.naam INTO v FROM public.chef_versies s JOIN public.chef_producten p ON p.id = s.product_id
         WHERE s.id = NEW.versie_id AND s.organization_id = NEW.organization_id;
        IF v.status IS DISTINCT FROM 'vastgelegd' THEN RAISE EXCEPTION 'Leg eerst de versie vast; daarna kun je een partij starten.' USING ERRCODE = 'P0001'; END IF;
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chef-run-' || NEW.organization_id::text, 0));
        NEW.nummer := CASE WHEN NEW.is_fictief THEN 'OEFEN-' ELSE 'CH-' END || to_char(NEW.dag, 'YYYYMMDD') || '-';
        SELECT count(*) + 1 INTO n FROM public.chef_runs WHERE organization_id = NEW.organization_id AND nummer LIKE NEW.nummer || '%';
        NEW.nummer := NEW.nummer || lpad(n::text, 2, '0');
        NEW.status := 'bezig'; NEW.ingetrokken_reden := NULL;
        RETURN NEW;
    END IF;
    IF OLD.status = 'ingetrokken' THEN RAISE EXCEPTION 'Deze partij is ingetrokken.' USING ERRCODE = 'P0001'; END IF;
    IF OLD.status = 'klaar' AND NEW.status = 'bezig' THEN RAISE EXCEPTION 'Deze partij is al klaar.' USING ERRCODE = 'P0001'; END IF;
    IF NEW.status <> 'ingetrokken' THEN NEW.ingetrokken_reden := NULL; END IF;
    IF OLD.productie_partij_id IS NOT NULL AND NEW.productie_partij_id IS DISTINCT FROM OLD.productie_partij_id
       OR (to_jsonb(NEW) - 'status' - 'ingetrokken_reden' - 'productie_partij_id') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'ingetrokken_reden' - 'productie_partij_id') THEN
        RAISE EXCEPTION 'De start van een partij ligt vast.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;

/* Staat er iets open dat onveilig kan zijn, of is er een partij ingetrokken, waar deze bakjes (ook verder terug) uit komen? */
CREATE FUNCTION public.chef_proef_dicht(p_proef UUID) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH RECURSIVE op(id) AS (
        SELECT run_id FROM public.chef_porties WHERE proef_id = p_proef
        UNION
        SELECT coalesce(a.van_run_id, p.run_id) FROM op JOIN public.chef_afstamming a ON a.naar_run_id = op.id LEFT JOIN public.chef_porties p ON p.id = a.van_portie_id
    )
    SELECT EXISTS (SELECT 1 FROM op JOIN public.chef_afwijkingen w ON w.run_id = op.id WHERE w.veiligheid AND w.afgesloten_at IS NULL)
        OR EXISTS (SELECT 1 FROM op JOIN public.chef_runs r ON r.id = op.id WHERE r.status = 'ingetrokken')
$$;

CREATE FUNCTION public.chef_proef_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_compleet BOOLEAN;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Een proef kan niet weg; stop hem.' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'INSERT' THEN
        NEW.status := 'concept'; NEW.gestart_at := NULL; NEW.onthuld_at := NULL;
        RETURN NEW;
    END IF;
    IF OLD.status <> 'concept' AND (to_jsonb(NEW) - 'status' - 'status_reden') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'status_reden')
       OR (NEW.id, NEW.organization_id, NEW.product_id, NEW.is_fictief) IS DISTINCT FROM (OLD.id, OLD.organization_id, OLD.product_id, OLD.is_fictief) THEN
        RAISE EXCEPTION 'De proef is gestart en ligt vast.' USING ERRCODE = 'P0001';
    END IF;
    NEW.gestart_at := OLD.gestart_at; NEW.onthuld_at := OLD.onthuld_at;
    IF NEW.status = OLD.status OR NEW.status = 'besloten' THEN NEW.status_reden := OLD.status_reden; END IF;
    IF NEW.status = OLD.status THEN RETURN NEW; END IF;
    IF OLD.status = 'concept' AND NEW.status = 'bezig' THEN
        IF public.chef_proef_dicht(NEW.id) THEN RAISE EXCEPTION 'Niet proeven: er staat iets open dat onveilig kan zijn, of een partij is ingetrokken.' USING ERRCODE = 'P0001'; END IF;
        IF (SELECT count(DISTINCT variant_id) FROM public.chef_sleutels WHERE proef_id = NEW.id) < 2
           OR (SELECT count(*) FROM public.chef_varianten WHERE proef_id = NEW.id) <> (SELECT count(DISTINCT variant_id) FROM public.chef_sleutels WHERE proef_id = NEW.id) THEN
            RAISE EXCEPTION 'Maak eerst voor elke variant minstens één bakje.' USING ERRCODE = 'P0001';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.chef_voorspellingen WHERE proef_id = NEW.id AND wie = 'mathijs') THEN
            RAISE EXCEPTION 'Schrijf eerst op wat je verwacht.' USING ERRCODE = 'P0001';
        END IF;
        NEW.gestart_at := clock_timestamp();
    ELSIF OLD.status = 'bezig' AND NEW.status = 'onthuld' THEN
        -- Compleet: er is geproefd, en elke proever heeft van elke variant een bakje gehad.
        SELECT count(*) > 0 AND bool_and(n >= (SELECT count(*) FROM public.chef_varianten WHERE proef_id = NEW.id)) INTO v_compleet
          FROM (SELECT lower(b.proever), count(DISTINCT s.variant_id) AS n FROM public.chef_beoordelingen b
                  JOIN public.chef_sleutels s ON s.portie_id = b.portie_id WHERE b.proef_id = NEW.id GROUP BY 1) x;
        IF NOT v_compleet AND btrim(coalesce(NEW.status_reden, '')) = '' THEN
            RAISE EXCEPTION 'Nog niet iedereen heeft alles geproefd. Zeg erbij waarom je toch onthult.' USING ERRCODE = 'P0001';
        END IF;
        NEW.onthuld_at := clock_timestamp();
    ELSIF OLD.status = 'onthuld' AND NEW.status = 'besloten' THEN
        IF NOT EXISTS (SELECT 1 FROM public.chef_besluiten WHERE proef_id = NEW.id) THEN RAISE EXCEPTION 'Er is nog geen besluit.' USING ERRCODE = 'P0001'; END IF;
    ELSIF OLD.status IN ('concept', 'bezig') AND NEW.status = 'gestopt' THEN
        IF btrim(coalesce(NEW.status_reden, '')) = '' THEN RAISE EXCEPTION 'Zeg erbij waarom de proef stopt.' USING ERRCODE = 'P0001'; END IF;
    ELSE
        RAISE EXCEPTION 'Deze stap kan nu niet.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_variant_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_status TEXT; v_rij public.chef_varianten := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
    IF TG_OP = 'DELETE' AND public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
    IF TG_OP = 'UPDATE' AND (NEW.proef_id, NEW.organization_id) IS DISTINCT FROM (OLD.proef_id, OLD.organization_id) THEN
        RAISE EXCEPTION 'Een variant hoort bij één proef.' USING ERRCODE = 'P0001';
    END IF;
    SELECT status INTO v_status FROM public.chef_proeven WHERE id = v_rij.proef_id AND organization_id = v_rij.organization_id FOR SHARE;
    IF v_status IS DISTINCT FROM 'concept' OR EXISTS (SELECT 1 FROM public.chef_sleutels WHERE proef_id = v_rij.proef_id) THEN
        RAISE EXCEPTION 'De bakjes zijn al verdeeld; de varianten liggen vast.' USING ERRCODE = 'P0001';
    END IF;
    RETURN v_rij;
END $$;

CREATE FUNCTION public.chef_portie_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Een bakje kan niet weg.' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.bestemming IS NOT NULL OR (to_jsonb(NEW) - 'bestemming' - 'bestemming_at') IS DISTINCT FROM (to_jsonb(OLD) - 'bestemming' - 'bestemming_at') THEN
        RAISE EXCEPTION 'Dit bakje ligt vast.' USING ERRCODE = 'P0001';
    END IF;
    NEW.bestemming_at := clock_timestamp();
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_meting_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_run RECORD; v_oud public.chef_metingen; v_er_is NUMERIC; v_door NUMERIC; v_bakjes NUMERIC;
BEGIN
    SELECT status, is_fictief INTO v_run FROM public.chef_runs WHERE id = NEW.run_id AND organization_id = NEW.organization_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Deze partij is niet gevonden.' USING ERRCODE = 'P0001'; END IF;
    IF v_run.status = 'ingetrokken' THEN RAISE EXCEPTION 'Deze partij is ingetrokken.' USING ERRCODE = 'P0001'; END IF;
    NEW.is_fictief := v_run.is_fictief;
    IF NEW.portie_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chef_porties WHERE id = NEW.portie_id AND run_id = NEW.run_id) THEN
        RAISE EXCEPTION 'Dit bakje hoort bij een andere partij.' USING ERRCODE = 'P0001';
    END IF;
    IF (NEW.moment IN ('vullen', 'voor_opwarmen', 'na_opwarmen', 'uitgelekt')) <> (NEW.portie_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Dit moment past hier niet.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.grootheid IS DISTINCT FROM (CASE WHEN NEW.moment = 'kern' THEN 'temperatuur' WHEN NEW.moment IN ('gemaakt', 'afgekeurd') THEN 'aantal'
        WHEN NEW.moment IN ('grondstof', 'arbeid', 'energie', 'verpakking_stuk') THEN 'bedrag' ELSE 'gewicht' END) THEN
        RAISE EXCEPTION 'Deze maat past niet bij dit moment.' USING ERRCODE = 'P0001';
    END IF;
    NEW.waarde := NEW.getal * CASE WHEN NEW.eenheid = 'kg' THEN 1000 ELSE 1 END;
    NEW.netto_gram := NULL;
    IF NEW.grootheid = 'gewicht' THEN
        IF NEW.bruto_netto = 'netto' THEN NEW.tarra_gram := NULL; NEW.netto_gram := NEW.waarde;
        ELSIF NEW.tarra_gram IS NOT NULL THEN
            IF NEW.tarra_gram > NEW.waarde THEN RAISE EXCEPTION 'De lege bak is zwaarder dan het geheel.' USING ERRCODE = 'P0001'; END IF;
            NEW.netto_gram := NEW.waarde - NEW.tarra_gram;
        END IF;
    ELSE NEW.bruto_netto := NULL; NEW.tarra_gram := NULL;
    END IF;
    IF NEW.herstelt_id IS NOT NULL THEN
        SELECT * INTO v_oud FROM public.chef_metingen WHERE id = NEW.herstelt_id AND organization_id = NEW.organization_id;
        IF (v_oud.run_id, v_oud.portie_id, v_oud.moment) IS DISTINCT FROM (NEW.run_id, NEW.portie_id, NEW.moment) THEN
            RAISE EXCEPTION 'Een verbetering hoort bij dezelfde weging.' USING ERRCODE = 'P0001';
        END IF;
    ELSE
        -- Eén gewicht per moment. Een tweede is een verbetering, met reden. De kern mag vaker.
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chef-meting-' || NEW.run_id::text || coalesce(NEW.portie_id::text, '') || NEW.moment, 0));
        IF NEW.moment <> 'kern' AND NOT EXISTS (SELECT 1 FROM public.chef_metingen WHERE organization_id = NEW.organization_id AND sleutel = NEW.sleutel)
           AND EXISTS (SELECT 1 FROM public.chef_metingen WHERE run_id = NEW.run_id AND portie_id IS NOT DISTINCT FROM NEW.portie_id AND moment = NEW.moment) THEN
            RAISE EXCEPTION 'Dit is al ingevuld. Verbeter de eerste invoer, met een reden.' USING ERRCODE = 'P0001';
        END IF;
    END IF;
    -- Wat al naar een andere partij ging kan niet ook nog in een bakje. Zelfde slot als de afstamming, dus ook tegelijk niet.
    IF NEW.moment = 'vullen' AND NOT EXISTS (SELECT 1 FROM public.chef_metingen WHERE organization_id = NEW.organization_id AND sleutel = NEW.sleutel) THEN
        PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chef-afstamming-' || NEW.organization_id::text, 0));
        SELECT coalesce(sum(gram), 0) INTO v_door FROM public.chef_afstamming WHERE van_run_id = NEW.run_id;
        IF v_door > 0 THEN
            IF NEW.netto_gram IS NULL THEN RAISE EXCEPTION 'Vul ook het gewicht van de lege bak in. Een deel van deze partij ging al ergens anders in.' USING ERRCODE = 'P0001'; END IF;
            SELECT sum(netto_gram) FILTER (WHERE moment IN ('gaar', 'jus', 'saus_erbij')), coalesce(sum(netto_gram) FILTER (WHERE moment = 'vullen'), 0) INTO v_er_is, v_bakjes
              FROM public.chef_metingen m WHERE m.run_id = NEW.run_id AND m.id IS DISTINCT FROM NEW.herstelt_id AND NOT EXISTS (SELECT 1 FROM public.chef_metingen h WHERE h.herstelt_id = m.id);
            IF v_door + v_bakjes + NEW.netto_gram > v_er_is THEN
                RAISE EXCEPTION 'Er gaat meer in bakjes dan er is: nog % gram over. Kwam er saus of iets anders bij? Weeg dat eerst als saus erbij.', greatest(round(v_er_is - v_door - v_bakjes), 0) USING ERRCODE = 'P0001';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_afstamming_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_bron UUID; v_er_is NUMERIC; v_weg NUMERIC;
BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('chef-afstamming-' || NEW.organization_id::text, 0));
    v_bron := coalesce(NEW.van_run_id, (SELECT run_id FROM public.chef_porties WHERE id = NEW.van_portie_id AND organization_id = NEW.organization_id));
    IF (SELECT count(*) FROM public.chef_runs WHERE organization_id = NEW.organization_id AND id IN (v_bron, NEW.naar_run_id)) < (CASE WHEN v_bron = NEW.naar_run_id THEN 1 ELSE 2 END) THEN
        RAISE EXCEPTION 'Deze partij is niet gevonden.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.chef_runs a JOIN public.chef_runs b ON b.id = NEW.naar_run_id WHERE a.id = v_bron AND a.is_fictief <> b.is_fictief) THEN
        RAISE EXCEPTION 'Oefenpartijen en echte partijen gaan niet door elkaar.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.chef_runs WHERE id = v_bron AND status = 'ingetrokken') THEN
        RAISE EXCEPTION 'Die partij is ingetrokken en mag nergens meer in.' USING ERRCODE = 'P0001';
    END IF;
    IF v_bron = NEW.naar_run_id OR EXISTS (
        WITH RECURSIVE op(id) AS (
            SELECT v_bron
            UNION
            SELECT coalesce(a.van_run_id, p.run_id) FROM op JOIN public.chef_afstamming a ON a.naar_run_id = op.id LEFT JOIN public.chef_porties p ON p.id = a.van_portie_id
        ) SELECT 1 FROM op WHERE id = NEW.naar_run_id) THEN
        RAISE EXCEPTION 'Een partij kan niet uit zichzelf komen.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.van_portie_id IS NOT NULL THEN
        SELECT netto_gram INTO v_er_is FROM public.chef_metingen m WHERE m.portie_id = NEW.van_portie_id AND m.moment = 'vullen' AND NOT EXISTS (SELECT 1 FROM public.chef_metingen h WHERE h.herstelt_id = m.id);
        SELECT coalesce(sum(gram), 0) INTO v_weg FROM public.chef_afstamming WHERE van_portie_id = NEW.van_portie_id;
    ELSE
        SELECT sum(netto_gram) INTO v_er_is FROM public.chef_metingen m WHERE m.run_id = NEW.van_run_id AND m.moment IN ('gaar', 'jus', 'saus_erbij') AND NOT EXISTS (SELECT 1 FROM public.chef_metingen h WHERE h.herstelt_id = m.id);
        IF EXISTS (SELECT 1 FROM public.chef_metingen m WHERE m.run_id = NEW.van_run_id AND m.moment = 'vullen' AND m.netto_gram IS NULL AND NOT EXISTS (SELECT 1 FROM public.chef_metingen h WHERE h.herstelt_id = m.id)) THEN
            RAISE EXCEPTION 'Van een bakje is het gewicht van de lege bak nog niet bekend. Vul dat eerst in.' USING ERRCODE = 'P0001';
        END IF;
        -- Wat al in bakjes zit is ook weg uit de partij; anders telt hetzelfde vlees twee keer.
        SELECT (SELECT coalesce(sum(gram), 0) FROM public.chef_afstamming WHERE van_run_id = NEW.van_run_id)
             + (SELECT coalesce(sum(netto_gram), 0) FROM public.chef_metingen m WHERE m.run_id = NEW.van_run_id AND m.moment = 'vullen' AND NOT EXISTS (SELECT 1 FROM public.chef_metingen h WHERE h.herstelt_id = m.id)) INTO v_weg;
    END IF;
    IF v_er_is IS NULL THEN RAISE EXCEPTION 'Weeg eerst de partij waar dit uit komt.' USING ERRCODE = 'P0001'; END IF;
    IF v_weg + NEW.gram > v_er_is THEN RAISE EXCEPTION 'Er gaat meer uit dan er is: nog % gram over. Kwam er saus of iets anders bij? Weeg dat eerst als saus erbij.', greatest(round(v_er_is - v_weg), 0) USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_voorspelling_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM 1 FROM public.chef_proeven WHERE id = NEW.proef_id AND organization_id = NEW.organization_id AND status = 'concept' FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'De proef loopt al. Een verwachting achteraf telt niet.' USING ERRCODE = 'P0001'; END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_beoordeling_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v RECORD;
BEGIN
    SELECT status, schaal INTO v FROM public.chef_proeven WHERE id = NEW.proef_id AND organization_id = NEW.organization_id FOR SHARE;
    IF v.status IS DISTINCT FROM 'bezig' THEN RAISE EXCEPTION 'Er wordt nu niet geproefd.' USING ERRCODE = 'P0001'; END IF;
    IF public.chef_proef_dicht(NEW.proef_id) THEN RAISE EXCEPTION 'Niet proeven: er staat iets open dat onveilig kan zijn, of een partij is ingetrokken.' USING ERRCODE = 'P0001'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.chef_porties WHERE id = NEW.portie_id AND proef_id = NEW.proef_id) THEN
        RAISE EXCEPTION 'Dit bakje hoort niet bij deze proef.' USING ERRCODE = 'P0001';
    END IF;
    NEW.schaal := v.schaal; NEW.proever := btrim(NEW.proever);
    IF NEW.score IS NOT NULL AND NOT (CASE v.schaal WHEN 'nul-zes@1' THEN NEW.score BETWEEN 0 AND 6 WHEN 'nul-vijf@1' THEN NEW.score BETWEEN 0 AND 5 ELSE NEW.score BETWEEN 1 AND 5 END) THEN
        RAISE EXCEPTION 'Dit cijfer past niet op de schaal.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_besluit_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.proef_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chef_proeven WHERE id = NEW.proef_id AND organization_id = NEW.organization_id AND product_id = NEW.product_id AND status = 'onthuld') THEN
        RAISE EXCEPTION 'Een besluit komt na het onthullen.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;
CREATE FUNCTION public.chef_besluit_na() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.proef_id IS NOT NULL THEN UPDATE public.chef_proeven SET status = 'besloten' WHERE id = NEW.proef_id; END IF;
    RETURN NULL;
END $$;

/* Stand 2 en 3 verdien je met eigen proeven: 2 na één besluit, 3 na proeven op minstens twee productiedagen. */
CREATE FUNCTION public.chef_stand_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_dagen INTEGER;
BEGIN
    IF NEW.stand >= 2 THEN
        SELECT count(DISTINCT r.dag) INTO v_dagen FROM public.chef_proeven p JOIN public.chef_porties t ON t.proef_id = p.id JOIN public.chef_runs r ON r.id = t.run_id
         WHERE p.product_id = NEW.product_id AND p.organization_id = NEW.organization_id AND p.status = 'besloten' AND NOT p.is_fictief AND NOT r.is_fictief;
        IF v_dagen < NEW.stand - 1 THEN
            RAISE EXCEPTION '%', CASE WHEN NEW.stand = 2 THEN 'Dit kan pas na een eigen proef met een besluit.' ELSE 'Dit kan pas na proeven op minstens twee productiedagen.' END USING ERRCODE = 'P0001';
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_controle_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v RECORD;
BEGIN
    SELECT status, verpakking, route, kanaal INTO v FROM public.chef_versies WHERE id = NEW.versie_id AND organization_id = NEW.organization_id;
    IF v.status IS DISTINCT FROM 'vastgelegd' THEN RAISE EXCEPTION 'Leg eerst de versie vast.' USING ERRCODE = 'P0001'; END IF;
    IF NEW.status = 'goed' THEN
        IF btrim(coalesce(v.verpakking, '')) = '' OR btrim(coalesce(v.route, '')) = '' OR btrim(coalesce(v.kanaal, '')) = '' THEN
            RAISE EXCEPTION 'In deze versie ontbreekt de verpakking, de route of het verkoopkanaal.' USING ERRCODE = 'P0001';
        END IF;
        IF NEW.soort IN ('allergenen', 'etiket') AND EXISTS (SELECT 1 FROM public.chef_versieregels WHERE versie_id = NEW.versie_id AND NOT etiket_gelezen) THEN
            RAISE EXCEPTION 'Van minstens één ingrediënt is het etiket nog niet gelezen.' USING ERRCODE = 'P0001';
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION public.chef_afwijking_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Een afwijking kan niet weg.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.portie_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.chef_porties WHERE id = NEW.portie_id AND run_id = NEW.run_id) THEN
        RAISE EXCEPTION 'Dit bakje hoort bij een andere partij.' USING ERRCODE = 'P0001';
    END IF;
    IF TG_OP = 'INSERT' THEN NEW.afgesloten_at := NULL; NEW.sluiting := NULL; RETURN NEW; END IF;
    IF OLD.afgesloten_at IS NOT NULL OR (to_jsonb(NEW) - 'oorzaken' - 'maatregel' - 'sluiting' - 'afgesloten_at') IS DISTINCT FROM (to_jsonb(OLD) - 'oorzaken' - 'maatregel' - 'sluiting' - 'afgesloten_at') THEN
        RAISE EXCEPTION 'De melding zelf ligt vast.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.afgesloten_at IS NOT NULL THEN NEW.afgesloten_at := clock_timestamp(); END IF;
    RETURN NEW;
END $$;

/* Van een vraag verandert alleen het oordeel van Mathijs, één keer. */
CREATE FUNCTION public.chef_vraag_bewaken() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF public.chef_org_weg(OLD.organization_id) THEN RETURN OLD; END IF;
        RAISE EXCEPTION 'Een vraag kan niet weg.' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.oordeel IS NOT NULL OR (to_jsonb(NEW) - 'oordeel' - 'oordeel_tekst') IS DISTINCT FROM (to_jsonb(OLD) - 'oordeel' - 'oordeel_tekst') THEN
        RAISE EXCEPTION 'Dit antwoord ligt vast.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;

-- De volgorde van triggers is alfabetisch: eerst de stempel, dan de bewaking.
DO $$
DECLARE t TEXT; f TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['producten','versies','versieregels','runs','proeven','varianten','porties','afstamming','metingen','voorspellingen','beoordelingen','besluiten','standen','controles','afwijkingen','bronnen','passages','beweringen','vragen'] LOOP
        EXECUTE format('CREATE TRIGGER a_stempel BEFORE INSERT ON public.chef_%s FOR EACH ROW EXECUTE FUNCTION public.chef_stempel()', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['sleutels','afstamming','metingen','voorspellingen','beoordelingen','besluiten','standen','controles','bronnen','passages','beweringen'] LOOP
        EXECUTE format('CREATE TRIGGER z_vast BEFORE UPDATE OR DELETE ON public.chef_%s FOR EACH ROW EXECUTE FUNCTION public.chef_vast()', t);
    END LOOP;
END $$;
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE ON public.chef_producten FOR EACH ROW EXECUTE FUNCTION public.chef_product_bewaken();
CREATE TRIGGER z_vast BEFORE DELETE ON public.chef_producten FOR EACH ROW EXECUTE FUNCTION public.chef_vast();
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE OR DELETE ON public.chef_versies FOR EACH ROW EXECUTE FUNCTION public.chef_versie_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE OR DELETE ON public.chef_versieregels FOR EACH ROW EXECUTE FUNCTION public.chef_versieregel_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE OR DELETE ON public.chef_runs FOR EACH ROW EXECUTE FUNCTION public.chef_run_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE OR DELETE ON public.chef_proeven FOR EACH ROW EXECUTE FUNCTION public.chef_proef_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE OR DELETE ON public.chef_varianten FOR EACH ROW EXECUTE FUNCTION public.chef_variant_bewaken();
CREATE TRIGGER b_bewaken BEFORE UPDATE OR DELETE ON public.chef_porties FOR EACH ROW EXECUTE FUNCTION public.chef_portie_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_metingen FOR EACH ROW EXECUTE FUNCTION public.chef_meting_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_afstamming FOR EACH ROW EXECUTE FUNCTION public.chef_afstamming_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_voorspellingen FOR EACH ROW EXECUTE FUNCTION public.chef_voorspelling_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_beoordelingen FOR EACH ROW EXECUTE FUNCTION public.chef_beoordeling_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_besluiten FOR EACH ROW EXECUTE FUNCTION public.chef_besluit_bewaken();
CREATE TRIGGER c_na AFTER INSERT ON public.chef_besluiten FOR EACH ROW EXECUTE FUNCTION public.chef_besluit_na();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_standen FOR EACH ROW EXECUTE FUNCTION public.chef_stand_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT ON public.chef_controles FOR EACH ROW EXECUTE FUNCTION public.chef_controle_bewaken();
CREATE TRIGGER b_bewaken BEFORE INSERT OR UPDATE OR DELETE ON public.chef_afwijkingen FOR EACH ROW EXECUTE FUNCTION public.chef_afwijking_bewaken();
CREATE TRIGGER b_bewaken BEFORE UPDATE OR DELETE ON public.chef_vragen FOR EACH ROW EXECUTE FUNCTION public.chef_vraag_bewaken();

-- ── Functies voor de app ────────────────────────────────────────────────────
CREATE FUNCTION public.chef_mijn(p_org UUID) RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF p_org IS NULL OR NOT EXISTS (SELECT 1 FROM private.user_org_ids() AS o(id) WHERE o.id = p_org) THEN
        RAISE EXCEPTION 'Niet gevonden.' USING ERRCODE = '42501';
    END IF;
END $$;

/* Bakjes maken met codes zonder betekenis. p_verdeling: [{"variant_id": "...", "aantal": 6}], of [{"aantal": 12}] zonder proef.
   Twee keer dezelfde sleutel geeft dezelfde bakjes. */
CREATE FUNCTION public.chef_porties_maken(p_run UUID, p_proef UUID, p_verdeling JSONB, p_sleutel UUID) RETURNS SETOF public.chef_porties
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_run public.chef_runs; v_proef public.chef_proeven; v_totaal INTEGER; v_start INTEGER; d RECORD; v_codes TEXT[]; v_i INTEGER := 0; v_id UUID;
BEGIN
    SELECT * INTO v_run FROM public.chef_runs WHERE id = p_run;
    PERFORM public.chef_mijn(v_run.organization_id);
    PERFORM 1 FROM public.chef_runs WHERE id = p_run FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.chef_porties WHERE organization_id = v_run.organization_id AND sleutel = p_sleutel) THEN
        RETURN QUERY SELECT * FROM public.chef_porties WHERE organization_id = v_run.organization_id AND sleutel = p_sleutel ORDER BY volgnummer;
        RETURN;
    END IF;
    SELECT status INTO v_run.status FROM public.chef_runs WHERE id = p_run;
    IF v_run.status = 'ingetrokken' THEN RAISE EXCEPTION 'Deze partij is ingetrokken.' USING ERRCODE = 'P0001'; END IF;
    IF p_proef IS NOT NULL THEN
        SELECT * INTO v_proef FROM public.chef_proeven WHERE id = p_proef AND organization_id = v_run.organization_id FOR UPDATE;
        IF v_proef.status IS DISTINCT FROM 'concept' THEN RAISE EXCEPTION 'Deze proef is al gestart.' USING ERRCODE = 'P0001'; END IF;
        IF v_proef.is_fictief <> v_run.is_fictief THEN RAISE EXCEPTION 'Oefenpartijen en echte proeven gaan niet door elkaar.' USING ERRCODE = 'P0001'; END IF;
        IF NOT EXISTS (SELECT 1 FROM public.chef_versies v WHERE v.id = v_run.versie_id AND v.product_id = v_proef.product_id) THEN
            RAISE EXCEPTION 'Deze partij is van een ander product.' USING ERRCODE = 'P0001';
        END IF;
    END IF;
    IF jsonb_typeof(p_verdeling) IS DISTINCT FROM 'array' OR EXISTS (SELECT 1 FROM jsonb_to_recordset(p_verdeling) AS x(variant_id UUID, aantal INTEGER)
        WHERE coalesce(x.aantal, 0) < 1 OR (x.variant_id IS NULL) <> (p_proef IS NULL)) THEN
        RAISE EXCEPTION 'Vul per variant een aantal bakjes in.' USING ERRCODE = 'P0001';
    END IF;
    SELECT sum(x.aantal) INTO v_totaal FROM jsonb_to_recordset(p_verdeling) AS x(aantal INTEGER);
    SELECT coalesce(max(volgnummer), 0) INTO v_start FROM public.chef_porties WHERE run_id = p_run;
    IF v_totaal IS NULL OR v_totaal + v_start > 300 THEN RAISE EXCEPTION 'Hooguit 300 bakjes per partij.' USING ERRCODE = 'P0001'; END IF;
    SELECT array_agg(c) INTO v_codes FROM (SELECT g::text AS c FROM generate_series(100, 999) g
        WHERE NOT EXISTS (SELECT 1 FROM public.chef_porties p WHERE p.code = g::text AND (p.run_id = p_run OR p.proef_id = p_proef)) ORDER BY random() LIMIT v_totaal) k;
    IF coalesce(array_length(v_codes, 1), 0) < v_totaal THEN RAISE EXCEPTION 'Er zijn geen vrije codes meer.' USING ERRCODE = 'P0001'; END IF;
    -- Willekeurige volgorde: anders verraadt het volgnummer de variant.
    FOR d IN SELECT x.variant_id FROM jsonb_to_recordset(p_verdeling) AS x(variant_id UUID, aantal INTEGER), generate_series(1, x.aantal) ORDER BY random() LOOP
        v_i := v_i + 1;
        INSERT INTO public.chef_porties (organization_id, run_id, proef_id, volgnummer, code, sleutel)
        VALUES (v_run.organization_id, p_run, p_proef, v_start + v_i, v_codes[v_i], p_sleutel) RETURNING id INTO v_id;
        IF p_proef IS NOT NULL THEN
            INSERT INTO public.chef_sleutels (portie_id, organization_id, proef_id, variant_id) VALUES (v_id, v_run.organization_id, p_proef, d.variant_id);
        END IF;
    END LOOP;
    RETURN QUERY SELECT * FROM public.chef_porties WHERE organization_id = v_run.organization_id AND sleutel = p_sleutel ORDER BY volgnummer;
END $$;

/* Welke code is welke variant. Bij het inpakken en na het onthullen wel, tijdens het proeven niet. */
CREATE FUNCTION public.chef_sleutel(p_proef UUID) RETURNS TABLE (portie_id UUID, code TEXT, variant_id UUID, letter TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.chef_proeven;
BEGIN
    SELECT * INTO v FROM public.chef_proeven WHERE id = p_proef;
    PERFORM public.chef_mijn(v.organization_id);
    -- Een gestopte proef blijft dicht als er al geproefd was, tot er een reden is; die eist de bewaking al.
    IF v.status = 'bezig' THEN RETURN; END IF;
    RETURN QUERY SELECT s.portie_id, p.code, s.variant_id, a.letter FROM public.chef_sleutels s JOIN public.chef_porties p ON p.id = s.portie_id
        JOIN public.chef_varianten a ON a.id = s.variant_id WHERE s.proef_id = p_proef ORDER BY p.volgnummer;
END $$;

/* Welke bakjes proeft deze proever, in welke volgorde. Elke volgende proever begint bij een andere variant.
   Welke dat bij de eerste is, volgt uit de geheime sleutel: zonder die is de volgorde niet te voorspellen.
   Geeft alleen codes: wie dit leest weet niet welke variant het is. */
CREATE FUNCTION public.chef_presentatie(p_proef UUID, p_proever TEXT) RETURNS TABLE (volgorde INTEGER, portie_id UUID, code TEXT, gedaan BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.chef_proeven; v_nr INTEGER; v_k INTEGER; v_geheim TEXT;
BEGIN
    SELECT * INTO v FROM public.chef_proeven WHERE id = p_proef;
    PERFORM public.chef_mijn(v.organization_id);
    IF v.status <> 'bezig' THEN RETURN; END IF;
    IF public.chef_proef_dicht(p_proef) THEN RAISE EXCEPTION 'Niet proeven: er staat iets open dat onveilig kan zijn, of een partij is ingetrokken.' USING ERRCODE = 'P0001'; END IF;
    SELECT md5(string_agg(s.portie_id::text || s.variant_id::text, '' ORDER BY s.portie_id)) INTO v_geheim FROM public.chef_sleutels s WHERE s.proef_id = p_proef;
    -- Het hoeveelste gezicht is dit? Een nieuwe proever sluit achteraan.
    WITH p AS (SELECT lower(b.proever) AS w, min(b.created_at) AS t FROM public.chef_beoordelingen b WHERE b.proef_id = p_proef GROUP BY 1)
    SELECT CASE WHEN EXISTS (SELECT 1 FROM p WHERE w = lower(btrim(p_proever)))
        THEN (SELECT count(*) FROM p WHERE t < (SELECT t FROM p WHERE w = lower(btrim(p_proever)))) ELSE (SELECT count(*) FROM p) END INTO v_nr;
    SELECT count(*) INTO v_k FROM public.chef_varianten WHERE proef_id = p_proef;
    RETURN QUERY
    WITH x AS (
        SELECT s.portie_id AS pid, p.code AS c, dense_rank() OVER (ORDER BY md5(v_geheim || s.variant_id::text)) - 1 AS vr,
               row_number() OVER (PARTITION BY s.variant_id ORDER BY p.volgnummer) - 1 AS rn, count(*) OVER (PARTITION BY s.variant_id) AS n
          FROM public.chef_sleutels s JOIN public.chef_porties p ON p.id = s.portie_id WHERE s.proef_id = p_proef)
    SELECT (row_number() OVER (ORDER BY (x.vr + v_nr) % v_k))::integer, x.pid, x.c,
           EXISTS (SELECT 1 FROM public.chef_beoordelingen b WHERE b.portie_id = x.pid AND lower(b.proever) = lower(btrim(p_proever)))
      FROM x WHERE x.rn = v_nr % x.n ORDER BY 1;
END $$;

/* Zoeken: eerst de exacte code, dan woorden, dan wat er op lijkt. Loopt met de rechten van de gebruiker zelf. */
CREATE FUNCTION public.chef_zoek(p_org UUID, p_code TEXT, p_termen TEXT[], p_max INTEGER DEFAULT 8)
RETURNS TABLE (passage_id UUID, score REAL) LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions, pg_catalog AS $$
    -- Elke term is één begrip: het woord zelf, met achter een | wat hetzelfde betekent.
    -- Een zeldzaam woord telt zwaarder dan een gewoon woord, en een begrip telt maar één keer.
    WITH laatste AS (SELECT DISTINCT ON (code) id, code, titel FROM public.chef_bronnen WHERE organization_id = p_org ORDER BY code, versie DESC),
    p AS (SELECT q.id, l.code, q.tekst || ' ' || q.trefwoorden AS alles, q.zoek || to_tsvector('dutch', l.titel) AS zoek, length(q.zoek) AS lengte
            FROM public.chef_passages q JOIN laatste l ON l.id = q.bron_id WHERE q.organization_id = p_org),
    w AS (SELECT t.nr, d.woord, d.plek = 1 AS zelf, phraseto_tsquery('dutch', d.woord) AS tq
            FROM unnest(p_termen) WITH ORDINALITY t(rij, nr) CROSS JOIN LATERAL unnest(string_to_array(t.rij, '|')) WITH ORDINALITY d(woord, plek)
           WHERE btrim(d.woord) <> ''),
    raak AS (SELECT p.id, w.nr, w.woord, w.zelf, count(*) OVER (PARTITION BY w.nr, w.woord) AS vaak FROM w JOIN p ON p.zoek @@ w.tq WHERE w.tq::text <> ''),
    -- Alleen een woord dat nergens staat mag op gelijkenis zoeken: een tikfout of een samenstelling.
    lijkt AS (SELECT p.id, w.nr, word_similarity(w.woord, p.alles) AS s FROM w CROSS JOIN p
               WHERE w.zelf AND length(w.woord) > 4 AND NOT EXISTS (SELECT 1 FROM raak r WHERE r.nr = w.nr AND r.zelf)),
    punten AS (SELECT id, nr, max(s) AS s FROM (
                 SELECT id, nr, ln(1 + (SELECT count(*) FROM p)::numeric / vaak) * CASE WHEN zelf THEN 1 ELSE 0.6 END AS s FROM raak
                 UNION ALL SELECT id, nr, 3 * s FROM lijkt WHERE s > 0.5) x GROUP BY id, nr),
    som AS (SELECT id, sum(s) AS s FROM punten GROUP BY id)
    SELECT p.id, (CASE WHEN upper(p.code) = upper(p_code) THEN 100 ELSE 0 END + coalesce(som.s, 0) / (1 + 0.01 * p.lengte))::real AS s
      FROM p LEFT JOIN som ON som.id = p.id
     WHERE som.id IS NOT NULL OR upper(p.code) = upper(p_code)
     ORDER BY s DESC, p.id LIMIT least(greatest(p_max, 1), 50)
$$;

-- ── Rechten ─────────────────────────────────────────────────────────────────
DO $$
DECLARE t TEXT; f RECORD;
BEGIN
    FOREACH t IN ARRAY ARRAY['producten','versies','versieregels','runs','proeven','varianten','porties','sleutels','afstamming','metingen','voorspellingen','beoordelingen','besluiten','standen','controles','afwijkingen','bronnen','passages','beweringen','vragen'] LOOP
        EXECUTE format('ALTER TABLE public.chef_%s ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.chef_%s FROM PUBLIC, anon, authenticated', t);
        IF t = 'sleutels' THEN EXECUTE 'REVOKE ALL ON public.chef_sleutels FROM service_role'; CONTINUE; END IF;
        EXECUTE format('GRANT SELECT ON public.chef_%s TO authenticated', t);
        IF t = 'proeven' THEN EXECUTE 'GRANT SELECT ON public.chef_proeven TO service_role'; END IF; -- het kantoor telt welke proeven klaarstaan
        EXECUTE format('CREATE POLICY chef_lezen ON public.chef_%s FOR SELECT TO authenticated USING (organization_id IN (SELECT private.user_org_ids()))', t);
        IF t <> 'porties' THEN
            EXECUTE format('GRANT INSERT ON public.chef_%s TO authenticated', t);
            EXECUTE format('CREATE POLICY chef_maken ON public.chef_%s FOR INSERT TO authenticated WITH CHECK (organization_id IN (SELECT private.user_org_ids()))', t);
        END IF;
        IF t IN ('producten','versies','versieregels','runs','proeven','varianten','porties','afwijkingen','vragen') THEN
            EXECUTE format('GRANT UPDATE ON public.chef_%s TO authenticated', t);
            EXECUTE format('CREATE POLICY chef_wijzigen ON public.chef_%s FOR UPDATE TO authenticated USING (organization_id IN (SELECT private.user_org_ids())) WITH CHECK (organization_id IN (SELECT private.user_org_ids()))', t);
        END IF;
        IF t IN ('versies','versieregels','varianten') THEN
            EXECUTE format('GRANT DELETE ON public.chef_%s TO authenticated', t);
            EXECUTE format('CREATE POLICY chef_weg ON public.chef_%s FOR DELETE TO authenticated USING (organization_id IN (SELECT private.user_org_ids()))', t);
        END IF;
    END LOOP;
    FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'chef\_%' LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.sig);
        IF f.proname IN ('chef_porties_maken', 'chef_sleutel', 'chef_presentatie', 'chef_zoek') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig); END IF;
    END LOOP;
END $$;
