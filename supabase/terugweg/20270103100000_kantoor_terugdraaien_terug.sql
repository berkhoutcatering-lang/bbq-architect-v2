-- Terugweg van migratie 20270103100000_kantoor_terugdraaien. Alleen na akkoord van Mathijs.
-- EERST DE OUDE CODE TERUG, DAN PAS DIT BESTAND. "Ontvangst boeken" bij Inkoop en "Klopt, boeken" bij Ontvangst gebruiken
-- functies die hier weggaan, ook als het kantoor op schaduw staat. Andersom kan niemand nog iets ontvangen.
-- Zet de functies terug zoals ze in 20261221210000_kantoor_plafond en 20270102090000_kantoor_inhoud stonden.
-- Weigert zodra er iets is wat de oude functies niet begrijpen, en zolang 20270105090000_kantoor_schap er nog staat:
-- die gebruikt functies die hier weggaan. Eerst diens terugweg.
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF to_regprocedure('public.kantoor_schap_zet(uuid, uuid)') IS NOT NULL THEN
        RAISE EXCEPTION 'eerst de terugweg van 20270105090000_kantoor_schap: het schap gebruikt functies die hier weggaan';
    END IF;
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
CREATE OR REPLACE FUNCTION public.kantoor_dossier_los(p_org UUID, p_dossier UUID, p_van UUID[])
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_d    public.kantoor_dossiers%ROWTYPE;
    v_nog  TEXT;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN
        RAISE EXCEPTION 'alleen de eigenaar beantwoordt deze vraag' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_d.leverancier_id IS NULL OR v_d.hoort_bij IS NOT NULL OR v_d.status NOT IN ('open', 'voorlopig') THEN
        RAISE EXCEPTION 'eerst een bevestigde leverancier; een gekoppelde factuur blijft gekoppeld' USING ERRCODE = '22023';
    END IF;
    IF COALESCE(array_length(p_van, 1), 0) = 0 THEN
        -- Geen antwoord nodig: de vraag is vervallen, bijvoorbeeld omdat een andere factuur de levering dekt.
        IF v_d.status <> 'voorlopig' OR EXISTS (
            SELECT 1 FROM public.kantoor_dossier_twijfel(p_org, v_d.leverancier_id, v_d.factuurnummer, v_d.id, false)) THEN
            RAISE EXCEPTION 'zeg eerst over welke vraag dit gaat' USING ERRCODE = '22023';
        END IF;
    ELSIF EXISTS (
        SELECT 1 FROM unnest(p_van) v WHERE v IS NULL OR v NOT IN (
            SELECT t.dossier FROM public.kantoor_dossier_twijfel(p_org, v_d.leverancier_id, v_d.factuurnummer, v_d.id, false) t)) THEN
        RAISE EXCEPTION 'deze vraag staat niet (meer) open' USING ERRCODE = '22023';
    END IF;
    IF v_d.status = 'voorlopig' AND EXISTS (SELECT 1 FROM public.kantoor_dossiers
         WHERE organization_id = p_org AND leverancier_id = v_d.leverancier_id AND factuurnummer_norm = v_d.factuurnummer_norm
           AND status <> 'voorlopig' AND id <> v_d.id) THEN
        RAISE EXCEPTION 'precies hetzelfde factuurnummer staat al open: dit kan geen andere factuur zijn' USING ERRCODE = 'WV024';
    END IF;
    UPDATE public.kantoor_dossiers SET los_van = los_van || COALESCE(p_van, '{}') WHERE id = p_dossier;
    SELECT t.vraag INTO v_nog FROM public.kantoor_dossier_twijfel(p_org, v_d.leverancier_id, v_d.factuurnummer, v_d.id, false) t LIMIT 1;
    UPDATE public.kantoor_dossiers SET vraag = v_nog, updated_at = now(),
           status = CASE WHEN factuurnummer_norm IS NOT NULL AND v_nog IS NULL THEN 'open' ELSE status END
     WHERE id = p_dossier;
    RETURN jsonb_build_object('ok', v_nog IS NULL, 'vraag', v_nog);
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
DROP TRIGGER IF EXISTS kantoor_akkoord_vervalt ON public.voorraad_invoer_regels;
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
    v_vraag    TEXT;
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
       OR v_d.leverancier_id IS NULL
       OR (v_d.status <> 'open' AND v_d.factuurnummer_norm IS NOT NULL) THEN
        RAISE EXCEPTION 'dossier is %', v_d.status USING ERRCODE = 'WV020';
    END IF;
    -- De regels op slot vóór elke controle: wat hieronder gekeurd wordt, wordt ook geboekt.
    PERFORM 1 FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id ORDER BY id FOR UPDATE;
    -- Eerst de leverancier op slot, dan pas de producten: overal dezelfde volgorde.
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_dossier:' || p_org || ':' || v_d.leverancier_id, 0));
    -- Alle producten in vaste volgorde op slot, zodat twee leveringen elkaar niet vastzetten.
    PERFORM 1 FROM public.winkel_producten WHERE organization_id = p_org AND id IN (
        SELECT winkel_product_id FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id
        UNION SELECT winkel_product_id FROM public.kantoor_plafonds WHERE dossier_id = v_d.id) ORDER BY id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = v_d.id)
       AND NOT EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer_id AND NOT overslaan) THEN
        RAISE EXCEPTION 'er is niets om te boeken: geen plafond en geen regels' USING ERRCODE = 'WV021';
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

    -- Kan deze levering al onder een ander dossier geboekt zijn (pakbon en factuur)?
    SELECT t.vraag INTO v_vraag FROM public.kantoor_dossier_twijfel(p_org, v_d.leverancier_id, v_d.factuurnummer, v_d.id, true) t LIMIT 1;
    IF v_vraag IS NOT NULL THEN
        RAISE EXCEPTION '%', v_vraag USING ERRCODE = 'WV030';
    END IF;

    -- Een factuurregel waar nog iets van moet komen, maar die niet (of als
    -- overgeslagen) in deze levering staat, is ook een verschil.
    SELECT string_agg(p.regel::TEXT, ', ' ORDER BY p.regel) INTO v_mist FROM public.kantoor_plafonds p
     WHERE p.dossier_id = v_d.id
       AND NOT EXISTS (SELECT 1 FROM public.voorraad_invoer_regels x WHERE x.invoer_id = p_invoer_id AND NOT x.overslaan AND x.volgorde = p.regel)
       AND p.aantal > p.geboekt
       AND (p.akkoord_invoer_id = p_invoer_id AND p.akkoord_aantal = 0
            AND p.akkoord_rest = p.aantal - p.geboekt) IS NOT TRUE;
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
        v_al   := v_pl.geboekt;
        v_rest := v_pl.aantal - v_al;
        IF v_nu > v_rest THEN
            RAISE EXCEPTION 'boven het plafond voor "%": al % geboekt, nu %, plafond %', r.bron_naam, v_al, v_nu, v_pl.aantal USING ERRCODE = 'WV022';
        END IF;
        -- Besluit B1: elk verschil is één tik van Mathijs, op precies dit aantal.
        v_akkoord := v_nu <> v_rest;
        IF v_akkoord AND (v_pl.akkoord_invoer_id = p_invoer_id AND v_pl.akkoord_aantal = v_nu AND v_pl.akkoord_rest = v_rest
                          AND v_pl.akkoord_product IS NOT DISTINCT FROM r.winkel_product_id) IS NOT TRUE THEN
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
        UPDATE public.kantoor_plafonds SET winkel_product_id = v_id, geboekt = geboekt + v_nu, updated_at = now() WHERE id = v_pl.id;
        v_bewijs := v_bewijs || jsonb_build_object('regel', r.volgorde, 'product', v_id, 'sleutel', v_sleutel,
                                                   'voor', COALESCE(v_voor, 0), 'mutatie', v_nu, 'na', v_na);
    END LOOP;

    PERFORM set_config('app.kantoor_boekt', p_invoer_id::TEXT, true);
    UPDATE public.voorraad_invoer SET status = 'geboekt', geboekt_at = now(), geboekt_door = v_uid, updated_at = now()
     WHERE id = p_invoer_id;
    PERFORM set_config('app.kantoor_boekt', '', true);
    RETURN jsonb_build_object('al_geboekt', false, 'nieuwe_producten', v_nieuw, 'barcodes', v_codes, 'bewijs', v_bewijs);
END $$;
DROP FUNCTION IF EXISTS public.kantoor_akkoord_vervalt();
DROP FUNCTION IF EXISTS public.kantoor_verschilvragen_dicht(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_regel_aantal_zet(UUID, UUID, NUMERIC);
DROP FUNCTION IF EXISTS public.kantoor_dossier_apart(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_dossier_al_ingevoerd(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_boekvragen(UUID, UUID);
DROP FUNCTION IF EXISTS public.kantoor_zelf_binnen(UUID, INTEGER, UUID);
DROP FUNCTION IF EXISTS public.kantoor_telt_vanaf(UUID);
DROP FUNCTION IF EXISTS public.kantoor_hoeveel(NUMERIC, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.kantoor_bestelling_ontvang(UUID, UUID, JSONB, UUID[]);
DROP FUNCTION IF EXISTS public.kantoor_ontvangst_zelf(UUID, UUID, UUID[]);
DROP FUNCTION IF EXISTS public.kantoor_zelf_slot(UUID, INTEGER, UUID[], UUID[]);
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
