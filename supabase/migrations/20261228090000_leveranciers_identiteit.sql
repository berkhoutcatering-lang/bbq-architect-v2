-- VOORSTEL voor maandag 28 december 2026 (besluit Mathijs 21-12): KvK, btw-nummer en IBAN in het leveranciersbestand.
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
