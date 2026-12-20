-- ====================================================================
-- Agentenkantoor: inkoop en ontvangst — 20 december 2026 (chat 3)
--
-- De ontvangst is het centrale moment. Per product vier aparte stappen:
-- besteld, gefactureerd, ontvangen, verkoopbaar. Een factuur verandert
-- nooit zelf de voorraad.
--
--   factuur  → drankketen maakt een voorraad_invoer in concept (ketting_id),
--              met per regel wat er gefactureerd is. aantal blijft leeg, dus
--              voorraad_invoer_boeken weigert hem (WV009) tot het uitpakken.
--   uitpakken → Mathijs scant en tikt af op zijn telefoon (ontvangen_aantal,
--              afwijking). Barcodes komen alleen uit zijn scan.
--   klaar    → kantoor_ontvangst_klaar: maakt een nieuw bier aan als concept
--              (actief = false, geen kassa-artikel, geen sitepagina), zet de
--              gescande barcode op het product en boekt alles in één
--              transactie via de bestaande voorraad_invoer_boeken.
--
-- Additief: alleen nieuwe kolommen, één index en één functie.
-- Foutcodes erbij:
--   WV010  nog niet alles afgetikt
--   WV011  barcode hoort al bij een ander product
-- ====================================================================

-- ── 1. Leverancierscode op het product ─────────────────────────────────
ALTER TABLE public.winkel_producten
    ADD COLUMN IF NOT EXISTS leverancier_code TEXT
        CHECK (leverancier_code IS NULL OR length(trim(leverancier_code)) BETWEEN 1 AND 64);
COMMENT ON COLUMN public.winkel_producten.leverancier_code IS
    'Artikelcode van de leverancier (bv. Elings-artikelnummer). De Artikelmatcher zoekt hierop, nooit op de barcode.';
CREATE INDEX IF NOT EXISTS winkel_producten_levcode_idx
    ON public.winkel_producten (organization_id, leverancier_id, lower(leverancier_code))
    WHERE leverancier_code IS NOT NULL;


-- ── 2. De ontvangst hoort bij één ketting ──────────────────────────────
ALTER TABLE public.voorraad_invoer
    ADD COLUMN IF NOT EXISTS ketting_id UUID REFERENCES public.kantoor_ketens(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS voorraad_invoer_ketting_uniek
    ON public.voorraad_invoer (ketting_id) WHERE ketting_id IS NOT NULL;
COMMENT ON COLUMN public.voorraad_invoer.ketting_id IS
    'Gezet door het agentenkantoor: dit concept komt uit een factuur en wordt alleen geboekt via het uitpakscherm (kantoor_ontvangst_klaar).';


-- ── 3. Per regel: gefactureerd, ontvangen, afwijking ───────────────────
ALTER TABLE public.voorraad_invoer_regels
    ADD COLUMN IF NOT EXISTS leverancier_code    TEXT,
    ADD COLUMN IF NOT EXISTS concept             JSONB       NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(concept) = 'object'),
    ADD COLUMN IF NOT EXISTS gefactureerd_aantal NUMERIC     CHECK (gefactureerd_aantal IS NULL OR gefactureerd_aantal >= 0),
    ADD COLUMN IF NOT EXISTS ontvangen_aantal    NUMERIC     CHECK (ontvangen_aantal IS NULL OR ontvangen_aantal >= 0),
    ADD COLUMN IF NOT EXISTS afwijking           TEXT        CHECK (afwijking IS NULL OR afwijking IN ('te_weinig', 'kapot', 'te_veel', 'niet_geleverd')),
    ADD COLUMN IF NOT EXISTS afwijking_notitie   TEXT,
    ADD COLUMN IF NOT EXISTS ean_gescand         BOOLEAN     NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS afgetikt_at         TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS afgetikt_door       UUID;
COMMENT ON COLUMN public.voorraad_invoer_regels.concept IS
    'Wat de ketting voorstelt voor een nieuw product (naam, type, foto_url, prijs_voorstel_cents, alcohol_pct, statiegeld_cents). Pas bij het uitpakken wordt het een product, als concept.';
COMMENT ON COLUMN public.voorraad_invoer_regels.ontvangen_aantal IS
    'Wat Mathijs bij het uitpakken aftikt, in stuks. Alleen dit gaat de voorraad in.';


-- ── 4. Uitpakken klaar: product-concepten, barcodes en boeken ──────────
CREATE OR REPLACE FUNCTION public.kantoor_ontvangst_klaar(p_org UUID, p_invoer_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_uid     UUID := auth.uid();
    v_invoer  public.voorraad_invoer%ROWTYPE;
    r         public.voorraad_invoer_regels%ROWTYPE;
    v_prod    public.winkel_producten%ROWTYPE;
    v_id      UUID;
    v_nieuw   INTEGER := 0;
    v_codes   INTEGER := 0;
    v_ander   TEXT;
    v_stuk    INTEGER;
    v_boek    JSONB;
BEGIN
    IF v_uid IS NOT NULL AND p_org NOT IN (SELECT private.user_org_ids()) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_invoer FROM public.voorraad_invoer WHERE id = p_invoer_id AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'ontvangst niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    IF v_invoer.status <> 'concept' THEN
        RAISE EXCEPTION 'deze ontvangst is al %', v_invoer.status USING ERRCODE = 'WV008';
    END IF;
    IF v_invoer.ketting_id IS NULL THEN
        RAISE EXCEPTION 'deze ontvangst komt niet uit het kantoor' USING ERRCODE = '22023';
    END IF;

    FOR r IN SELECT * FROM public.voorraad_invoer_regels
              WHERE invoer_id = p_invoer_id AND NOT overslaan ORDER BY volgorde, created_at
    LOOP
        IF r.afgetikt_at IS NULL OR r.ontvangen_aantal IS NULL THEN
            RAISE EXCEPTION 'regel "%" is nog niet afgetikt', r.bron_naam USING ERRCODE = 'WV010';
        END IF;

        IF r.ontvangen_aantal = 0 THEN
            UPDATE public.voorraad_invoer_regels SET overslaan = true WHERE id = r.id;
            CONTINUE;
        END IF;

        -- Dubbele barcode binnen de organisatie: netjes melden voordat de unieke index knalt.
        IF r.ean_gescand AND r.ean IS NOT NULL THEN
            SELECT naam INTO v_ander FROM public.winkel_producten
             WHERE organization_id = p_org AND ean = r.ean
               AND (r.winkel_product_id IS NULL OR id <> r.winkel_product_id) LIMIT 1;
            IF FOUND THEN
                RAISE EXCEPTION 'barcode % hoort al bij %', r.ean, v_ander USING ERRCODE = 'WV011';
            END IF;
        END IF;

        v_id := r.winkel_product_id;
        IF v_id IS NULL THEN
            IF COALESCE((r.concept->>'nieuw')::BOOLEAN, false) IS NOT TRUE THEN
                RAISE EXCEPTION 'regel "%" heeft geen product', r.bron_naam USING ERRCODE = 'WV009';
            END IF;
            v_stuk := CASE WHEN r.bron_prijs_cents IS NULL OR COALESCE(r.omrekening, 0) <= 0 THEN NULL
                           ELSE round(r.bron_prijs_cents::NUMERIC / r.omrekening)::INTEGER END;
            -- Nieuw bier: alleen als concept. Niet actief, geen artikel, geen sitepagina.
            INSERT INTO public.winkel_producten (
                organization_id, naam, type, foto_url, eenheid, prijs_per,
                winkelprijs_incl_cents, inkoop_excl_cents, btw_pct, alcohol, alcohol_pct,
                statiegeld_cents, leverancier_id, leverancier_code, ean, actief, voorraad)
            VALUES (
                p_org,
                COALESCE(NULLIF(trim(r.concept->>'naam'), ''), r.bron_naam),
                COALESCE(NULLIF(r.concept->>'type', ''), 'bier'),
                NULLIF(r.concept->>'foto_url', ''),
                'stuk', 1,
                NULLIF(r.concept->>'prijs_voorstel_cents', '')::INTEGER,
                v_stuk,
                COALESCE(r.btw_pct, 21),
                COALESCE(r.btw_pct, 21) = 21,
                NULLIF(r.concept->>'alcohol_pct', '')::NUMERIC,
                COALESCE(NULLIF(r.concept->>'statiegeld_cents', '')::INTEGER, 0),
                v_invoer.leverancier_id,
                NULLIF(trim(r.leverancier_code), ''),
                CASE WHEN r.ean_gescand THEN r.ean END,
                false,
                NULL)
            RETURNING id INTO v_id;
            v_nieuw := v_nieuw + 1;
            IF r.ean_gescand AND r.ean IS NOT NULL THEN v_codes := v_codes + 1; END IF;
        ELSE
            SELECT * INTO v_prod FROM public.winkel_producten WHERE id = v_id AND organization_id = p_org FOR UPDATE;
            IF r.ean_gescand AND r.ean IS NOT NULL THEN
                IF v_prod.ean IS NULL THEN
                    UPDATE public.winkel_producten SET ean = r.ean WHERE id = v_id;
                    v_codes := v_codes + 1;
                ELSIF v_prod.ean <> r.ean THEN
                    RAISE EXCEPTION 'barcode % past niet bij %', r.ean, v_prod.naam USING ERRCODE = 'WV011';
                END IF;
            END IF;
            IF v_prod.leverancier_code IS NULL AND NULLIF(trim(r.leverancier_code), '') IS NOT NULL THEN
                UPDATE public.winkel_producten SET leverancier_code = trim(r.leverancier_code) WHERE id = v_id;
            END IF;
        END IF;

        UPDATE public.voorraad_invoer_regels
           SET winkel_product_id = v_id, plek = 'winkel', aantal = r.ontvangen_aantal,
               omrekening = COALESCE(r.omrekening, 1)
         WHERE id = r.id;
    END LOOP;

    v_boek := public.voorraad_invoer_boeken(p_org, p_invoer_id);
    RETURN jsonb_build_object('nieuwe_producten', v_nieuw, 'barcodes', v_codes, 'boeken', v_boek);
END $$;

REVOKE ALL ON FUNCTION public.kantoor_ontvangst_klaar(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.kantoor_ontvangst_klaar(UUID, UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.kantoor_ontvangst_klaar(UUID, UUID) TO authenticated, service_role;

COMMENT ON FUNCTION public.kantoor_ontvangst_klaar(UUID, UUID) IS
    'Uitpakken klaar (agentenkantoor): nieuwe bieren als concept (actief=false), gescande barcodes op het product, daarna voorraad_invoer_boeken. Eén transactie.';
