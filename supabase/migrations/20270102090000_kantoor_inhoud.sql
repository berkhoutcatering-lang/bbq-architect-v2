-- ============================================================================
-- Agentenkantoor 2f: het aantal per doos klopt per levering.
-- NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
-- Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
-- Bouwt voort op 20270101090000_kantoor_tellen. Terugweg:
-- supabase/terugweg/20270102090000_kantoor_inhoud_terug.sql
--
-- 1. Klaarzetten: staat er op de factuur een ander aantal per doos dan bij de vorige
--    levering, dan won de onthouden waarde stil. Nu blijft het aantal leeg en komt er
--    een vraag op het uitpakscherm. Er is dan ook geen plafond, dus niets te boeken.
-- 2. Koppelen: een antwoord bij de ene levering verandert het aantal van een andere
--    levering niet meer, als daar iets anders op het papier staat.
--
-- Alleen twee functies vervangen. Geen tabel, kolom of recht verandert, en bestaande
-- rijen blijven zoals ze zijn. Een oude regel zonder 'factuur_inhoud' werkt als voorheen.
-- ============================================================================
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF to_regprocedure('public.kantoor_koppeling_zet(uuid, uuid, uuid, numeric)') IS NULL THEN
        RAISE EXCEPTION 'kantoor_inhoud: eerst kantoor_tellen';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.kantoor_telling_klaarzetten(p_org UUID, p_dossier UUID, p_ketting UUID, p_leverancier_naam TEXT, p_datum DATE, p_totaal_cents INTEGER, p_regels JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_d      public.kantoor_dossiers%ROWTYPE;
    v_k      public.kantoor_artikelkoppelingen%ROWTYPE;
    v_invoer UUID;
    r        RECORD;
    v_lev    INTEGER;
    v_factor NUMERIC;
    v_stuks  NUMERIC;
    v_anders BOOLEAN;
BEGIN
    -- Zelfde slot als koppelen, en vóór het dossier: anders krijgt een nieuwe levering een koppeling die net vervalt.
    SELECT leverancier_id INTO v_lev FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org;
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || COALESCE(v_lev, 0), 0));
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_d.leverancier_id IS DISTINCT FROM v_lev THEN RETURN jsonb_build_object('ok', false, 'reden', 'de leverancier is net veranderd'); END IF;
    IF NOT EXISTS (SELECT 1 FROM public.kantoor_ketens WHERE id = p_ketting AND organization_id = p_org AND soort = 'levering' AND plan ->> 'dossier_id' = p_dossier::TEXT) THEN
        RAISE EXCEPTION 'deze ketting hoort niet bij het dossier' USING ERRCODE = '22023';
    END IF;
    SELECT id INTO v_invoer FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('ok', true, 'invoer_id', v_invoer, 'nieuw', false); END IF;
    IF v_d.status <> 'open' OR v_d.soort <> 'inkoopfactuur' OR v_d.hoort_bij IS NOT NULL OR v_d.leverancier_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'reden', 'dit dossier wordt niet geteld');
    END IF;
    IF jsonb_typeof(p_regels) IS DISTINCT FROM 'array' OR jsonb_array_length(p_regels) = 0 THEN
        RETURN jsonb_build_object('ok', false, 'reden', 'er staat niets op om te tellen');
    END IF;
    -- Een regel met product houdt dat product even vast. In dezelfde volgorde als de kassa, anders kunnen ze op elkaar blijven wachten.
    PERFORM 1 FROM public.winkel_producten w WHERE w.id IN (
        SELECT k.winkel_product_id FROM jsonb_to_recordset(p_regels) AS x(naam TEXT, code TEXT, eenheid TEXT)
          JOIN public.kantoor_artikelkoppelingen k ON k.organization_id = p_org AND k.leverancier_id = v_d.leverancier_id AND k.actief
           AND k.sleutel = public.kantoor_artikelsleutel(x.code, x.naam, x.eenheid)) ORDER BY w.id FOR KEY SHARE;
    INSERT INTO public.voorraad_invoer (organization_id, bron, status, leverancier_id, leverancier_naam, factuurnummer, datum, totaal_cents, ketting_id, dossier_id, notitie)
    VALUES (p_org, 'mail', 'concept', v_d.leverancier_id, p_leverancier_naam, v_d.factuurnummer, p_datum, p_totaal_cents, p_ketting, p_dossier, 'Agentenkantoor: klaar om uit te pakken en te tellen.')
    RETURNING id INTO v_invoer;
    FOR r IN SELECT * FROM jsonb_to_recordset(p_regels) AS x(nr INTEGER, naam TEXT, code TEXT, aantal NUMERIC, eenheid TEXT, inhoud NUMERIC, prijs_cents INTEGER, btw_pct INTEGER)
    LOOP
        IF r.nr IS NULL OR NULLIF(btrim(r.naam), '') IS NULL THEN RAISE EXCEPTION 'een regel heeft een nummer en een naam nodig' USING ERRCODE = '22023'; END IF;
        SELECT * INTO v_k FROM public.kantoor_artikelkoppelingen WHERE organization_id = p_org AND leverancier_id = v_d.leverancier_id AND actief
           AND sleutel = public.kantoor_artikelsleutel(r.code, r.naam, r.eenheid);
        -- Zegt de factuur iets anders dan de vorige keer, dan weten we het niet: leeg, en vragen bij het uitpakken.
        -- Behalve als je bij ditzelfde getal op het papier al eens dit aantal bevestigde: dan is de vraag beantwoord.
        v_anders := v_k.factor IS NOT NULL AND r.inhoud IS NOT NULL AND v_k.factor <> r.inhoud AND NOT EXISTS (
            SELECT 1 FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
             WHERE i.organization_id = p_org AND d.leverancier_id = v_d.leverancier_id AND x.winkel_product_id = v_k.winkel_product_id AND x.omrekening = v_k.factor
               AND (x.concept ->> 'factuur_inhoud')::NUMERIC = r.inhoud AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = v_k.sleutel);
        v_factor := CASE WHEN NOT v_anders THEN COALESCE(v_k.factor, r.inhoud) END;
        v_stuks := r.aantal * v_factor;
        INSERT INTO public.voorraad_invoer_regels (organization_id, invoer_id, volgorde, bron_naam, bron_aantal, bron_eenheid, bron_prijs_cents, btw_pct, leverancier_code,
            winkel_product_id, plek, omrekening, gefactureerd_aantal, voorstel, concept)
        VALUES (p_org, v_invoer, r.nr, btrim(r.naam), r.aantal, r.eenheid, r.prijs_cents, CASE WHEN r.btw_pct IN (0, 9, 21) THEN r.btw_pct END, r.code,
            v_k.winkel_product_id, CASE WHEN v_k.id IS NOT NULL THEN 'winkel' END, v_factor, v_stuks, CASE WHEN v_k.id IS NOT NULL THEN 'onthouden' ELSE 'geen' END,
            jsonb_strip_nulls(jsonb_build_object('factuur_inhoud', r.inhoud, 'onthouden_inhoud', CASE WHEN v_anders THEN v_k.factor END)));
        -- Weten we de stuks niet, dan is er nog geen plafond en kan er niets geboekt worden.
        IF v_stuks IS NOT NULL THEN PERFORM public.kantoor_plafond_zet(p_org, p_dossier, r.nr, 'factuur', v_stuks, v_k.winkel_product_id); END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE invoer_id = v_invoer GROUP BY volgorde HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'twee regels met hetzelfde regelnummer' USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('ok', true, 'invoer_id', v_invoer, 'nieuw', true);
END $$;

CREATE OR REPLACE FUNCTION public.kantoor_koppeling_zet(p_org UUID, p_regel UUID, p_product UUID, p_factor NUMERIC) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_lev     INTEGER;
    v_sleutel TEXT;
    v_n       INTEGER := 0;
    v_stuks   NUMERIC;
    v_aantal  NUMERIC;
    v_factor  NUMERIC;
    v_papier  NUMERIC;
    v_pl      public.kantoor_plafonds%ROWTYPE;
    l         RECORD;
    r         RECORD;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar koppelt' USING ERRCODE = '42501'; END IF;
    IF p_factor IS NULL OR p_factor <= 0 OR p_factor > 10000 OR p_factor = 'NaN' THEN RAISE EXCEPTION 'hoeveel stuks per eenheid?' USING ERRCODE = '22023'; END IF;
    SELECT d.leverancier_id, public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid), (x.concept ->> 'factuur_inhoud')::NUMERIC INTO v_lev, v_sleutel, v_papier
      FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
     WHERE x.id = p_regel AND i.organization_id = p_org AND i.status = 'concept';
    IF v_lev IS NULL OR NOT EXISTS (SELECT 1 FROM public.winkel_producten WHERE id = p_product AND organization_id = p_org) THEN
        RAISE EXCEPTION 'regel of product niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || v_lev, 0));
    -- Zelfde volgorde als het boeken: eerst alle ontvangsten en dossiers, dan pas het product.
    PERFORM 1 FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
      WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev ORDER BY i.id FOR UPDATE OF i, d;
    IF NOT EXISTS (SELECT 1 FROM public.kantoor_artikelkoppelingen WHERE organization_id = p_org AND leverancier_id = v_lev AND sleutel = v_sleutel AND actief
                    AND winkel_product_id = p_product AND factor = p_factor) THEN
        UPDATE public.kantoor_artikelkoppelingen SET actief = false, vervallen_at = now() WHERE organization_id = p_org AND leverancier_id = v_lev AND sleutel = v_sleutel AND actief;
        INSERT INTO public.kantoor_artikelkoppelingen (organization_id, leverancier_id, sleutel, winkel_product_id, factor, bevestigd_door) VALUES (p_org, v_lev, v_sleutel, p_product, p_factor, auth.uid());
    END IF;
    FOR l IN SELECT i.id AS invoer, i.dossier_id FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
              WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev ORDER BY i.id
    LOOP
        FOR r IN SELECT x.id, x.volgorde, x.bron_aantal, x.ontvangen_aantal, x.omrekening, (x.concept ->> 'factuur_inhoud')::NUMERIC AS op_papier FROM public.voorraad_invoer_regels x
                  WHERE x.invoer_id = l.invoer AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = v_sleutel ORDER BY x.id FOR UPDATE
        LOOP
            -- De regel die je nu bekijkt krijgt jouw aantal. Staat er op een andere levering een ander getal op het papier, dan houdt die het zijne.
            v_factor := CASE WHEN r.id = p_regel OR r.op_papier IS NULL OR r.op_papier IN (p_factor, v_papier) THEN p_factor ELSE r.omrekening END;
            v_stuks := r.bron_aantal * v_factor;
            SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = l.dossier_id AND regel = r.volgorde FOR UPDATE;
            IF FOUND THEN
                CONTINUE WHEN v_pl.geboekt > 0;
                -- Zette je zelf een aantal, of komt het van de pakbon, dan blijft dat staan.
                v_aantal := CASE WHEN v_pl.bron = 'factuur' THEN COALESCE(v_stuks, v_pl.aantal) ELSE v_pl.aantal END;
                IF v_aantal IS DISTINCT FROM v_pl.aantal OR v_pl.winkel_product_id IS DISTINCT FROM p_product THEN
                    UPDATE public.kantoor_plafonds SET aantal = v_aantal, winkel_product_id = p_product, updated_at = now(),
                           akkoord_invoer_id = NULL, akkoord_aantal = NULL, akkoord_rest = NULL, akkoord_product = NULL, akkoord_door = NULL, akkoord_at = NULL
                     WHERE id = v_pl.id;
                END IF;
            ELSIF v_stuks IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = l.dossier_id AND geboekt > 0) THEN
                PERFORM public.kantoor_plafond_zet(p_org, l.dossier_id, r.volgorde, 'factuur', v_stuks, p_product);
            END IF;
            UPDATE public.voorraad_invoer_regels SET winkel_product_id = p_product, plek = 'winkel', omrekening = v_factor, voorstel = 'onthouden', gefactureerd_aantal = v_stuks,
                   afwijking = CASE WHEN ontvangen_aantal IS NULL OR v_stuks IS NULL THEN afwijking WHEN geteld_kapot > 0 THEN 'kapot' WHEN ontvangen_aantal = v_stuks THEN NULL
                                    WHEN ontvangen_aantal = 0 THEN 'niet_geleverd' WHEN ontvangen_aantal < v_stuks THEN 'te_weinig' ELSE 'te_veel' END
             WHERE id = r.id;
            v_n := v_n + 1;
        END LOOP;
    END LOOP;
    RETURN v_n;
END $$;
