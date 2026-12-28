-- ════════════════════════════════════════════════════════════════════════════
--  Toonbank — de kassa schrijft zelf mee waar hij tegenwerkt (stap K1)
--  Akkoord Mathijs, 27 december 2026. Alleen meten: geen prijs, bon, voorraad
--  of betaling verandert.
-- ════════════════════════════════════════════════════════════════════════════
--
--  Wat erbij komt (alleen toevoegen, niets bestaands verandert van inhoud)
--    1. winkel_instellingen.toonbank_meten_aan: de schakelaar, standaard uit.
--    2. toonbank_meetregels: wat er gebeurde. Hooguit 90 dagen bewaard.
--    3. toonbank_meet_tellingen: na 90 dagen blijft alleen het aantal per dag.
--    4. toonbank_pinbetalingen.mypos_reden: wat myPOS zei als pinnen mislukte.
--
--  Dit is bewust geen deel van toonbank_journaal: daar mag nooit iets uit weg,
--  en meetregels moeten juist weg kunnen.
--
--  Er staat geen veld in voor een naam, klant of medewerker. Een zoekwoord wordt wel bewaard zoals
--  het getikt is, en kan dus een naam zijn. Wat op een cadeauboncode, dooscode, telefoonnummer of adres
--  lijkt, maakt de code leeg voor het bewaren.
--
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--
--  Volgorde: eerst deze migratie, dan de code. De code werkt ook zonder deze
--  migratie: dan staat het meten uit.
-- ════════════════════════════════════════════════════════════════════════════

SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.toonbank_meetregels (
    organization_id  UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    -- Van de tablet: twee keer sturen telt een keer.
    meet_id          UUID        NOT NULL,
    apparaat_id      UUID        NOT NULL REFERENCES public.toonbank_apparaten(id) ON DELETE CASCADE,
    soort            TEXT        NOT NULL CHECK (soort IN ('scan', 'zoek', 'open_ingave', 'melding', 'correctie', 'verbinding', 'pin', 'bon', 'start')),
    -- De klok van de tablet; ontvangen_at is die van de server.
    moment           TIMESTAMPTZ NOT NULL,
    app_versie       TEXT        NOT NULL,
    online           BOOLEAN     NOT NULL,
    -- Zonder verwijzing: de bon kan later binnenkomen, of nooit (leeggemaakt).
    bon_id           UUID        NULL,
    gegevens         JSONB       NOT NULL,
    ontvangen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, meet_id)
);
CREATE INDEX IF NOT EXISTS toonbank_meetregels_soort_idx ON public.toonbank_meetregels (organization_id, soort, moment DESC);
CREATE INDEX IF NOT EXISTS toonbank_meetregels_ontvangen_idx ON public.toonbank_meetregels (ontvangen_at);
CREATE INDEX IF NOT EXISTS toonbank_meetregels_apparaat_idx ON public.toonbank_meetregels (apparaat_id);
COMMENT ON TABLE public.toonbank_meetregels IS
    'Stap K1: scans, zoekacties, open ingaves, meldingen, uitval en tijden van de Toonbank. 90 dagen bewaard. Geen journaal, geen geld. Een zoekwoord staat er zoals het getikt is en kan een naam zijn.';

CREATE TABLE IF NOT EXISTS public.toonbank_meet_tellingen (
    organization_id  UUID    NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dag              DATE    NOT NULL,
    soort            TEXT    NOT NULL,
    uitslag          TEXT    NOT NULL,
    aantal           INTEGER NOT NULL CHECK (aantal > 0),
    PRIMARY KEY (organization_id, dag, soort, uitslag)
);
COMMENT ON TABLE public.toonbank_meet_tellingen IS
    'Stap K1: hoeveel meetregels er per dag, soort en uitslag waren, voor alles ouder dan 90 dagen.';

ALTER TABLE public.toonbank_meetregels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.toonbank_meet_tellingen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS toonbank_meetregels_select ON public.toonbank_meetregels;
CREATE POLICY toonbank_meetregels_select ON public.toonbank_meetregels FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS toonbank_meet_tellingen_select ON public.toonbank_meet_tellingen;
CREATE POLICY toonbank_meet_tellingen_select ON public.toonbank_meet_tellingen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

REVOKE ALL ON TABLE public.toonbank_meetregels, public.toonbank_meet_tellingen FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.toonbank_meetregels, public.toonbank_meet_tellingen TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.toonbank_meetregels TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.toonbank_meet_tellingen TO service_role;

-- ── Opruimen: tellen en wissen in een keer, zodat er nooit iets dubbel telt ──
CREATE OR REPLACE FUNCTION public.toonbank_meetregels_opruimen(p_dagen INTEGER DEFAULT 90)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_n INTEGER;
BEGIN
    IF p_dagen IS NULL OR p_dagen < 30 THEN
        RAISE EXCEPTION 'meetregels blijven minstens 30 dagen staan' USING ERRCODE = '22023';
    END IF;
    WITH weg AS (
        DELETE FROM public.toonbank_meetregels
         WHERE ontvangen_at < now() - make_interval(days => p_dagen)
        RETURNING organization_id, (moment AT TIME ZONE 'Europe/Amsterdam')::DATE AS dag, soort,
                  COALESCE(gegevens->>'uitslag', gegevens->>'stand', gegevens->>'wat', '') AS uitslag
    ), geteld AS (
        INSERT INTO public.toonbank_meet_tellingen AS t (organization_id, dag, soort, uitslag, aantal)
        SELECT organization_id, dag, soort, uitslag, count(*)::INTEGER FROM weg GROUP BY 1, 2, 3, 4
        ON CONFLICT (organization_id, dag, soort, uitslag) DO UPDATE SET aantal = t.aantal + EXCLUDED.aantal
        RETURNING 1
    )
    SELECT count(*)::INTEGER INTO v_n FROM weg;
    RETURN v_n;
END $$;
COMMENT ON FUNCTION public.toonbank_meetregels_opruimen(INTEGER) IS
    'Stap K1: telt meetregels ouder dan p_dagen op per dag en wist ze. Draait in de taak onderhoud. Alleen service_role.';
REVOKE ALL ON FUNCTION public.toonbank_meetregels_opruimen(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toonbank_meetregels_opruimen(INTEGER) TO service_role;

-- ── Als laatste de kolommen bij bestaande tabellen ──
-- toonbank_status werkt eerst toonbank_apparaten bij en leest daarna winkel_instellingen. Daarom hier
-- dezelfde volgorde (de verwijzing naar toonbank_apparaten staat hierboven): zo wachten ze niet op elkaar.
ALTER TABLE public.winkel_instellingen
    ADD COLUMN IF NOT EXISTS toonbank_meten_aan BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN public.winkel_instellingen.toonbank_meten_aan IS
    'Stap K1: schrijft de Toonbank mee waar het misgaat? Uit = de tablet verzamelt en stuurt niets.';

ALTER TABLE public.toonbank_pinbetalingen
    ADD COLUMN IF NOT EXISTS mypos_reden TEXT NULL;
COMMENT ON COLUMN public.toonbank_pinbetalingen.mypos_reden IS
    'Wat myPOS zei toen hij de betaling niet aannam (HTTP-status en tekst, hooguit 300 tekens).';
