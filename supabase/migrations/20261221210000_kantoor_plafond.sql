-- ============================================================================
--  Kantoor · onderdeel 1: plafond uit de beste bron, en de factuur die later komt
--  VOORSTEL — eerst akkoord Mathijs. Bouwt voort op 20261221200000_kantoor_dossiers.
-- ============================================================================
--  Alleen toevoegen aan bestaande tabellen; de functies van de vorige migratie
--  (nog niet in gebruik) krijgen een nieuwe versie. Raakt geen ordertabel.
--  Verwerkt ook bevinding 2 t/m 7 van de keuring van 22-12-2026.
--
--  1. kantoor_plafonds: per dossier en factuurregel wat er hoort te komen, uit de
--     beste bron (factuur, pakbon, bestelling, mathijs). De regel is het nummer van
--     de factuurregel; een nalevering houdt dat nummer. Vast na de eerste boeking.
--     Een medewerker kan er niet in schrijven. Geen plafond = geen boeking.
--     Hier staat ook het akkoord van Mathijs bij een verschil (besluit B1).
--  2. kantoor_dossiers + hoort_bij: een factuur die later komt, hangt aan de
--     levering die al geboekt is. Koppelen doet Mathijs met één tik.
--  3. kantoor_plafond_zet (server) en kantoor_regel_plafond_tik (Mathijs, als er
--     geen bron is).
--  4. kantoor_verschil_akkoord: Mathijs keurt één geteld aantal van één levering goed.
--  5. kantoor_dossier_koppel / kantoor_dossier_vergelijk: koppelen en achteraf
--     vergelijken; een verschil wordt gemeld, er wordt niets geboekt.
--  6. Nieuwe versie van kantoor_dossier_plaats, kantoor_dossier_leverancier,
--     kantoor_ontvangst_boek_v2 en kantoor_ontvangst_controleer.
--     De boekfunctie blijft op slot: alleen service_role.
--  Foutcodes erbij: WV025 deze factuur hoort bij een levering die al geboekt is
--                   WV026 dossier staat op schaduw
--                   WV027 verschil zonder akkoord van Mathijs
--                   WV028 het plafond ligt vast
--                   WV029 ander product dan bij deze factuurregel hoort
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.kantoor_plafonds (
    id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   UUID        NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    dossier_id        UUID        NOT NULL REFERENCES public.kantoor_dossiers(id) ON DELETE CASCADE,
    regel             INTEGER     NOT NULL,   -- voorraad_invoer_regels.volgorde
    bron              TEXT        NOT NULL CHECK (bron IN ('factuur', 'pakbon', 'bestelling', 'mathijs')),
    aantal            NUMERIC     NOT NULL CHECK (aantal >= 0),
    winkel_product_id UUID        REFERENCES public.winkel_producten(id) ON DELETE SET NULL,
    -- Akkoord bij een verschil: geldt voor één levering, één geteld aantal en één rest.
    akkoord_invoer_id UUID        REFERENCES public.voorraad_invoer(id) ON DELETE SET NULL,
    akkoord_aantal    NUMERIC,
    akkoord_rest      NUMERIC,
    akkoord_door      UUID,
    akkoord_at        TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (dossier_id, regel)
);
COMMENT ON TABLE public.kantoor_plafonds IS
    'Per factuurregel hoeveel er hoogstens geboekt mag worden, en het akkoord van Mathijs bij een verschil. Schrijven alleen via functies.';
CREATE INDEX IF NOT EXISTS kantoor_plafonds_org ON public.kantoor_plafonds (organization_id);
CREATE INDEX IF NOT EXISTS kantoor_plafonds_product ON public.kantoor_plafonds (winkel_product_id) WHERE winkel_product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS kantoor_plafonds_akkoord ON public.kantoor_plafonds (akkoord_invoer_id) WHERE akkoord_invoer_id IS NOT NULL;
ALTER TABLE public.kantoor_plafonds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS kantoor_plafonds_select ON public.kantoor_plafonds;
CREATE POLICY kantoor_plafonds_select ON public.kantoor_plafonds FOR SELECT TO authenticated
    USING (organization_id IN (SELECT private.user_org_ids()));
REVOKE ALL ON TABLE public.kantoor_plafonds FROM anon, authenticated;
GRANT SELECT ON TABLE public.kantoor_plafonds TO authenticated;
GRANT ALL ON TABLE public.kantoor_plafonds TO service_role;

ALTER TABLE public.kantoor_dossiers
    ADD COLUMN IF NOT EXISTS hoort_bij UUID REFERENCES public.kantoor_dossiers(id) ON DELETE RESTRICT;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kantoor_dossier_niet_bij_zichzelf') THEN
        ALTER TABLE public.kantoor_dossiers ADD CONSTRAINT kantoor_dossier_niet_bij_zichzelf CHECK (hoort_bij IS NULL OR hoort_bij <> id);
    END IF;
END $$;

-- Moet Mathijs eerst iets zeggen voordat deze factuur open mag? NULL = nee.
-- Eén plek voor beide wegen: direct geplaatst, of leverancier later bevestigd.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_vraag(p_org UUID, p_leverancier_id INTEGER, p_factuurnummer TEXT, p_zelf UUID DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_grof  TEXT := NULLIF(ltrim(regexp_replace(upper(COALESCE(p_factuurnummer, '')), '[^A-Z0-9]', '', 'g'), '0'), '');
    v_lijkt public.kantoor_dossiers%ROWTYPE;
BEGIN
    -- Twee facturen van dezelfde leverancier worden nooit tegelijk beoordeeld.
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_dossier:' || p_org || ':' || p_leverancier_id, 0));
    -- Lijkt het nummer op een bestaand nummer van dezelfde leverancier, met meer
    -- verschil dan spaties en hoofdletters? Dan niet samenvoegen maar vragen.
    SELECT * INTO v_lijkt FROM public.kantoor_dossiers
     WHERE organization_id = p_org AND leverancier_id = p_leverancier_id AND status <> 'voorlopig'
       AND id IS DISTINCT FROM p_zelf AND v_grof IS NOT NULL
       AND ltrim(regexp_replace(upper(COALESCE(factuurnummer, '')), '[^A-Z0-9]', '', 'g'), '0') = v_grof
     LIMIT 1;
    IF FOUND THEN
        RETURN format('factuurnummer %s lijkt op %s: is dit dezelfde factuur?', p_factuurnummer, v_lijkt.factuurnummer);
    END IF;
    -- Een levering van deze leverancier is al geboekt zonder factuur en nog niet
    -- gekoppeld: hoort deze factuur daarbij? Dan niet zelf boeken; Mathijs koppelt.
    SELECT d.* INTO v_lijkt FROM public.kantoor_dossiers d
     WHERE d.organization_id = p_org AND d.leverancier_id = p_leverancier_id AND d.status = 'voorlopig'
       AND d.factuurnummer_norm IS NULL
       AND EXISTS (SELECT 1 FROM public.voorraad_invoer i WHERE i.dossier_id = d.id AND i.status = 'geboekt')
       AND NOT EXISTS (SELECT 1 FROM public.kantoor_dossiers f WHERE f.hoort_bij = d.id)
     ORDER BY d.created_at LIMIT 1;
    IF FOUND THEN
        RETURN format('hoort factuur %s bij de levering die al geboekt is (dossier %s)?', p_factuurnummer, v_lijkt.id);
    END IF;
    RETURN NULL;
END $$;

-- Wat dit dossier op deze factuurregel al boekte, welk product het ook werd.
CREATE OR REPLACE FUNCTION public.kantoor_regel_geboekt(p_org UUID, p_dossier UUID, p_regel INTEGER)
RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT COALESCE(sum(hoeveelheid), 0) FROM public.winkel_voorraad_mutaties
     WHERE organization_id = p_org AND type = 'ontvangst' AND idempotency_key LIKE 'kantoor:' || p_dossier || ':r' || p_regel || ':p%'
$$;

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
        v_vraag  := public.kantoor_dossier_vraag(p_org, p_leverancier_id, p_factuurnummer);
        v_status := CASE WHEN v_vraag IS NULL THEN 'open' ELSE 'voorlopig' END;
    END IF;

    INSERT INTO public.kantoor_dossiers (organization_id, soort, status, leverancier_id, leverancier_gelezen, factuurnummer, vraag)
    VALUES (p_org, p_dossiersoort, v_status, p_leverancier_id, p_leverancier_gelezen, p_factuurnummer, v_vraag)
    RETURNING * INTO v_d;
    INSERT INTO public.kantoor_dossier_bronnen (organization_id, dossier_id, bron_type, bron_id, soort, rol, hash)
    VALUES (p_org, v_d.id, p_bron_type, p_bron_id, p_soort, 'origineel', p_hash);
    RETURN jsonb_build_object('dossier_id', v_d.id, 'nieuw', true, 'status', v_d.status, 'vraag', v_vraag);
END $$;

-- Leverancier bevestigen (bevinding 3): dezelfde vragen als bij direct plaatsen.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_leverancier(p_org UUID, p_dossier_id UUID, p_leverancier_id INTEGER)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_d   public.kantoor_dossiers%ROWTYPE;
    v_ander UUID;
    v_vraag TEXT;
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
    -- Zelfde vragen als bij direct plaatsen. De leverancier is wel bevestigd; open gaat
    -- hij pas als Mathijs de vraag beantwoordt (bijvoorbeeld met koppelen).
    v_vraag := public.kantoor_dossier_vraag(p_org, p_leverancier_id, v_d.factuurnummer, v_d.id);
    IF v_vraag IS NOT NULL THEN
        UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, status = 'voorlopig', vraag = v_vraag, updated_at = now() WHERE id = v_d.id;
        RETURN jsonb_build_object('ok', false, 'vraag', v_vraag);
    END IF;
    UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, status = 'open', updated_at = now() WHERE id = v_d.id;
    RETURN jsonb_build_object('ok', true);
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
    v_pl       public.kantoor_plafonds%ROWTYPE;
    v_rest     NUMERIC;
    v_akkoord  BOOLEAN;
    v_mist     TEXT;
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
    IF v_d.modus IS DISTINCT FROM 'echt' THEN
        RAISE EXCEPTION 'dit dossier staat op schaduw: er wordt niets geboekt' USING ERRCODE = 'WV026';
    END IF;
    -- Een factuur boekt alleen als het dossier open is: leverancier bevestigd en geen
    -- vraag meer open. Een levering zonder factuurnummer mag op de pakbon, de
    -- bestelling of een tik van Mathijs.
    IF v_d.status NOT IN ('open', 'voorlopig', 'wacht_op_leverancier')
       OR (v_d.status <> 'open' AND v_d.factuurnummer_norm IS NOT NULL) THEN
        RAISE EXCEPTION 'dossier is %', v_d.status USING ERRCODE = 'WV020';
    END IF;
    IF v_d.status <> 'open' AND EXISTS (
        SELECT 1 FROM public.voorraad_invoer_regels x
          LEFT JOIN public.kantoor_plafonds p ON p.dossier_id = v_d.id AND p.regel = x.volgorde
         WHERE x.invoer_id = p_invoer_id AND NOT x.overslaan AND COALESCE(x.ontvangen_aantal, 0) > 0
           AND (p.id IS NULL OR p.bron = 'factuur')) THEN
        RAISE EXCEPTION 'dossier is % en niet elke regel heeft een plafond uit pakbon, bestelling of jouw tik', v_d.status USING ERRCODE = 'WV020';
    END IF;
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id AND NOT overslaan GROUP BY volgorde HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'twee regels met hetzelfde regelnummer' USING ERRCODE = '22023';
    END IF;

    -- Een factuurregel waar nog iets van moet komen, maar die niet (of als
    -- overgeslagen) in deze levering staat, is ook een verschil.
    SELECT string_agg(p.regel::TEXT, ', ' ORDER BY p.regel) INTO v_mist FROM public.kantoor_plafonds p
     WHERE p.dossier_id = v_d.id
       AND NOT EXISTS (SELECT 1 FROM public.voorraad_invoer_regels x WHERE x.invoer_id = p_invoer_id AND NOT x.overslaan AND x.volgorde = p.regel)
       AND p.aantal > public.kantoor_regel_geboekt(p_org, v_d.id, p.regel)
       AND (p.akkoord_invoer_id = p_invoer_id AND p.akkoord_aantal = 0
            AND p.akkoord_rest = p.aantal - public.kantoor_regel_geboekt(p_org, v_d.id, p.regel)) IS NOT TRUE;
    IF v_mist IS NOT NULL THEN
        RAISE EXCEPTION 'factuurregel % ontbreekt in deze levering: jij beslist met één tik', v_mist USING ERRCODE = 'WV027';
    END IF;

    FOR r IN SELECT * FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id AND NOT overslaan ORDER BY volgorde, created_at FOR UPDATE
    LOOP
        IF r.afgetikt_at IS NULL OR r.ontvangen_aantal IS NULL THEN
            RAISE EXCEPTION 'regel "%" is nog niet afgetikt', r.bron_naam USING ERRCODE = 'WV010';
        END IF;
        -- Het plafond hoort bij de factuurregel, niet bij het product of bij wat er nu
        -- in de levering is ingevuld: wat er al geboekt is telt altijd mee.
        SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = v_d.id AND regel = r.volgorde;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'regel "%" heeft geen factuur, pakbon of bestelling: jij beslist met één tik', r.bron_naam USING ERRCODE = 'WV021';
        END IF;
        v_nu   := r.ontvangen_aantal;
        v_al   := public.kantoor_regel_geboekt(p_org, v_d.id, r.volgorde);
        v_rest := v_pl.aantal - v_al;
        IF v_nu > v_rest THEN
            RAISE EXCEPTION 'boven het plafond voor "%": al % geboekt, nu %, plafond %', r.bron_naam, v_al, v_nu, v_pl.aantal USING ERRCODE = 'WV022';
        END IF;
        -- Besluit B1: elk verschil is één tik van Mathijs, op precies dit aantal.
        v_akkoord := v_nu <> v_rest;
        IF v_akkoord AND (v_pl.akkoord_invoer_id = p_invoer_id AND v_pl.akkoord_aantal = v_nu AND v_pl.akkoord_rest = v_rest) IS NOT TRUE THEN
            RAISE EXCEPTION 'verschil bij "%": % geteld, % verwacht. Eerst akkoord van Mathijs', r.bron_naam, v_nu, v_rest USING ERRCODE = 'WV027';
        END IF;
        IF v_nu = 0 THEN
            UPDATE public.voorraad_invoer_regels SET overslaan = true WHERE id = r.id;
            CONTINUE;
        END IF;

        -- Product: wat bij deze factuurregel hoort, anders bestaand, of een nieuw bier als
        -- concept (zelfde regels als kantoor_ontvangst_klaar).
        IF r.winkel_product_id <> v_pl.winkel_product_id THEN
            RAISE EXCEPTION 'regel "%" hoort bij een ander product', r.bron_naam USING ERRCODE = 'WV029';
        END IF;
        v_id := COALESCE(v_pl.winkel_product_id, r.winkel_product_id);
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
            p_notitie => COALESCE(v_invoer.leverancier_naam || ' · ', '') || r.bron_naam
                || CASE WHEN v_akkoord THEN format(' · akkoord Mathijs: %s van %s', v_nu, v_rest) ELSE '' END,
            p_idempotency_key => v_sleutel, p_door_user_id => v_uid);

        -- Teruglezen in dezelfde transactie: voor + mutatie = na, sleutel één keer.
        SELECT voorraad INTO v_na FROM public.winkel_producten WHERE id = v_id;
        SELECT count(*) INTO v_aantal FROM public.winkel_voorraad_mutaties WHERE organization_id = p_org AND idempotency_key = v_sleutel;
        IF v_aantal <> 1 OR v_na <> COALESCE(v_voor, 0) + v_nu THEN
            RAISE EXCEPTION 'stand klopt niet na boeking van "%": voor %, mutatie %, na %, sleutel % keer', r.bron_naam, COALESCE(v_voor, 0), v_nu, v_na, v_aantal USING ERRCODE = 'WV023';
        END IF;

        UPDATE public.voorraad_invoer_regels SET winkel_product_id = v_id, plek = 'winkel', aantal = v_nu, omrekening = COALESCE(r.omrekening, 1)
         WHERE id = r.id;
        UPDATE public.kantoor_plafonds SET winkel_product_id = v_id, updated_at = now() WHERE id = v_pl.id;
        v_bewijs := v_bewijs || jsonb_build_object('regel', r.volgorde, 'product', v_id, 'sleutel', v_sleutel,
                                                   'voor', COALESCE(v_voor, 0), 'mutatie', v_nu, 'na', v_na);
    END LOOP;

    UPDATE public.voorraad_invoer SET status = 'geboekt', geboekt_at = now(), geboekt_door = v_uid, updated_at = now()
     WHERE id = p_invoer_id;
    RETURN jsonb_build_object('al_geboekt', false, 'nieuwe_producten', v_nieuw, 'barcodes', v_codes, 'bewijs', v_bewijs);
END $$;

-- Nacontrole: ook meer geboekt dan het plafond is fout (bevinding 2).
CREATE OR REPLACE FUNCTION public.kantoor_ontvangst_controleer(p_org UUID, p_dossier_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid   UUID := auth.uid();
    v_dubbel JSONB;
    v_stand  JSONB;
    v_boven  JSONB;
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
    SELECT COALESCE(jsonb_agg(jsonb_build_object('regel', p.regel, 'plafond', p.aantal, 'geboekt', g.som)), '[]') INTO v_boven
      FROM public.kantoor_plafonds p
      JOIN LATERAL (SELECT public.kantoor_regel_geboekt(p_org, p.dossier_id, p.regel) AS som) g ON true
     WHERE p.organization_id = p_org AND p.dossier_id = p_dossier_id AND g.som > p.aantal;
    RETURN jsonb_build_object('ok', jsonb_array_length(v_dubbel) = 0 AND jsonb_array_length(v_stand) = 0 AND jsonb_array_length(v_boven) = 0,
                              'boven_plafond', v_boven,
                              'dubbele_sleutels', v_dubbel, 'stand_wijkt_af', v_stand);
END $$;

-- De server legt vast wat er per factuurregel hoort te komen. Een betere bron
-- (factuur > pakbon > bestelling > mathijs) vervangt een mindere, maar alleen
-- zolang er op de regel nog niets geboekt is.
CREATE OR REPLACE FUNCTION public.kantoor_plafond_zet(p_org UUID, p_dossier UUID, p_regel INTEGER, p_bron TEXT, p_aantal NUMERIC, p_product UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_rang TEXT[] := ARRAY['mathijs', 'bestelling', 'pakbon', 'factuur'];
    v_pl   public.kantoor_plafonds%ROWTYPE;
BEGIN
    IF p_aantal IS NULL OR p_aantal < 0 OR p_regel IS NULL OR p_bron IS NULL OR p_bron <> ALL (v_rang) THEN
        RAISE EXCEPTION 'ongeldig plafond' USING ERRCODE = '22023';
    END IF;
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF p_product IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.winkel_producten WHERE id = p_product AND organization_id = p_org) THEN
        RAISE EXCEPTION 'product niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = p_dossier AND regel = p_regel;
    IF NOT FOUND THEN
        INSERT INTO public.kantoor_plafonds (organization_id, dossier_id, regel, bron, aantal, winkel_product_id)
        VALUES (p_org, p_dossier, p_regel, p_bron, p_aantal, p_product);
        RETURN jsonb_build_object('ok', true, 'plafond', p_aantal, 'bron', p_bron);
    END IF;
    IF v_pl.bron = p_bron AND v_pl.aantal = p_aantal AND (p_product IS NULL OR p_product = v_pl.winkel_product_id) THEN
        RETURN jsonb_build_object('ok', true, 'plafond', v_pl.aantal, 'bron', v_pl.bron, 'bestond', true);
    END IF;
    IF public.kantoor_regel_geboekt(p_org, p_dossier, p_regel) > 0
       OR (array_position(v_rang, p_bron) <= array_position(v_rang, v_pl.bron) AND NOT (p_bron = 'mathijs' AND v_pl.bron = 'mathijs')) THEN
        RAISE EXCEPTION 'het plafond van regel % ligt vast: % uit %', p_regel, v_pl.aantal, v_pl.bron USING ERRCODE = 'WV028';
    END IF;
    UPDATE public.kantoor_plafonds SET bron = p_bron, aantal = p_aantal, winkel_product_id = COALESCE(p_product, winkel_product_id),
           akkoord_invoer_id = NULL, akkoord_aantal = NULL, akkoord_rest = NULL, akkoord_door = NULL, akkoord_at = NULL, updated_at = now()
     WHERE id = v_pl.id;
    RETURN jsonb_build_object('ok', true, 'plafond', p_aantal, 'bron', p_bron);
END $$;

-- Mathijs zet het plafond als er geen factuur, pakbon of bestelling is.
CREATE OR REPLACE FUNCTION public.kantoor_regel_plafond_tik(p_org UUID, p_regel_id UUID, p_aantal NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_dossier UUID;
    v_regel   INTEGER;
BEGIN
    -- Alleen de eigenaar (rol Admin), en alleen ingelogd: de server tikt nooit namens hem.
    IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.organization_members
         WHERE user_id = v_uid AND organization_id = p_org AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de eigenaar zet een plafond' USING ERRCODE = '42501';
    END IF;
    SELECT i.dossier_id, x.volgorde INTO v_dossier, v_regel
      FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id
     WHERE x.id = p_regel_id AND i.organization_id = p_org AND i.status = 'concept';
    IF NOT FOUND THEN RAISE EXCEPTION 'regel niet gevonden' USING ERRCODE = 'P0002'; END IF;
    RETURN public.kantoor_plafond_zet(p_org, v_dossier, v_regel, 'mathijs', p_aantal);
END $$;

-- Besluit B1: Mathijs keurt het verschil van één factuurregel in één levering goed.
-- p_aantal is wat hij op zijn scherm zag; is er intussen anders geteld, dan weigert het.
CREATE OR REPLACE FUNCTION public.kantoor_verschil_akkoord(p_org UUID, p_invoer_id UUID, p_regel INTEGER, p_aantal NUMERIC)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid    UUID := auth.uid();
    v_invoer public.voorraad_invoer%ROWTYPE;
    v_pl     public.kantoor_plafonds%ROWTYPE;
    v_geteld NUMERIC;
    v_rest   NUMERIC;
BEGIN
    IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.organization_members
         WHERE user_id = v_uid AND organization_id = p_org AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de eigenaar geeft akkoord op een verschil' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_invoer FROM public.voorraad_invoer WHERE id = p_invoer_id AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ontvangst niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_invoer.status <> 'concept' THEN RAISE EXCEPTION 'deze ontvangst is al %', v_invoer.status USING ERRCODE = 'WV008'; END IF;
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = v_invoer.dossier_id FOR UPDATE;
    SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = v_invoer.dossier_id AND regel = p_regel;
    IF NOT FOUND THEN RAISE EXCEPTION 'regel % heeft geen plafond', p_regel USING ERRCODE = 'WV021'; END IF;
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id AND volgorde = p_regel AND NOT overslaan
                AND (afgetikt_at IS NULL OR ontvangen_aantal IS NULL)) THEN
        RAISE EXCEPTION 'regel % is nog niet afgetikt', p_regel USING ERRCODE = 'WV010';
    END IF;
    SELECT COALESCE(sum(ontvangen_aantal), 0) INTO v_geteld FROM public.voorraad_invoer_regels
     WHERE invoer_id = p_invoer_id AND volgorde = p_regel AND NOT overslaan;
    IF p_aantal IS DISTINCT FROM v_geteld THEN
        RAISE EXCEPTION 'er is % geteld, niet %', v_geteld, p_aantal USING ERRCODE = '22023';
    END IF;
    v_rest := v_pl.aantal - public.kantoor_regel_geboekt(p_org, v_invoer.dossier_id, p_regel);
    IF v_geteld > v_rest THEN
        RAISE EXCEPTION 'boven het plafond: % geteld, nog % te verwachten', v_geteld, v_rest USING ERRCODE = 'WV022';
    END IF;
    UPDATE public.kantoor_plafonds SET akkoord_invoer_id = p_invoer_id, akkoord_aantal = v_geteld, akkoord_rest = v_rest,
           akkoord_door = v_uid, akkoord_at = now(), updated_at = now() WHERE id = v_pl.id;
    RETURN jsonb_build_object('ok', true, 'geteld', v_geteld, 'verwacht', v_rest);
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
REVOKE ALL ON FUNCTION public.kantoor_verschil_akkoord(UUID, UUID, INTEGER, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kantoor_verschil_akkoord(UUID, UUID, INTEGER, NUMERIC) TO authenticated, service_role;
-- Alleen de server.
REVOKE ALL ON FUNCTION public.kantoor_plafond_zet(UUID, UUID, INTEGER, TEXT, NUMERIC, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_dossier_vraag(UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_regel_geboekt(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_plafond_zet(UUID, UUID, INTEGER, TEXT, NUMERIC, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_vraag(UUID, INTEGER, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_regel_geboekt(UUID, UUID, INTEGER) TO service_role;
-- Het slot van 22-12 blijft: openen is een apart besluit van Mathijs.
REVOKE ALL ON FUNCTION public.kantoor_ontvangst_boek_v2(UUID, UUID) FROM PUBLIC, anon, authenticated;
