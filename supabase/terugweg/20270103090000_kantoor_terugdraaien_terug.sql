-- Terugweg van migratie 20270103090000_kantoor_terugdraaien. Alleen na akkoord van Mathijs.
-- Zet de functies terug zoals ze in 20261221210000_kantoor_plafond en 20270102090000_kantoor_inhoud stonden.
-- Weigert zodra er iets is wat de oude functies niet begrijpen.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE dossier_id IS NOT NULL AND status = 'verworpen')
       OR EXISTS (SELECT 1 FROM public.kantoor_dossiers WHERE factuurnummer <> public.kantoor_nummer_kaal(factuurnummer) OR (hoort_bij IS NOT NULL AND factuurnummer_norm IS NULL)) THEN
        RAISE EXCEPTION 'er is al iets teruggedraaid of een nummer met een jaar erbij bewaard: de oude functies kennen dat niet';
    END IF;
END $$;
DROP TRIGGER IF EXISTS kantoor_keten_blijft ON public.kantoor_ketens;
DROP FUNCTION IF EXISTS public.kantoor_keten_blijft();
CREATE OR REPLACE FUNCTION public.kantoor_dossier_twijfel(p_org UUID, p_leverancier_id INTEGER, p_factuurnummer TEXT, p_zelf UUID, p_boeken BOOLEAN)
RETURNS TABLE (dossier UUID, vraag TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_nrs TEXT[];
    v_los UUID[] := '{}';
BEGIN
    -- Twee dossiers van dezelfde leverancier worden nooit tegelijk beoordeeld.
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_dossier:' || p_org || ':' || p_leverancier_id, 0));
    SELECT los_van INTO v_los FROM public.kantoor_dossiers WHERE id = p_zelf;
    -- Een levering zonder nummer krijgt het nummer van de facturen die eraan gekoppeld zijn,
    -- zodra die de hele levering dekken.
    SELECT COALESCE(array_agg(x.nr), '{}') INTO v_nrs FROM (
        SELECT NULLIF(btrim(p_factuurnummer), '') AS nr
        UNION ALL SELECT f.factuurnummer FROM public.kantoor_dossiers f WHERE f.hoort_bij = p_zelf AND public.kantoor_levering_gedekt(p_org, p_zelf, true)) x WHERE x.nr IS NOT NULL;
    RETURN QUERY
    SELECT d.id, CASE
             WHEN v_nrs <> '{}' AND n.nrs <> '{}' THEN format('factuurnummer %s lijkt op %s: is dit dezelfde factuur?', v_nrs[1], n.nrs[1])
             WHEN v_nrs <> '{}' THEN format('hoort factuur %s bij de levering die al geboekt is (dossier %s)?', v_nrs[1], d.id)
             WHEN n.nrs <> '{}' THEN format('is deze levering al geboekt met factuur %s?', n.nrs[1])
             ELSE format('is deze levering al geboekt (dossier %s)?', d.id) END
      FROM public.kantoor_dossiers d
      CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.kantoor_plafonds p WHERE p.dossier_id = d.id AND p.geboekt > 0) AS al) g
      CROSS JOIN LATERAL (SELECT COALESCE(array_agg(x.nr), '{}') AS nrs FROM (
                              SELECT d.factuurnummer AS nr WHERE d.factuurnummer_norm IS NOT NULL
                              UNION ALL SELECT f.factuurnummer FROM public.kantoor_dossiers f WHERE f.hoort_bij = d.id AND f.id IS DISTINCT FROM p_zelf
                                           AND public.kantoor_levering_gedekt(p_org, d.id, false)) x) n
     WHERE d.organization_id = p_org AND d.leverancier_id = p_leverancier_id AND d.id IS DISTINCT FROM p_zelf
       AND d.id <> ALL (COALESCE(v_los, '{}')) AND (p_zelf IS NULL OR p_zelf <> ALL (d.los_van))
       -- Een factuur die aan deze levering hangt, is geen andere levering.
       AND (p_zelf IS NULL OR d.hoort_bij IS DISTINCT FROM p_zelf)
       AND CASE WHEN v_nrs <> '{}' AND n.nrs <> '{}'
                THEN (g.al OR (NOT p_boeken AND d.factuurnummer_norm IS NOT NULL))
                     AND EXISTS (SELECT 1 FROM unnest(v_nrs) a, unnest(n.nrs) b WHERE public.kantoor_nummer_lijkt(a, b))
                ELSE g.al END
     ORDER BY (d.factuurnummer_norm IS NULL), d.created_at, d.id;
    -- Wat buiten het kantoor om met de oude boekfunctie is geboekt.
    RETURN QUERY
    SELECT i.id, format('%s is al geboekt zonder dossier op %s: is dit dezelfde levering?', COALESCE('factuur ' || i.factuurnummer, 'een levering'), to_char(i.geboekt_at, 'DD-MM-YYYY'))
      FROM public.voorraad_invoer i
     WHERE i.organization_id = p_org AND i.dossier_id IS NULL AND i.status = 'geboekt' AND i.id <> ALL (COALESCE(v_los, '{}'))
       AND (((i.leverancier_id IS NULL OR i.leverancier_id = p_leverancier_id)
             AND EXISTS (SELECT 1 FROM unnest(v_nrs) a WHERE public.kantoor_nummer_lijkt(a, i.factuurnummer)))
            -- Aan één van beide kanten geen nummer: dan zegt alleen de leverancier iets.
            OR (i.leverancier_id = p_leverancier_id AND (v_nrs = '{}' OR NULLIF(btrim(i.factuurnummer), '') IS NULL)))
     ORDER BY i.created_at;
END $$;
CREATE OR REPLACE FUNCTION public.kantoor_dossier_leverancier(p_org UUID, p_dossier_id UUID, p_leverancier_id INTEGER)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_d   public.kantoor_dossiers%ROWTYPE;
    v_ander UUID;
    v_vraag TEXT;
BEGIN
    -- De server, of Mathijs zelf. Een medewerker bevestigt geen leverancier.
    IF v_uid IS NOT NULL AND NOT public.kantoor_is_eigenaar(p_org) THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    IF p_leverancier_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leveranciers WHERE id = p_leverancier_id AND organization_id = p_org) THEN
        RAISE EXCEPTION 'leverancier niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier_id AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    -- Een pakbon zonder nummer krijgt zijn leverancier en blijft voorlopig.
    IF v_d.status = 'voorlopig' AND v_d.leverancier_id IS NULL AND v_d.factuurnummer_norm IS NULL AND p_leverancier_id IS NOT NULL THEN
        UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, updated_at = now() WHERE id = v_d.id;
        RETURN jsonb_build_object('ok', true);
    END IF;
    IF v_d.status <> 'wacht_op_leverancier' OR p_leverancier_id IS NULL THEN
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
    -- hij pas als Mathijs de vraag beantwoordt (koppelen, of kantoor_dossier_los).
    SELECT t.vraag INTO v_vraag FROM public.kantoor_dossier_twijfel(p_org, p_leverancier_id, v_d.factuurnummer, v_d.id, false) t LIMIT 1;
    IF v_vraag IS NOT NULL THEN
        UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, status = 'voorlopig', vraag = v_vraag, updated_at = now() WHERE id = v_d.id;
        RETURN jsonb_build_object('ok', false, 'vraag', v_vraag);
    END IF;
    UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, status = 'open', vraag = NULL, updated_at = now() WHERE id = v_d.id;
    RETURN jsonb_build_object('ok', true);
END $$;
CREATE OR REPLACE FUNCTION public.kantoor_invoer_slot() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_oud UUID; v_was TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN v_oud := OLD.dossier_id; v_was := OLD.status; END IF;
    IF NEW.dossier_id IS NULL AND v_oud IS NULL THEN RETURN NEW; END IF;
    IF NEW.status = 'geboekt' AND (v_was IS DISTINCT FROM 'geboekt' OR NEW.dossier_id IS DISTINCT FROM v_oud)
       AND COALESCE(current_setting('app.kantoor_boekt', true), '') <> NEW.id::TEXT THEN
        RAISE EXCEPTION 'deze levering hoort bij een dossier en wordt alleen door het kantoor geboekt' USING ERRCODE = 'WV031';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.dossier_id IS DISTINCT FROM v_oud AND auth.uid() IS NOT NULL THEN
        RAISE EXCEPTION 'een levering blijft bij haar dossier' USING ERRCODE = 'WV031';
    END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.kantoor_uitpak_slot() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_ketting UUID := NEW.ketting_id;
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.kantoor_echt_periode := NULL;
        IF v_ketting IS NOT NULL THEN
            SELECT echt_periode INTO NEW.kantoor_echt_periode FROM public.kantoor_kettingsoorten WHERE soort = 'levering' AND modus = 'echt';
        END IF;
    ELSE
        NEW.kantoor_echt_periode := OLD.kantoor_echt_periode;
        v_ketting := COALESCE(OLD.ketting_id, NEW.ketting_id);
        -- De ketting eraf halen zou het slot openen. Wordt de ketting zelf opgeruimd, dan mag het.
        IF NEW.ketting_id IS DISTINCT FROM OLD.ketting_id AND OLD.ketting_id IS NOT NULL AND auth.uid() IS NOT NULL
           AND EXISTS (SELECT 1 FROM public.kantoor_ketens WHERE id = OLD.ketting_id) THEN
            RAISE EXCEPTION 'een levering blijft bij haar ketting' USING ERRCODE = 'WV031';
        END IF;
        IF OLD.status = 'geboekt' THEN RETURN NEW; END IF;
    END IF;
    IF NEW.status IS DISTINCT FROM 'geboekt' OR v_ketting IS NULL THEN RETURN NEW; END IF;
    -- FOR SHARE: de stand kan niet omgaan tussen deze controle en het vastleggen.
    PERFORM 1 FROM public.kantoor_kettingsoorten
     WHERE soort = 'levering' AND modus = 'echt' AND echt_periode = NEW.kantoor_echt_periode FOR SHARE;
    IF FOUND THEN
        PERFORM 1 FROM public.kantoor_ketens WHERE id = v_ketting AND modus = 'echt' FOR SHARE;
        IF FOUND THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION 'Het kantoor kijkt nu alleen mee: de voorraad is niet veranderd.' USING ERRCODE = 'WV033';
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
DROP FUNCTION IF EXISTS public.kantoor_dossier_terug(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_dossier_zelfde(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_telling_weg(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_besluit_tik(UUID, UUID, INTEGER);
DROP FUNCTION IF EXISTS public.kantoor_telt_al(UUID, UUID, INTEGER, TEXT, DATE);
DROP FUNCTION IF EXISTS public.kantoor_levering_echt(UUID);
DROP FUNCTION IF EXISTS public.kantoor_post_plaats_op(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, JSONB, DATE);
DROP FUNCTION IF EXISTS public.kantoor_nummer_met_jaar(UUID, INTEGER, TEXT, UUID, DATE, DATE);
DROP FUNCTION IF EXISTS public.kantoor_binnen_op(UUID);
DROP FUNCTION IF EXISTS public.kantoor_factuurdatum(UUID);
DROP FUNCTION IF EXISTS public.kantoor_nummer_kaal(TEXT);
ALTER TABLE public.kantoor_dossiers DROP COLUMN IF EXISTS factuurdatum;
COMMIT;
