-- ════════════════════════════════════════════════════════════════════════════
--  Souschef in BBQ Architect: gesprekken, voorstellen, keukenschermen
--  Ontwerp: docs/superpowers/specs/2026-12-03-souschef-in-bbq-architect-design.md
--  Bouwplan: docs/superpowers/plans/2026-12-03-souschef-telefoon.md (Taak 1)
-- ════════════════════════════════════════════════════════════════════════════
--
--    1. souschef_gesprekken — één gesprek per persoon per dag. De berichten
--       worden alleen aangevuld, nooit herschreven (Claude controleert dat).
--    2. souschef_voorstellen — elk kaartje "Klopt dit?". Er gebeurt pas iets
--       als Mathijs op Ja tikt; de status maakt dat het één keer gebeurt.
--    3. schermen — een keukenscherm met een eigen sleutel (alleen de hash
--       staat hier). Zonder organisatie wacht het op een koppelcode.
--    4. scherm_stand — wat er nu op een scherm staat.
--
--  Alles additief. Niets bestaands verandert.
--  Lezen mag een ingelogd lid van de eigen organisatie; schrijven aan
--  voorstellen, schermen en standen gebeurt alleen op de server.
--  Toepassen: npx supabase db query --linked -f <dit bestand> (nooit db push).

CREATE TABLE IF NOT EXISTS public.souschef_gesprekken (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    dag              DATE NOT NULL,
    berichten        JSONB NOT NULL DEFAULT '[]'::jsonb
        CONSTRAINT souschef_gesprekken_berichten_lijst CHECK (jsonb_typeof(berichten) = 'array'),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT souschef_gesprekken_per_dag UNIQUE (user_id, dag)
);
CREATE INDEX IF NOT EXISTS souschef_gesprekken_org_idx ON public.souschef_gesprekken (organization_id, dag DESC);
COMMENT ON TABLE public.souschef_gesprekken IS
    'Het souschef-gesprek van één persoon op één (Amsterdamse) dag. berichten = de Claude-berichten, alleen aangevuld. Na 90 dagen opgeruimd.';

CREATE TABLE IF NOT EXISTS public.souschef_voorstellen (
    id               UUID PRIMARY KEY,
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    gesprek_id       UUID REFERENCES public.souschef_gesprekken(id) ON DELETE SET NULL,
    soort            TEXT NOT NULL CONSTRAINT souschef_voorstellen_soort CHECK (soort IN ('bestelling', 'klus', 'notitie', 'scherm')),
    velden           JSONB NOT NULL,
    status           TEXT NOT NULL DEFAULT 'open'
        CONSTRAINT souschef_voorstellen_status CHECK (status IN ('open', 'bezig', 'uitgevoerd', 'mislukt')),
    resultaat        JSONB,
    fout             TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    uitgevoerd_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS souschef_voorstellen_org_idx ON public.souschef_voorstellen (organization_id, created_at DESC);
COMMENT ON TABLE public.souschef_voorstellen IS
    'Kaartjes "Klopt dit?" van de souschef. id is ook de sleutel waarmee de uitvoering één keer gebeurt. Status open → bezig → uitgevoerd/mislukt.';

CREATE TABLE IF NOT EXISTS public.schermen (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
    naam              TEXT CONSTRAINT schermen_naam_lengte CHECK (naam IS NULL OR length(naam) BETWEEN 1 AND 40),
    sleutel_hash      TEXT NOT NULL UNIQUE,
    kanaal            TEXT NOT NULL UNIQUE,
    koppelcode_hash   TEXT,
    koppelcode_tot    TIMESTAMPTZ,
    koppel_pogingen   SMALLINT NOT NULL DEFAULT 0,
    gekoppeld_at      TIMESTAMPTZ,
    laatst_gezien_at  TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT schermen_gekoppeld_heeft_naam CHECK (organization_id IS NULL OR naam IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS schermen_org_idx ON public.schermen (organization_id);
COMMENT ON TABLE public.schermen IS
    'Keukenschermen. Het scherm maakt zelf een sleutel (sch_…); hier staat alleen de sha256. Zonder organization_id wacht het op een koppelcode (10 minuten, 5 pogingen).';

CREATE TABLE IF NOT EXISTS public.scherm_stand (
    scherm_id        UUID PRIMARY KEY REFERENCES public.schermen(id) ON DELETE CASCADE,
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    weergave         TEXT NOT NULL CONSTRAINT scherm_stand_weergave CHECK (weergave IN ('vandaag', 'recept', 'werklijst')),
    verwijzing       JSONB NOT NULL DEFAULT '{}'::jsonb,
    gezet_door       TEXT NOT NULL CONSTRAINT scherm_stand_gezet_door CHECK (gezet_door IN ('telefoon', 'scherm')),
    gezet_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.scherm_stand IS
    'Wat er nu op een keukenscherm staat: vandaag, een recept of de werklijst. Gezet vanaf de telefoon of door een tik op het scherm zelf.';

ALTER TABLE public.souschef_gesprekken  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.souschef_voorstellen ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schermen             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scherm_stand         ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.souschef_gesprekken  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.souschef_voorstellen FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.schermen             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.scherm_stand         FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.souschef_gesprekken TO authenticated;
GRANT SELECT ON public.souschef_voorstellen TO authenticated;
GRANT SELECT ON public.schermen             TO authenticated;
GRANT SELECT ON public.scherm_stand         TO authenticated;
GRANT ALL ON public.souschef_gesprekken, public.souschef_voorstellen, public.schermen, public.scherm_stand TO service_role;

DROP POLICY IF EXISTS souschef_gesprekken_select ON public.souschef_gesprekken;
CREATE POLICY souschef_gesprekken_select ON public.souschef_gesprekken FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()) AND organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS souschef_gesprekken_insert ON public.souschef_gesprekken;
CREATE POLICY souschef_gesprekken_insert ON public.souschef_gesprekken FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()) AND organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS souschef_gesprekken_update ON public.souschef_gesprekken;
CREATE POLICY souschef_gesprekken_update ON public.souschef_gesprekken FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()) AND organization_id IN (SELECT private.user_org_ids()))
    WITH CHECK (user_id = (SELECT auth.uid()) AND organization_id IN (SELECT private.user_org_ids()));

DROP POLICY IF EXISTS souschef_voorstellen_select ON public.souschef_voorstellen;
CREATE POLICY souschef_voorstellen_select ON public.souschef_voorstellen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

DROP POLICY IF EXISTS schermen_select ON public.schermen;
CREATE POLICY schermen_select ON public.schermen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

DROP POLICY IF EXISTS scherm_stand_select ON public.scherm_stand;
CREATE POLICY scherm_stand_select ON public.scherm_stand FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

-- Opruimen: gesprekken na 90 dagen, nooit gekoppelde schermen na 1 dag.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'souschef_opruimen';
        PERFORM cron.schedule('souschef_opruimen', '15 3 * * *', $job$
            DELETE FROM public.souschef_gesprekken WHERE dag < current_date - 90;
            DELETE FROM public.schermen WHERE organization_id IS NULL AND created_at < now() - interval '1 day';
        $job$);
    END IF;
END $$;
