-- Mail in BBQ Architect: Gmail blijft de opslag, hier alleen kopregels, mapje, status en concepten.
-- Gmail is persoonlijk: alles per gebruiker (eigenaar van de Google-koppeling), niet per organisatie.
-- Lezen en bijwerken mag de eigenaar zelf; toevoegen en verwijderen alleen de server (service role).

CREATE TABLE IF NOT EXISTS public.mail_berichten (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id       UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    gmail_id              TEXT NOT NULL,
    thread_id             TEXT NOT NULL,
    message_id_header     TEXT,
    van_naam              TEXT,
    van_email             TEXT NOT NULL DEFAULT '',
    aan                   TEXT NOT NULL DEFAULT '',
    onderwerp             TEXT NOT NULL DEFAULT '',
    ontvangen_at          TIMESTAMPTZ NOT NULL,
    stukje                TEXT NOT NULL DEFAULT '',
    heeft_bijlage         BOOLEAN NOT NULL DEFAULT false,
    van_mij               BOOLEAN NOT NULL DEFAULT false,
    map                   TEXT NOT NULL CHECK (map IN ('aanvragen', 'offertes', 'facturen', 'vragen', 'overig', 'verstuurd')),
    map_reden             TEXT,
    map_bron              TEXT NOT NULL DEFAULT 'regel' CHECK (map_bron IN ('regel', 'ai', 'mathijs')),
    prio                  INT NOT NULL DEFAULT 9,
    status                TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'bezig', 'afgehandeld')),
    afgehandeld_at        TIMESTAMPTZ,
    afgehandeld_hoe       TEXT CHECK (afgehandeld_hoe IN ('verstuurd', 'klaar', 'kistje', 'betaald', 'gelezen', 'gmail', 'voor_start')),
    klant_id              INT REFERENCES public.klanten(id) ON DELETE SET NULL,
    lead_id               BIGINT REFERENCES public.leads(id) ON DELETE SET NULL,
    offerte_id            INT REFERENCES public.offertes(id) ON DELETE SET NULL,
    event_id              INT REFERENCES public.events(id) ON DELETE SET NULL,
    winkel_order_id       BIGINT REFERENCES public.winkel_orders(id) ON DELETE SET NULL,
    leverancier_id        INT REFERENCES public.leveranciers(id) ON DELETE SET NULL,
    -- Alleen uit de pdf gelezen (bonnenlezer); niet gelezen = leeg, nooit een schatting.
    factuur_bedrag_cents  INT,
    factuur_datum         DATE,
    factuur_uitlezing     JSONB,
    factuur_gelezen_at    TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, gmail_id)
);
CREATE INDEX IF NOT EXISTS mail_berichten_lijst_idx ON public.mail_berichten (user_id, status, map, ontvangen_at DESC);
CREATE INDEX IF NOT EXISTS mail_berichten_gesprek_idx ON public.mail_berichten (user_id, thread_id);
CREATE INDEX IF NOT EXISTS mail_berichten_msgid_idx ON public.mail_berichten (user_id, message_id_header);
CREATE INDEX IF NOT EXISTS mail_berichten_klant_idx ON public.mail_berichten (klant_id) WHERE klant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mail_berichten_org_idx ON public.mail_berichten (organization_id);

CREATE TABLE IF NOT EXISTS public.mail_concepten (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mail_id     UUID NOT NULL REFERENCES public.mail_berichten(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    onderwerp   TEXT NOT NULL DEFAULT '',
    tekst       TEXT NOT NULL DEFAULT '',
    vragen      TEXT NOT NULL DEFAULT '',
    steunt_op   TEXT NOT NULL DEFAULT '',
    model       TEXT,
    status      TEXT NOT NULL DEFAULT 'klaar' CHECK (status IN ('klaar', 'verstuurd', 'weg')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Eén geldig concept per mail.
CREATE UNIQUE INDEX IF NOT EXISTS mail_concepten_een_klaar ON public.mail_concepten (mail_id) WHERE status = 'klaar';
CREATE INDEX IF NOT EXISTS mail_concepten_user_idx ON public.mail_concepten (user_id);

CREATE TABLE IF NOT EXISTS public.mail_stand (
    user_id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    organization_id      UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    history_id           TEXT,
    eerste_sync_at       TIMESTAMPTZ,
    laatst_opgehaald_at  TIMESTAMPTZ,
    labels               JSONB NOT NULL DEFAULT '{}'::jsonb,
    van_adres            TEXT
);
CREATE INDEX IF NOT EXISTS mail_stand_org_idx ON public.mail_stand (organization_id);

-- Het mapje dat Mathijs zelf koos geldt daarna voor die afzender.
CREATE TABLE IF NOT EXISTS public.mail_regels (
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    van_email   TEXT NOT NULL,
    map         TEXT NOT NULL CHECK (map IN ('aanvragen', 'offertes', 'facturen', 'vragen', 'overig')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, van_email)
);

ALTER TABLE public.mail_berichten ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_concepten ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_stand ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mail_regels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_berichten, public.mail_concepten, public.mail_stand, public.mail_regels FROM anon;
REVOKE INSERT, DELETE ON public.mail_berichten, public.mail_concepten, public.mail_stand, public.mail_regels FROM authenticated;

DROP POLICY IF EXISTS mail_berichten_lezen ON public.mail_berichten;
CREATE POLICY mail_berichten_lezen ON public.mail_berichten FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS mail_berichten_wijzigen ON public.mail_berichten;
CREATE POLICY mail_berichten_wijzigen ON public.mail_berichten FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS mail_concepten_lezen ON public.mail_concepten;
CREATE POLICY mail_concepten_lezen ON public.mail_concepten FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS mail_concepten_wijzigen ON public.mail_concepten;
CREATE POLICY mail_concepten_wijzigen ON public.mail_concepten FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS mail_stand_lezen ON public.mail_stand;
CREATE POLICY mail_stand_lezen ON public.mail_stand FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS mail_stand_wijzigen ON public.mail_stand;
CREATE POLICY mail_stand_wijzigen ON public.mail_stand FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS mail_regels_lezen ON public.mail_regels;
CREATE POLICY mail_regels_lezen ON public.mail_regels FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS mail_regels_wijzigen ON public.mail_regels;
CREATE POLICY mail_regels_wijzigen ON public.mail_regels FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

COMMENT ON TABLE public.mail_berichten IS 'Kopregels, mapje en status per Gmail-bericht. Tekst en bijlagen blijven in Gmail.';
COMMENT ON TABLE public.mail_concepten IS 'Conceptantwoorden; versturen gebeurt alleen na een klik.';
