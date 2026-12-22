-- ============================================================================
--  Kantoor · onderdeel 1, veiligheid: dossiers, vaste sleutel, veilig boeken
--  Plan: masterplan v1.3 H5 en H8 · Akkoord Mathijs 21-12-2026 (eerst lokaal)
-- ============================================================================
--  Alleen toevoegen. Niets wordt weggehaald of overschreven. Geen ordertabel
--  (winkel_orders, winkel_order_regels, reserveringen, betaalberichten, Kerst-Box)
--  wordt aangeraakt.
--
--  1. kantoor_dossiers        één dossier per bevestigde leverancier + factuurnummer
--                             (POST-05). Zonder nummer: voorlopig. Zonder
--                             bevestigde leverancier: wacht. Nooit vanzelf samenvoegen.
--  2. kantoor_dossier_bronnen pdf, UBL, foto, pakbon aan één dossier. Een bron
--                             verandert nooit meer.
--  3. kantoor_opdrachten      + dossier, taak-ID, object, versie, taakstatus (14),
--                             bewijs, en de vaste sleutel (SYNC-02).
--  4. voorraad_invoer         + dossier_id; per dossier hooguit één open concept.
--  5. kantoor_dossier_plaats  zet een bron in het juiste dossier (POST-05).
--     kantoor_dossier_leverancier  leverancier bevestigen; botst hij: vraag.
--  6. kantoor_ontvangst_boek_v2    boeken met sleutel per dossier, regel, product en
--                             levering; plafond = gefactureerd; stand voor en na
--                             teruglezen (ONTV-07, ONTV-08). De oude
--                             kantoor_ontvangst_klaar blijft ongewijzigd staan.
--     kantoor_ontvangst_controleer  losse nacontrole na de boeking (ONTV-08).
--
--  Foutcodes:  WV020 dossier niet open (voorlopig of wacht op leverancier)
--              WV021 geen gefactureerd aantal: geen plafond
--              WV022 boven het plafond: samen meer dan gefactureerd
--              WV023 stand na de boeking klopt niet
--              WV024 dossier botst met een bestaand dossier: samenvoegen beslist Mathijs
-- ============================================================================

DO $$
BEGIN
    IF to_regclass('public.kantoor_opdrachten') IS NULL OR to_regclass('public.voorraad_invoer_regels') IS NULL
       OR to_regclass('public.winkel_voorraad_mutaties') IS NULL OR to_regclass('public.leveranciers') IS NULL THEN
        RAISE EXCEPTION 'kantoor_dossiers: eerst kantoor_opdrachten, voorraad_invoer en winkelvoorraad';
    END IF;
END $$;

-- ── 1. Dossiers ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.kantoor_dossiers (
    id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id     UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    soort               TEXT        NOT NULL DEFAULT 'inkoopfactuur'
                        CHECK (soort IN ('inkoopfactuur', 'pakbon', 'bon', 'creditnota', 'overig')),
    status              TEXT        NOT NULL DEFAULT 'voorlopig'
                        CHECK (status IN ('voorlopig', 'wacht_op_leverancier', 'open', 'gestopt', 'dicht')),
    -- De bevestigde leverancier, nooit de naam die AI las.
    leverancier_id      INTEGER     REFERENCES public.leveranciers(id) ON DELETE RESTRICT,
    leverancier_gelezen TEXT,
    factuurnummer       TEXT,
    -- Alleen spaties en hoofdletters gelijkgetrokken. Meer verschil: vraag.
    factuurnummer_norm  TEXT GENERATED ALWAYS AS (NULLIF(upper(regexp_replace(factuurnummer, '\s', '', 'g')), '')) STORED,
    orderref            TEXT,
    vraag               TEXT,
    stopreden           TEXT,
    modus               TEXT        NOT NULL DEFAULT 'schaduw' CHECK (modus IN ('schaduw', 'echt')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Open (of verder) kan alleen met een bevestigde leverancier en een nummer.
    CONSTRAINT kantoor_dossier_open_heeft_sleutel CHECK (
        status IN ('voorlopig', 'wacht_op_leverancier') OR (leverancier_id IS NOT NULL AND factuurnummer_norm IS NOT NULL))
);
COMMENT ON TABLE public.kantoor_dossiers IS
    'Eén dossier per gebeurtenis (levering). Uniek op organisatie + bevestigde leverancier + factuurnummer. Zonder nummer voorlopig; samenvoegen doet alleen Mathijs.';

CREATE UNIQUE INDEX IF NOT EXISTS kantoor_dossiers_factuur_uniek
    ON public.kantoor_dossiers (organization_id, leverancier_id, factuurnummer_norm)
    WHERE leverancier_id IS NOT NULL AND factuurnummer_norm IS NOT NULL AND status <> 'voorlopig';
CREATE INDEX IF NOT EXISTS kantoor_dossiers_org_status ON public.kantoor_dossiers (organization_id, status, created_at DESC);

-- ── 2. Bronnen van een dossier ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.kantoor_dossier_bronnen (
    id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dossier_id      UUID        NOT NULL REFERENCES public.kantoor_dossiers(id) ON DELETE CASCADE,
    bron_type       TEXT        NOT NULL CHECK (bron_type ~ '^[a-z_]{2,40}$'),
    bron_id         TEXT        NOT NULL,
    soort           TEXT        NOT NULL CHECK (soort IN ('pdf', 'ubl', 'foto', 'pakbon', 'mail', 'overig')),
    rol             TEXT        NOT NULL CHECK (rol IN ('origineel', 'aanvulling')),
    hash            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, bron_type, bron_id)
);
CREATE INDEX IF NOT EXISTS kantoor_dossier_bronnen_dossier ON public.kantoor_dossier_bronnen (dossier_id);

-- Een bron verandert nooit meer (H5).
CREATE OR REPLACE FUNCTION public.kantoor_bron_onveranderd() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'een bron verandert nooit; voeg een nieuwe toe' USING ERRCODE = '22023';
END $$;
DROP TRIGGER IF EXISTS kantoor_dossier_bronnen_vast ON public.kantoor_dossier_bronnen;
CREATE TRIGGER kantoor_dossier_bronnen_vast BEFORE UPDATE ON public.kantoor_dossier_bronnen
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_bron_onveranderd();

-- ── 3. Taakregister op het bestaande opdrachtenbord (SYNC-02) ───────────────
ALTER TABLE public.kantoor_opdrachten
    ADD COLUMN IF NOT EXISTS dossier_id UUID REFERENCES public.kantoor_dossiers(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS taak_id    TEXT CHECK (taak_id IS NULL OR taak_id ~ '^[A-Z]{2,10}-[0-9]{2}$'),
    ADD COLUMN IF NOT EXISTS object     TEXT,
    ADD COLUMN IF NOT EXISTS versie     INTEGER CHECK (versie IS NULL OR versie >= 1),
    ADD COLUMN IF NOT EXISTS taakstatus TEXT CHECK (taakstatus IS NULL OR taakstatus IN (
        'wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd',
        'uitvoering_onzeker', 'uitgevoerd', 'bevestigd', 'teruggestuurd', 'afgewezen', 'verouderd', 'overgeslagen')),
    ADD COLUMN IF NOT EXISTS bewijs     JSONB;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kantoor_opdracht_taak_compleet') THEN
        ALTER TABLE public.kantoor_opdrachten ADD CONSTRAINT kantoor_opdracht_taak_compleet CHECK (
            taak_id IS NULL OR (dossier_id IS NOT NULL AND object IS NOT NULL AND versie IS NOT NULL AND taakstatus IS NOT NULL));
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS kantoor_opdrachten_sleutel
    ON public.kantoor_opdrachten (organization_id, dossier_id, object, taak_id, versie)
    WHERE taak_id IS NOT NULL;

-- ── 4. Ontvangst hangt aan een dossier ──────────────────────────────────────
ALTER TABLE public.voorraad_invoer
    ADD COLUMN IF NOT EXISTS dossier_id UUID REFERENCES public.kantoor_dossiers(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS voorraad_invoer_een_open_per_dossier
    ON public.voorraad_invoer (dossier_id) WHERE dossier_id IS NOT NULL AND status = 'concept';

-- RLS op de nieuwe tabellen, zoals de rest van het kantoor.
ALTER TABLE public.kantoor_dossiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kantoor_dossier_bronnen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kantoor_dossiers_select ON public.kantoor_dossiers;
CREATE POLICY kantoor_dossiers_select ON public.kantoor_dossiers FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
DROP POLICY IF EXISTS kantoor_dossier_bronnen_select ON public.kantoor_dossier_bronnen;
CREATE POLICY kantoor_dossier_bronnen_select ON public.kantoor_dossier_bronnen FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
-- Schrijven alleen via de functies hieronder (security definer) of de service-rol.

-- ── 5. Een bron in het juiste dossier zetten (POST-05) ──────────────────────
CREATE OR REPLACE FUNCTION public.kantoor_dossier_plaats(
    p_org            UUID,
    p_bron_type      TEXT,
    p_bron_id        TEXT,
    p_soort          TEXT,
    p_leverancier_id INTEGER DEFAULT NULL,   -- alleen een bevestigde leverancier
    p_factuurnummer  TEXT    DEFAULT NULL,
    p_leverancier_gelezen TEXT DEFAULT NULL,
    p_hash           TEXT    DEFAULT NULL,
    p_dossiersoort   TEXT    DEFAULT 'inkoopfactuur'
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid    UUID := auth.uid();
    v_bron   public.kantoor_dossier_bronnen%ROWTYPE;
    v_d      public.kantoor_dossiers%ROWTYPE;
    v_norm   TEXT := NULLIF(upper(regexp_replace(COALESCE(p_factuurnummer, ''), '\s', '', 'g')), '');
    v_grof   TEXT := NULLIF(ltrim(regexp_replace(upper(COALESCE(p_factuurnummer, '')), '[^A-Z0-9]', '', 'g'), '0'), '');
    v_lijkt  public.kantoor_dossiers%ROWTYPE;
    v_status TEXT;
    v_vraag  TEXT;
BEGIN
    IF v_uid IS NOT NULL AND p_org NOT IN (SELECT private.user_org_ids()) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;

    -- Dezelfde bron opnieuw: hetzelfde dossier terug, niets nieuws.
    SELECT * INTO v_bron FROM public.kantoor_dossier_bronnen
     WHERE organization_id = p_org AND bron_type = p_bron_type AND bron_id = p_bron_id;
    IF FOUND THEN
        RETURN jsonb_build_object('dossier_id', v_bron.dossier_id, 'nieuw', false, 'bron_bestond', true);
    END IF;

    -- Bevestigde leverancier + gelijk nummer: bij het bestaande dossier.
    IF p_leverancier_id IS NOT NULL AND v_norm IS NOT NULL THEN
        SELECT * INTO v_d FROM public.kantoor_dossiers
         WHERE organization_id = p_org AND leverancier_id = p_leverancier_id AND factuurnummer_norm = v_norm AND status <> 'voorlopig'
         FOR UPDATE;
        IF FOUND THEN
            INSERT INTO public.kantoor_dossier_bronnen (organization_id, dossier_id, bron_type, bron_id, soort, rol, hash)
            VALUES (p_org, v_d.id, p_bron_type, p_bron_id, p_soort, 'aanvulling', p_hash);
            RETURN jsonb_build_object('dossier_id', v_d.id, 'nieuw', false, 'status', v_d.status);
        END IF;
    END IF;

    -- Nieuw dossier. Welke status?
    IF v_norm IS NULL THEN
        v_status := 'voorlopig';
        v_vraag  := 'geen factuurnummer: voorlopig dossier, koppelen doet Mathijs';
    ELSIF p_leverancier_id IS NULL THEN
        v_status := 'wacht_op_leverancier';
    ELSE
        -- Lijkt het nummer op een bestaand nummer van dezelfde leverancier, met meer
        -- verschil dan spaties en hoofdletters? Dan niet samenvoegen maar vragen.
        SELECT * INTO v_lijkt FROM public.kantoor_dossiers
         WHERE organization_id = p_org AND leverancier_id = p_leverancier_id AND status <> 'voorlopig'
           AND v_grof IS NOT NULL
           AND ltrim(regexp_replace(upper(COALESCE(factuurnummer, '')), '[^A-Z0-9]', '', 'g'), '0') = v_grof
         LIMIT 1;
        IF FOUND THEN
            v_status := 'voorlopig';
            v_vraag  := format('factuurnummer %s lijkt op %s: is dit dezelfde factuur?', p_factuurnummer, v_lijkt.factuurnummer);
        ELSE
            v_status := 'open';
        END IF;
    END IF;

    INSERT INTO public.kantoor_dossiers (organization_id, soort, status, leverancier_id, leverancier_gelezen, factuurnummer, vraag)
    VALUES (p_org, p_dossiersoort, v_status, p_leverancier_id, p_leverancier_gelezen, p_factuurnummer, v_vraag)
    RETURNING * INTO v_d;
    INSERT INTO public.kantoor_dossier_bronnen (organization_id, dossier_id, bron_type, bron_id, soort, rol, hash)
    VALUES (p_org, v_d.id, p_bron_type, p_bron_id, p_soort, 'origineel', p_hash);
    RETURN jsonb_build_object('dossier_id', v_d.id, 'nieuw', true, 'status', v_d.status, 'vraag', v_vraag);
END $$;

-- Leverancier bevestigen. Botst het dan met een bestaand dossier: niets
-- samenvoegen, het dossier blijft wachten en de vraag gaat naar Mathijs.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_leverancier(p_org UUID, p_dossier_id UUID, p_leverancier_id INTEGER)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_d   public.kantoor_dossiers%ROWTYPE;
    v_ander UUID;
BEGIN
    IF v_uid IS NOT NULL AND p_org NOT IN (SELECT private.user_org_ids()) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier_id AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_d.status <> 'wacht_op_leverancier' THEN
        RAISE EXCEPTION 'dossier wacht niet op een leverancier (%)', v_d.status USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_ander FROM public.kantoor_dossiers
     WHERE organization_id = p_org AND leverancier_id = p_leverancier_id AND factuurnummer_norm = v_d.factuurnummer_norm
       AND status <> 'voorlopig' AND id <> v_d.id;
    IF FOUND THEN
        UPDATE public.kantoor_dossiers SET vraag = format('zelfde factuur als dossier %s: samenvoegen beslist Mathijs', v_ander), updated_at = now()
         WHERE id = v_d.id;
        RETURN jsonb_build_object('ok', false, 'botst_met', v_ander);
    END IF;
    UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, status = 'open', updated_at = now() WHERE id = v_d.id;
    RETURN jsonb_build_object('ok', true);
END $$;

-- ── 6. Veilig boeken (ONTV-07) en teruglezen (ONTV-08) ──────────────────────
CREATE OR REPLACE FUNCTION public.kantoor_ontvangst_boek_v2(p_org UUID, p_invoer_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid      UUID := auth.uid();
    v_invoer   public.voorraad_invoer%ROWTYPE;
    v_d        public.kantoor_dossiers%ROWTYPE;
    r          public.voorraad_invoer_regels%ROWTYPE;
    v_prod     public.winkel_producten%ROWTYPE;
    v_id       UUID;
    v_stuk     INTEGER;
    v_ander    TEXT;
    v_nieuw    INTEGER := 0;
    v_codes    INTEGER := 0;
    v_sleutel  TEXT;
    v_voor     NUMERIC;
    v_na       NUMERIC;
    v_al       NUMERIC;
    v_nu       NUMERIC;
    v_fact     NUMERIC;
    v_aantal   INTEGER;
    v_bewijs   JSONB := '[]'::jsonb;
    v_prijs    NUMERIC;
    v_inkoop   INTEGER;
BEGIN
    IF v_uid IS NOT NULL AND p_org NOT IN (SELECT private.user_org_ids()) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_invoer FROM public.voorraad_invoer WHERE id = p_invoer_id AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ontvangst niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_invoer.dossier_id IS NULL THEN
        RAISE EXCEPTION 'deze ontvangst hangt aan geen dossier' USING ERRCODE = '22023';
    END IF;

    -- Twee keer Klaar: niets nieuws, het bewijs van de eerste keer terug.
    IF v_invoer.status = 'geboekt' THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object('sleutel', m.idempotency_key, 'product', m.winkel_product_id, 'mutatie', m.hoeveelheid, 'na', m.resultaat) ORDER BY m.id), '[]')
          INTO v_bewijs FROM public.winkel_voorraad_mutaties m
         WHERE m.organization_id = p_org AND m.idempotency_key LIKE 'kantoor:' || v_invoer.dossier_id || ':%:o' || v_invoer.id;
        RETURN jsonb_build_object('al_geboekt', true, 'bewijs', v_bewijs);
    END IF;
    IF v_invoer.status <> 'concept' THEN
        RAISE EXCEPTION 'deze ontvangst is al %', v_invoer.status USING ERRCODE = 'WV008';
    END IF;

    -- Het dossier op slot: twee ontvangsten van één dossier lopen nooit tegelijk.
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = v_invoer.dossier_id AND organization_id = p_org FOR UPDATE;
    IF v_d.status <> 'open' THEN
        RAISE EXCEPTION 'dossier is % : er is nog geen plafond (geen bevestigde factuur)', v_d.status USING ERRCODE = 'WV020';
    END IF;

    FOR r IN SELECT * FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id AND NOT overslaan ORDER BY volgorde, created_at
    LOOP
        IF r.afgetikt_at IS NULL OR r.ontvangen_aantal IS NULL THEN
            RAISE EXCEPTION 'regel "%" is nog niet afgetikt', r.bron_naam USING ERRCODE = 'WV010';
        END IF;
        IF r.ontvangen_aantal = 0 THEN
            UPDATE public.voorraad_invoer_regels SET overslaan = true WHERE id = r.id;
            CONTINUE;
        END IF;
        IF r.gefactureerd_aantal IS NULL THEN
            RAISE EXCEPTION 'regel "%" heeft geen gefactureerd aantal: jij beslist', r.bron_naam USING ERRCODE = 'WV021';
        END IF;

        -- Product: bestaand, of een nieuw bier als concept (zelfde regels als kantoor_ontvangst_klaar).
        v_id := r.winkel_product_id;
        IF v_id IS NULL THEN
            IF COALESCE((r.concept->>'nieuw')::BOOLEAN, false) IS NOT TRUE THEN
                RAISE EXCEPTION 'regel "%" heeft geen product', r.bron_naam USING ERRCODE = 'WV009';
            END IF;
            IF r.ean_gescand AND r.ean IS NOT NULL THEN
                SELECT naam INTO v_ander FROM public.winkel_producten WHERE organization_id = p_org AND ean = r.ean LIMIT 1;
                IF FOUND THEN RAISE EXCEPTION 'barcode % hoort al bij %', r.ean, v_ander USING ERRCODE = 'WV011'; END IF;
            END IF;
            v_stuk := CASE WHEN r.bron_prijs_cents IS NULL OR COALESCE(r.omrekening, 0) <= 0 THEN NULL
                           ELSE round(r.bron_prijs_cents::NUMERIC / r.omrekening)::INTEGER END;
            INSERT INTO public.winkel_producten (
                organization_id, naam, type, foto_url, eenheid, prijs_per,
                winkelprijs_incl_cents, inkoop_excl_cents, btw_pct, alcohol, alcohol_pct,
                statiegeld_cents, leverancier_id, leverancier_code, ean, actief, voorraad)
            VALUES (
                p_org, COALESCE(NULLIF(trim(r.concept->>'naam'), ''), r.bron_naam), COALESCE(NULLIF(r.concept->>'type', ''), 'bier'),
                NULLIF(r.concept->>'foto_url', ''), 'stuk', 1,
                NULLIF(r.concept->>'prijs_voorstel_cents', '')::INTEGER, v_stuk, COALESCE(r.btw_pct, 21), COALESCE(r.btw_pct, 21) = 21,
                NULLIF(r.concept->>'alcohol_pct', '')::NUMERIC, COALESCE(NULLIF(r.concept->>'statiegeld_cents', '')::INTEGER, 0),
                v_invoer.leverancier_id, NULLIF(trim(r.leverancier_code), ''), CASE WHEN r.ean_gescand THEN r.ean END, false, NULL)
            RETURNING id INTO v_id;
            v_nieuw := v_nieuw + 1;
            IF r.ean_gescand AND r.ean IS NOT NULL THEN v_codes := v_codes + 1; END IF;
        ELSIF r.ean_gescand AND r.ean IS NOT NULL THEN
            SELECT * INTO v_prod FROM public.winkel_producten WHERE id = v_id AND organization_id = p_org FOR UPDATE;
            IF v_prod.ean IS NULL THEN
                UPDATE public.winkel_producten SET ean = r.ean WHERE id = v_id;
                v_codes := v_codes + 1;
            ELSIF v_prod.ean <> r.ean THEN
                RAISE EXCEPTION 'barcode % past niet bij %', r.ean, v_prod.naam USING ERRCODE = 'WV011';
            END IF;
        END IF;

        -- Plafond: wat dit dossier al voor dit product boekte + wat nu komt,
        -- mag niet boven wat er voor dit product gefactureerd is.
        SELECT COALESCE(sum(gefactureerd_aantal), 0) INTO v_fact FROM public.voorraad_invoer_regels
         WHERE invoer_id = p_invoer_id AND NOT overslaan
           AND (winkel_product_id = v_id OR id = r.id);
        SELECT COALESCE(sum(m.hoeveelheid), 0) INTO v_al FROM public.winkel_voorraad_mutaties m
         WHERE m.organization_id = p_org AND m.type = 'ontvangst' AND m.winkel_product_id = v_id
           AND m.idempotency_key LIKE 'kantoor:' || v_d.id || ':%';
        v_nu := r.ontvangen_aantal;
        IF v_al + v_nu > v_fact THEN
            RAISE EXCEPTION 'boven het plafond voor "%": al % geboekt, nu %, gefactureerd %', r.bron_naam, v_al, v_nu, v_fact USING ERRCODE = 'WV022';
        END IF;

        -- Boeken met de vaste sleutel: dossier, regel, product, levering.
        v_sleutel := 'kantoor:' || v_d.id || ':r' || r.volgorde || ':p' || v_id || ':o' || v_invoer.id;
        SELECT voorraad INTO v_voor FROM public.winkel_producten WHERE id = v_id FOR UPDATE;
        IF v_voor IS NULL THEN
            PERFORM public.winkel_muteer_voorraad(p_org, v_id, 'telling', 0,
                p_notitie => 'Start bij eerste ontvangst', p_door_user_id => v_uid,
                p_idempotency_key => 'kantoor:' || v_d.id || ':start:p' || v_id);
        END IF;
        v_prijs  := CASE WHEN r.bron_prijs_cents IS NULL OR COALESCE(r.omrekening, 0) <= 0 THEN NULL ELSE r.bron_prijs_cents::NUMERIC / r.omrekening END;
        v_inkoop := CASE WHEN v_prijs IS NULL THEN NULL ELSE round(v_prijs)::INTEGER END;
        PERFORM public.winkel_muteer_voorraad(p_org, v_id, 'ontvangst', v_nu,
            p_inkoop_excl_cents => v_inkoop,
            p_notitie => COALESCE(v_invoer.leverancier_naam || ' · ', '') || r.bron_naam,
            p_idempotency_key => v_sleutel, p_door_user_id => v_uid);

        -- Teruglezen in dezelfde transactie: voor + mutatie = na, sleutel één keer.
        SELECT voorraad INTO v_na FROM public.winkel_producten WHERE id = v_id;
        SELECT count(*) INTO v_aantal FROM public.winkel_voorraad_mutaties WHERE organization_id = p_org AND idempotency_key = v_sleutel;
        IF v_aantal <> 1 OR v_na <> COALESCE(v_voor, 0) + v_nu THEN
            RAISE EXCEPTION 'stand klopt niet na boeking van "%": voor %, mutatie %, na %, sleutel % keer', r.bron_naam, COALESCE(v_voor, 0), v_nu, v_na, v_aantal USING ERRCODE = 'WV023';
        END IF;

        UPDATE public.voorraad_invoer_regels SET winkel_product_id = v_id, plek = 'winkel', aantal = v_nu, omrekening = COALESCE(r.omrekening, 1)
         WHERE id = r.id;
        v_bewijs := v_bewijs || jsonb_build_object('regel', r.volgorde, 'product', v_id, 'sleutel', v_sleutel,
                                                   'voor', COALESCE(v_voor, 0), 'mutatie', v_nu, 'na', v_na);
    END LOOP;

    UPDATE public.voorraad_invoer SET status = 'geboekt', geboekt_at = now(), geboekt_door = v_uid, updated_at = now()
     WHERE id = p_invoer_id;
    RETURN jsonb_build_object('al_geboekt', false, 'nieuwe_producten', v_nieuw, 'barcodes', v_codes, 'bewijs', v_bewijs);
END $$;

-- Losse nacontrole na de boeking (ONTV-08): elke sleutel van dit dossier komt
-- één keer voor, en de stand van elk geraakt product is de som van zijn logboek.
CREATE OR REPLACE FUNCTION public.kantoor_ontvangst_controleer(p_org UUID, p_dossier_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_dubbel JSONB;
    v_stand  JSONB;
BEGIN
    IF v_uid IS NOT NULL AND p_org NOT IN (SELECT private.user_org_ids()) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('sleutel', idempotency_key, 'keer', n)), '[]') INTO v_dubbel
      FROM (SELECT idempotency_key, count(*) AS n FROM public.winkel_voorraad_mutaties
             WHERE organization_id = p_org AND idempotency_key LIKE 'kantoor:' || p_dossier_id || ':%'
             GROUP BY idempotency_key HAVING count(*) <> 1) d;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('product', p.id, 'stand', p.voorraad, 'som_logboek', s.som)), '[]') INTO v_stand
      FROM public.winkel_producten p
      JOIN LATERAL (SELECT COALESCE(sum(hoeveelheid), 0) AS som FROM public.winkel_voorraad_mutaties m
                     WHERE m.organization_id = p_org AND m.winkel_product_id = p.id) s ON true
     WHERE p.organization_id = p_org
       AND p.id IN (SELECT winkel_product_id FROM public.winkel_voorraad_mutaties
                     WHERE organization_id = p_org AND idempotency_key LIKE 'kantoor:' || p_dossier_id || ':%')
       AND p.voorraad IS DISTINCT FROM s.som;
    RETURN jsonb_build_object('ok', jsonb_array_length(v_dubbel) = 0 AND jsonb_array_length(v_stand) = 0,
                              'dubbele_sleutels', v_dubbel, 'stand_wijkt_af', v_stand);
END $$;

REVOKE ALL ON FUNCTION public.kantoor_dossier_plaats(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_dossier_leverancier(UUID, UUID, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_ontvangst_boek_v2(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_ontvangst_controleer(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_plaats(UUID, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_leverancier(UUID, UUID, INTEGER) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_ontvangst_boek_v2(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_ontvangst_controleer(UUID, UUID) TO authenticated, service_role;

-- Keuring 22-12-2026, voorwaarde 2 (akkoord Mathijs): de boekfunctie op slot tot bevinding 2 t/m 8 gerepareerd zijn.
-- Alleen de server (service_role) houdt het recht; ingelogde gebruikers worden geweigerd.
REVOKE EXECUTE ON FUNCTION public.kantoor_ontvangst_boek_v2(UUID, UUID) FROM authenticated;
-- Keuring 22-12-2026, bevinding 23: geen standaardrechten voor niet-ingelogde bezoekers op de nieuwe tabellen.
REVOKE ALL ON TABLE public.kantoor_dossiers, public.kantoor_dossier_bronnen FROM anon;
