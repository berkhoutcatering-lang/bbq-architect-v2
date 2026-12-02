-- ════════════════════════════════════════════════════════════════════════════
--  Souschef: notities met een herinnering, en de Telegram-bel
--  Ontwerp: docs/superpowers/specs/2026-12-02-souschef-notities-design.md
--  Plan:    docs/superpowers/plans/2026-12-02-souschef-notities.md (Task 1)
--  Test:    supabase/tests/souschef_notities.sql (alleen op de testdatabase)
-- ════════════════════════════════════════════════════════════════════════════
--
--  Notities zijn van de organisatie: het hele team ziet ze (Vandaag, souschef)
--  en kan ze afvinken. De bel gaat naar precies één gekoppeld privégesprek in
--  Telegram per organisatie, en alleen als bel_aan aan staat.
--
--  Eén deur: lezen mag via RLS, schrijven alleen via deze functies.
--    notitie_maken / notitie_afvinken / notitie_verzetten
--        authenticated (lid, via private.vereis_org) en service_role.
--    telegram_koppelcode_maken / notities_te_bellen / notitie_bel_resultaat /
--    telegram_koppelen / telegram_org_van_chat
--        alleen service_role (de routes) en de directe verbinding van de souschef.
--
--  Bellen: notities_te_bellen claimt atomisch (SKIP LOCKED) wat aan de beurt is;
--  een claim geldt 10 minuten, hooguit 5 pogingen. Eerst claimen, dan versturen,
--  dan notitie_bel_resultaat: zo komt er hooguit één bericht per moment.
--  Tijd altijd in Europe/Amsterdam.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Tabellen ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.notities (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    tekst            TEXT NOT NULL CHECK (char_length(tekst) BETWEEN 1 AND 500),
    herinner_at      TIMESTAMPTZ,
    status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'gedaan')),
    gedaan_at        TIMESTAMPTZ,
    gedaan_bron      TEXT CHECK (gedaan_bron IS NULL OR gedaan_bron IN ('souschef', 'telegram', 'app')),
    herinnerd_at     TIMESTAMPTZ,
    bel_geclaimd_at  TIMESTAMPTZ,
    bel_pogingen     SMALLINT NOT NULL DEFAULT 0,
    bel_fout         TEXT,
    bron             TEXT NOT NULL CHECK (bron IN ('souschef', 'telegram', 'app')),
    sleutel          UUID NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, sleutel)
);
COMMENT ON TABLE public.notities IS
    'Notities van de souschef met een optioneel herinnermoment. Van de hele organisatie; schrijven alleen via notitie_*-functies.';
COMMENT ON COLUMN public.notities.sleutel IS 'Eén per invoerscherm: twee keer opslaan geeft dezelfde notitie.';
COMMENT ON COLUMN public.notities.bel_fout IS 'Laatste fout van de Telegram-bel (afgekapt op 300 tekens); leeg na een gelukt bericht.';

CREATE INDEX IF NOT EXISTS notities_te_bellen_idx ON public.notities (herinner_at)
    WHERE status = 'open' AND herinnerd_at IS NULL;
CREATE INDEX IF NOT EXISTS notities_org_idx ON public.notities (organization_id, status);

CREATE TABLE IF NOT EXISTS public.telegram_koppeling (
    organization_id  UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
    chat_id          BIGINT NOT NULL UNIQUE,
    bel_aan          BOOLEAN NOT NULL DEFAULT false,
    gekoppeld_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.telegram_koppeling IS
    'Het ene Telegram-privégesprek dat de herinneringen krijgt. bel_aan is de schakelaar (standaard uit).';

CREATE TABLE IF NOT EXISTS public.telegram_koppelcodes (
    code_hash        TEXT PRIMARY KEY,
    organization_id  UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    verloopt_at      TIMESTAMPTZ NOT NULL,
    gebruikt_at      TIMESTAMPTZ
);
COMMENT ON TABLE public.telegram_koppelcodes IS
    'Eenmalige koppelcodes (sha256, 10 minuten geldig) voor t.me/<bot>?start=<code>.';

ALTER TABLE public.notities             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_koppeling   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_koppelcodes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notities_select ON public.notities;
CREATE POLICY notities_select ON public.notities FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));

REVOKE ALL ON public.notities             FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.telegram_koppeling   FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.telegram_koppelcodes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notities TO authenticated, service_role;
GRANT SELECT ON public.telegram_koppeling TO service_role;


-- ── 2. Notities: maken, afvinken, verzetten ─────────────────────────────────

CREATE OR REPLACE FUNCTION public.notitie_maken(
    p_org UUID, p_sleutel UUID, p_tekst TEXT, p_herinner_at TIMESTAMPTZ, p_bron TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tekst TEXT := btrim(COALESCE(p_tekst, ''));
    v_id    UUID;
BEGIN
    PERFORM private.vereis_org(p_org);
    IF p_sleutel IS NULL THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'sleutel ontbreekt');
    END IF;
    IF char_length(v_tekst) < 1 OR char_length(v_tekst) > 500 THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'tekst is 1 t/m 500 tekens');
    END IF;
    IF p_bron IS NULL OR p_bron NOT IN ('souschef', 'telegram', 'app') THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'onbekende bron');
    END IF;

    INSERT INTO public.notities (organization_id, tekst, herinner_at, bron, sleutel)
    VALUES (p_org, v_tekst, p_herinner_at, p_bron, p_sleutel)
    ON CONFLICT (organization_id, sleutel) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT id INTO v_id FROM public.notities WHERE organization_id = p_org AND sleutel = p_sleutel;
    END IF;
    RETURN jsonb_build_object('uitkomst', 'aangemaakt', 'id', v_id);
END $$;

CREATE OR REPLACE FUNCTION public.notitie_afvinken(p_org UUID, p_id UUID, p_bron TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM private.vereis_org(p_org);
    IF p_bron IS NULL OR p_bron NOT IN ('souschef', 'telegram', 'app') THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'onbekende bron');
    END IF;
    UPDATE public.notities
       SET status = 'gedaan', gedaan_at = now(), gedaan_bron = p_bron, updated_at = now()
     WHERE id = p_id AND organization_id = p_org AND status = 'open';
    IF FOUND OR EXISTS (SELECT 1 FROM public.notities WHERE id = p_id AND organization_id = p_org) THEN
        RETURN jsonb_build_object('uitkomst', 'gedaan');
    END IF;
    RETURN jsonb_build_object('uitkomst', 'onbekend');
END $$;

-- Morgen = de Amsterdamse datum van p_nu + 1, op de Amsterdamse kloktijd van
-- het oude moment (zonder moment 08:00). De bel begint daarna opnieuw.
CREATE OR REPLACE FUNCTION public.notitie_verzetten(p_org UUID, p_id UUID, p_nu TIMESTAMPTZ DEFAULT now())
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_nieuw TIMESTAMPTZ;
BEGIN
    PERFORM private.vereis_org(p_org);
    UPDATE public.notities
       SET herinner_at = (((p_nu AT TIME ZONE 'Europe/Amsterdam')::date + 1)
                          + COALESCE((herinner_at AT TIME ZONE 'Europe/Amsterdam')::time, TIME '08:00'))
                         AT TIME ZONE 'Europe/Amsterdam',
           herinnerd_at = NULL, bel_geclaimd_at = NULL, bel_pogingen = 0, bel_fout = NULL,
           updated_at = now()
     WHERE id = p_id AND organization_id = p_org AND status = 'open'
    RETURNING herinner_at INTO v_nieuw;
    IF v_nieuw IS NULL THEN
        RETURN jsonb_build_object('uitkomst', 'onbekend');
    END IF;
    RETURN jsonb_build_object('uitkomst', 'verzet', 'herinner_at', v_nieuw);
END $$;


-- ── 3. De bel ───────────────────────────────────────────────────────────────

-- Claimt wat aan de beurt is (met p_proef: alleen tonen, niets claimen).
CREATE OR REPLACE FUNCTION public.notities_te_bellen(
    p_nu TIMESTAMPTZ DEFAULT now(), p_max INTEGER DEFAULT 20, p_proef BOOLEAN DEFAULT false)
RETURNS TABLE (id UUID, organization_id UUID, tekst TEXT, herinner_at TIMESTAMPTZ, chat_id BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_proef THEN
        RETURN QUERY
        SELECT n.id, n.organization_id, n.tekst, n.herinner_at, k.chat_id
          FROM public.notities n
          JOIN public.telegram_koppeling k ON k.organization_id = n.organization_id AND k.bel_aan
         WHERE n.status = 'open' AND n.herinnerd_at IS NULL AND n.herinner_at <= p_nu
           AND (n.bel_geclaimd_at IS NULL OR n.bel_geclaimd_at < p_nu - INTERVAL '10 minutes')
           AND n.bel_pogingen < 5
         ORDER BY n.herinner_at
         LIMIT p_max;
        RETURN;
    END IF;

    RETURN QUERY
    WITH aan_de_beurt AS (
        SELECT n.id
          FROM public.notities n
          JOIN public.telegram_koppeling k ON k.organization_id = n.organization_id AND k.bel_aan
         WHERE n.status = 'open' AND n.herinnerd_at IS NULL AND n.herinner_at <= p_nu
           AND (n.bel_geclaimd_at IS NULL OR n.bel_geclaimd_at < p_nu - INTERVAL '10 minutes')
           AND n.bel_pogingen < 5
         ORDER BY n.herinner_at
         LIMIT p_max
           FOR UPDATE OF n SKIP LOCKED
    ), geclaimd AS (
        UPDATE public.notities n
           SET bel_geclaimd_at = p_nu, bel_pogingen = n.bel_pogingen + 1,
               -- Een verlopen claim zonder uitslag: de vorige ronde viel om (Telegram hing,
               -- de route werd afgebroken). Leg dat vast, anders blijft het stil.
               bel_fout = CASE WHEN n.bel_geclaimd_at IS NOT NULL
                               THEN COALESCE(n.bel_fout, 'Geen antwoord van de bel: de vorige poging gaf geen uitslag.')
                               ELSE n.bel_fout END
          FROM aan_de_beurt a
         WHERE n.id = a.id
        RETURNING n.id, n.organization_id, n.tekst, n.herinner_at
    )
    SELECT g.id, g.organization_id, g.tekst, g.herinner_at, k.chat_id
      FROM geclaimd g
      JOIN public.telegram_koppeling k ON k.organization_id = g.organization_id;
END $$;

CREATE OR REPLACE FUNCTION public.notitie_bel_resultaat(p_id UUID, p_gelukt BOOLEAN, p_fout TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF p_gelukt THEN
        UPDATE public.notities SET herinnerd_at = now(), bel_fout = NULL, updated_at = now() WHERE id = p_id;
    ELSE
        UPDATE public.notities
           SET bel_fout = left(COALESCE(NULLIF(p_fout, ''), 'onbekende fout'), 300),
               bel_geclaimd_at = NULL, updated_at = now()
         WHERE id = p_id;
    END IF;
END $$;


-- ── 4. Koppelen ─────────────────────────────────────────────────────────────

-- 8 tekens uit 32 (zonder I, O, 0, 1): 256 is deelbaar door 32, dus zonder scheefheid.
-- Alleen de souschef (directe verbinding) en service_role: anders kan elke medewerker
-- met een login de bel naar zijn eigen Telegram omzetten.
CREATE OR REPLACE FUNCTION public.telegram_koppelcode_maken(p_org UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_tekens CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_bytes  BYTEA := uuid_send(gen_random_uuid());
    v_code   TEXT := '';
    v_tot    TIMESTAMPTZ := now() + INTERVAL '10 minutes';
BEGIN
    PERFORM private.vereis_org(p_org);
    FOR i IN 0..7 LOOP
        v_code := v_code || substr(v_tekens, (get_byte(v_bytes, i) % 32) + 1, 1);
    END LOOP;
    DELETE FROM public.telegram_koppelcodes WHERE verloopt_at < now() - INTERVAL '1 day';
    INSERT INTO public.telegram_koppelcodes (code_hash, organization_id, verloopt_at)
    VALUES (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), p_org, v_tot);
    RETURN jsonb_build_object('code', v_code, 'verloopt_at', v_tot);
END $$;

CREATE OR REPLACE FUNCTION public.telegram_koppelen(p_code TEXT, p_chat_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_org UUID;
BEGIN
    IF p_code IS NULL OR p_chat_id IS NULL THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig');
    END IF;
    UPDATE public.telegram_koppelcodes
       SET gebruikt_at = now()
     WHERE code_hash = encode(sha256(convert_to(upper(btrim(p_code)), 'UTF8')), 'hex')
       AND gebruikt_at IS NULL AND verloopt_at > now()
    RETURNING organization_id INTO v_org;
    IF v_org IS NULL THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig');
    END IF;
    DELETE FROM public.telegram_koppeling WHERE chat_id = p_chat_id AND organization_id <> v_org;
    INSERT INTO public.telegram_koppeling (organization_id, chat_id, gekoppeld_at)
    VALUES (v_org, p_chat_id, now())
    ON CONFLICT (organization_id) DO UPDATE SET chat_id = EXCLUDED.chat_id, gekoppeld_at = now();
    RETURN jsonb_build_object('uitkomst', 'gekoppeld');
END $$;

CREATE OR REPLACE FUNCTION public.telegram_org_van_chat(p_chat_id BIGINT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT organization_id FROM public.telegram_koppeling WHERE chat_id = p_chat_id;
$$;


-- ── 5. Rechten ──────────────────────────────────────────────────────────────

REVOKE ALL ON FUNCTION public.notitie_maken(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.notitie_afvinken(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.notitie_verzetten(UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.telegram_koppelcode_maken(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notitie_maken(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.notitie_afvinken(UUID, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.notitie_verzetten(UUID, UUID, TIMESTAMPTZ) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.telegram_koppelcode_maken(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.notities_te_bellen(TIMESTAMPTZ, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notitie_bel_resultaat(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.telegram_koppelen(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.telegram_org_van_chat(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notities_te_bellen(TIMESTAMPTZ, INTEGER, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.notitie_bel_resultaat(UUID, BOOLEAN, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.telegram_koppelen(TEXT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.telegram_org_van_chat(BIGINT) TO service_role;
