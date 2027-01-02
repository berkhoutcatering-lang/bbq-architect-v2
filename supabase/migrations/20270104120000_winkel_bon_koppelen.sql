-- Een oude afhaalbestelling afsluiten met de kassabon waarop hij al is afgerekend.
--
-- Waarom: bestellingen die aan de balie als losse verkoop zijn aangeslagen, staan
-- in BBQ Architect nog open. Met Pin of Contant zou dezelfde omzet een tweede keer
-- tellen, op de dag van het klikken. De bon heeft de omzet en de btw al, op de
-- juiste dag. Koppelen zet de bestelling daarom op "buiten de bestelling betaald"
-- (rest 0, betaalmethode buiten_kassa, geen rest_betaald_at). Die stand telt in
-- geen enkel overzicht als omzet; er verandert dus geen enkele telling.
--
-- De bon zelf blijft onaangeraakt (die is niet te wijzigen). De voorraad ook: of de
-- kassa de producten heeft afgeboekt is niet altijd bekend. Wat de bestelling nog
-- niet had afgeboekt, komt als "na te tellen" terug.
--
-- Alleen toevoegen: één tabel, twee hulpfuncties en drie functies.

CREATE TABLE IF NOT EXISTS public.winkel_bon_koppelingen (
    id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id      UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    order_id             BIGINT      NOT NULL REFERENCES public.winkel_orders(id) ON DELETE CASCADE,
    bon_id               UUID        NOT NULL REFERENCES public.toonbank_bonnen(id) ON DELETE RESTRICT,
    -- Het deel van de bon dat bij deze bestelling hoort (= de rest die openstond).
    bedrag_cents         INTEGER     NOT NULL CHECK (bedrag_cents > 0),
    -- Alles wat nodig is om precies terug te zetten.
    vorige_betaalmethode TEXT,
    regels               JSONB       NOT NULL DEFAULT '[]'::JSONB,
    dozen                JSONB       NOT NULL DEFAULT '[]'::JSONB,
    na_te_tellen         JSONB       NOT NULL DEFAULT '[]'::JSONB,
    gekoppeld_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    gekoppeld_door       UUID,
    ongedaan_at          TIMESTAMPTZ,
    ongedaan_door        UUID
);
COMMENT ON TABLE public.winkel_bon_koppelingen IS
    'Welke bestaande kassabon hoort bij een afhaalbestelling die als losse verkoop is afgerekend. De omzet blijft bij de bon. Alleen te vullen via winkel_bon_koppelen en winkel_bon_ontkoppelen; een ongedane koppeling blijft als geschiedenis staan.';

CREATE UNIQUE INDEX IF NOT EXISTS winkel_bon_koppelingen_order_uniek
    ON public.winkel_bon_koppelingen (order_id) WHERE ongedaan_at IS NULL;
CREATE INDEX IF NOT EXISTS winkel_bon_koppelingen_bon_idx ON public.winkel_bon_koppelingen (bon_id);
CREATE INDEX IF NOT EXISTS winkel_bon_koppelingen_org_idx ON public.winkel_bon_koppelingen (organization_id);

ALTER TABLE public.winkel_bon_koppelingen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS winkel_bon_koppelingen_select ON public.winkel_bon_koppelingen;
CREATE POLICY winkel_bon_koppelingen_select ON public.winkel_bon_koppelingen
    FOR SELECT TO authenticated USING (organization_id IN (SELECT private.user_org_ids()));
REVOKE ALL ON public.winkel_bon_koppelingen FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.winkel_bon_koppelingen TO authenticated;
GRANT SELECT ON public.winkel_bon_koppelingen TO service_role;


-- Alleen de beheerder: dit gaat over geld.
CREATE OR REPLACE FUNCTION private.winkel_bon_beheerder(p_org UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    PERFORM private.vereis_org(p_org);
    IF auth.uid() IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.organization_members
         WHERE organization_id = p_org AND user_id = auth.uid() AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de beheerder mag een kassabon koppelen' USING ERRCODE = '42501';
    END IF;
END $$;
REVOKE ALL ON FUNCTION private.winkel_bon_beheerder(UUID) FROM PUBLIC, anon, authenticated;


-- Hoeveel omzet op deze bon nog nergens bij hoort: omzet, min wat is teruggebracht,
-- min wat al aan een bestelling is gekoppeld.
CREATE OR REPLACE FUNCTION private.winkel_bon_ruimte(p_bon UUID)
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT b.omzet_incl_cents
         + COALESCE((SELECT SUM(t.omzet_incl_cents) FROM public.toonbank_bonnen t
                      WHERE t.verwijst_naar_bon_id = b.id AND t.status = 'afgerond'), 0)::INTEGER
         - COALESCE((SELECT SUM(k.bedrag_cents) FROM public.winkel_bon_koppelingen k
                      WHERE k.bon_id = b.id AND k.ongedaan_at IS NULL), 0)::INTEGER
      FROM public.toonbank_bonnen b WHERE b.id = p_bon
$$;
REVOKE ALL ON FUNCTION private.winkel_bon_ruimte(UUID) FROM PUBLIC, anon, authenticated;


-- Bonnen die erbij kunnen horen. Kiest nooit zelf; "zelfde" zegt alleen dat de bon
-- of één regel precies het open bedrag heeft. Met p_zoek op bonnummer, over alle dagen.
CREATE OR REPLACE FUNCTION public.winkel_bon_kandidaten(p_org UUID, p_order_id BIGINT, p_zoek TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_rest INTEGER;
    v_dag  DATE;
    v_zoek TEXT := NULLIF(regexp_replace(COALESCE(p_zoek, ''), '[^0-9A-Za-z-]', '', 'g'), '');
BEGIN
    PERFORM private.winkel_bon_beheerder(p_org);
    SELECT o.rest_cents, COALESCE((SELECT max(r.klaar_op) FROM public.winkel_order_regels r WHERE r.order_id = o.id),
                                  (o.created_at AT TIME ZONE 'Europe/Amsterdam')::DATE)
      INTO v_rest, v_dag
      FROM public.winkel_orders o WHERE o.id = p_order_id AND o.organization_id = p_org;
    IF v_rest IS NULL OR v_rest <= 0 THEN RETURN '[]'::JSONB; END IF;

    RETURN COALESCE((
        SELECT jsonb_agg(to_jsonb(k) - 'afstand' ORDER BY k.zelfde DESC, k.afstand, k.gebeurd_at)
          FROM (
            SELECT b.id AS bon_id, b.bonnummer, b.bedrijfsdag, b.gebeurd_at, b.omzet_incl_cents AS omzet_cents, x.ruimte AS ruimte_cents,
                   CASE WHEN b.pin_cents <> 0 AND b.contant_cents <> 0 THEN 'pin en contant' WHEN b.contant_cents <> 0 THEN 'contant' ELSE 'pin' END AS betaald,
                   (x.ruimte = v_rest OR EXISTS (SELECT 1 FROM public.toonbank_bon_regels r
                        WHERE r.bon_id = b.id AND r.soort = 'verkoop' AND r.bedrag_cents = v_rest)) AS zelfde,
                   abs(b.bedrijfsdag - v_dag) AS afstand,
                   (SELECT COALESCE(jsonb_agg(jsonb_build_object('naam', COALESCE(r.naam, 'Zonder naam'), 'aantal', r.aantal, 'bedrag_cents', r.bedrag_cents) ORDER BY r.regelnr), '[]'::JSONB)
                      FROM public.toonbank_bon_regels r WHERE r.bon_id = b.id AND r.soort = 'verkoop') AS regels
              FROM public.toonbank_bonnen b
              CROSS JOIN LATERAL (SELECT private.winkel_bon_ruimte(b.id) AS ruimte) x
             WHERE b.organization_id = p_org AND b.soort = 'verkoop' AND b.status = 'afgerond'
               AND CASE WHEN v_zoek IS NULL THEN b.bedrijfsdag BETWEEN v_dag - 7 AND v_dag + 14
                        ELSE b.bonnummer ILIKE '%' || v_zoek || '%' END
               AND x.ruimte >= v_rest
               AND NOT EXISTS (SELECT 1 FROM public.btw_kassa_uitsluitingen u WHERE u.organization_id = p_org AND u.datum = b.bedrijfsdag)
             ORDER BY zelfde DESC, afstand, b.gebeurd_at
             LIMIT 60
          ) k), '[]'::JSONB);
END $$;
REVOKE ALL ON FUNCTION public.winkel_bon_kandidaten(UUID, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.winkel_bon_kandidaten(UUID, BIGINT, TEXT) TO authenticated, service_role;


CREATE OR REPLACE FUNCTION public.winkel_bon_koppelen(p_org UUID, p_order_id BIGINT, p_bon_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid    UUID := auth.uid();
    v_order  public.winkel_orders%ROWTYPE;
    v_bon    public.toonbank_bonnen%ROWTYPE;
    v_al     RECORD;
    v_basis  JSONB;
    v_regels JSONB;
    v_dozen  JSONB;
    v_tellen JSONB;
    v_ruimte INTEGER;
BEGIN
    PERFORM private.winkel_bon_beheerder(p_org);

    -- Lockvolgorde (20261005120100): order, regels, dozen. Daarna pas de bon.
    SELECT * INTO v_order FROM public.winkel_orders
     WHERE id = p_order_id AND organization_id = p_org FOR NO KEY UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('uitkomst', 'onbekend'); END IF;
    PERFORM 1 FROM public.winkel_order_regels WHERE order_id = v_order.id ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.winkel_dozen WHERE order_id = v_order.id ORDER BY id FOR UPDATE;
    v_basis := jsonb_build_object('nummer', v_order.nummer);

    SELECT k.bon_id, k.na_te_tellen, b.bonnummer INTO v_al
      FROM public.winkel_bon_koppelingen k JOIN public.toonbank_bonnen b ON b.id = k.bon_id
     WHERE k.order_id = v_order.id AND k.ongedaan_at IS NULL;
    IF FOUND THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'al_gekoppeld', 'bonnummer', v_al.bonnummer,
            'zelfde_bon', v_al.bon_id = p_bon_id, 'na_te_tellen', v_al.na_te_tellen);
    END IF;

    IF v_order.status <> 'betaald' OR v_order.leverwijze <> 'afhalen' OR v_order.refund_status IS NOT NULL THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'kan_niet');
    END IF;
    IF EXISTS (SELECT 1 FROM public.winkel_order_regels WHERE order_id = v_order.id AND prijs_volgt) THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'prijs_volgt');
    END IF;
    IF v_order.rest_betaald_at IS NOT NULL OR v_order.rest_cents <= 0 THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'niets_open');
    END IF;
    -- Is er online al iets betaald, dan moet die betaalmethode blijven staan: dat kan deze weg niet.
    IF v_order.betaalwijze <> 'bij_afhalen' OR COALESCE(v_order.betaald_cents, 0) <> 0 OR v_order.rest_cents <> v_order.totaal_cents THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'deels_betaald');
    END IF;
    IF EXISTS (SELECT 1 FROM public.winkel_order_regels
                WHERE order_id = v_order.id AND klaar_op > (now() AT TIME ZONE 'Europe/Amsterdam')::DATE) THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'nog_niet_geweest');
    END IF;

    SELECT * INTO v_bon FROM public.toonbank_bonnen
     WHERE id = p_bon_id AND organization_id = p_org FOR NO KEY UPDATE;
    IF NOT FOUND OR v_bon.soort <> 'verkoop' OR v_bon.status <> 'afgerond' THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'bon_onbekend');
    END IF;
    v_basis := v_basis || jsonb_build_object('bonnummer', v_bon.bonnummer);
    IF EXISTS (SELECT 1 FROM public.btw_kassa_uitsluitingen WHERE organization_id = p_org AND datum = v_bon.bedrijfsdag) THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'dag_telt_niet');
    END IF;
    v_ruimte := private.winkel_bon_ruimte(v_bon.id);
    IF v_ruimte < v_order.rest_cents THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'bon_te_klein', 'rest_cents', v_order.rest_cents, 'ruimte_cents', GREATEST(v_ruimte, 0));
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'klaargezet', klaargezet_at IS NOT NULL) ORDER BY id), '[]'::JSONB)
      INTO v_regels FROM public.winkel_order_regels WHERE order_id = v_order.id AND opgehaald_at IS NULL;
    SELECT COALESCE(jsonb_agg(id ORDER BY id), '[]'::JSONB)
      INTO v_dozen FROM public.winkel_dozen WHERE order_id = v_order.id AND opgehaald_at IS NULL;
    SELECT COALESCE(jsonb_agg(DISTINCT p.naam), '[]'::JSONB) INTO v_tellen
      FROM public.winkel_order_regel_componenten c
      JOIN public.winkel_order_regels r ON r.id = c.order_regel_id
      JOIN public.winkel_producten p ON p.id = c.product_id
     WHERE r.order_id = v_order.id AND r.klaargezet_at IS NULL AND p.voorraad IS NOT NULL;

    INSERT INTO public.winkel_bon_koppelingen (organization_id, order_id, bon_id, bedrag_cents, vorige_betaalmethode, regels, dozen, na_te_tellen, gekoppeld_door)
    VALUES (p_org, v_order.id, v_bon.id, v_order.rest_cents, v_order.betaalmethode, v_regels, v_dozen, v_tellen, v_uid);

    -- Geen rest_betaald_at: dat veld is omzet.
    UPDATE public.winkel_orders SET rest_cents = 0, betaalmethode = 'buiten_kassa' WHERE id = v_order.id;
    UPDATE public.winkel_order_regels
       SET klaargezet_at = COALESCE(klaargezet_at, v_bon.gebeurd_at), opgehaald_at = v_bon.gebeurd_at, opgehaald_door = v_uid, opgehaald_bron = 'ba'
     WHERE order_id = v_order.id AND opgehaald_at IS NULL;
    UPDATE public.winkel_dozen SET opgehaald_at = v_bon.gebeurd_at, opgehaald_door = v_uid
     WHERE order_id = v_order.id AND opgehaald_at IS NULL;

    RETURN v_basis || jsonb_build_object('uitkomst', 'gekoppeld', 'bedrag_cents', v_order.rest_cents, 'na_te_tellen', v_tellen);
END $$;
COMMENT ON FUNCTION public.winkel_bon_koppelen(UUID, BIGINT, UUID) IS
    'Sluit een afhaalbestelling af met de bestaande kassabon. Boekt geen omzet, geen betaling en geen voorraad.';
REVOKE ALL ON FUNCTION public.winkel_bon_koppelen(UUID, BIGINT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.winkel_bon_koppelen(UUID, BIGINT, UUID) TO authenticated, service_role;


CREATE OR REPLACE FUNCTION public.winkel_bon_ontkoppelen(p_org UUID, p_order_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order public.winkel_orders%ROWTYPE;
    v_k     public.winkel_bon_koppelingen%ROWTYPE;
BEGIN
    PERFORM private.winkel_bon_beheerder(p_org);
    SELECT * INTO v_order FROM public.winkel_orders
     WHERE id = p_order_id AND organization_id = p_org FOR NO KEY UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('uitkomst', 'onbekend'); END IF;
    PERFORM 1 FROM public.winkel_order_regels WHERE order_id = v_order.id ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.winkel_dozen WHERE order_id = v_order.id ORDER BY id FOR UPDATE;
    SELECT * INTO v_k FROM public.winkel_bon_koppelingen WHERE order_id = v_order.id AND ongedaan_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('uitkomst', 'niet_gekoppeld', 'nummer', v_order.nummer); END IF;
    IF v_order.status <> 'betaald' OR v_order.betaalmethode IS DISTINCT FROM 'buiten_kassa' OR v_order.rest_cents <> 0
       OR v_order.rest_betaald_at IS NOT NULL OR v_order.totaal_cents <> v_k.bedrag_cents THEN
        RETURN jsonb_build_object('uitkomst', 'gewijzigd', 'nummer', v_order.nummer);
    END IF;

    UPDATE public.winkel_orders SET rest_cents = v_k.bedrag_cents, betaalmethode = v_k.vorige_betaalmethode WHERE id = v_order.id;
    UPDATE public.winkel_order_regels r
       SET opgehaald_at = NULL, opgehaald_door = NULL, opgehaald_bron = NULL,
           klaargezet_at = CASE WHEN (x->>'klaargezet')::BOOLEAN THEN r.klaargezet_at END
      FROM jsonb_array_elements(v_k.regels) x
     WHERE r.id = (x->>'id')::BIGINT AND r.order_id = v_order.id;
    UPDATE public.winkel_dozen SET opgehaald_at = NULL, opgehaald_door = NULL
     WHERE order_id = v_order.id AND v_k.dozen @> to_jsonb(id);
    UPDATE public.winkel_bon_koppelingen SET ongedaan_at = now(), ongedaan_door = auth.uid() WHERE id = v_k.id;
    RETURN jsonb_build_object('uitkomst', 'ontkoppeld', 'nummer', v_order.nummer);
END $$;
REVOKE ALL ON FUNCTION public.winkel_bon_ontkoppelen(UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.winkel_bon_ontkoppelen(UUID, BIGINT) TO authenticated, service_role;
