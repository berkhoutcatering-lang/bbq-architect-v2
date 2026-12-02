-- ════════════════════════════════════════════════════════════════════════════
--  Toonbank contract 1.4: kadopakketten en bestellingen aan de toonbank
--  Ontwerp: hopbites-toonbank docs/superpowers/specs/2026-11-26-kadopakketten-design.md §7
--  Contract: packages/kern/src/contract/bestellingen.ts en afhalen.ts (1.4)
--  Test: supabase/tests/toonbank_bestellingen.sql (alleen op de testdatabase)
-- ════════════════════════════════════════════════════════════════════════════
--
--  Een kant-en-klaar pakket (POST pakketten)
--    toonbank_pakket_maken(…)   maakt een artikel: alleen kanaal toonbank, niet
--        op de website (publiek false), met een slot per product, de
--        pakketprijs, een vaste btw-verdeling naar de winkelwaarde van de inhoud
--        en de alcoholvlag. Alleen met een goedkeuring van de eigenaar (inloggen
--        met doel pakket_maken, 60 s, eenmalig). Idempotent op gebeurtenis_id
--        (winkel_artikelen.toonbank_gebeurtenis_id).
--
--  Een bestelling (POST bestellingen)
--    toonbank_bestelling_maken(…)   een winkel_orders-rij met status
--        'bestelling' en bron 'toonbank': afhalen, betalen bij ophalen, rest 0.
--        Geen betaling, dus geen omzet, geen wegzettaak en geen mail. "Vrij"
--        wordt voor alle onderdelen samen gecontroleerd, met de producten
--        vergrendeld in id-volgorde; bij te weinig: te_weinig_vrij met de
--        tekorten per product, en er is niets vastgelegd. Idempotent op
--        gebeurtenis_id (sleutel 'toonbank-<gebeurtenis_id>').
--        Een samengesteld pakket is een regel op het verborgen artikel
--        "Kadopakket op bestelling" met eigen onderdelen, prijs en
--        btw-verdeling, en een eigen toonbank_artikel_id. Prijs, btw-verdeling
--        en statiegeld liggen per regel vast (momentopname).
--    toonbank_bestelling_wijzigen(…)  verlengen (nieuwe ophaaldag) en annuleren.
--
--  Reservering
--    Een open bestelling telt mee in winkel_bezetting_product,
--    winkel_vrij_producten en winkel_reserveringen (en zo in toonbank_vrij,
--    winkel_controleer_capaciteit en winkel_vrij_artikelen) tot de regel is
--    opgehaald of de order geannuleerd. Hij vervalt niet vanzelf.
--
--  Afhalen
--    toonbank_afhaallijst(p_org, p_datum, p_met_bestellingen)  met
--        bestellingen alleen als de tablet contract 1.4 of hoger heeft: een
--        open bestelling vanaf de ophaaldag (ook van eerdere dagen), een
--        opgehaalde op de ophaaldag of de dag van ophalen.
--    De bon betaalt de bestelling: regels met prijs_bron 'bestelling' en het
--        order_id. toonbank_boek_bon zet dan de regels op opgehaald (de
--        reservering eindigt vóór de voorraad van de bon wordt geboekt), toetst
--        aantallen en prijzen tegen de opgeslagen bestelling, en zet een tweede
--        bon, een geannuleerde of onbekende order in "Te controleren".
--    toonbank_ophaal_vraag: een order uit de toonbank gaat via
--        private.toonbank_bestelling_ophalen: vraagt een bon_id, boekt geen
--        voorraad en geen rest.
-- ════════════════════════════════════════════════════════════════════════════

-- ── 1. Kolommen en controles ─────────────────────────────────────────────────

ALTER TABLE public.winkel_orders DROP CONSTRAINT IF EXISTS winkel_orders_status_check;
ALTER TABLE public.winkel_orders ADD CONSTRAINT winkel_orders_status_check
    CHECK (status = ANY (ARRAY['wacht', 'betaald', 'afgebroken', 'mislukt', 'verlopen', 'geannuleerd', 'bestelling']));
ALTER TABLE public.winkel_orders DROP CONSTRAINT IF EXISTS winkel_orders_bron_check;
ALTER TABLE public.winkel_orders ADD CONSTRAINT winkel_orders_bron_check
    CHECK (bron IS NULL OR bron = ANY (ARRAY['website', 'mail', 'telefoon', 'balie', 'anders', 'toonbank']));
-- Een bestelling komt altijd uit de toonbank.
ALTER TABLE public.winkel_orders DROP CONSTRAINT IF EXISTS winkel_orders_bestelling_toonbank;
ALTER TABLE public.winkel_orders ADD CONSTRAINT winkel_orders_bestelling_toonbank
    CHECK (status <> 'bestelling' OR bron = 'toonbank');
CREATE INDEX IF NOT EXISTS winkel_orders_bestelling_idx ON public.winkel_orders (organization_id) WHERE status = 'bestelling';

ALTER TABLE public.winkel_order_regels ADD COLUMN IF NOT EXISTS btw_verdeling JSONB;
ALTER TABLE public.winkel_order_regels ADD COLUMN IF NOT EXISTS toonbank_artikel_id UUID;
COMMENT ON COLUMN public.winkel_order_regels.btw_verdeling IS
    'Bestelling uit de toonbank: de btw-verdeling van het artikel bij het bestellen, als [{pct, gewicht}] (null = één tarief, btw_pct).';
COMMENT ON COLUMN public.winkel_order_regels.toonbank_artikel_id IS
    'Bestelling uit de toonbank: het artikel_id dat de tablet voor een samengesteld pakket ziet (null = artikel_id).';

ALTER TABLE public.winkel_order_regel_componenten ADD COLUMN IF NOT EXISTS statiegeld_cents INTEGER;
ALTER TABLE public.winkel_order_regel_componenten DROP CONSTRAINT IF EXISTS winkel_order_regel_componenten_statiegeld_check;
ALTER TABLE public.winkel_order_regel_componenten ADD CONSTRAINT winkel_order_regel_componenten_statiegeld_check
    CHECK (statiegeld_cents IS NULL OR statiegeld_cents >= 0);
COMMENT ON COLUMN public.winkel_order_regel_componenten.statiegeld_cents IS
    'Bestelling uit de toonbank: het statiegeld per stuk van dit product bij het bestellen.';

ALTER TABLE public.winkel_artikelen ADD COLUMN IF NOT EXISTS toonbank_gebeurtenis_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS winkel_artikelen_toonbank_gebeurtenis_uniek
    ON public.winkel_artikelen (organization_id, toonbank_gebeurtenis_id) WHERE toonbank_gebeurtenis_id IS NOT NULL;
COMMENT ON COLUMN public.winkel_artikelen.toonbank_gebeurtenis_id IS
    'Een pakket uit de toonbank (POST pakketten): het gebeurtenis_id van dat verzoek, zodat een herhaling hetzelfde artikel geeft.';

ALTER TABLE public.toonbank_sessies DROP CONSTRAINT IF EXISTS toonbank_sessies_doel_check;
ALTER TABLE public.toonbank_sessies ADD CONSTRAINT toonbank_sessies_doel_check
    CHECK (doel = ANY (ARRAY['dienst', 'vrij_overschrijden', 'pakket_maken']));
ALTER TABLE public.toonbank_sessies DROP CONSTRAINT IF EXISTS toonbank_sessies_eigenaar;
ALTER TABLE public.toonbank_sessies ADD CONSTRAINT toonbank_sessies_eigenaar
    CHECK (doel NOT IN ('vrij_overschrijden', 'pakket_maken') OR rol = 'eigenaar');

ALTER TABLE public.toonbank_bon_regels DROP CONSTRAINT IF EXISTS toonbank_bon_regels_prijs_bron_check;
ALTER TABLE public.toonbank_bon_regels ADD CONSTRAINT toonbank_bon_regels_prijs_bron_check
    CHECK (prijs_bron IS NULL OR prijs_bron = ANY (ARRAY['catalogus', 'open_prijs', 'sticker', 'prijscode', 'bestelling']));

-- ── 2. Hulpfuncties ──────────────────────────────────────────────────────────

-- Een bedrag in euro's voor een melding: 2750 → "€ 27,50".
CREATE OR REPLACE FUNCTION private.toonbank_euro(p_cents BIGINT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
    SELECT CASE WHEN p_cents < 0 THEN '-' ELSE '' END || '€ ' || replace(to_char(abs(p_cents) / 100.0, 'FM9999990.00'), '.', ',');
$$;
REVOKE ALL ON FUNCTION private.toonbank_euro(BIGINT) FROM PUBLIC, anon, authenticated, service_role;

-- De btw per tarief van een bedrag, zoals btwVerdeling in src/lib/winkel/rekenen.ts:
-- eerst het bedrag over de tarieven naar gewicht (de restcent naar het grootste
-- deel), dan per deel het btw-deel. p_gewicht is [{pct, gewicht}] of null.
CREATE OR REPLACE FUNCTION private.winkel_btw_cents(p_bedrag INTEGER, p_btw_pct INTEGER, p_gewicht JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_totaal  NUMERIC;
    v_rij     RECORD;
    v_delen   JSONB := '{}'::JSONB;
    v_eerste  TEXT;
    v_som     BIGINT := 0;
    v_deel    BIGINT;
    v_uit     JSONB := '{}'::JSONB;
    v_k       TEXT;
    v_v       TEXT;
BEGIN
    SELECT COALESCE(sum((e->>'gewicht')::NUMERIC), 0) INTO v_totaal
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_gewicht) = 'array' THEN p_gewicht ELSE '[]'::JSONB END) e
     WHERE (e->>'gewicht')::NUMERIC > 0;
    IF v_totaal <= 0 THEN
        v_delen := jsonb_build_object(p_btw_pct::TEXT, p_bedrag);
    ELSE
        FOR v_rij IN
            SELECT (e->>'pct')::INTEGER AS pct, (e->>'gewicht')::NUMERIC AS g
              FROM jsonb_array_elements(p_gewicht) e
             WHERE (e->>'gewicht')::NUMERIC > 0
             ORDER BY (e->>'gewicht')::NUMERIC DESC
        LOOP
            v_eerste := COALESCE(v_eerste, v_rij.pct::TEXT);
            v_deel := floor(p_bedrag * v_rij.g / v_totaal);
            v_delen := v_delen || jsonb_build_object(v_rij.pct::TEXT, COALESCE((v_delen->>v_rij.pct::TEXT)::BIGINT, 0) + v_deel);
            v_som := v_som + v_deel;
        END LOOP;
        v_delen := v_delen || jsonb_build_object(v_eerste, (v_delen->>v_eerste)::BIGINT + (p_bedrag - v_som));
    END IF;
    FOR v_k, v_v IN SELECT * FROM jsonb_each_text(v_delen) LOOP
        v_uit := v_uit || jsonb_build_object(v_k, CASE WHEN v_k::INTEGER <= 0 THEN 0
                                                       ELSE round(v_v::NUMERIC * v_k::INTEGER / (100 + v_k::INTEGER))::BIGINT END);
    END LOOP;
    RETURN v_uit;
END $$;
REVOKE ALL ON FUNCTION private.winkel_btw_cents(INTEGER, INTEGER, JSONB) FROM PUBLIC, anon, authenticated, service_role;

-- Een pakket samenstellen uit de catalogus van nu (zoals pakketInhoud en
-- pakketPrijsFout in de kern van de Toonbank). p_cat is de uitvoer van
-- toonbank_catalogus. Uitkomst {reden} als het niet kan, anders
-- {inhoud_cents, alcohol, btw_pct, verdeling ([{pct, gewicht}], hoogste tarief
-- eerst), onderdelen ([{product_id, naam, hoeveelheid, eenheid, statiegeld_cents}])}.
CREATE OR REPLACE FUNCTION private.toonbank_pakket_samenstellen(p_cat JSONB, p_prijs_cents INTEGER, p_inhoud JSONB)
RETURNS JSONB
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_regel     JSONB;
    v_art       JSONB;
    v_aantal    INTEGER;
    v_inhoud    BIGINT := 0;
    v_alcohol   BOOLEAN := false;
    v_tarief    JSONB := '{}'::JSONB;
    v_ond       JSONB := '{}'::JSONB;
    v_o         JSONB;
    v_pid       TEXT;
    v_verdeling JSONB;
    v_btw       INTEGER;
    v_onderdelen JSONB;
BEGIN
    IF jsonb_typeof(p_inhoud) IS DISTINCT FROM 'array' OR jsonb_array_length(p_inhoud) NOT BETWEEN 1 AND 30 THEN
        RETURN jsonb_build_object('reden', 'Een pakket heeft 1 tot en met 30 artikelen.');
    END IF;
    FOR v_regel IN SELECT e FROM jsonb_array_elements(p_inhoud) e LOOP
        v_aantal := private.tb_int(v_regel->'aantal');
        IF v_aantal IS NULL OR v_aantal NOT BETWEEN 1 AND 99 THEN
            RETURN jsonb_build_object('reden', 'Van een artikel gaan er 1 tot en met 99 in een pakket.');
        END IF;
        SELECT a INTO v_art FROM jsonb_array_elements(p_cat->'artikelen') a WHERE a->>'artikel_id' = v_regel->>'artikel_id';
        IF v_art IS NULL THEN
            RETURN jsonb_build_object('reden', format('Artikel %s staat niet in de catalogus.', COALESCE(v_regel->>'artikel_id', '?')));
        END IF;
        -- magInPakket: te koop aan de toonbank, per stuk, geen prijs in de code,
        -- zelf geen pakket (geen btw-verdeling) en minstens één onderdeel.
        IF NOT COALESCE((v_art->>'actief')::BOOLEAN, false)
           OR NOT (v_art->'kanalen') ? 'toonbank'
           OR COALESCE(v_art->>'verkoop_per', 'stuk') = 'kg'
           OR COALESCE(v_art->>'prijscode_nr', '') <> ''
           OR COALESCE(jsonb_typeof(v_art->'btw_verdeling'), 'null') <> 'null'
           OR jsonb_array_length(COALESCE(v_art->'onderdelen', '[]'::JSONB)) < 1 THEN
            RETURN jsonb_build_object('reden', format('%s kan niet in een pakket.', v_art->>'naam'));
        END IF;
        v_inhoud := v_inhoud + v_aantal * (v_art->>'prijs_cents')::BIGINT;
        v_alcohol := v_alcohol OR COALESCE((v_art->>'alcohol')::BOOLEAN, false);
        v_tarief := v_tarief || jsonb_build_object(v_art->>'btw_pct',
            COALESCE((v_tarief->>(v_art->>'btw_pct'))::BIGINT, 0) + v_aantal * (v_art->>'prijs_cents')::BIGINT);
        FOR v_o IN SELECT o FROM jsonb_array_elements(v_art->'onderdelen') o LOOP
            v_pid := v_o->>'product_id';
            v_ond := v_ond || jsonb_build_object(v_pid, jsonb_build_object(
                'product_id', v_pid,
                'eenheid', COALESCE(v_ond->v_pid->>'eenheid', v_o->>'eenheid', 'stuk'),
                'hoeveelheid', COALESCE((v_ond->v_pid->>'hoeveelheid')::NUMERIC, 0) + (v_o->>'hoeveelheid')::NUMERIC * v_aantal,
                'eerste', COALESCE((v_ond->v_pid->>'eerste')::INTEGER, (SELECT count(*) FROM jsonb_object_keys(v_ond)))));
        END LOOP;
    END LOOP;

    IF p_prijs_cents IS NULL OR p_prijs_cents < 1 THEN
        RETURN jsonb_build_object('reden', 'Vul de pakketprijs in.');
    END IF;
    IF p_prijs_cents > 99999 THEN
        RETURN jsonb_build_object('reden', format('De pakketprijs is te hoog. Het maximum is %s.', private.toonbank_euro(99999)));
    END IF;
    -- Bij alcohol hooguit 25% onder de inhoud (alcoholPrijsToegestaan).
    IF v_alcohol AND p_prijs_cents::BIGINT * 100 < v_inhoud * 75 THEN
        RETURN jsonb_build_object('reden', format(
            'De pakketprijs ligt meer dan 25%% onder de inhoud (%s). Bij alcohol mag dat niet; maak de prijs minstens %s.',
            private.toonbank_euro(v_inhoud), private.toonbank_euro(ceil(v_inhoud * 75 / 100.0)::BIGINT)));
    END IF;

    SELECT jsonb_agg(jsonb_build_object('pct', k::INTEGER, 'gewicht', v::BIGINT) ORDER BY k::INTEGER DESC)
      INTO v_verdeling FROM jsonb_each_text(v_tarief) AS t(k, v);
    v_btw := CASE WHEN v_alcohol THEN 21 ELSE (v_verdeling->0->>'pct')::INTEGER END;

    SELECT jsonb_agg(jsonb_build_object(
               'product_id', o.value->>'product_id',
               'naam', COALESCE(p->>'naam', 'Onbekend'),
               'hoeveelheid', trim_scale((o.value->>'hoeveelheid')::NUMERIC),
               'eenheid', o.value->>'eenheid',
               'statiegeld_cents', CASE WHEN o.value->>'eenheid' = 'stuk' THEN COALESCE((p->>'statiegeld_cents')::INTEGER, 0) ELSE 0 END)
             ORDER BY (o.value->>'eerste')::INTEGER)
      INTO v_onderdelen
      FROM jsonb_each(v_ond) o
      LEFT JOIN LATERAL (SELECT x AS p FROM jsonb_array_elements(p_cat->'producten') x WHERE x->>'product_id' = o.value->>'product_id') pr ON true;

    RETURN jsonb_build_object('inhoud_cents', v_inhoud, 'alcohol', v_alcohol, 'btw_pct', v_btw,
                              'verdeling', v_verdeling, 'onderdelen', v_onderdelen);
END $$;
REVOKE ALL ON FUNCTION private.toonbank_pakket_samenstellen(JSONB, INTEGER, JSONB) FROM PUBLIC, anon, authenticated, service_role;

-- Het verborgen artikel waar elk samengesteld pakket van een bestelling op staat
-- (winkel_order_regels.artikel_id is verplicht). Geen kanaal, niet actief, niet
-- publiek: het komt nergens te koop. Eén per organisatie.
CREATE OR REPLACE FUNCTION private.toonbank_kadopakket_artikel(p_org UUID)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    SELECT id INTO v_id FROM public.winkel_artikelen WHERE organization_id = p_org AND slug = 'toonbank-kadopakket-op-bestelling';
    IF v_id IS NULL THEN
        INSERT INTO public.winkel_artikelen (organization_id, slug, naam, prijs_cents, btw_pct, actief, publiek, kanalen)
        VALUES (p_org, 'toonbank-kadopakket-op-bestelling', 'Kadopakket op bestelling', NULL, 21, false, false, '{}')
        ON CONFLICT (organization_id, slug) DO NOTHING
        RETURNING id INTO v_id;
        IF v_id IS NULL THEN
            SELECT id INTO v_id FROM public.winkel_artikelen WHERE organization_id = p_org AND slug = 'toonbank-kadopakket-op-bestelling';
        END IF;
    END IF;
    RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION private.toonbank_kadopakket_artikel(UUID) FROM PUBLIC, anon, authenticated, service_role;

-- ── 3. POST pakketten ────────────────────────────────────────────────────────
-- Uitkomst: {uitkomst: 'aangemaakt', artikel_id} | {uitkomst: 'ongeldig', reden}
--         | {uitkomst: 'goedkeuring_onjuist'} (de route maakt daar 403 van).
CREATE OR REPLACE FUNCTION public.toonbank_pakket_maken(
    p_org UUID, p_apparaat_id UUID, p_gebeurtenis_id UUID, p_goedkeuring_id UUID,
    p_naam TEXT, p_prijs_cents INTEGER, p_inhoud JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_id      UUID;
    v_naam    TEXT := btrim(COALESCE(p_naam, ''));
    v_pakket  JSONB;
    v_o       JSONB;
    v_nr      INTEGER := 0;
    v_volg    INTEGER;
BEGIN
    PERFORM private.vereis_org(p_org);
    IF p_gebeurtenis_id IS NULL OR p_apparaat_id IS NULL THEN
        RAISE EXCEPTION 'pakket: gebeurtenis_id en tablet zijn verplicht' USING ERRCODE = '22023';
    END IF;

    -- Al eerder gemaakt? Dan hetzelfde artikel, ook als de goedkeuring inmiddels verlopen is.
    SELECT id INTO v_id FROM public.winkel_artikelen WHERE organization_id = p_org AND toonbank_gebeurtenis_id = p_gebeurtenis_id;
    IF v_id IS NOT NULL THEN
        RETURN jsonb_build_object('uitkomst', 'aangemaakt', 'artikel_id', v_id);
    END IF;

    -- De goedkeuring: een sessie met doel pakket_maken van een eigenaar, op deze
    -- tablet, niet verlopen (1 minuut speling) en nog niet gebruikt. Vergrendeld,
    -- zodat twee verzoeken met dezelfde goedkeuring er niet allebei door komen.
    PERFORM 1
       FROM public.toonbank_sessies s
       JOIN public.personeel pe ON pe.id = s.medewerker_id
      WHERE s.id = p_goedkeuring_id AND s.organization_id = p_org AND s.apparaat_id = p_apparaat_id
        AND s.doel = 'pakket_maken' AND s.rol = 'eigenaar' AND pe.toonbank_rol = 'eigenaar'
        AND s.beeindigd_at IS NULL AND now() <= s.geldig_tot + INTERVAL '1 minute'
        AND (s.gebruikt_gebeurtenis_id IS NULL OR s.gebruikt_gebeurtenis_id = p_gebeurtenis_id)
      FOR UPDATE OF s;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('uitkomst', 'goedkeuring_onjuist');
    END IF;

    IF length(v_naam) NOT BETWEEN 1 AND 40 THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'De naam van het pakket is 1 tot en met 40 tekens.');
    END IF;
    v_pakket := private.toonbank_pakket_samenstellen(public.toonbank_catalogus(p_org), p_prijs_cents, p_inhoud);
    IF v_pakket ? 'reden' THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', v_pakket->>'reden');
    END IF;

    SELECT COALESCE(max(a.toonbank_volgorde), 0) + 1 INTO v_volg
      FROM public.winkel_artikelen a WHERE a.organization_id = p_org AND 'toonbank' = ANY (a.kanalen);

    INSERT INTO public.winkel_artikelen (
        organization_id, slug, naam, eenheid, prijs_cents, btw_pct, btw_verdeling, alcohol,
        actief, publiek, kanalen, toonbank_volgorde, verkoop_per, toonbank_gebeurtenis_id)
    VALUES (
        p_org, 'pakket-' || replace(p_gebeurtenis_id::TEXT, '-', ''), v_naam, 'per stuk', p_prijs_cents,
        (v_pakket->>'btw_pct')::INTEGER,
        (SELECT jsonb_object_agg(e->>'pct', (e->>'gewicht')::BIGINT) FROM jsonb_array_elements(v_pakket->'verdeling') e),
        (v_pakket->>'alcohol')::BOOLEAN,
        true, false, ARRAY['toonbank'], v_volg, 'stuk', p_gebeurtenis_id)
    ON CONFLICT (organization_id, toonbank_gebeurtenis_id) WHERE toonbank_gebeurtenis_id IS NOT NULL DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT id INTO v_id FROM public.winkel_artikelen WHERE organization_id = p_org AND toonbank_gebeurtenis_id = p_gebeurtenis_id;
        RETURN jsonb_build_object('uitkomst', 'aangemaakt', 'artikel_id', v_id);
    END IF;

    FOR v_o IN SELECT e FROM jsonb_array_elements(v_pakket->'onderdelen') e LOOP
        v_nr := v_nr + 1;
        INSERT INTO public.winkel_artikel_slots (organization_id, artikel_id, volgorde, slot_type, naam, hoeveelheid, eenheid, standaard_product_id)
        VALUES (p_org, v_id, v_nr, 'overig', left(v_o->>'naam', 200), (v_o->>'hoeveelheid')::NUMERIC, v_o->>'eenheid', (v_o->>'product_id')::UUID);
    END LOOP;

    UPDATE public.toonbank_sessies SET gebruikt_gebeurtenis_id = p_gebeurtenis_id
     WHERE id = p_goedkeuring_id AND gebruikt_gebeurtenis_id IS NULL;

    RETURN jsonb_build_object('uitkomst', 'aangemaakt', 'artikel_id', v_id);
END $$;
REVOKE ALL ON FUNCTION public.toonbank_pakket_maken(UUID, UUID, UUID, UUID, TEXT, INTEGER, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toonbank_pakket_maken(UUID, UUID, UUID, UUID, TEXT, INTEGER, JSONB) TO service_role;

-- ── 4. POST bestellingen ─────────────────────────────────────────────────────
-- p_regels: [{soort: 'artikel', artikel_id, aantal} | {soort: 'pakket', naam, prijs_cents, inhoud}]
-- Uitkomst: {uitkomst: 'aangemaakt', order_id, nummer}
--         | {uitkomst: 'te_weinig_vrij', tekorten: [{product_id, naam, vrij, nodig}]}
--         | {uitkomst: 'ongeldig', reden}
CREATE OR REPLACE FUNCTION public.toonbank_bestelling_maken(
    p_org UUID, p_gebeurtenis_id UUID, p_naam TEXT, p_ophaaldag DATE, p_regels JSONB, p_medewerker_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_inst      public.winkel_instellingen%ROWTYPE;
    v_order     public.winkel_orders%ROWTYPE;
    v_naam      TEXT := btrim(COALESCE(p_naam, ''));
    v_sleutel   TEXT;
    v_vandaag   DATE := (now() AT TIME ZONE 'Europe/Amsterdam')::DATE;
    v_jaar      INTEGER := EXTRACT(YEAR FROM (now() AT TIME ZONE 'Europe/Amsterdam'))::INTEGER;
    v_cat       JSONB;
    v_verborgen UUID;
    v_r         JSONB;
    v_art       JSONB;
    v_pakket    JSONB;
    v_aantal    INTEGER;
    v_regels    JSONB := '[]'::JSONB;
    v_regel     JSONB;
    v_nodig     JSONB := '{}'::JSONB;
    v_c         JSONB;
    v_tekorten  JSONB;
    v_regel_id  BIGINT;
    v_sub       BIGINT := 0;
    v_statieg   BIGINT := 0;
    v_btw       JSONB := '{}'::JSONB;
    v_k         TEXT;
    v_v         TEXT;
    v_nummer    TEXT;
BEGIN
    PERFORM private.vereis_org(p_org);
    IF p_gebeurtenis_id IS NULL THEN
        RAISE EXCEPTION 'bestelling: gebeurtenis_id ontbreekt' USING ERRCODE = '22023';
    END IF;
    v_sleutel := 'toonbank-' || p_gebeurtenis_id::TEXT;

    -- Zoals winkel_plaats_order: eerst de winkelinstellingen (het ordernummer).
    SELECT * INTO v_inst FROM public.winkel_instellingen WHERE organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'De winkel is in BBQ Architect nog niet ingericht.');
    END IF;

    -- Al eerder gevraagd? Dan dezelfde order.
    SELECT * INTO v_order FROM public.winkel_orders
     WHERE organization_id = p_org AND sleutel = v_sleutel AND status <> 'verlopen';
    IF FOUND THEN
        RETURN jsonb_build_object('uitkomst', 'aangemaakt', 'order_id', v_order.id, 'nummer', v_order.nummer);
    END IF;

    IF length(v_naam) NOT BETWEEN 1 AND 60 THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'De naam is 1 tot en met 60 tekens.');
    END IF;
    IF p_ophaaldag IS NULL OR p_ophaaldag < v_vandaag THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'De ophaaldag is vandaag of later.');
    END IF;
    IF p_ophaaldag > v_vandaag + 366 THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'De ophaaldag ligt meer dan een jaar vooruit.');
    END IF;
    IF jsonb_typeof(p_regels) IS DISTINCT FROM 'array' OR jsonb_array_length(p_regels) NOT BETWEEN 1 AND 50 THEN
        RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'Een bestelling heeft 1 tot en met 50 regels.');
    END IF;

    -- De regels, met prijs, btw-verdeling, onderdelen en statiegeld van nu.
    v_cat := public.toonbank_catalogus(p_org);
    FOR v_r IN SELECT e FROM jsonb_array_elements(p_regels) e LOOP
        IF v_r->>'soort' = 'artikel' THEN
            v_aantal := private.tb_int(v_r->'aantal');
            IF v_aantal IS NULL OR v_aantal NOT BETWEEN 1 AND 99 THEN
                RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'Van een artikel bestel je 1 tot en met 99 stuks.');
            END IF;
            SELECT a INTO v_art FROM jsonb_array_elements(v_cat->'artikelen') a WHERE a->>'artikel_id' = v_r->>'artikel_id';
            IF v_art IS NULL OR NOT COALESCE((v_art->>'actief')::BOOLEAN, false) OR NOT (v_art->'kanalen') ? 'toonbank' THEN
                RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'Een artikel in de bestelling staat niet meer in de catalogus.');
            END IF;
            IF COALESCE(v_art->>'verkoop_per', 'stuk') = 'kg' OR COALESCE(v_art->>'prijscode_nr', '') <> '' THEN
                RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden',
                    format('%s wordt gewogen of heeft de prijs in de streepjescode; dat kan niet op bestelling.', v_art->>'naam'));
            END IF;
            v_regels := v_regels || jsonb_build_object(
                'artikel_id', v_art->>'artikel_id', 'toonbank_artikel_id', NULL,
                'slug', (SELECT a.slug FROM public.winkel_artikelen a WHERE a.id = (v_art->>'artikel_id')::UUID),
                'naam', v_art->>'naam', 'aantal', v_aantal, 'stuk_cents', (v_art->>'prijs_cents')::INTEGER,
                'btw_pct', (v_art->>'btw_pct')::INTEGER, 'btw_verdeling', v_art->'btw_verdeling',
                'alcohol', COALESCE((v_art->>'alcohol')::BOOLEAN, false),
                'componenten', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                               'product_id', o->>'product_id',
                               'naam', COALESCE(p->>'naam', 'Onbekend'),
                               'hoeveelheid', (o->>'hoeveelheid')::NUMERIC * v_aantal,
                               'eenheid', COALESCE(o->>'eenheid', 'stuk'),
                               'statiegeld_cents', CASE WHEN COALESCE(o->>'eenheid', 'stuk') = 'stuk' THEN COALESCE((p->>'statiegeld_cents')::INTEGER, 0) ELSE 0 END)
                             ORDER BY n)
                      FROM jsonb_array_elements(v_art->'onderdelen') WITH ORDINALITY AS x(o, n)
                      LEFT JOIN LATERAL (SELECT y AS p FROM jsonb_array_elements(v_cat->'producten') y WHERE y->>'product_id' = o->>'product_id') pr ON true),
                    '[]'::JSONB));
        ELSIF v_r->>'soort' = 'pakket' THEN
            IF length(btrim(COALESCE(v_r->>'naam', ''))) NOT BETWEEN 1 AND 40 THEN
                RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'De naam van een pakket is 1 tot en met 40 tekens.');
            END IF;
            v_pakket := private.toonbank_pakket_samenstellen(v_cat, private.tb_int(v_r->'prijs_cents')::INTEGER, v_r->'inhoud');
            IF v_pakket ? 'reden' THEN
                RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', v_pakket->>'reden');
            END IF;
            v_verborgen := COALESCE(v_verborgen, private.toonbank_kadopakket_artikel(p_org));
            v_regels := v_regels || jsonb_build_object(
                'artikel_id', v_verborgen, 'toonbank_artikel_id', gen_random_uuid(),
                'slug', 'toonbank-kadopakket-op-bestelling',
                'naam', btrim(v_r->>'naam'), 'aantal', 1, 'stuk_cents', private.tb_int(v_r->'prijs_cents')::INTEGER,
                'btw_pct', (v_pakket->>'btw_pct')::INTEGER,
                -- Zoals de catalogus: geen verdeling als er maar één tarief is en dat het btw-tarief is.
                'btw_verdeling', CASE WHEN jsonb_array_length(v_pakket->'verdeling') = 1
                                           AND (v_pakket->'verdeling'->0->>'pct')::INTEGER = (v_pakket->>'btw_pct')::INTEGER
                                      THEN NULL ELSE v_pakket->'verdeling' END,
                'alcohol', (v_pakket->>'alcohol')::BOOLEAN,
                'componenten', v_pakket->'onderdelen');
        ELSE
            RETURN jsonb_build_object('uitkomst', 'ongeldig', 'reden', 'Een regel is een artikel of een pakket.');
        END IF;
    END LOOP;

    -- Wat er per product nodig is, alle regels samen.
    FOR v_regel IN SELECT e FROM jsonb_array_elements(v_regels) e LOOP
        FOR v_c IN SELECT e FROM jsonb_array_elements(v_regel->'componenten') e LOOP
            v_nodig := v_nodig || jsonb_build_object(v_c->>'product_id',
                COALESCE((v_nodig->>(v_c->>'product_id'))::NUMERIC, 0) + (v_c->>'hoeveelheid')::NUMERIC);
        END LOOP;
    END LOOP;

    -- Vrij voor alle onderdelen samen: de producten vergrendeld in id-volgorde
    -- (zoals winkel_controleer_capaciteit), dan per bijgehouden product
    -- vergelijken. Niet bijgehouden (voorraad leeg) telt niet.
    PERFORM 1 FROM public.winkel_producten p
     WHERE p.organization_id = p_org AND p.id IN (SELECT k::UUID FROM jsonb_object_keys(v_nodig) k)
     ORDER BY p.id FOR UPDATE;
    SELECT jsonb_agg(jsonb_build_object('product_id', t.id, 'naam', t.naam, 'vrij', trim_scale(round(t.vrij, 3)), 'nodig', trim_scale(round(t.nodig, 3)))
                     ORDER BY t.naam, t.id)
      INTO v_tekorten
      FROM (SELECT p.id, p.naam, p.voorraad - public.winkel_bezetting_product(p.id, NULL) AS vrij, (v_nodig->>p.id::TEXT)::NUMERIC AS nodig
              FROM public.winkel_producten p
             WHERE p.organization_id = p_org AND p.id IN (SELECT k::UUID FROM jsonb_object_keys(v_nodig) k)
               AND p.voorraad IS NOT NULL) t
     WHERE t.vrij < t.nodig;
    IF v_tekorten IS NOT NULL THEN
        RETURN jsonb_build_object('uitkomst', 'te_weinig_vrij', 'tekorten', v_tekorten);
    END IF;

    -- Bedragen: per regel aantal × prijs; statiegeld per stuk apart; btw per tarief.
    FOR v_regel IN SELECT e FROM jsonb_array_elements(v_regels) e LOOP
        v_sub := v_sub + (v_regel->>'aantal')::BIGINT * (v_regel->>'stuk_cents')::BIGINT;
        v_statieg := v_statieg + COALESCE((SELECT sum((c->>'hoeveelheid')::NUMERIC * (c->>'statiegeld_cents')::INTEGER)
                                             FROM jsonb_array_elements(v_regel->'componenten') c), 0)::BIGINT;
    END LOOP;

    -- Het ordernummer, zoals winkel_plaats_order.
    IF v_inst.nummer_jaar IS DISTINCT FROM v_jaar THEN
        v_inst.nummer_jaar := v_jaar;
        v_inst.nummer_laatste := 0;
    END IF;
    v_inst.nummer_laatste := v_inst.nummer_laatste + 1;
    UPDATE public.winkel_instellingen
       SET nummer_jaar = v_inst.nummer_jaar, nummer_laatste = v_inst.nummer_laatste
     WHERE organization_id = p_org;
    v_nummer := v_inst.nummer_prefix || '-' || v_jaar || '-' || lpad(v_inst.nummer_laatste::TEXT, 4, '0');

    INSERT INTO public.winkel_orders (
        organization_id, nummer, token, sleutel, status, bron, leverwijze, moment_id,
        contact_naam, contact_email, subtotaal_cents, leverkosten_cents, totaal_cents, btw_cents,
        reservering_tot, terug_url, betaalwijze, nu_te_betalen_cents, rest_cents, status_reden)
    VALUES (
        p_org, v_nummer, replace(gen_random_uuid()::TEXT || gen_random_uuid()::TEXT, '-', ''), v_sleutel,
        'bestelling', 'toonbank', 'afhalen', NULL,
        v_naam, '', v_sub, 0, v_sub + v_statieg, '{}'::JSONB,
        ((p_ophaaldag + 1)::TIMESTAMP AT TIME ZONE 'Europe/Amsterdam'), '', 'bij_afhalen', 0, 0,
        'Bestelling aan de toonbank; betalen bij ophalen')
    RETURNING * INTO v_order;

    FOR v_regel IN SELECT e FROM jsonb_array_elements(v_regels) e LOOP
        INSERT INTO public.winkel_order_regels (
            organization_id, order_id, artikel_id, toonbank_artikel_id, slug, naam, aantal, eenheid,
            stuk_cents, bedrag_cents, btw_pct, btw_cents, btw_verdeling, alcohol, moment_id, eenheden, voorraad_eenheden, klaar_op)
        VALUES (
            p_org, v_order.id, (v_regel->>'artikel_id')::UUID, (v_regel->>'toonbank_artikel_id')::UUID,
            COALESCE(v_regel->>'slug', 'onbekend'), v_regel->>'naam', (v_regel->>'aantal')::INTEGER, 'per stuk',
            (v_regel->>'stuk_cents')::INTEGER, (v_regel->>'aantal')::INTEGER * (v_regel->>'stuk_cents')::INTEGER,
            (v_regel->>'btw_pct')::INTEGER,
            private.winkel_btw_cents((v_regel->>'aantal')::INTEGER * (v_regel->>'stuk_cents')::INTEGER, (v_regel->>'btw_pct')::INTEGER,
                                     NULLIF(v_regel->'btw_verdeling', 'null'::JSONB)),
            NULLIF(v_regel->'btw_verdeling', 'null'::JSONB), (v_regel->>'alcohol')::BOOLEAN, NULL, 0, 0, p_ophaaldag)
        RETURNING id INTO v_regel_id;

        FOR v_k, v_v IN SELECT * FROM jsonb_each_text(private.winkel_btw_cents(
                (v_regel->>'aantal')::INTEGER * (v_regel->>'stuk_cents')::INTEGER, (v_regel->>'btw_pct')::INTEGER,
                NULLIF(v_regel->'btw_verdeling', 'null'::JSONB))) LOOP
            v_btw := v_btw || jsonb_build_object(v_k, COALESCE((v_btw->>v_k)::BIGINT, 0) + v_v::BIGINT);
        END LOOP;

        FOR v_c IN SELECT e FROM jsonb_array_elements(v_regel->'componenten') e LOOP
            INSERT INTO public.winkel_order_regel_componenten (
                organization_id, order_regel_id, product_id, slot_type, naam, hoeveelheid, eenheid, statiegeld_cents)
            VALUES (
                p_org, v_regel_id, (v_c->>'product_id')::UUID, 'overig', left(COALESCE(v_c->>'naam', ''), 200),
                (v_c->>'hoeveelheid')::NUMERIC, COALESCE(v_c->>'eenheid', 'stuk'), COALESCE((v_c->>'statiegeld_cents')::INTEGER, 0));
        END LOOP;
    END LOOP;

    UPDATE public.winkel_orders SET btw_cents = v_btw WHERE id = v_order.id;

    RETURN jsonb_build_object('uitkomst', 'aangemaakt', 'order_id', v_order.id, 'nummer', v_order.nummer);
END $$;
REVOKE ALL ON FUNCTION public.toonbank_bestelling_maken(UUID, UUID, TEXT, DATE, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toonbank_bestelling_maken(UUID, UUID, TEXT, DATE, JSONB, UUID) TO service_role;

-- ── 5. Verlengen en annuleren ────────────────────────────────────────────────
-- Uitkomst: {uitkomst: verlengd | geannuleerd | al_opgehaald | onbekend}
CREATE OR REPLACE FUNCTION public.toonbank_bestelling_wijzigen(p_org UUID, p_order_id BIGINT, p_actie TEXT, p_ophaaldag DATE DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order public.winkel_orders%ROWTYPE;
BEGIN
    PERFORM private.vereis_org(p_org);
    IF p_actie IS NULL OR p_actie NOT IN ('verlengen', 'annuleren') THEN
        RAISE EXCEPTION 'bestelling: actie is verlengen of annuleren' USING ERRCODE = '22023';
    END IF;
    IF p_actie = 'verlengen' AND p_ophaaldag IS NULL THEN
        RAISE EXCEPTION 'bestelling: verlengen vraagt een ophaaldag' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_order FROM public.winkel_orders
     WHERE id = p_order_id AND organization_id = p_org AND bron = 'toonbank'
     FOR NO KEY UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('uitkomst', 'onbekend');
    END IF;
    IF EXISTS (SELECT 1 FROM public.winkel_order_regels r WHERE r.order_id = v_order.id AND r.opgehaald_at IS NOT NULL) THEN
        RETURN jsonb_build_object('uitkomst', 'al_opgehaald');
    END IF;

    IF p_actie = 'verlengen' THEN
        IF v_order.status <> 'bestelling' THEN
            RETURN jsonb_build_object('uitkomst', 'onbekend');
        END IF;
        UPDATE public.winkel_order_regels SET klaar_op = p_ophaaldag
         WHERE order_id = v_order.id AND organization_id = p_org AND klaar_op IS DISTINCT FROM p_ophaaldag;
        -- reservering_tot is alleen ter informatie; de wijziging maakt de afhaallijst en vrij opnieuw.
        UPDATE public.winkel_orders
           SET reservering_tot = ((p_ophaaldag + 1)::TIMESTAMP AT TIME ZONE 'Europe/Amsterdam')
         WHERE id = v_order.id;
        RETURN jsonb_build_object('uitkomst', 'verlengd');
    END IF;

    IF v_order.status = 'bestelling' THEN
        UPDATE public.winkel_orders
           SET status = 'geannuleerd', geannuleerd_at = now(), status_reden = 'Geannuleerd aan de toonbank'
         WHERE id = v_order.id;
    END IF;
    RETURN jsonb_build_object('uitkomst', 'geannuleerd');
END $$;
REVOKE ALL ON FUNCTION public.toonbank_bestelling_wijzigen(UUID, BIGINT, TEXT, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toonbank_bestelling_wijzigen(UUID, BIGINT, TEXT, DATE) TO service_role;

-- ── 6. De bestelling in de afhaallijst ───────────────────────────────────────
-- {ophaaldag, te_betalen_cents, regels: [{artikel, aantal}], statiegeld: [{product_id, statiegeld_cents}]}
-- Het artikel zoals het bij het bestellen vastlag (AfhaalBestelling in het contract).
CREATE OR REPLACE FUNCTION private.toonbank_bestelling_json(p_order_id BIGINT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
    SELECT jsonb_build_object(
        'ophaaldag',        to_char(min(r.klaar_op), 'YYYY-MM-DD'),
        'te_betalen_cents', (SELECT o.totaal_cents FROM public.winkel_orders o WHERE o.id = p_order_id),
        'regels', jsonb_agg(jsonb_build_object(
            'artikel', jsonb_build_object(
                'artikel_id',    COALESCE(r.toonbank_artikel_id, r.artikel_id),
                'naam',          r.naam,
                'prijs_cents',   r.stuk_cents,
                'btw_pct',       r.btw_pct,
                'btw_verdeling', r.btw_verdeling,
                'alcohol',       r.alcohol,
                'groep',         NULL,
                'volgorde',      0,
                'favoriet',      false,
                'foto_url',      NULL,
                'onderdelen',    COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                                     'product_id',  c.product_id,
                                                     'hoeveelheid', trim_scale(round(c.hoeveelheid / r.aantal, 3)),
                                                     'eenheid',     c.eenheid) ORDER BY c.id)
                                             FROM public.winkel_order_regel_componenten c
                                            WHERE c.order_regel_id = r.id AND c.product_id IS NOT NULL), '[]'::JSONB),
                'actief',        true,
                'kanalen',       jsonb_build_array('toonbank')),
            'aantal', r.aantal) ORDER BY r.id),
        'statiegeld', COALESCE((SELECT jsonb_agg(jsonb_build_object('product_id', s.product_id, 'statiegeld_cents', s.statiegeld_cents) ORDER BY s.eerste)
                                  FROM (SELECT c.product_id, max(COALESCE(c.statiegeld_cents, 0)) AS statiegeld_cents, min(c.id) AS eerste
                                          FROM public.winkel_order_regel_componenten c
                                          JOIN public.winkel_order_regels rr ON rr.id = c.order_regel_id
                                         WHERE rr.order_id = p_order_id AND c.product_id IS NOT NULL
                                         GROUP BY c.product_id) s), '[]'::JSONB))
      FROM public.winkel_order_regels r
     WHERE r.order_id = p_order_id;
$$;
-- Wordt aangeroepen door toonbank_afhaallijst (geen SECURITY DEFINER), dus service_role mag hem uitvoeren.
REVOKE ALL ON FUNCTION private.toonbank_bestelling_json(BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.toonbank_bestelling_json(BIGINT) TO service_role;

-- ── 7. Ophalen van een bestelling (vanuit toonbank_ophaal_vraag) ─────────────
-- Volgorde zoals de nep-BA van de Toonbank: onbekend (ook geannuleerd),
-- al_opgehaald, geweigerd / leeftijd_nodig, rest_nodig (geen bon_id; de rest is
-- het te betalen bedrag), niet_betaald (de bon staat niet in BBQ Architect of
-- heeft geen regels van deze bestelling), opgehaald. Boekt geen voorraad (dat
-- doet de bon) en geen rest.
CREATE OR REPLACE FUNCTION private.toonbank_bestelling_ophalen(
    p_org UUID, p_order_id BIGINT, p_bon_id UUID, p_leeftijd TEXT, p_leeftijd_at TIMESTAMPTZ, p_medewerker_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_order   public.winkel_orders%ROWTYPE;
    v_alcohol BOOLEAN;
    v_at      TIMESTAMPTZ;
    v_basis   JSONB;
BEGIN
    SELECT * INTO v_order FROM public.winkel_orders WHERE id = p_order_id AND organization_id = p_org;
    IF NOT FOUND OR v_order.status <> 'bestelling' THEN
        RETURN jsonb_build_object('uitkomst', 'onbekend', 'order_id', p_order_id, 'nummer', v_order.nummer, 'rest_cents', 0);
    END IF;
    v_basis := jsonb_build_object('order_id', v_order.id, 'nummer', v_order.nummer);

    SELECT max(r.opgehaald_at) INTO v_at FROM public.winkel_order_regels r
     WHERE r.order_id = v_order.id AND r.opgehaald_medewerker_id IS NOT NULL;
    IF v_at IS NOT NULL THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'al_opgehaald', 'rest_cents', 0, 'opgehaald_at', v_at);
    END IF;

    SELECT COALESCE(bool_or(r.alcohol), false) INTO v_alcohol FROM public.winkel_order_regels r WHERE r.order_id = v_order.id;
    IF v_alcohol AND p_leeftijd = 'geweigerd' THEN
        UPDATE public.winkel_orders SET leeftijd_geweigerd_at = p_leeftijd_at, leeftijd_geweigerd_door = NULL WHERE id = v_order.id;
        RETURN v_basis || jsonb_build_object('uitkomst', 'geweigerd', 'rest_cents', v_order.totaal_cents, 'geweigerd_at', p_leeftijd_at);
    END IF;
    IF v_alcohol AND p_leeftijd IS DISTINCT FROM 'vastgesteld' THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'leeftijd_nodig', 'rest_cents', v_order.totaal_cents);
    END IF;
    IF p_bon_id IS NULL THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'rest_nodig', 'rest_cents', v_order.totaal_cents);
    END IF;

    -- De bon: geboekt (afgerond, verkoop) of nog in de wachtrij van het journaal,
    -- met minstens één regel van deze bestelling.
    IF NOT EXISTS (SELECT 1 FROM public.toonbank_bonnen b
                     JOIN public.toonbank_bon_regels br ON br.bon_id = b.id
                    WHERE b.id = p_bon_id AND b.organization_id = p_org AND b.status = 'afgerond' AND b.soort = 'verkoop'
                      AND br.soort = 'verkoop' AND br.prijs_bron = 'bestelling' AND br.order_id = v_order.id)
       AND NOT EXISTS (SELECT 1 FROM public.toonbank_journaal j
                        WHERE j.organization_id = p_org AND j.verwerk_status = 'wacht' AND j.soort = 'bon'
                          AND j.payload->>'bon_id' = p_bon_id::TEXT AND j.payload->>'status' = 'afgerond'
                          AND EXISTS (SELECT 1 FROM jsonb_array_elements(j.payload->'regels') e
                                       WHERE e->>'soort' = 'verkoop' AND e->>'prijs_bron' = 'bestelling'
                                         AND private.tb_int(e->'order_id') = v_order.id)) THEN
        RETURN v_basis || jsonb_build_object('uitkomst', 'niet_betaald', 'rest_cents', v_order.totaal_cents);
    END IF;

    v_at := now();
    UPDATE public.winkel_order_regels
       SET opgehaald_at = COALESCE(opgehaald_at, v_at),
           opgehaald_bron = COALESCE(opgehaald_bron, 'toonbank'),
           opgehaald_medewerker_id = p_medewerker_id,
           leeftijd_vastgesteld_at = CASE WHEN alcohol AND p_leeftijd = 'vastgesteld' THEN p_leeftijd_at ELSE leeftijd_vastgesteld_at END
     WHERE order_id = v_order.id AND organization_id = p_org;
    SELECT max(r.opgehaald_at) INTO v_at FROM public.winkel_order_regels r WHERE r.order_id = v_order.id;
    RETURN v_basis || jsonb_build_object('uitkomst', 'opgehaald', 'rest_cents', 0, 'opgehaald_at', v_at, 'boekingen', '[]'::JSONB);
END $$;
REVOKE ALL ON FUNCTION private.toonbank_bestelling_ophalen(UUID, BIGINT, UUID, TEXT, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated, service_role;

-- ── 8. De bon betaalt de bestelling (vanuit toonbank_boek_bon) ───────────────
-- Na het opslaan van de regels en vóór het boeken van de voorraad: zo eindigt
-- de reservering op het moment dat de voorraad van de bon afgaat, en ziet de
-- tekortcontrole na de bon de bestelling niet meer als reservering.
-- Nooit een weigering: wat niet klopt wordt een controle ("Te controleren").
CREATE OR REPLACE FUNCTION private.toonbank_controleer_bestelling(p_org UUID, p_bon_id UUID, p_soort TEXT, p_status TEXT, p_tijd TIMESTAMPTZ)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_oid    BIGINT;
    v_order  public.winkel_orders%ROWTYPE;
    v_uit    JSONB := '[]'::JSONB;
    v_af     TEXT;
    v_andere TEXT;
BEGIN
    FOR v_oid IN SELECT DISTINCT br.order_id FROM public.toonbank_bon_regels br
                  WHERE br.bon_id = p_bon_id AND br.soort = 'verkoop' AND br.prijs_bron = 'bestelling'
                  ORDER BY 1 LOOP
        IF p_soort <> 'verkoop' OR p_status <> 'afgerond' THEN
            CONTINUE;
        END IF;
        SELECT * INTO v_order FROM public.winkel_orders
         WHERE id = v_oid AND organization_id = p_org FOR NO KEY UPDATE;
        IF NOT FOUND OR v_order.bron IS DISTINCT FROM 'toonbank' THEN
            v_uit := v_uit || jsonb_build_object('code', 'bestelling_onbekend', 'melding',
                format('Afgerekend als bestelling %s, maar die bestelling bestaat niet.', COALESCE(v_order.nummer, v_oid::TEXT)));
            CONTINUE;
        END IF;
        IF v_order.status = 'geannuleerd' THEN
            v_uit := v_uit || jsonb_build_object('code', 'bestelling_geannuleerd', 'melding',
                format('Bestelling %s was geannuleerd, maar is toch afgerekend.', v_order.nummer));
            CONTINUE;
        END IF;

        -- Een tweede bon voor dezelfde bestelling.
        SELECT string_agg(DISTINCT b.bonnummer, ', ') INTO v_andere
          FROM public.toonbank_bon_regels br
          JOIN public.toonbank_bonnen b ON b.id = br.bon_id
         WHERE br.order_id = v_order.id AND br.prijs_bron = 'bestelling' AND br.soort = 'verkoop'
           AND b.id <> p_bon_id AND b.organization_id = p_org AND b.status = 'afgerond' AND b.soort = 'verkoop';
        IF v_andere IS NOT NULL THEN
            v_uit := v_uit || jsonb_build_object('code', 'bestelling_dubbel', 'melding',
                format('Bestelling %s is al afgerekend op %s. Dubbel betaald?', v_order.nummer, v_andere));
            CONTINUE;
        END IF;

        -- Aantallen en prijzen tegen de opgeslagen bestelling, per artikel en stukprijs.
        SELECT string_agg(format('%s: %s × %s op de bon, %s × %s besteld',
                                 COALESCE(x.naam, '?'), COALESCE(x.bon_n, 0), private.toonbank_euro(COALESCE(x.bon_stuk, 0)),
                                 COALESCE(x.order_n, 0), private.toonbank_euro(COALESCE(x.order_stuk, 0))), '; ' ORDER BY x.naam)
          INTO v_af
          FROM (
              SELECT COALESCE(b.naam, o.naam) AS naam, b.n AS bon_n, b.stuk AS bon_stuk, o.n AS order_n, o.stuk AS order_stuk
                FROM (SELECT br.artikel_id AS aid, br.stuk_cents AS stuk, sum(br.aantal) AS n, min(br.naam) AS naam
                        FROM public.toonbank_bon_regels br
                       WHERE br.bon_id = p_bon_id AND br.soort = 'verkoop' AND br.prijs_bron = 'bestelling' AND br.order_id = v_order.id
                       GROUP BY 1, 2) b
                FULL JOIN (SELECT COALESCE(r.toonbank_artikel_id, r.artikel_id) AS aid, r.stuk_cents AS stuk, sum(r.aantal) AS n, min(r.naam) AS naam
                             FROM public.winkel_order_regels r
                            WHERE r.order_id = v_order.id
                            GROUP BY 1, 2) o
                  ON o.aid = b.aid AND o.stuk = b.stuk
               WHERE b.n IS DISTINCT FROM o.n
          ) x;
        IF v_af IS NOT NULL THEN
            v_uit := v_uit || jsonb_build_object('code', 'bestelling_afwijking', 'melding',
                format('Bestelling %s staat anders op de bon dan besteld. %s.', v_order.nummer, v_af));
        END IF;
        IF EXISTS (SELECT 1 FROM public.toonbank_bon_regels br
                    WHERE br.bon_id = p_bon_id AND br.soort = 'verkoop' AND br.prijs_bron = 'bestelling' AND br.order_id = v_order.id
                      AND (COALESCE(br.korting_cents, 0) <> 0 OR br.bedrag_cents IS DISTINCT FROM br.aantal * br.stuk_cents)) THEN
            v_uit := v_uit || jsonb_build_object('code', 'bestelling_korting', 'melding',
                format('Op de regels van bestelling %s staat korting; de prijs lag vast bij het bestellen.', v_order.nummer));
        END IF;

        -- Opgehaald: de reservering eindigt (de voorraad gaat af via de bon).
        UPDATE public.winkel_order_regels
           SET opgehaald_at = COALESCE(p_tijd, now()), opgehaald_bron = 'toonbank'
         WHERE order_id = v_order.id AND organization_id = p_org AND opgehaald_at IS NULL;
    END LOOP;
    RETURN v_uit;
END $$;
REVOKE ALL ON FUNCTION private.toonbank_controleer_bestelling(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated, service_role;

-- ── 9. Bestaande functies, alleen het nodige aangepast ───────────────────────
-- 9a. De reservering: een open bestelling telt mee tot ophalen of annuleren.

CREATE OR REPLACE FUNCTION public.winkel_bezetting_product(p_product_id uuid, p_zonder_order bigint DEFAULT NULL::bigint)
 RETURNS numeric
 LANGUAGE sql
 STABLE
AS $function$
    SELECT COALESCE(SUM(c.hoeveelheid), 0)::NUMERIC
    FROM public.winkel_order_regel_componenten c
    JOIN public.winkel_order_regels r ON r.id = c.order_regel_id
    JOIN public.winkel_orders o ON o.id = r.order_id
    WHERE c.product_id = p_product_id
      AND r.klaargezet_at IS NULL
      AND (p_zonder_order IS NULL OR o.id <> p_zonder_order)
      AND (o.status = 'betaald' OR (o.status = 'wacht' AND o.reservering_tot > now())
                OR (o.status = 'bestelling' AND r.opgehaald_at IS NULL));
$function$
;

CREATE OR REPLACE FUNCTION public.winkel_vrij_producten(p_org uuid)
 RETURNS TABLE(product_id uuid, naam text, eenheid text, ligt_er numeric, gereserveerd numeric, vrij numeric, bijgehouden boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    PERFORM private.vereis_org(p_org);

    RETURN QUERY
    WITH bezet AS (
        SELECT c.product_id AS pid, SUM(c.hoeveelheid)::NUMERIC AS n
          FROM public.winkel_order_regel_componenten c
          JOIN public.winkel_order_regels r ON r.id = c.order_regel_id
          JOIN public.winkel_orders o ON o.id = r.order_id
         WHERE c.product_id IN (SELECT wp.id FROM public.winkel_producten wp WHERE wp.organization_id = p_org)
           AND r.klaargezet_at IS NULL
           AND (o.status = 'betaald' OR (o.status = 'wacht' AND o.reservering_tot > now())
                OR (o.status = 'bestelling' AND r.opgehaald_at IS NULL))
         GROUP BY c.product_id
    )
    SELECT p.id,
           p.naam,
           p.eenheid,
           p.voorraad,
           COALESCE(b.n, 0)::NUMERIC,
           CASE WHEN p.voorraad IS NULL THEN NULL ELSE p.voorraad - COALESCE(b.n, 0) END,
           p.voorraad IS NOT NULL
      FROM public.winkel_producten p
      LEFT JOIN bezet b ON b.pid = p.id
     WHERE p.organization_id = p_org
     ORDER BY p.naam, p.id;
END $function$
;

CREATE OR REPLACE FUNCTION public.winkel_reserveringen(p_org uuid, p_product_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(product_id uuid, order_id bigint, nummer text, naam text, afhaalmoment timestamp with time zone, aantal numeric, betaald boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    PERFORM private.vereis_org(p_org);

    RETURN QUERY
    SELECT c.product_id,
           o.id,
           o.nummer,
           o.contact_naam,
           MIN(CASE WHEN m.id IS NOT NULL
                    THEN (m.datum + COALESCE(m.van, TIME '00:00')) AT TIME ZONE 'Europe/Amsterdam'
                    ELSE r.klaar_op::TIMESTAMP AT TIME ZONE 'Europe/Amsterdam' END),
           SUM(c.hoeveelheid)::NUMERIC,
           o.status = 'betaald'
      FROM public.winkel_order_regel_componenten c
      JOIN public.winkel_order_regels r ON r.id = c.order_regel_id
      JOIN public.winkel_orders o ON o.id = r.order_id
      LEFT JOIN public.winkel_momenten m ON m.id = COALESCE(r.moment_id, o.moment_id)
     WHERE c.product_id IN (SELECT wp.id FROM public.winkel_producten wp
                             WHERE wp.organization_id = p_org
                               AND (p_product_id IS NULL OR wp.id = p_product_id))
       AND r.klaargezet_at IS NULL
       AND (o.status = 'betaald' OR (o.status = 'wacht' AND o.reservering_tot > now())
                OR (o.status = 'bestelling' AND r.opgehaald_at IS NULL))
     GROUP BY c.product_id, o.id, o.nummer, o.contact_naam, o.status
     ORDER BY c.product_id, o.id;
END $function$
;

-- 9b. De vorm van een bon: prijs_bron bestelling, met order_id.
CREATE OR REPLACE FUNCTION private.toonbank_bon_fouten(p jsonb)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    f      TEXT[] := '{}';
    r      JSONB;
    b      JSONB;
    o      JSONB;
    v_nr   BIGINT;
    v_nrs  BIGINT[] := '{}';
    v_s    TEXT;
BEGIN
    IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN
        RETURN ARRAY['de bon is geen object'];
    END IF;
    IF private.tb_uuid(p->>'bon_id') IS NULL THEN f := array_append(f, 'bon_id is geen uuid'); END IF;
    IF COALESCE(p->>'bonnummer', '') !~ '^T[0-9]+-[0-9]{6,}$' THEN f := array_append(f, 'bonnummer is niet zoals T1-000412'); END IF;
    IF COALESCE(private.tb_int(p->'bon_volgnummer'), 0) < 1 THEN f := array_append(f, 'bon_volgnummer ontbreekt'); END IF;
    IF COALESCE(p->>'status', '') NOT IN ('afgerond', 'geannuleerd') THEN f := array_append(f, 'status is afgerond of geannuleerd'); END IF;
    IF COALESCE(p->>'kanaal', '') NOT IN ('winkel', 'event') THEN f := array_append(f, 'kanaal is winkel of event'); END IF;
    IF private.tb_int(p->'totaal_cents') IS NULL THEN f := array_append(f, 'totaal_cents ontbreekt'); END IF;
    IF COALESCE(jsonb_typeof(p->'afronding_cents'), 'null') <> 'null'
       AND (private.tb_int(p->'afronding_cents') IS NULL OR abs(private.tb_int(p->'afronding_cents')) > 2) THEN
        f := array_append(f, 'afronding_cents is −2 tot en met 2');
    END IF;
    IF jsonb_typeof(p->'leeftijd') = 'object' THEN
        IF COALESCE(p->'leeftijd'->>'uitkomst', '') NOT IN ('vastgesteld', 'geweigerd') OR private.tb_tijd(p->'leeftijd'->>'at') IS NULL THEN
            f := array_append(f, 'leeftijd: uitkomst vastgesteld of geweigerd, met een tijd');
        END IF;
    ELSIF COALESCE(jsonb_typeof(p->'leeftijd'), 'null') <> 'null' THEN
        f := array_append(f, 'leeftijd is een object of null');
    END IF;
    IF p->>'soort' = 'tegenbon' AND private.tb_uuid(p->>'verwijst_naar_bon_id') IS NULL THEN
        f := array_append(f, 'een tegenbon verwijst naar een bon (verwijst_naar_bon_id)');
    END IF;
    IF COALESCE(jsonb_typeof(p->'catalogus_versie'), 'null') <> 'null' AND private.tb_int(p->'catalogus_versie') IS NULL THEN
        f := array_append(f, 'catalogus_versie is een geheel getal');
    END IF;
    IF jsonb_typeof(p->'regels') IS DISTINCT FROM 'array' THEN
        RETURN array_append(f, 'regels is geen lijst');
    END IF;

    FOR r IN SELECT e FROM jsonb_array_elements(p->'regels') e LOOP
        v_nr := private.tb_int(r->'regelnr');
        IF jsonb_typeof(r) IS DISTINCT FROM 'object' OR v_nr IS NULL OR v_nr < 1 OR v_nr > 100000 THEN
            f := array_append(f, 'een regel zonder geldig regelnr');
            CONTINUE;
        END IF;
        IF v_nr = ANY (v_nrs) THEN f := array_append(f, format('regelnr %s staat er twee keer', v_nr)); END IF;
        v_nrs := array_append(v_nrs, v_nr);
        IF private.tb_int(r->'bedrag_cents') IS NULL THEN f := array_append(f, format('regel %s: bedrag_cents ontbreekt', v_nr)); END IF;
        v_s := r->>'soort';
        CASE v_s
            WHEN 'verkoop' THEN
                IF private.tb_int(r->'aantal') IS NULL THEN f := array_append(f, format('regel %s: aantal is een geheel getal', v_nr)); END IF;
                IF COALESCE(private.tb_int(r->'stuk_cents'), -1) < 0 THEN f := array_append(f, format('regel %s: stuk_cents ontbreekt', v_nr)); END IF;
                IF private.tb_int(r->'korting_cents') IS NULL THEN f := array_append(f, format('regel %s: korting_cents ontbreekt', v_nr)); END IF;
                IF jsonb_typeof(r->'alcohol') IS DISTINCT FROM 'boolean' THEN f := array_append(f, format('regel %s: alcohol is waar of onwaar', v_nr)); END IF;
                IF COALESCE(r->>'prijs_bron', '') NOT IN ('catalogus', 'open_prijs', 'sticker', 'prijscode', 'bestelling') THEN f := array_append(f, format('regel %s: prijs_bron', v_nr)); END IF;
                -- Contract 1.4: een regel van een bestelling uit de toonbank hoort bij een order.
                IF r->>'prijs_bron' = 'bestelling' AND COALESCE(private.tb_int(r->'order_id'), 0) < 1 THEN
                    f := array_append(f, format('regel %s: een regel van een bestelling heeft order_id', v_nr));
                END IF;
                -- 20261118130000_winkel_prijscode: een pakje met de prijs in de code (21…, 13 cijfers).
                IF r->>'prijs_bron' = 'prijscode' AND COALESCE(r->>'scan_code', '') !~ '^21[0-9]{11}$' THEN
                    f := array_append(f, format('regel %s: een prijscode heeft scan_code (21…, 13 cijfers)', v_nr));
                END IF;
                -- Contract 1.4: een gescande sticker heeft de stickercode, het gewicht en de kiloprijs.
                IF r->>'prijs_bron' = 'sticker' AND (COALESCE(r->>'scan_code', '') !~ '^29[0-9]{26}$'
                       OR COALESCE(private.tb_int(r->'gewicht_g'), 0) < 1 OR COALESCE(private.tb_int(r->'kiloprijs_cents'), -1) < 0) THEN
                    f := array_append(f, format('regel %s: een sticker heeft scan_code (29…), gewicht_g en kiloprijs_cents', v_nr));
                END IF;
                IF COALESCE(jsonb_typeof(r->'artikel_id'), 'null') <> 'null' AND private.tb_uuid(r->>'artikel_id') IS NULL THEN
                    f := array_append(f, format('regel %s: artikel_id is geen uuid', v_nr));
                END IF;
                IF jsonb_typeof(r->'btw') IS DISTINCT FROM 'array' OR jsonb_array_length(r->'btw') = 0 THEN
                    f := array_append(f, format('regel %s: btw per tarief ontbreekt', v_nr));
                ELSE
                    FOR b IN SELECT e FROM jsonb_array_elements(r->'btw') e LOOP
                        IF private.tb_int(b->'pct') IS NULL OR private.tb_int(b->'pct') NOT BETWEEN 0 AND 100 OR private.tb_int(b->'incl_cents') IS NULL THEN
                            f := array_append(f, format('regel %s: btw is [{pct, incl_cents}]', v_nr));
                        END IF;
                    END LOOP;
                END IF;
                IF jsonb_typeof(r->'onderdelen') IS DISTINCT FROM 'array' THEN
                    f := array_append(f, format('regel %s: onderdelen is een lijst', v_nr));
                ELSE
                    FOR o IN SELECT e FROM jsonb_array_elements(r->'onderdelen') e LOOP
                        IF private.tb_uuid(o->>'product_id') IS NULL OR COALESCE(private.tb_getal(o->'hoeveelheid'), 0) <= 0 THEN
                            f := array_append(f, format('regel %s: onderdeel zonder product_id of hoeveelheid', v_nr));
                        END IF;
                    END LOOP;
                END IF;
                IF COALESCE(jsonb_typeof(r->'goederen_terug'), 'null') NOT IN ('null', 'boolean') THEN
                    f := array_append(f, format('regel %s: goederen_terug is waar of onwaar', v_nr));
                END IF;
            WHEN 'statiegeld' THEN
                IF private.tb_int(r->'hoort_bij_regelnr') IS NULL OR private.tb_uuid(r->>'product_id') IS NULL OR private.tb_int(r->'aantal') IS NULL THEN
                    f := array_append(f, format('regel %s: statiegeld met hoort_bij_regelnr, product_id en aantal', v_nr));
                END IF;
            WHEN 'order_rest' THEN
                IF COALESCE(private.tb_int(r->'order_id'), 0) < 1 THEN f := array_append(f, format('regel %s: order_rest zonder order_id', v_nr)); END IF;
            WHEN 'betaling' THEN
                -- Contract 1.2: ook een cadeaubon. Geen code of geen reservering is geen fout in de vorm:
                -- de bon wordt geboekt en het wordt een controle (toonbank_cadeaubon_boek_bon).
                IF COALESCE(r->>'betaalmethode', '') NOT IN ('pin', 'contant', 'cadeaubon') THEN f := array_append(f, format('regel %s: betaalmethode is pin, contant of cadeaubon', v_nr)); END IF;
            ELSE
                f := array_append(f, format('regel %s: onbekende soort %s', v_nr, COALESCE(v_s, 'leeg')));
        END CASE;
    END LOOP;
    RETURN f;
END $function$
;

-- 9c. Een bon boeken: order_id bij een bestellingsregel, de bestelling afsluiten,
--     en geen 75%-toets tegen de catalogus voor een bestellingsregel.
CREATE OR REPLACE FUNCTION public.toonbank_boek_bon(p_journaal_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_j          public.toonbank_journaal%ROWTYPE;
    v_org        UUID;
    v_p          JSONB;
    v_fouten     TEXT[];
    v_app        public.toonbank_apparaten%ROWTYPE;
    v_bon_id     UUID;
    v_soort      TEXT;
    v_status     TEXT;
    v_tijd       TIMESTAMPTZ;
    v_bonnummer  TEXT;
    v_orig       public.toonbank_bonnen%ROWTYPE;
    v_mw         UUID;
    v_mw_naam    TEXT;
    v_leeftijd   JSONB;
    v_alcohol    BOOLEAN;
    v_r          JSONB;
    v_rsoort     TEXT;
    v_verwijst   BIGINT;
    v_rij        RECORD;
    v_voorraad   NUMERIC;
    v_n          NUMERIC;
    v_tekort     NUMERIC;
    v_sleutel    TEXT;
    v_m          JSONB;
    v_rstatus    JSONB := '{}'::JSONB;
    v_nieuw      TEXT;
    v_boekingen  JSONB := '[]'::JSONB;
    v_controles  JSONB := '[]'::JSONB;
    v_sommen     RECORD;
    v_btw        JSONB;
    v_uitkomst   TEXT;
    c_rang       CONSTANT JSONB := '{"nvt": 1, "niet_bijgehouden": 2, "geboekt": 3, "voor_telling": 4, "tekort_gecorrigeerd": 5}'::JSONB;
    v_verkocht   UUID[] := '{}';
    v_pid        UUID;
    v_rr         RECORD;
    v_tekorten   JSONB;
    v_orders     JSONB := '[]'::JSONB;
BEGIN
    SELECT * INTO v_j FROM public.toonbank_journaal WHERE id = p_journaal_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'journaalregel % bestaat niet', p_journaal_id USING ERRCODE = 'P0002';
    END IF;
    v_org := v_j.organization_id;
    PERFORM private.vereis_org(v_org);
    IF v_j.soort NOT IN ('bon', 'tegenbon') THEN
        RAISE EXCEPTION 'journaalregel % is geen bon maar %', p_journaal_id, v_j.soort USING ERRCODE = '22023';
    END IF;
    v_p := v_j.payload;

    -- 1. Het tekortslot: alleen deze transactie mag een tekort corrigeren.
    PERFORM set_config('app.winkel_tekort', 'aan', true);

    -- De vorm. Klopt die niet, dan wordt er niets geboekt (de wachtrij zet 'fout').
    v_fouten := private.toonbank_bon_fouten(v_p);
    IF v_j.apparaat_tijd IS NULL THEN v_fouten := array_append(v_fouten, 'moment is geen tijd'); END IF;
    IF private.tb_uuid(v_p->>'bon_id') IS DISTINCT FROM v_j.gebeurtenis_id THEN
        v_fouten := array_append(v_fouten, 'bon_id is niet gelijk aan gebeurtenis_id');
    END IF;
    IF (v_j.soort = 'tegenbon') <> (v_p->>'soort' = 'tegenbon') THEN
        v_fouten := array_append(v_fouten, 'soort van de melding en de bon verschillen');
    END IF;
    IF cardinality(v_fouten) > 0 THEN
        RAISE EXCEPTION 'bon klopt niet: %', array_to_string(v_fouten[1:8], '; ') USING ERRCODE = '22023';
    END IF;

    v_bon_id := v_j.gebeurtenis_id;
    v_soort := CASE WHEN v_j.soort = 'tegenbon' THEN 'tegenbon' ELSE 'verkoop' END;
    v_status := v_p->>'status';
    -- Review M2 punt 8: de tijd van de tablet, maar nooit later dan het moment
    -- waarop BBQ Architect de melding ontving (een klok die voorloopt).
    v_tijd := LEAST(v_j.apparaat_tijd, v_j.ontvangen_at);
    v_bonnummer := v_p->>'bonnummer';

    -- 2a. Bestaat de bon al: niets opnieuw (idempotent).
    IF EXISTS (SELECT 1 FROM public.toonbank_bonnen WHERE id = v_bon_id) THEN
        UPDATE public.toonbank_journaal
           SET verwerk_status = CASE WHEN verwerk_status IN ('wacht', 'fout') THEN 'verwerkt' ELSE verwerk_status END,
               verwerkt_at = COALESCE(verwerkt_at, now())
         WHERE id = p_journaal_id;
        PERFORM set_config('app.winkel_tekort', '', true);
        RETURN jsonb_build_object('uitkomst', 'bestond', 'bon_id', v_bon_id, 'bonnummer', v_bonnummer, 'boekingen', '[]'::JSONB);
    END IF;

    -- 2b. Een tegenbon wacht tot de bon waarnaar hij verwijst verwerkt is.
    IF v_soort = 'tegenbon' THEN
        SELECT * INTO v_orig FROM public.toonbank_bonnen
         WHERE id = private.tb_uuid(v_p->>'verwijst_naar_bon_id') AND organization_id = v_org;
        IF NOT FOUND THEN
            UPDATE public.toonbank_journaal
               SET pogingen = pogingen + 1, fout_code = 'wacht_op_bon',
                   fout_melding = format('wacht op bon %s', v_p->>'verwijst_naar_bon_id')
             WHERE id = p_journaal_id;
            PERFORM set_config('app.winkel_tekort', '', true);
            RETURN jsonb_build_object('uitkomst', 'wacht', 'bon_id', v_bon_id, 'bonnummer', v_bonnummer, 'boekingen', '[]'::JSONB);
        END IF;
    END IF;

    SELECT * INTO v_app FROM public.toonbank_apparaten WHERE id = v_j.apparaat_id;
    v_mw := private.tb_uuid(v_p->>'medewerker_id');
    IF v_mw IS NOT NULL THEN
        SELECT naam INTO v_mw_naam FROM public.personeel WHERE id = v_mw AND organization_id = v_org;
        IF NOT FOUND THEN
            v_controles := v_controles || jsonb_build_object('code', 'medewerker_onbekend', 'melding', 'De medewerker op de bon is onbekend in BBQ Architect.');
        END IF;
    END IF;
    v_leeftijd := CASE WHEN jsonb_typeof(v_p->'leeftijd') = 'object' THEN v_p->'leeftijd' END;
    SELECT COALESCE(bool_or((e->>'alcohol')::BOOLEAN AND private.tb_int(e->'aantal') > 0), false) INTO v_alcohol
      FROM jsonb_array_elements(v_p->'regels') e WHERE e->>'soort' = 'verkoop';

    -- De sommen van de bon.
    SELECT
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'verkoop'), 0)    AS omzet,
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'statiegeld'), 0) AS statiegeld,
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'order_rest'), 0) AS order_rest,
        COALESCE(sum(private.tb_int(e->'korting_cents')) FILTER (WHERE e->>'soort' = 'verkoop'), 0)   AS korting,
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'betaling'), 0)   AS betaald,
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'betaling' AND e->>'betaalmethode' = 'pin'), 0)     AS pin,
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'betaling' AND e->>'betaalmethode' = 'contant'), 0) AS contant,
        COALESCE(sum(private.tb_int(e->'bedrag_cents')) FILTER (WHERE e->>'soort' = 'betaling' AND e->>'betaalmethode' = 'cadeaubon'), 0) AS cadeaubon
      INTO v_sommen
      FROM jsonb_array_elements(v_p->'regels') e;

    -- De bon-btw: per tarief de incl van de verkoopregels optellen, één keer afronden.
    SELECT COALESCE(jsonb_object_agg(t.pct::TEXT, jsonb_build_object('incl_cents', t.incl, 'btw_cents', private.toonbank_btw_uit_incl(t.incl, t.pct))), '{}'::JSONB)
      INTO v_btw
      FROM (SELECT private.tb_int(b->'pct')::INTEGER AS pct, sum(private.tb_int(b->'incl_cents'))::BIGINT AS incl
              FROM jsonb_array_elements(v_p->'regels') e, jsonb_array_elements(e->'btw') b
             WHERE e->>'soort' = 'verkoop'
             GROUP BY 1) t;

    -- 2c. De bon.
    INSERT INTO public.toonbank_bonnen (
        id, organization_id, apparaat_id, journaal_id, bonnummer, bon_volgnummer, soort, status, verwijst_naar_bon_id, reden,
        kanaal, event_label, medewerker_id, medewerker_naam, leeftijd_vastgesteld, leeftijd_vastgesteld_at, leeftijd_geweigerd,
        catalogus_versie, voorraad_versie, totaal_cents, afronding_cents, omzet_incl_cents, btw, statiegeld_cents, order_rest_cents,
        korting_cents, pin_cents, contant_cents, cadeaubon_cents, prijs_afwijking, gebeurd_at, bedrijfsdag, ontvangen_at, verwerkt_at)
    VALUES (
        v_bon_id, v_org, v_j.apparaat_id, v_j.id, v_bonnummer, private.tb_int(v_p->'bon_volgnummer'), v_soort, v_status,
        CASE WHEN v_soort = 'tegenbon' THEN v_orig.id END,
        CASE WHEN v_soort = 'tegenbon' THEN left(v_p->>'reden', 500) END,
        v_p->>'kanaal', left(v_p->>'event_label', 120), v_mw, v_mw_naam,
        CASE WHEN v_alcohol AND v_status = 'afgerond' THEN COALESCE(v_leeftijd->>'uitkomst' = 'vastgesteld', false) END,
        CASE WHEN v_leeftijd->>'uitkomst' = 'vastgesteld' THEN LEAST(private.tb_tijd(v_leeftijd->>'at'), v_j.ontvangen_at) END,
        COALESCE(v_leeftijd->>'uitkomst' = 'geweigerd', false),
        private.tb_int(v_p->'catalogus_versie'), private.tb_int(v_p->'voorraad_versie'),
        private.tb_int(v_p->'totaal_cents'), COALESCE(private.tb_int(v_p->'afronding_cents'), 0),
        v_sommen.omzet, v_btw, v_sommen.statiegeld, v_sommen.order_rest, v_sommen.korting, v_sommen.pin, v_sommen.contant, v_sommen.cadeaubon,
        EXISTS (SELECT 1 FROM jsonb_array_elements(v_p->'regels') e
                  JOIN public.winkel_artikelen a ON a.id = private.tb_uuid(e->>'artikel_id') AND a.organization_id = v_org
                 WHERE e->>'soort' = 'verkoop' AND e->>'prijs_bron' = 'catalogus'
                   AND a.prijs_cents IS DISTINCT FROM private.tb_int(e->'stuk_cents')),
        -- gebeurd_at begrensd (punt 8); de bedrijfsdag uit dag_openen (K3).
        v_tijd, private.toonbank_bedrijfsdag(v_j.apparaat_id, v_j.apparaat_tijd, v_tijd), v_j.ontvangen_at, now());

    -- 2d. De regels (de onderdelen als momentopname).
    FOR v_r IN SELECT e FROM jsonb_array_elements(v_p->'regels') e ORDER BY private.tb_int(e->'regelnr') LOOP
        v_rsoort := v_r->>'soort';
        v_verwijst := NULL;
        IF v_soort = 'tegenbon' AND private.tb_int(v_r->'verwijst_naar_regelnr') IS NOT NULL THEN
            SELECT id INTO v_verwijst FROM public.toonbank_bon_regels
             WHERE bon_id = v_orig.id AND regelnr = private.tb_int(v_r->'verwijst_naar_regelnr');
            IF NOT FOUND THEN
                v_controles := v_controles || jsonb_build_object('code', 'regel_onbekend',
                    'melding', format('Regel %s verwijst naar regel %s van %s, die niet bestaat.', v_r->>'regelnr', v_r->>'verwijst_naar_regelnr', v_orig.bonnummer));
            END IF;
        END IF;
        INSERT INTO public.toonbank_bon_regels (
            organization_id, bon_id, regelnr, soort, artikel_id, open_prijs_groep, naam, aantal, stuk_cents, korting_cents,
            bedrag_cents, btw, alcohol, hoort_bij_regelnr, product_id, onderdelen, scan_code, prijs_bron, order_id,
            betaalmethode, betaal_bevestiging, contant_ontvangen_cents, wisselgeld_cents, voorraad_status,
            verwijst_naar_regel_id, verwijst_naar_regelnr, goederen_terug, cadeaubon_code, reservering_id)
        VALUES (
            v_org, v_bon_id, private.tb_int(v_r->'regelnr'), v_rsoort,
            CASE WHEN v_rsoort = 'verkoop' THEN private.tb_uuid(v_r->>'artikel_id') END,
            left(NULLIF(btrim(COALESCE(v_r->>'open_prijs_groep', '')), ''), 120),
            left(COALESCE(v_r->>'naam',
                          CASE v_rsoort WHEN 'statiegeld' THEN 'Statiegeld'
                                        WHEN 'order_rest' THEN btrim('Restbetaling ' || COALESCE(v_r->>'nummer', ''))
                                        WHEN 'betaling' THEN CASE v_r->>'betaalmethode' WHEN 'pin' THEN 'Pin' WHEN 'cadeaubon' THEN 'Cadeaubon' ELSE 'Contant' END END), 200),
            private.tb_getal(v_r->'aantal'),
            private.tb_int(v_r->'stuk_cents'), private.tb_int(v_r->'korting_cents'), private.tb_int(v_r->'bedrag_cents'),
            CASE WHEN v_rsoort = 'verkoop' THEN
                (SELECT jsonb_agg(jsonb_build_object('pct', private.tb_int(b->'pct'), 'incl_cents', private.tb_int(b->'incl_cents'),
                                                     'btw_cents', private.toonbank_btw_uit_incl(private.tb_int(b->'incl_cents'), private.tb_int(b->'pct')::INTEGER)))
                   FROM jsonb_array_elements(v_r->'btw') b) END,
            CASE WHEN v_rsoort = 'verkoop' THEN (v_r->>'alcohol')::BOOLEAN END,
            private.tb_int(v_r->'hoort_bij_regelnr'),
            CASE WHEN v_rsoort = 'statiegeld' THEN private.tb_uuid(v_r->>'product_id') END,
            CASE WHEN v_rsoort = 'verkoop' THEN v_r->'onderdelen' END,
            left(v_r->>'scan_code', 200),
            CASE WHEN v_rsoort = 'verkoop' THEN v_r->>'prijs_bron' END,
            CASE WHEN v_rsoort = 'order_rest' OR (v_rsoort = 'verkoop' AND v_r->>'prijs_bron' = 'bestelling') THEN private.tb_int(v_r->'order_id') END,
            CASE WHEN v_rsoort = 'betaling' THEN v_r->>'betaalmethode' END,
            CASE WHEN v_rsoort = 'betaling' THEN left(v_r->>'betaal_bevestiging', 40) END,
            CASE WHEN v_rsoort = 'betaling' THEN private.tb_int(v_r->'contant_ontvangen_cents') END,
            CASE WHEN v_rsoort = 'betaling' THEN private.tb_int(v_r->'wisselgeld_cents') END,
            CASE WHEN v_rsoort = 'verkoop' AND v_status = 'afgerond' AND private.tb_int(v_r->'aantal') <> 0
                      AND jsonb_array_length(v_r->'onderdelen') > 0 THEN NULL ELSE 'nvt' END,
            v_verwijst, private.tb_int(v_r->'verwijst_naar_regelnr'),
            CASE WHEN jsonb_typeof(v_r->'goederen_terug') = 'boolean' THEN (v_r->>'goederen_terug')::BOOLEAN END,
            CASE WHEN v_rsoort = 'betaling' AND v_r->>'betaalmethode' = 'cadeaubon' THEN left(private.cadeaubon_code(v_r->>'cadeaubon_code'), 40) END,
            CASE WHEN v_rsoort = 'betaling' AND v_r->>'betaalmethode' = 'cadeaubon' THEN private.tb_uuid(v_r->>'reservering_id') END);
    END LOOP;

    -- Contract 1.4: een bestelling uit de toonbank, afgerekend op deze bon. Vóór
    -- het boeken van de voorraad: dan eindigt de reservering eerst.
    v_controles := v_controles || private.toonbank_controleer_bestelling(v_org, v_bon_id, v_soort, v_status, v_tijd);

    IF v_status = 'afgerond' THEN
        -- 3. De producten van de bon, in id-volgorde (zoals winkel_controleer_capaciteit).
        PERFORM 1 FROM public.winkel_producten p
         WHERE p.organization_id = v_org
           AND p.id IN (SELECT (o->>'product_id')::UUID
                          FROM public.toonbank_bon_regels r, jsonb_array_elements(r.onderdelen) o
                         WHERE r.bon_id = v_bon_id AND r.voorraad_status IS NULL)
         ORDER BY p.id
           FOR UPDATE;

        -- 4. Per regel en per product (een product dat twee keer in een pakket zit telt één keer, opgeteld).
        FOR v_rij IN
            SELECT r.id AS regel_id, r.regelnr, r.aantal, r.goederen_terug, x.product_id, x.h, (p.id IS NOT NULL) AS bekend, p.naam
              FROM public.toonbank_bon_regels r
              CROSS JOIN LATERAL (SELECT (o->>'product_id')::UUID AS product_id, sum((o->>'hoeveelheid')::NUMERIC) AS h
                                    FROM jsonb_array_elements(r.onderdelen) o GROUP BY 1) x
              LEFT JOIN public.winkel_producten p ON p.id = x.product_id AND p.organization_id = v_org
             WHERE r.bon_id = v_bon_id AND r.voorraad_status IS NULL
             ORDER BY r.regelnr, x.product_id
        LOOP
            v_n := abs(v_rij.aantal) * v_rij.h;
            v_nieuw := NULL;
            IF NOT v_rij.bekend THEN
                v_nieuw := 'nvt';
                v_controles := v_controles || jsonb_build_object('code', 'product_onbekend',
                    'melding', format('Regel %s: product %s bestaat niet (meer) in BBQ Architect; niets afgeboekt.', v_rij.regelnr, v_rij.product_id));
            ELSIF v_rij.aantal < 0 AND (COALESCE(v_orig.status, '') = 'geannuleerd' OR v_rij.goederen_terug IS NOT TRUE) THEN
                -- Tegenbon zonder goederen terug in het schap (false), op een geannuleerde bon
                -- (er ging niets de deur uit), of zonder goederen_terug (review M2 klein 5:
                -- nooit raden, dus geen retour en Te controleren): geen voorraad.
                v_nieuw := 'nvt';
                IF COALESCE(v_orig.status, '') <> 'geannuleerd' AND v_rij.goederen_terug IS NULL THEN
                    v_controles := v_controles || jsonb_build_object('code', 'goederen_terug_onbekend', 'melding',
                        format('Regel %s: de tegenbon zegt niet of %s terug in het schap ligt; niets teruggeboekt. Tel het product.', v_rij.regelnr, v_rij.naam));
                END IF;
            ELSE
                -- 4.1 Al geboekt? Door naar het volgende product.
                v_sleutel := format('tb:%s:%s:%s:%s', v_bon_id, v_rij.regelnr, v_rij.product_id, CASE WHEN v_rij.aantal > 0 THEN 'verkoop' ELSE 'retour' END);
                IF EXISTS (SELECT 1 FROM public.winkel_voorraad_mutaties WHERE organization_id = v_org AND idempotency_key = v_sleutel) THEN
                    v_nieuw := 'geboekt';
                ELSE
                    SELECT voorraad INTO v_voorraad FROM public.winkel_producten WHERE id = v_rij.product_id;
                    IF v_voorraad IS NULL THEN
                        -- 4.2 Niet bijgehouden: de bon mislukt er nooit door.
                        v_nieuw := 'niet_bijgehouden';
                    ELSIF EXISTS (SELECT 1 FROM public.winkel_voorraad_mutaties t
                                   WHERE t.organization_id = v_org AND t.winkel_product_id = v_rij.product_id AND t.type = 'telling'
                                     AND COALESCE(t.gebeurd_at, t.created_at) > v_tijd) THEN
                        -- Review M2 klein 3: gebeurd vóór de laatste telling van dit product (een
                        -- late sync). Die telling heeft de verkoop of het retour al meegenomen;
                        -- nog eens boeken telt dubbel. Niets boeken, wel Te controleren.
                        v_nieuw := 'voor_telling';
                        v_controles := v_controles || jsonb_build_object('code', 'bon_voor_telling', 'melding',
                            format('Regel %s: %s is na deze bon (%s) nog geteld; die telling heeft hem al meegenomen, dus niets %s. Klopt de telling?',
                                   v_rij.regelnr, v_rij.naam, to_char(v_tijd AT TIME ZONE 'Europe/Amsterdam', 'DD-MM-YYYY HH24:MI'),
                                   CASE WHEN v_rij.aantal > 0 THEN 'afgeboekt' ELSE 'teruggeboekt' END));
                    ELSIF v_rij.aantal < 0 THEN
                        -- Tegenbon (negatief aantal), goederen terug in het schap: retour.
                        v_m := public.winkel_muteer_voorraad(
                            v_org, v_rij.product_id, 'retour', v_n,
                            p_notitie => format('Tegenbon %s r%s', v_bonnummer, v_rij.regelnr),
                            p_idempotency_key => v_sleutel,
                            p_gebeurd_at => v_tijd, p_toonbank_bon_regel_id => v_rij.regel_id);
                        v_boekingen := v_boekingen || jsonb_build_object('regelnr', v_rij.regelnr, 'product_id', v_rij.product_id,
                            'type', 'retour', 'hoeveelheid', v_n, 'voorraad', v_m->'voorraad');
                        v_nieuw := 'geboekt';
                    ELSE
                        -- 4.3 en 4.4 Het tekort eerst rechtzetten.
                        v_tekort := GREATEST(0, v_n - v_voorraad);
                        IF v_tekort > 0 THEN
                            v_m := public.winkel_muteer_voorraad(
                                v_org, v_rij.product_id, 'tekort_correctie', v_tekort,
                                p_notitie => format('Bon %s r%s: verkocht %s, systeem had %s', v_bonnummer, v_rij.regelnr, trim_scale(v_n), trim_scale(v_voorraad)),
                                p_idempotency_key => format('tb:%s:%s:%s:tekort', v_bon_id, v_rij.regelnr, v_rij.product_id),
                                p_gebeurd_at => v_tijd, p_toonbank_bon_regel_id => v_rij.regel_id);
                            v_boekingen := v_boekingen || jsonb_build_object('regelnr', v_rij.regelnr, 'product_id', v_rij.product_id,
                                'type', 'tekort_correctie', 'hoeveelheid', v_tekort, 'voorraad', v_m->'voorraad');
                        END IF;
                        -- 4.5 De volledige verkoop.
                        v_m := public.winkel_muteer_voorraad(
                            v_org, v_rij.product_id, 'verkoop_kassa', -v_n,
                            p_notitie => format('Bon %s r%s', v_bonnummer, v_rij.regelnr),
                            p_idempotency_key => v_sleutel,
                            p_gebeurd_at => v_tijd, p_toonbank_bon_regel_id => v_rij.regel_id);
                        v_boekingen := v_boekingen || jsonb_build_object('regelnr', v_rij.regelnr, 'product_id', v_rij.product_id,
                            'type', 'verkoop_kassa', 'hoeveelheid', -v_n, 'voorraad', v_m->'voorraad');
                        v_nieuw := CASE WHEN v_tekort > 0 THEN 'tekort_gecorrigeerd' ELSE 'geboekt' END;
                        v_verkocht := array_append(v_verkocht, v_rij.product_id);
                    END IF;
                END IF;
            END IF;
            -- De status van de regel: de "zwaarste" van zijn producten.
            IF COALESCE((c_rang->>v_nieuw)::INTEGER, 0) > COALESCE((c_rang->>(v_rstatus->>v_rij.regel_id::TEXT))::INTEGER, 0) THEN
                v_rstatus := v_rstatus || jsonb_build_object(v_rij.regel_id::TEXT, v_nieuw);
            END IF;
        END LOOP;
    END IF;

    -- Het tekortslot weer dicht: verder in deze transactie geen tekortcorrectie.
    PERFORM set_config('app.winkel_tekort', '', true);

    UPDATE public.toonbank_bon_regels r
       SET voorraad_status = COALESCE(v_rstatus->>r.id::TEXT, 'nvt')
     WHERE r.bon_id = v_bon_id AND r.voorraad_status IS NULL;

    -- 6. order_rest: alleen de koppeling naar de order.
    v_controles := v_controles || private.toonbank_controleer_order_rest(v_org, v_bon_id);
    -- Contract 1.4 (20261118120000_toonbank_sticker_controle): stickerregels narekenen.
    v_controles := v_controles || private.toonbank_controleer_sticker(v_p->'regels');
    -- 20261118130000_winkel_prijscode: pakjes met de prijs in de code.
    v_controles := v_controles || private.toonbank_controleer_prijscode(v_org, v_bon_id);

    -- Contract 1.2: de betalingen met een cadeaubon afschrijven, in deze
    -- transactie (idempotent op bon en reservering). Nooit een weigering: wat
    -- niet klopt (onbekende code, verlopen reservering, saldo onder nul) wordt
    -- een controle, dus "Te controleren"; de bon is dan wel geboekt.
    IF v_status = 'afgerond' THEN
        v_controles := v_controles || private.toonbank_cadeaubon_boek_bon(v_org, v_j.apparaat_id, v_bon_id, v_bonnummer, v_soort, v_p->'regels', v_tijd);
    END IF;

    -- Controles op de bon zelf: geen weigering, wel "Te controleren".
    -- Review M2 K1: de totaalcontrole alleen bij een afgeronde bon. Een
    -- geannuleerde bon maakt kern (maakGeannuleerdeBon) mét de regels die er
    -- nog op stonden, zonder betaling en met totaal 0; daar telt alleen dat er
    -- niets betaald is.
    IF v_status = 'afgerond'
       AND (v_sommen.betaald <> private.tb_int(v_p->'totaal_cents')
            OR v_sommen.omzet + v_sommen.statiegeld + v_sommen.order_rest + COALESCE(private.tb_int(v_p->'afronding_cents'), 0) <> private.tb_int(v_p->'totaal_cents')) THEN
        v_controles := v_controles || jsonb_build_object('code', 'totaal', 'melding',
            format('Het totaal klopt niet: betaald %s ct, regels %s ct + afronding %s ct, totaal %s ct.',
                   v_sommen.betaald, v_sommen.omzet + v_sommen.statiegeld + v_sommen.order_rest,
                   COALESCE(private.tb_int(v_p->'afronding_cents'), 0), private.tb_int(v_p->'totaal_cents')));
    ELSIF v_status = 'geannuleerd' AND v_sommen.betaald <> 0 THEN
        v_controles := v_controles || jsonb_build_object('code', 'geannuleerd_betaald', 'melding',
            format('Geannuleerde bon met %s ct aan betalingen: is er toch afgerekend?', v_sommen.betaald));
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_p->'regels') e
                WHERE e->>'soort' = 'verkoop'
                  AND (SELECT COALESCE(sum(private.tb_int(b->'incl_cents')), 0) FROM jsonb_array_elements(e->'btw') b) <> private.tb_int(e->'bedrag_cents')) THEN
        v_controles := v_controles || jsonb_build_object('code', 'btw_regel', 'melding', 'Bij een regel tellen de bedragen per btw-tarief niet op tot het regelbedrag.');
    END IF;
    IF v_status = 'afgerond' AND v_sommen.contant >= 300000 THEN
        v_controles := v_controles || jsonb_build_object('code', 'contant_limiet', 'melding',
            format('Contant %s ct op één bon: vanaf € 3.000 mag dat niet (Wwft).', v_sommen.contant));
    END IF;
    IF split_part(v_bonnummer, '-', 1) IS DISTINCT FROM v_app.code
       OR split_part(v_bonnummer, '-', 2)::NUMERIC IS DISTINCT FROM private.tb_int(v_p->'bon_volgnummer') THEN
        v_controles := v_controles || jsonb_build_object('code', 'bonnummer', 'melding',
            format('Bonnummer %s past niet bij tablet %s en bonvolgnummer %s.', v_bonnummer, v_app.code, v_p->>'bon_volgnummer'));
    END IF;
    IF v_status = 'afgerond' AND v_alcohol AND v_leeftijd IS NULL THEN
        v_controles := v_controles || jsonb_build_object('code', 'leeftijd_ontbreekt', 'melding', 'Alcohol verkocht zonder leeftijdscontrole op de bon.');
    ELSIF v_status = 'afgerond' AND v_alcohol AND v_leeftijd->>'uitkomst' = 'geweigerd' THEN
        v_controles := v_controles || jsonb_build_object('code', 'leeftijd_geweigerd', 'melding', 'Leeftijd geweigerd, maar er staat toch alcohol op de bon.');
    END IF;

    -- Review M2 klein 10: de alcoholregels (M6). Alcohol mag alleen als het in
    -- Instellingen → Toonbank aan staat, en een alcoholregel is minstens 75%
    -- van de gewone prijs (catalogusprijs × aantal); een open prijs op alcohol
    -- kan niet. Zoals controleerBon en alcoholPrijsToegestaan in kern.
    IF v_status = 'afgerond' AND v_soort = 'verkoop' AND v_alcohol THEN
        IF NOT COALESCE((SELECT i.toonbank_alcohol_toegestaan FROM public.winkel_instellingen i WHERE i.organization_id = v_org), false) THEN
            v_controles := v_controles || jsonb_build_object('code', 'alcohol_niet_toegestaan', 'melding',
                'Alcohol verkocht terwijl alcohol op de Toonbank uit staat (Instellingen → Toonbank).');
        END IF;
        FOR v_rr IN
            SELECT private.tb_int(e->'regelnr') AS regelnr, e->>'naam' AS naam, e->>'prijs_bron' AS bron,
                   private.tb_int(e->'bedrag_cents') AS bedrag, private.tb_int(e->'aantal') AS aantal, a.prijs_cents
              FROM jsonb_array_elements(v_p->'regels') e
              LEFT JOIN public.winkel_artikelen a ON a.id = private.tb_uuid(e->>'artikel_id') AND a.organization_id = v_org
             WHERE e->>'soort' = 'verkoop' AND (e->>'alcohol')::BOOLEAN AND private.tb_int(e->'aantal') > 0
             ORDER BY 1
        LOOP
            IF v_rr.bron = 'open_prijs' THEN
                v_controles := v_controles || jsonb_build_object('code', 'alcohol_prijs', 'melding',
                    format('Regel %s (%s): alcohol met een open prijs; dan is de 25%%-regel niet te controleren.', v_rr.regelnr, v_rr.naam));
            -- Een bestelling: de prijs lag vast bij het bestellen (een pakket is daar getoetst).
            ELSIF v_rr.bron IS DISTINCT FROM 'bestelling' AND v_rr.prijs_cents IS NOT NULL AND v_rr.bedrag * 100 < v_rr.prijs_cents::BIGINT * v_rr.aantal * 75 THEN
                v_controles := v_controles || jsonb_build_object('code', 'alcohol_prijs', 'melding',
                    format('Regel %s (%s): %s ct, minder dan 75%% van de gewone prijs (%s × %s ct): op alcohol hooguit 25%% korting.',
                           v_rr.regelnr, v_rr.naam, v_rr.bedrag, v_rr.aantal, v_rr.prijs_cents));
            END IF;
        END LOOP;
    END IF;

    -- Review M2 klein 5: een tegenbon op een geannuleerde bon, of meer terug dan verkocht.
    IF v_soort = 'tegenbon' AND v_status = 'afgerond' THEN
        IF v_orig.status = 'geannuleerd' THEN
            v_controles := v_controles || jsonb_build_object('code', 'tegenbon_op_geannuleerd', 'melding',
                format('Tegenbon op %s, een geannuleerde bon: daar is niets verkocht. Niets teruggeboekt.', v_orig.bonnummer));
        END IF;
        FOR v_rr IN
            SELECT o.regelnr, o.naam, o.aantal AS verkocht, sum(-t.aantal) AS terug
              FROM public.toonbank_bon_regels o
              JOIN public.toonbank_bon_regels t ON t.verwijst_naar_regel_id = o.id AND t.soort = 'verkoop'
              JOIN public.toonbank_bonnen tb ON tb.id = t.bon_id AND tb.status = 'afgerond'
             WHERE o.bon_id = v_orig.id AND o.soort = 'verkoop'
             GROUP BY o.regelnr, o.naam, o.aantal
            HAVING sum(-t.aantal) > o.aantal
             ORDER BY o.regelnr
        LOOP
            v_controles := v_controles || jsonb_build_object('code', 'tegenbon_te_veel', 'melding',
                format('Regel %s van %s (%s): %s verkocht, met de tegenbonnen in totaal %s terug.',
                       v_rr.regelnr, v_orig.bonnummer, v_rr.naam, trim_scale(v_rr.verkocht), trim_scale(v_rr.terug)));
        END LOOP;
        IF (SELECT COALESCE(sum(-tb.totaal_cents), 0) FROM public.toonbank_bonnen tb
             WHERE tb.verwijst_naar_bon_id = v_orig.id AND tb.status = 'afgerond') > GREATEST(v_orig.totaal_cents, 0) THEN
            v_controles := v_controles || jsonb_build_object('code', 'tegenbon_te_veel', 'melding',
                format('Op %s is met de tegenbonnen meer terugbetaald dan de bon was (%s ct).', v_orig.bonnummer, v_orig.totaal_cents));
        END IF;
    END IF;

    -- Review M2 klein 4 (contract §4.2 stap 9): bracht deze bon vrij onder nul,
    -- dan komt een betaalde webshoporder tekort (nieuwste order eerst). Niet als
    -- er al een melding vrij_overschreden voor deze bon en dit product is: die
    -- meldt het zelf.
    FOREACH v_pid IN ARRAY ARRAY(SELECT DISTINCT x FROM unnest(v_verkocht) x ORDER BY 1) LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.toonbank_journaal jv
                               WHERE jv.organization_id = v_org AND jv.soort = 'vrij_overschreden'
                                 AND jv.payload->>'bon_id' = v_bon_id::TEXT AND jv.payload->>'product_id' = v_pid::TEXT);
        v_tekorten := private.toonbank_orders_tekort(v_org, v_pid);
        IF jsonb_array_length(v_tekorten) > 0 THEN
            v_orders := v_orders || (SELECT jsonb_agg(e || jsonb_build_object('product_id', v_pid)) FROM jsonb_array_elements(v_tekorten) e);
        END IF;
    END LOOP;
    IF jsonb_array_length(v_orders) > 0 THEN
        v_controles := v_controles || jsonb_build_object('code', 'order_komt_tekort', 'melding',
            (SELECT 'Na deze bon is er minder dan gereserveerd. Order komt tekort: '
                    || string_agg(format('%s komt %s tekort', o->>'nummer', o->>'tekort'), ', ') FROM jsonb_array_elements(v_orders) o) || '.');
    END IF;

    -- 7. De journaalregel: verwerkt, of conflict als er iets te controleren is.
    v_uitkomst := CASE WHEN jsonb_array_length(v_controles) = 0 THEN 'verwerkt' ELSE 'conflict' END;
    UPDATE public.toonbank_journaal
       SET verwerk_status = v_uitkomst,
           pogingen = pogingen + 1,
           fout_code = CASE WHEN v_uitkomst = 'conflict' THEN v_controles->0->>'code' END,
           fout_melding = CASE WHEN v_uitkomst = 'conflict' THEN left((SELECT string_agg(c->>'melding', ' ') FROM jsonb_array_elements(v_controles) c), 1000) END,
           verwerkt_at = now(),
           resultaat = jsonb_build_object('bon_id', v_bon_id, 'bonnummer', v_bonnummer, 'boekingen', v_boekingen, 'controles', v_controles,
                                          'orders_tekort', v_orders)
     WHERE id = p_journaal_id;

    RETURN jsonb_build_object('uitkomst', v_uitkomst, 'bon_id', v_bon_id, 'bonnummer', v_bonnummer,
                              'boekingen', v_boekingen, 'controles', v_controles, 'orders_tekort', v_orders);
END $function$
;

-- 9d. Ophalen: een bestelling uit de toonbank apart.
CREATE OR REPLACE FUNCTION public.toonbank_ophaal_vraag(p_org uuid, p_apparaat_id uuid, p_soort text, p_order_id bigint, p_code text, p_gebeurtenis_id uuid, p_moment timestamp with time zone, p_medewerker_id uuid, p_bon_id uuid DEFAULT NULL::uuid, p_rest_methode text DEFAULT NULL::text, p_rest_bedrag_cents integer DEFAULT NULL::integer, p_leeftijd text DEFAULT NULL::text, p_contract_versie text DEFAULT NULL::text, p_leeftijd_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_leeftijd_at TIMESTAMPTZ := LEAST(COALESCE(p_leeftijd_at, now()), now());
    v_oud       public.toonbank_journaal%ROWTYPE;
    v_soort     TEXT;
    v_order_id  BIGINT;
    v_order     public.winkel_orders%ROWTYPE;
    v_rest_open BOOLEAN := false;
    v_methode   TEXT := p_rest_methode;
    v_dubbel    BOOLEAN := false;
    v_payload   JSONB;
    v_res       JSONB;
    v_id        BIGINT;
    v_bon_j     BIGINT;
BEGIN
    PERFORM private.vereis_org(p_org);

    IF p_soort IS NULL OR p_soort NOT IN ('order', 'doos') THEN
        RAISE EXCEPTION 'ophalen: soort is order of doos' USING ERRCODE = '22023';
    END IF;
    IF p_gebeurtenis_id IS NULL THEN
        RAISE EXCEPTION 'ophalen: gebeurtenis_id ontbreekt' USING ERRCODE = '22023';
    END IF;
    IF p_rest_methode IS NOT NULL AND (p_rest_methode NOT IN ('contant', 'pin') OR p_bon_id IS NULL OR COALESCE(p_rest_bedrag_cents, 0) <= 0) THEN
        RAISE EXCEPTION 'ophalen: een rest heeft een methode (contant of pin), een bedrag en een bon' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.toonbank_apparaten a WHERE a.id = p_apparaat_id AND a.organization_id = p_org AND a.ingetrokken_at IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'tablet % niet gevonden of ingetrokken', p_apparaat_id USING ERRCODE = 'P0002';
    END IF;
    v_soort := CASE WHEN p_soort = 'order' THEN 'ophalen' ELSE 'doos_ophalen' END;

    -- 1. Al eerder gevraagd? Dan hetzelfde antwoord, niets opnieuw.
    SELECT * INTO v_oud FROM public.toonbank_journaal j WHERE j.organization_id = p_org AND j.gebeurtenis_id = p_gebeurtenis_id;
    IF FOUND THEN
        RETURN jsonb_build_object('journaal', 'bestond', 'soort', v_oud.soort, 'payload', v_oud.payload, 'resultaat', v_oud.resultaat);
    END IF;

    v_payload := jsonb_build_object(
        'order_id', p_order_id, 'code', CASE WHEN p_soort = 'doos' THEN left(btrim(COALESCE(p_code, '')), 200) END,
        'bon_id', p_bon_id, 'medewerker_id', p_medewerker_id, 'moment', p_moment, 'leeftijd', p_leeftijd,
        'leeftijd_at', CASE WHEN p_leeftijd IS NOT NULL THEN p_leeftijd_at END,
        'rest', CASE WHEN p_rest_methode IS NOT NULL THEN jsonb_build_object('methode', p_rest_methode, 'bedrag_cents', p_rest_bedrag_cents) END);

    -- 2. De order vergrendelen (eerst in de lockvolgorde) en het restbedrag vergelijken (review M7).
    IF p_soort = 'order' THEN
        v_order_id := p_order_id;
    ELSE
        SELECT d.order_id INTO v_order_id FROM public.winkel_dozen d WHERE d.organization_id = p_org AND d.code = lower(btrim(COALESCE(p_code, '')));
    END IF;
    IF v_order_id IS NOT NULL THEN
        SELECT * INTO v_order FROM public.winkel_orders WHERE id = v_order_id AND organization_id = p_org FOR NO KEY UPDATE;
        IF FOUND THEN
            v_rest_open := v_order.betaalwijze IN ('reservering', 'bij_afhalen') AND v_order.rest_cents > 0 AND v_order.rest_betaald_at IS NULL;
            IF p_rest_methode IS NOT NULL AND v_rest_open AND p_rest_bedrag_cents <> v_order.rest_cents THEN
                -- Ander bedrag: niets boeken; de functie zegt dan rest_nodig met het juiste bedrag.
                v_methode := NULL;
            ELSIF p_rest_methode IS NOT NULL AND NOT v_rest_open THEN
                -- Er staat geen rest (meer) open: geen rest boeken. Was hij met een andere
                -- bon (of in BA) betaald, of was er nooit een, dan is deze bon dubbel.
                v_methode := NULL;
                v_dubbel := v_order.rest_bon_id IS DISTINCT FROM p_bon_id;
            END IF;
        END IF;
    END IF;

    -- 3. De vraag zelf (order → regels → dozen → producten → logboek).
    --    Contract 1.4: een bestelling uit de toonbank; de bon is de betaling.
    IF p_soort = 'order' AND v_order.bron = 'toonbank' THEN
        v_res := private.toonbank_bestelling_ophalen(p_org, p_order_id, p_bon_id, p_leeftijd, v_leeftijd_at, p_medewerker_id);
    ELSIF p_soort = 'order' THEN
        v_res := public.winkel_order_ophalen(p_org, p_order_id, v_methode, p_leeftijd, 'toonbank', NULL, p_medewerker_id);
        IF v_res->>'uitkomst' = 'opgehaald' AND v_res->>'rest_geboekt' IS NOT NULL THEN
            UPDATE public.winkel_orders SET rest_bon_id = p_bon_id WHERE id = p_order_id AND organization_id = p_org;
        END IF;
        -- Review M2 (klein 11): winkel_order_ophalen (BA-2) legt now() vast; hier
        -- de tijd van de tablet (leeftijd.at, begrensd op nu). Alleen wat in deze
        -- transactie net is gezet (= now()); een eerdere vaststelling blijft.
        IF p_leeftijd = 'vastgesteld' AND v_res->>'uitkomst' = 'opgehaald' THEN
            UPDATE public.winkel_order_regels
               SET leeftijd_vastgesteld_at = v_leeftijd_at
             WHERE order_id = p_order_id AND organization_id = p_org AND alcohol AND leeftijd_vastgesteld_at = now();
        ELSIF p_leeftijd = 'geweigerd' AND v_res->>'uitkomst' = 'geweigerd' THEN
            UPDATE public.winkel_orders
               SET leeftijd_geweigerd_at = v_leeftijd_at
             WHERE id = p_order_id AND organization_id = p_org AND leeftijd_geweigerd_at = now();
            v_res := v_res || jsonb_build_object('geweigerd_at', v_leeftijd_at);
        END IF;
    ELSE
        v_res := public.winkel_doos_ophalen(p_org, p_code, v_methode, p_leeftijd, p_medewerker_id, p_bon_id, v_leeftijd_at);
    END IF;
    v_res := jsonb_build_object('ok', true) || v_res || jsonb_build_object('rest_dubbel', v_dubbel);

    -- 4. Dubbel betaald: de bon (als die er al is) naar "Te controleren".
    --    Komt de bon later, dan ziet toonbank_boek_bon het zelf (rest_bon_id).
    IF v_dubbel AND p_bon_id IS NOT NULL AND v_res->>'uitkomst' = 'opgehaald' THEN
        SELECT b.journaal_id INTO v_bon_j FROM public.toonbank_bonnen b WHERE b.id = p_bon_id AND b.organization_id = p_org;
        IF v_bon_j IS NOT NULL THEN
            UPDATE public.toonbank_journaal
               SET verwerk_status = 'conflict', fout_code = 'rest_dubbel',
                   fout_melding = left(COALESCE(fout_melding || ' ', '') || format('De rest van %s stond niet (meer) open toen de order werd meegegeven. Dubbel betaald?', v_order.nummer), 1000),
                   resultaat = COALESCE(resultaat, '{}'::JSONB) || jsonb_build_object('controles',
                       COALESCE(resultaat->'controles', '[]'::JSONB) || jsonb_build_array(jsonb_build_object('code', 'rest_dubbel',
                           'melding', format('De rest van %s stond niet (meer) open toen de order werd meegegeven. Dubbel betaald?', v_order.nummer))))
             WHERE id = v_bon_j AND verwerk_status IN ('verwerkt', 'conflict');
        END IF;
    END IF;

    -- 5. Verzoek en uitkomst in het journaal (na het logboek: de vaste lockvolgorde).
    INSERT INTO public.toonbank_journaal AS j (
        organization_id, apparaat_id, gebeurtenis_id, volgnummer, soort, contract_versie, payload, apparaat_tijd,
        verwerk_status, pogingen, verwerkt_at, resultaat)
    VALUES (
        p_org, p_apparaat_id, p_gebeurtenis_id, NULL, v_soort, left(p_contract_versie, 20), v_payload, p_moment,
        CASE WHEN v_res->>'uitkomst' IN ('opgehaald', 'geweigerd') THEN 'verwerkt' ELSE 'niet_nodig' END, 1, now(), v_res)
    ON CONFLICT (organization_id, gebeurtenis_id) DO NOTHING
    RETURNING j.id INTO v_id;
    IF v_id IS NULL THEN
        SELECT * INTO v_oud FROM public.toonbank_journaal j WHERE j.organization_id = p_org AND j.gebeurtenis_id = p_gebeurtenis_id;
        RETURN jsonb_build_object('journaal', 'bestond', 'soort', v_oud.soort, 'payload', v_oud.payload, 'resultaat', v_oud.resultaat);
    END IF;
    RETURN jsonb_build_object('journaal', 'nieuw', 'soort', v_soort, 'payload', v_payload, 'resultaat', v_res);
END $function$
;

-- ── 10. De afhaallijst, met bestellingen voor contract 1.4 ───────────────────
-- Eén versie: de oude (p_org, p_datum) gaat weg, de nieuwe heeft
-- p_met_bestellingen met standaard false. Code van vóór deze migratie roept met
-- twee namen aan en krijgt dus hetzelfde als eerst.
DROP FUNCTION IF EXISTS public.toonbank_afhaallijst(UUID, DATE);
CREATE OR REPLACE FUNCTION public.toonbank_afhaallijst(p_org UUID, p_datum DATE, p_met_bestellingen BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
    v_lijst JSONB;
BEGIN
    PERFORM private.vereis_org(p_org);
    IF p_datum IS NULL THEN
        RAISE EXCEPTION 'afhaallijst: datum ontbreekt' USING ERRCODE = '22023';
    END IF;

    WITH regels AS (
        SELECT r.id, r.order_id, r.alcohol, r.klaargezet_at, r.opgehaald_at, a.afhandeling, o.status AS ostatus,
               COALESCE(rm.datum, om.datum, r.klaar_op) AS dag,
               COALESCE((rm.datum + COALESCE(rm.van, TIME '00:00')) AT TIME ZONE 'Europe/Amsterdam',
                        (om.datum + COALESCE(om.van, TIME '00:00')) AT TIME ZONE 'Europe/Amsterdam') AS moment
          FROM public.winkel_order_regels r
          JOIN public.winkel_orders o ON o.id = r.order_id
          LEFT JOIN public.winkel_artikelen a ON a.id = r.artikel_id
          LEFT JOIN public.winkel_momenten rm ON rm.id = r.moment_id
          LEFT JOIN public.winkel_momenten om ON om.id = o.moment_id
         WHERE o.organization_id = p_org
           AND o.leverwijze = 'afhalen'
           AND (o.status = 'betaald' OR (p_met_bestellingen AND o.status = 'bestelling'))
    ),
    op_dag AS (
        SELECT rg.order_id, min(rg.moment) AS afhaalmoment
          FROM regels rg
         WHERE rg.ostatus = 'betaald' AND rg.dag = p_datum
         GROUP BY rg.order_id
        UNION ALL
        -- Een bestelling: open vanaf de ophaaldag (ook van eerdere dagen, tot
        -- ophalen of annuleren); opgehaald op de ophaaldag en op de dag van ophalen.
        SELECT rg.order_id, NULL::TIMESTAMPTZ
          FROM regels rg
         WHERE rg.ostatus = 'bestelling'
         GROUP BY rg.order_id
        HAVING (bool_or(rg.opgehaald_at IS NULL) AND min(rg.dag) <= p_datum)
            OR (bool_and(rg.opgehaald_at IS NOT NULL)
                AND (min(rg.dag) = p_datum OR (max(rg.opgehaald_at) AT TIME ZONE 'Europe/Amsterdam')::DATE = p_datum))
    )
    SELECT jsonb_agg(jsonb_build_object(
               'order_id',     o.id,
               'nummer',       o.nummer,
               'naam',         COALESCE(NULLIF(btrim(o.contact_naam), ''), 'Onbekend'),
               'afhaalmoment', d.afhaalmoment,
               'alcohol',      COALESCE((SELECT bool_or(rg.alcohol) FROM regels rg WHERE rg.order_id = o.id), false),
               'rest_cents',   CASE WHEN o.betaalwijze IN ('reservering', 'bij_afhalen') AND o.rest_betaald_at IS NULL THEN GREATEST(o.rest_cents, 0) ELSE 0 END,
               'status',       CASE WHEN NOT EXISTS (SELECT 1 FROM regels rg WHERE rg.order_id = o.id AND rg.opgehaald_at IS NULL)
                                    THEN 'opgehaald' ELSE o.status END,
               'apart_gezet',  COALESCE((SELECT bool_and(rg.klaargezet_at IS NOT NULL) FROM regels rg
                                          WHERE rg.order_id = o.id AND rg.afhandeling = 'wegzetten'), false),
               'dozen',        COALESCE((SELECT jsonb_agg(jsonb_build_object('code', dz.code, 'omschrijving', dz.omschrijving,
                                                                             'volgnr', dz.volgnr, 'opgehaald_at', dz.opgehaald_at)
                                                          ORDER BY dz.order_regel_id, dz.volgnr)
                                           FROM public.winkel_dozen dz WHERE dz.order_id = o.id AND dz.organization_id = p_org), '[]'::JSONB)
           ) || CASE WHEN o.status = 'bestelling' THEN jsonb_build_object('bestelling', private.toonbank_bestelling_json(o.id)) ELSE '{}'::JSONB END
           ORDER BY d.afhaalmoment NULLS LAST, o.nummer)
      INTO v_lijst
      FROM op_dag d
      JOIN public.winkel_orders o ON o.id = d.order_id;

    RETURN jsonb_build_object(
        'versie', public.toonbank_afhaallijst_versie(p_org),
        'datum', to_char(p_datum, 'YYYY-MM-DD'),
        'orders', COALESCE(v_lijst, '[]'::JSONB));
END $$;
REVOKE ALL ON FUNCTION public.toonbank_afhaallijst(UUID, DATE, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toonbank_afhaallijst(UUID, DATE, BOOLEAN) TO service_role;
