-- ════════════════════════════════════════════════════════════════════════════
--  Bierketen: van schap naar foto, tekst en site.
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--  Terugweg: supabase/terugweg/20270107100000_kantoor_publiceren_terug.sql
--
--  1. studio_etiketten: het platte etiket per product, met bron. Hieruit maakt de code de foto; bij een
--     herbestelling hoeft er niets opnieuw.
--  2. winkel_prijsbronnen: wat andere winkels voor hetzelfde bier vragen, met link en datum.
--  3. kantoor_keuringen: per product per controle goed of fout, met de reden.
--  4. kantoor_kettingsoorten: de schakelaar 'publiceren', begint op schaduw. Op schaduw keurt het kantoor
--     alleen; er verandert dan niets aan de kassa of de site.
--
--  Alleen toevoegen: geen bestaande tabel, kolom of rij verandert.
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.studio_etiketten (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product_id      UUID        NOT NULL REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    soort           TEXT        NOT NULL CHECK (soort IN ('blik', 'fles')),
    -- Gevuld: pad is een plat etiket en dit is het basisblik (public/studio/basis/<id>). Leeg: pad is het losse, uitgeknipte product.
    basis           TEXT        CHECK (basis IS NULL OR basis ~ '^[a-z0-9-]{2,40}$'),
    -- 'app:studio/…' = bestand in de app zelf; 'opslag:<bucket>/<pad>' = bestand in de opslag.
    pad             TEXT        NOT NULL CHECK (pad ~ '^(app|opslag):[A-Za-z0-9/_.-]+$' AND pad !~ '\.\.'),
    inhoud_cl       NUMERIC     NOT NULL CHECK (inhoud_cl > 0 AND inhoud_cl <= 300),
    hoogte_cm       NUMERIC     NOT NULL CHECK (hoogte_cm > 0 AND hoogte_cm <= 60),
    diameter_cm     NUMERIC     NOT NULL CHECK (diameter_cm > 0 AND diameter_cm <= 30),
    -- Een EU-blik gaat voor op een US-blik; op een US-blik staan ounces.
    variant         TEXT        NOT NULL DEFAULT 'onbekend' CHECK (variant IN ('EU', 'US', 'onbekend')),
    bron_url        TEXT        CHECK (bron_url IS NULL OR bron_url ~ '^https?://'),
    stand           TEXT        NOT NULL DEFAULT 'concept' CHECK (stand IN ('concept', 'goedgekeurd', 'afgekeurd')),
    reden           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (product_id),
    CHECK (soort = 'blik' OR basis IS NULL)
);
CREATE INDEX IF NOT EXISTS studio_etiketten_org_idx ON public.studio_etiketten (organization_id);
COMMENT ON TABLE public.studio_etiketten IS 'Het platte etiket (blik) of de uitgeknipte fles per product, met bron. Hieruit maakt de code de winkelfoto.';

CREATE TABLE IF NOT EXISTS public.winkel_prijsbronnen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    -- De naam in kale vorm (sleutel() in de app). Een nieuw bier heeft nog geen product als de prijs gezocht wordt.
    bier            TEXT        NOT NULL CHECK (length(bier) BETWEEN 2 AND 200),
    winkel          TEXT        NOT NULL CHECK (length(winkel) BETWEEN 2 AND 80),
    url             TEXT        NOT NULL CHECK (url ~ '^https?://' AND length(url) <= 500),
    -- Per stuk, met btw, zonder statiegeld.
    prijs_cents     INTEGER     NOT NULL CHECK (prijs_cents > 0 AND prijs_cents < 100000),
    inhoud_cl       NUMERIC     CHECK (inhoud_cl IS NULL OR inhoud_cl > 0),
    gezien_op       DATE        NOT NULL DEFAULT CURRENT_DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, bier, url, gezien_op)
);
COMMENT ON TABLE public.winkel_prijsbronnen IS 'Wat andere winkels voor hetzelfde product vragen, met link en datum. Leidraad voor de prijs van een nieuw bier; een bestaande prijs verandert er niet door.';

CREATE TABLE IF NOT EXISTS public.kantoor_keuringen (
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    product_id      UUID        NOT NULL REFERENCES public.winkel_producten(id) ON DELETE CASCADE,
    controle        TEXT        NOT NULL CHECK (controle ~ '^[a-z][a-z_]{1,40}$'),
    goed            BOOLEAN     NOT NULL,
    -- Waar het tegenhoudt als het fout is: de kassa, de site, of alleen een melding.
    houdt_tegen     TEXT        NOT NULL CHECK (houdt_tegen IN ('kassa', 'site', 'niets')),
    reden           TEXT        NOT NULL DEFAULT '',
    -- Hoe vaak het kantoor dit al zelf opzocht. Na twee keer vraagt het Mathijs.
    pogingen        SMALLINT    NOT NULL DEFAULT 0 CHECK (pogingen BETWEEN 0 AND 99),
    gekeurd_op      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, controle)
);
CREATE INDEX IF NOT EXISTS kantoor_keuringen_org_idx ON public.kantoor_keuringen (organization_id, goed);
COMMENT ON TABLE public.kantoor_keuringen IS 'Per product de laatste uitslag van elke controle. Zijn alle controles goed, dan mag het kantoor het product zelf op de site zetten.';

ALTER TABLE public.studio_etiketten    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.winkel_prijsbronnen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kantoor_keuringen   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS studio_etiketten_select ON public.studio_etiketten;
CREATE POLICY studio_etiketten_select ON public.studio_etiketten FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS winkel_prijsbronnen_select ON public.winkel_prijsbronnen;
CREATE POLICY winkel_prijsbronnen_select ON public.winkel_prijsbronnen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS kantoor_keuringen_select ON public.kantoor_keuringen;
CREATE POLICY kantoor_keuringen_select ON public.kantoor_keuringen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

-- Lezen mag wie bij de zaak hoort; schrijven doet alleen de server.
REVOKE ALL ON TABLE public.studio_etiketten, public.winkel_prijsbronnen, public.kantoor_keuringen FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.studio_etiketten, public.winkel_prijsbronnen, public.kantoor_keuringen TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.studio_etiketten, public.kantoor_keuringen TO service_role;
GRANT SELECT, INSERT ON TABLE public.winkel_prijsbronnen TO service_role;

INSERT INTO public.kantoor_kettingsoorten (soort, notitie)
VALUES ('publiceren', 'Nieuw bier: foto, tekst en smaak, en na alle controles op de site. Op schaduw alleen keuren.')
ON CONFLICT (soort) DO NOTHING;
