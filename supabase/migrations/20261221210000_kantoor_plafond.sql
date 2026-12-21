-- ============================================================================
--  Kantoor · onderdeel 1: plafond uit de beste bron, en de factuur die later komt
--  VOORSTEL — eerst akkoord Mathijs. Bouwt voort op 20261221200000_kantoor_dossiers.
-- ============================================================================
--  Alleen toevoegen aan bestaande tabellen; de functies van de vorige migratie
--  (nog niet in gebruik) krijgen een nieuwe versie. Raakt geen ordertabel.
--
--  1. voorraad_invoer_regels + plafond_aantal, plafond_bron (factuur, pakbon,
--     bestelling, mathijs). Geen plafond = geen boeking.
--  2. kantoor_dossiers + hoort_bij: een factuur die later komt, hangt aan de
--     levering die al geboekt is. Koppelen doet Mathijs met één tik.
--  3. kantoor_regel_plafond_tik: Mathijs zet het plafond als er geen bron is.
--  4. kantoor_dossier_koppel / kantoor_dossier_vergelijk: koppelen en achteraf
--     vergelijken; een verschil wordt gemeld, er wordt niets geboekt.
--  5. Nieuwe versie van kantoor_dossier_plaats en kantoor_ontvangst_boek_v2.
--  Foutcode erbij: WV025 deze factuur hoort bij een levering die al geboekt is.
-- ============================================================================

ALTER TABLE public.voorraad_invoer_regels
    ADD COLUMN IF NOT EXISTS plafond_aantal NUMERIC CHECK (plafond_aantal IS NULL OR plafond_aantal >= 0),
    ADD COLUMN IF NOT EXISTS plafond_bron   TEXT    CHECK (plafond_bron IS NULL OR plafond_bron IN ('factuur', 'pakbon', 'bestelling', 'mathijs'));

ALTER TABLE public.kantoor_dossiers
    ADD COLUMN IF NOT EXISTS hoort_bij UUID REFERENCES public.kantoor_dossiers(id) ON DELETE RESTRICT;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kantoor_dossier_niet_bij_zichzelf') THEN
        ALTER TABLE public.kantoor_dossiers ADD CONSTRAINT kantoor_dossier_niet_bij_zichzelf CHECK (hoort_bij IS NULL OR hoort_bij <> id);
    END IF;
END $$;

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
            -- Een levering van deze leverancier is al geboekt zonder factuur en nog niet
            -- gekoppeld: hoort deze factuur daarbij? Dan niet zelf boeken; Mathijs koppelt.
            SELECT d.* INTO v_lijkt FROM public.kantoor_dossiers d
             WHERE d.organization_id = p_org AND d.leverancier_id = p_leverancier_id AND d.status = 'voorlopig'
               AND d.factuurnummer_norm IS NULL
               AND EXISTS (SELECT 1 FROM public.voorraad_invoer i WHERE i.dossier_id = d.id AND i.status = 'geboekt')
               AND NOT EXISTS (SELECT 1 FROM public.kantoor_dossiers f WHERE f.hoort_bij = d.id)
             ORDER BY d.created_at LIMIT 1;
            IF FOUND THEN
                v_status := 'voorlopig';
                v_vraag  := format('hoort factuur %s bij de levering die al geboekt is (dossier %s)?', p_factuurnummer, v_lijkt.id);
            END IF;
        END IF;
    END IF;

    INSERT INTO public.kantoor_dossiers (organization_id, soort, status, leverancier_id, leverancier_gelezen, factuurnummer, vraag)
    VALUES (p_org, p_dossiersoort, v_status, p_leverancier_id, p_leverancier_gelezen, p_factuurnummer, v_vraag)
    RETURNING * INTO v_d;
    INSERT INTO public.kantoor_dossier_bronnen (organization_id, dossier_id, bron_type, bron_id, soort, rol, hash)
    VALUES (p_org, v_d.id, p_bron_type, p_bron_id, p_soort, 'origineel', p_hash);
    RETURN jsonb_build_object('dossier_id', v_d.id, 'nieuw', true, 'status', v_d.status, 'vraag', v_vraag);
END $$;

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
    IF v_d.hoort_bij IS NOT NULL THEN
        RAISE EXCEPTION 'deze factuur hoort bij levering %: die goederen zijn daar al geboekt', v_d.hoort_bij USING ERRCODE = 'WV025';
    END IF;
    -- Een dossier zonder bevestigde factuur mag alleen boeken als elke regel een
    -- plafond heeft uit de pakbon, de bestelling of een tik van Mathijs.
    IF v_d.status NOT IN ('open', 'voorlopig', 'wacht_op_leverancier') THEN
        RAISE EXCEPTION 'dossier is %', v_d.status USING ERRCODE = 'WV020';
    END IF;
    IF v_d.status <> 'open' AND EXISTS (
        SELECT 1 FROM public.voorraad_invoer_regels
         WHERE invoer_id = p_invoer_id AND NOT overslaan AND COALESCE(ontvangen_aantal, 0) > 0
           AND (plafond_bron IS NULL OR plafond_bron NOT IN ('pakbon', 'bestelling', 'mathijs') OR plafond_aantal IS NULL)) THEN
        RAISE EXCEPTION 'dossier is % en niet elke regel heeft een plafond uit pakbon, bestelling of jouw tik', v_d.status USING ERRCODE = 'WV020';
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
        IF COALESCE(r.plafond_aantal, r.gefactureerd_aantal) IS NULL THEN
            RAISE EXCEPTION 'regel "%" heeft geen factuur, pakbon of bestelling: jij beslist met één tik', r.bron_naam USING ERRCODE = 'WV021';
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
        SELECT COALESCE(sum(COALESCE(plafond_aantal, gefactureerd_aantal)), 0) INTO v_fact FROM public.voorraad_invoer_regels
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

-- Mathijs zet het plafond als er geen factuur, pakbon of bestelling is.
CREATE OR REPLACE FUNCTION public.kantoor_regel_plafond_tik(p_org UUID, p_regel_id UUID, p_aantal NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    r     public.voorraad_invoer_regels%ROWTYPE;
BEGIN
    -- Alleen de eigenaar (rol Admin), zoals het onderhoud in BBQ Architect.
    IF v_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.organization_members
         WHERE user_id = v_uid AND organization_id = p_org AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de eigenaar zet een plafond' USING ERRCODE = '42501';
    END IF;
    IF p_aantal IS NULL OR p_aantal < 0 THEN RAISE EXCEPTION 'ongeldig aantal' USING ERRCODE = '22023'; END IF;
    SELECT * INTO r FROM public.voorraad_invoer_regels WHERE id = p_regel_id AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'regel niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF r.gefactureerd_aantal IS NOT NULL OR r.plafond_bron IN ('factuur', 'pakbon', 'bestelling') THEN
        RAISE EXCEPTION 'deze regel heeft al een bron (%): geen tik nodig', COALESCE(r.plafond_bron, 'factuur') USING ERRCODE = '22023';
    END IF;
    UPDATE public.voorraad_invoer_regels SET plafond_aantal = p_aantal, plafond_bron = 'mathijs' WHERE id = p_regel_id;
    RETURN jsonb_build_object('ok', true, 'plafond', p_aantal, 'bron', 'mathijs');
END $$;

-- Wat is er geboekt op de levering, en wat zegt de factuur? Alleen lezen en melden.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_vergelijk(p_org UUID, p_levering UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_uit JSONB;
BEGIN
    IF v_uid IS NOT NULL AND p_org NOT IN (SELECT private.user_org_ids()) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    WITH geboekt AS (
        SELECT m.winkel_product_id AS product, sum(m.hoeveelheid) AS aantal FROM public.winkel_voorraad_mutaties m
         WHERE m.organization_id = p_org AND m.type = 'ontvangst' AND m.idempotency_key LIKE 'kantoor:' || p_levering || ':%'
         GROUP BY 1),
    gefactureerd AS (
        SELECT r.winkel_product_id AS product, sum(r.gefactureerd_aantal) AS aantal
          FROM public.kantoor_dossiers f
          JOIN public.voorraad_invoer i ON i.dossier_id = f.id
          JOIN public.voorraad_invoer_regels r ON r.invoer_id = i.id
         WHERE f.organization_id = p_org AND f.hoort_bij = p_levering AND r.gefactureerd_aantal IS NOT NULL
         GROUP BY 1)
    SELECT COALESCE(jsonb_agg(jsonb_build_object('product', COALESCE(g.product, f.product), 'geboekt', COALESCE(g.aantal, 0),
                    'gefactureerd', COALESCE(f.aantal, 0), 'verschil', COALESCE(f.aantal, 0) - COALESCE(g.aantal, 0))), '[]')
      INTO v_uit
      FROM geboekt g FULL JOIN gefactureerd f ON f.product = g.product
     WHERE COALESCE(f.aantal, 0) <> COALESCE(g.aantal, 0);
    RETURN jsonb_build_object('verschillen', v_uit);
END $$;

-- Mathijs tikt: deze factuur hoort bij die levering. Er wordt niets geboekt;
-- het verschil (als dat er is) komt terug als melding.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_koppel(p_org UUID, p_factuur UUID, p_levering UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    f     public.kantoor_dossiers%ROWTYPE;
    l     public.kantoor_dossiers%ROWTYPE;
BEGIN
    IF v_uid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.organization_members
         WHERE user_id = v_uid AND organization_id = p_org AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de eigenaar koppelt' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO f FROM public.kantoor_dossiers WHERE id = p_factuur AND organization_id = p_org FOR UPDATE;
    SELECT * INTO l FROM public.kantoor_dossiers WHERE id = p_levering AND organization_id = p_org FOR UPDATE;
    IF f.id IS NULL OR l.id IS NULL THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF f.factuurnummer_norm IS NULL OR f.leverancier_id IS NULL THEN
        RAISE EXCEPTION 'dit is geen factuur met nummer en bevestigde leverancier' USING ERRCODE = '22023';
    END IF;
    IF l.leverancier_id IS DISTINCT FROM f.leverancier_id THEN
        RAISE EXCEPTION 'andere leverancier: niet koppelen' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE dossier_id = f.id AND status = 'geboekt') THEN
        RAISE EXCEPTION 'op deze factuur is al geboekt: eerst uitzoeken' USING ERRCODE = '22023';
    END IF;
    UPDATE public.kantoor_dossiers SET hoort_bij = l.id, status = 'open', vraag = NULL, updated_at = now() WHERE id = f.id;
    RETURN public.kantoor_dossier_vergelijk(p_org, l.id);
END $$;

REVOKE ALL ON FUNCTION public.kantoor_regel_plafond_tik(UUID, UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_dossier_vergelijk(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_dossier_koppel(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kantoor_regel_plafond_tik(UUID, UUID, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_vergelijk(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_koppel(UUID, UUID, UUID) TO authenticated, service_role;
