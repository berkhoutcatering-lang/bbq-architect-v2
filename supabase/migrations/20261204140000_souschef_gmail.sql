-- Souschef leest Gmail (alleen lezen) om facturen uit de mail in het bonnenkistje te zetten.
-- Per gebruiker één Google-koppeling. Het sleuteltje staat versleuteld (AES-GCM, sleutel
-- afgeleid van GOOGLE_CLIENT_SECRET). Geen policies: alleen de server (service role) komt erbij.

CREATE TABLE IF NOT EXISTS public.google_koppelingen (
    user_id                    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id            UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    email                      TEXT,
    refresh_token_versleuteld  TEXT NOT NULL,
    scope                      TEXT NOT NULL,
    created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS google_koppelingen_org_idx ON public.google_koppelingen (organization_id);
ALTER TABLE public.google_koppelingen ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.google_koppelingen FROM anon, authenticated;
COMMENT ON TABLE public.google_koppelingen IS 'Google-koppeling per gebruiker (Gmail alleen lezen) voor de souschef. Alleen via de server.';

-- Nieuw kaartje: factuur uit de mail → bonnenkistje.
ALTER TABLE public.souschef_voorstellen DROP CONSTRAINT IF EXISTS souschef_voorstellen_soort;
ALTER TABLE public.souschef_voorstellen ADD CONSTRAINT souschef_voorstellen_soort
    CHECK (soort IN ('bestelling', 'klus', 'notitie', 'scherm', 'mailbon'));
