-- KvK, btw-nummer en IBAN in het leveranciersbestand (besluit Mathijs 21-12). Alleen draaien na zijn akkoord.
-- Terugweg: supabase/terugweg/20261228090000_leveranciers_identiteit_terug.sql
-- Draai dit in één transactie met lock_timeout 3s (kassa en website lezen deze tabel ook). Hier staat
-- expres geen BEGIN of COMMIT: een proef met ROLLBACK zou anders echt worden vastgelegd.
-- Alleen toevoegen. Raakt geen bestellingen, kassa of voorraad.
-- De gewone kolommen bewaren het nummer zoals op de factuur gedrukt (Mathijs voert ze zelf in).
-- De _norm-kolommen zijn voor het vergelijken: zonder spaties en zonder verschil in hoofdletters;
-- bij het btw-nummer valt ook de landcode NL vooraan weg (besluit Mathijs 21-12). Verder niets.
-- Koppelen gebeurt alleen op deze nummers, nooit op de naam. Een afwijkende IBAN geeft een waarschuwing (in de software).

ALTER TABLE public.leveranciers
    ADD COLUMN IF NOT EXISTS kvk TEXT,
    ADD COLUMN IF NOT EXISTS btw_nummer TEXT,
    ADD COLUMN IF NOT EXISTS iban TEXT;

ALTER TABLE public.leveranciers
    ADD COLUMN IF NOT EXISTS kvk_norm TEXT GENERATED ALWAYS AS (NULLIF(upper(regexp_replace(kvk, '\s', '', 'g')), '')) STORED,
    ADD COLUMN IF NOT EXISTS btw_nummer_norm TEXT GENERATED ALWAYS AS (NULLIF(regexp_replace(upper(regexp_replace(btw_nummer, '\s', '', 'g')), '^NL', ''), '')) STORED,
    ADD COLUMN IF NOT EXISTS iban_norm TEXT GENERATED ALWAYS AS (NULLIF(upper(regexp_replace(iban, '\s', '', 'g')), '')) STORED;

CREATE INDEX IF NOT EXISTS leveranciers_kvk_norm_idx ON public.leveranciers (organization_id, kvk_norm) WHERE kvk_norm IS NOT NULL;
CREATE INDEX IF NOT EXISTS leveranciers_btw_nummer_norm_idx ON public.leveranciers (organization_id, btw_nummer_norm) WHERE btw_nummer_norm IS NOT NULL;
CREATE INDEX IF NOT EXISTS leveranciers_iban_norm_idx ON public.leveranciers (organization_id, iban_norm) WHERE iban_norm IS NOT NULL;

COMMENT ON COLUMN public.leveranciers.kvk IS 'KvK-nummer zoals op de factuur gedrukt. Vergelijken via kvk_norm.';
COMMENT ON COLUMN public.leveranciers.btw_nummer IS 'Btw-nummer zoals op de factuur gedrukt. Vergelijken via btw_nummer_norm.';
COMMENT ON COLUMN public.leveranciers.iban IS 'IBAN zoals op de factuur gedrukt. Wijkt een factuur af: waarschuwing, niets gaat vanzelf door.';

-- Alleen de eigenaar vult of wijzigt de nummers. Een medewerker niet, en de server
-- (en dus een agent) ook niet: een ander rekeningnummer is de bekendste factuurtruc.
-- Al het andere aan een leverancier blijft werken zoals het was.
CREATE OR REPLACE FUNCTION public.leveranciers_nummers_slot() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.kvk IS NULL AND NEW.btw_nummer IS NULL AND NEW.iban IS NULL
       AND (TG_OP = 'INSERT' OR (OLD.kvk IS NULL AND OLD.btw_nummer IS NULL AND OLD.iban IS NULL)) THEN
        RETURN NEW;
    END IF;
    -- Ook verhuizen naar een andere organisatie telt als wijzigen: anders kan iemand het
    -- nummer in een eigen organisatie aanpassen en de leverancier daarna terugzetten.
    IF TG_OP = 'UPDATE' AND (NEW.organization_id, NEW.kvk, NEW.btw_nummer, NEW.iban)
                            IS NOT DISTINCT FROM (OLD.organization_id, OLD.kvk, OLD.btw_nummer, OLD.iban) THEN
        RETURN NEW;
    END IF;
    IF auth.uid() IS NULL THEN
        -- De rol van de aanvraag: 'none' is rechtstreeks in de database (beheer).
        IF COALESCE(current_setting('role', true), 'none') NOT IN ('none', '', 'postgres') THEN
            RAISE EXCEPTION 'alleen de eigenaar vult deze nummers in' USING ERRCODE = '42501';
        END IF;
    ELSIF NOT public.kantoor_is_eigenaar(NEW.organization_id)
          OR (TG_OP = 'UPDATE' AND NOT public.kantoor_is_eigenaar(OLD.organization_id)) THEN
        RAISE EXCEPTION 'alleen de eigenaar vult deze nummers in' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.leveranciers_nummers_slot() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS leveranciers_nummers_slot ON public.leveranciers;
CREATE TRIGGER leveranciers_nummers_slot BEFORE INSERT OR UPDATE ON public.leveranciers
    FOR EACH ROW EXECUTE FUNCTION public.leveranciers_nummers_slot();
