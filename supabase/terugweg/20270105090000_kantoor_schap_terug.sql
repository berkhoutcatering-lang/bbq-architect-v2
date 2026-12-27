-- Terugweg van migratie 20270105090000_kantoor_schap. Alleen na akkoord van Mathijs.
-- Zet kantoor_koppeling_zet terug zoals in 20270102090000_kantoor_inhoud en kantoor_telling_weg zoals in
-- 20270103100000_kantoor_terugdraaien, kantoor_besluit_rij zoals in 20261231090000_kantoor_opslag, en haalt de nieuwe
-- functies en de kolom kantoor_keuzes.stand weg. Raakt verder geen gegevens.
--
-- Weigert als er al iets op het schap gezet is, of als dat net loopt. Een vraag die nog openstaat blijft staan,
-- maar niemand voert hem meer uit. Een regel die "nieuw product" was, wordt bij het boeken gewoon nog een product.
BEGIN;
SET LOCAL lock_timeout = '3s';
-- Niemand mag tussen het kijken en het weghalen nog iets op het schap zetten.
LOCK TABLE public.kantoor_opdrachten IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
    IF to_regprocedure('public.kantoor_schap_zet(uuid, uuid)') IS NULL THEN RAISE EXCEPTION 'terugweg: kantoor_schap staat er niet op'; END IF;
    IF EXISTS (SELECT 1 FROM public.kantoor_opdrachten o JOIN public.kantoor_keuzes k ON k.opdracht_id = o.id
                WHERE k.actie = 'schap' AND o.taakstatus IN ('uitvoering_onzeker', 'uitgevoerd', 'bevestigd')) THEN
        RAISE EXCEPTION 'terugweg: er is al iets op het schap gezet';
    END IF;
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

CREATE OR REPLACE FUNCTION public.kantoor_telling_weg(p_org UUID, p_dossier UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_invoer UUID;
    t        public.kantoor_opdrachten%ROWTYPE;
BEGIN
    IF EXISTS (SELECT 1 FROM public.kantoor_opdrachten WHERE organization_id = p_org AND dossier_id = p_dossier AND taakstatus = 'uitvoering_onzeker') THEN
        RAISE EXCEPTION 'er wordt nog iets uitgevoerd op deze levering' USING ERRCODE = 'WV034';
    END IF;
    -- Een ketting heeft hooguit één levering. Los van de ketting kan er straks een nieuwe klaargezet worden.
    UPDATE public.voorraad_invoer SET status = 'verworpen', ketting_id = NULL, updated_at = now()
     WHERE organization_id = p_org AND dossier_id = p_dossier AND status = 'concept' RETURNING id INTO v_invoer;
    -- De vragen en akkoorden over die telling vervallen mee.
    FOR t IN SELECT * FROM public.kantoor_opdrachten WHERE organization_id = p_org AND dossier_id = p_dossier AND object LIKE 'regel:%'
              AND taakstatus IN ('wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd', 'teruggestuurd') ORDER BY id FOR UPDATE
    LOOP
        PERFORM public.kantoor_taak_stap(t, 'verouderd', 'registerbeheerder', NULL, NULL, NULL, NULL);
    END LOOP;
    RETURN v_invoer;
END $$;

CREATE OR REPLACE FUNCTION public.kantoor_besluit_rij(
    t public.kantoor_opdrachten, p_actie TEXT, p_bestemming TEXT, p_vraag TEXT, p_voorstel JSONB, p_waarschuwing TEXT, p_urgentie TEXT, p_uiterlijk TIMESTAMPTZ
) RETURNS UUID
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO public.kantoor_keuzes (organization_id, opdracht_id, versie, actie, bestemming, vraag, voorstel, waarschuwing, urgentie, uiterlijk, opties)
    VALUES (t.organization_id, t.id,
        1 + COALESCE((SELECT max(k.versie) FROM public.kantoor_keuzes k JOIN public.kantoor_opdrachten o ON o.id = k.opdracht_id
                       WHERE o.organization_id = t.organization_id AND o.dossier_id = t.dossier_id AND o.object = t.object AND o.taak_id = t.taak_id), 0),
        p_actie, p_bestemming, p_vraag, p_voorstel, NULLIF(btrim(p_waarschuwing), ''), p_urgentie, p_uiterlijk,
        '[{"letter":"A","tekst":"Akkoord"},{"letter":"B","tekst":"Terugsturen"},{"letter":"C","tekst":"Afwijzen"}]')
    RETURNING id
$$;
ALTER TABLE public.kantoor_keuzes DROP COLUMN IF EXISTS stand;

DROP FUNCTION IF EXISTS public.kantoor_schap_zet(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_schap_stand(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_schap_slug(UUID, TEXT);
DROP FUNCTION IF EXISTS public.kantoor_schap_eigen(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_levering_boek(UUID, UUID, JSONB);
DROP FUNCTION IF EXISTS public.kantoor_nieuw_onthoud(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_regel_nieuw(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC);
DROP FUNCTION IF EXISTS public.kantoor_regel_koppel(UUID, UUID, UUID, UUID, NUMERIC);
COMMIT;
