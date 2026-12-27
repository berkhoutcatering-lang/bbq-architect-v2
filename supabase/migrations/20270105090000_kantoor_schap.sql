-- ============================================================================
-- Agentenkantoor 5: van levering naar schap.
-- NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
-- Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
-- Bouwt voort op 20270104090000_kantoor_teller. Terugweg:
-- supabase/terugweg/20270105090000_kantoor_schap_terug.sql
--
-- 1. kantoor_regel_nieuw: "dit is een nieuw product" op een factuurregel. Er komt nog geen
--    product; dat maakt de boekfunctie bij het boeken.
-- 2. kantoor_nieuw_onthoud: na het boeken weet het kantoor welk artikel van de leverancier
--    bij dat nieuwe product hoort, zodat de volgende factuur het herkent.
--    kantoor_levering_boek: boeken en dat onthouden in één stap, voor één levering tegelijk per leverancier.
-- 3. kantoor_schap_zet: voert het ja van Mathijs op "Naar het schap" uit. Prijs, btw,
--    statiegeld, 18+, plek en het kassa-artikel in één keer: alles of niets, nooit twee keer.
-- 4. kantoor_koppeling_zet haalt "nieuw" van een regel af als je hem alsnog koppelt.
-- 5. kantoor_telling_weg laat ook de open vraag over het schap vervallen.
-- 6. kantoor_besluit_rij onthoudt bij een vraag over het schap hoe de producten er toen bij stonden.
--    Verandert iemand daarna iets, dan geldt het ja niet meer en vraagt het kantoor opnieuw.
--
-- Eén kolom erbij (kantoor_keuzes.stand), verder alleen functies. Bestaande rijen blijven zoals ze zijn.
-- Er gaat nooit iets live op de site, en barcode, allergenen en houdbaarheid blijven leeg.
--
--  Foutcodes erbij: WV050 de levering is nog niet geboekt
--                   WV051 het product, de regel of een artikel is anders dan toen het gevraagd werd: opnieuw vragen
--                   WV052 na het schrijven staat er niet overal dezelfde prijs: alles terug
--                   WV053 dit artikel staat vaker op de levering: maak het product eerst zelf
--                   WV054 twee regels willen voor hetzelfde product iets anders
--                   WV055 een regel hangt aan een ander product dan net gelezen: opnieuw lezen en vragen, dan pas boeken
--
--  Waarom een regel is overgeslagen ("mist"):
--    prijs, btw, statiegeld, plek   niet ingevuld, of geen geldige waarde
--    niet_geleverd                  er is niets van binnengekomen
--    gewicht                        dit product gaat niet per stuk
--    artikel                        er zijn meer kassa-artikelen van dit product, en niet één daarvan is duidelijk het gewone
--    slug                           het adres van dit product is al van een ander artikel, of van een met een eigen prijs
--    site                           het is nu niet te koop op de site, en met dit ja zou het dat wel zijn
--    alcoholpercentage              het staat op de site, en die vraagt een percentage onder de 15
-- ============================================================================
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF to_regprocedure('public.kantoor_telling_weg(uuid, uuid)') IS NULL OR to_regprocedure('public.kantoor_koppeling_zet(uuid, uuid, uuid, numeric)') IS NULL THEN
        RAISE EXCEPTION 'kantoor_schap: eerst kantoor_terugdraaien';
    END IF;
    IF to_regclass('public.winkel_plaatsingen') IS NULL
       OR (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN
           (('winkel_producten', 'slug'), ('winkel_producten', 'pagina_status'), ('winkel_producten', 'statiegeld_cents'), ('winkel_artikelen', 'kanalen'),
            ('winkel_artikelen', 'verkoop_per'), ('winkel_artikelen', 'website_slug'), ('winkel_artikelen', 'toonbank_gebeurtenis_id'))) <> 7 THEN
        RAISE EXCEPTION 'kantoor_schap: de winkeltabellen zijn anders dan verwacht';
    END IF;
END $$;

-- ── Koppelen ────────────────────────────────────────────────────────────────
-- Eén regel van een open levering: welk product (NULL = nog geen) en hoeveel stuks per eenheid.
-- De aanroeper heeft de levering en het dossier op slot. Is er op die regel al geboekt, dan gebeurt er niets.
CREATE OR REPLACE FUNCTION public.kantoor_regel_koppel(p_org UUID, p_dossier UUID, p_regel UUID, p_product UUID, p_factor NUMERIC) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    r        public.voorraad_invoer_regels%ROWTYPE;
    v_pl     public.kantoor_plafonds%ROWTYPE;
    v_stuks  NUMERIC;
    v_aantal NUMERIC;
BEGIN
    SELECT * INTO r FROM public.voorraad_invoer_regels WHERE id = p_regel AND organization_id = p_org FOR UPDATE;
    v_stuks := r.bron_aantal * p_factor;
    SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = p_dossier AND regel = r.volgorde FOR UPDATE;
    IF FOUND THEN
        IF v_pl.geboekt > 0 THEN RETURN false; END IF;
        -- Zette je zelf een aantal, of komt het van de pakbon, dan blijft dat staan.
        v_aantal := CASE WHEN v_pl.bron = 'factuur' THEN COALESCE(v_stuks, v_pl.aantal) ELSE v_pl.aantal END;
        IF v_aantal IS DISTINCT FROM v_pl.aantal OR v_pl.winkel_product_id IS DISTINCT FROM p_product THEN
            UPDATE public.kantoor_plafonds SET aantal = v_aantal, winkel_product_id = p_product, updated_at = now(),
                   akkoord_invoer_id = NULL, akkoord_aantal = NULL, akkoord_rest = NULL, akkoord_product = NULL, akkoord_door = NULL, akkoord_at = NULL
             WHERE id = v_pl.id;
        END IF;
    ELSIF v_stuks IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = p_dossier AND geboekt > 0) THEN
        PERFORM public.kantoor_plafond_zet(p_org, p_dossier, r.volgorde, 'factuur', v_stuks, p_product);
    END IF;
    UPDATE public.voorraad_invoer_regels SET winkel_product_id = p_product, plek = 'winkel', omrekening = p_factor, gefactureerd_aantal = v_stuks,
           voorstel = CASE WHEN p_product IS NULL THEN 'geen' ELSE 'onthouden' END,
           concept = concept - ARRAY['nieuw', 'nieuw_door', 'naam', 'type', 'alcohol_pct'],
           afwijking = CASE WHEN ontvangen_aantal IS NULL OR v_stuks IS NULL THEN afwijking WHEN geteld_kapot > 0 THEN 'kapot' WHEN ontvangen_aantal = v_stuks THEN NULL
                            WHEN ontvangen_aantal = 0 THEN 'niet_geleverd' WHEN ontvangen_aantal < v_stuks THEN 'te_weinig' ELSE 'te_veel' END
     WHERE id = r.id;
    RETURN true;
END $$;

-- Zelfde als in kantoor_inhoud. Nieuw: een regel die "nieuw product" was, is dat na het koppelen niet meer.
CREATE OR REPLACE FUNCTION public.kantoor_koppeling_zet(p_org UUID, p_regel UUID, p_product UUID, p_factor NUMERIC) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_lev     INTEGER;
    v_sleutel TEXT;
    v_n       INTEGER := 0;
    v_papier  NUMERIC;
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
    FOR r IN SELECT x.id, i.dossier_id, x.omrekening, (x.concept ->> 'factuur_inhoud')::NUMERIC AS op_papier
               FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
              WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev
                AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = v_sleutel ORDER BY i.id, x.id
    LOOP
        -- De regel die je nu bekijkt krijgt jouw aantal. Staat er op een andere levering een ander getal op het papier, dan houdt die het zijne.
        IF public.kantoor_regel_koppel(p_org, r.dossier_id, r.id, p_product,
               CASE WHEN r.id = p_regel OR r.op_papier IS NULL OR r.op_papier IN (p_factor, v_papier) THEN p_factor ELSE r.omrekening END) THEN
            v_n := v_n + 1;
        END IF;
    END LOOP;
    RETURN v_n;
END $$;

-- "Dit is een nieuw product." Geeft hoeveel stuks er op de factuur staan (leeg als het papier geen aantal noemt).
-- Alleen deze regel verandert. Wat het kantoor over dit artikel dacht te weten vervalt: bij een volgende levering vraagt het opnieuw.
CREATE OR REPLACE FUNCTION public.kantoor_regel_nieuw(p_org UUID, p_regel UUID, p_naam TEXT, p_type TEXT, p_factor INTEGER, p_alcohol_pct NUMERIC DEFAULT NULL) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_naam    TEXT := btrim(regexp_replace(p_naam, '\s+', ' ', 'g'));
    v_lev     INTEGER;
    v_invoer  UUID;
    v_dossier UUID;
    v_sleutel TEXT;
    v_stuks   INTEGER;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar zegt dat dit nieuw is' USING ERRCODE = '42501'; END IF;
    IF v_naam IS NULL OR length(v_naam) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'geef het product een naam' USING ERRCODE = '22023'; END IF;
    IF p_type IS NULL OR p_type NOT IN ('bier', 'wijn', 'worst', 'amandelen', 'crackers', 'marmelade', 'doos', 'vleeswaar', 'kaas', 'zuur', 'krokant', 'verpakking', 'overig') THEN
        RAISE EXCEPTION 'onbekende soort' USING ERRCODE = '22023';
    END IF;
    IF p_factor IS NULL OR p_factor NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'hoeveel stuks per eenheid?' USING ERRCODE = '22023'; END IF;
    IF p_alcohol_pct < 0 OR round(p_alcohol_pct, 2) >= 100 THEN RAISE EXCEPTION 'dit is geen alcoholpercentage' USING ERRCODE = '22023'; END IF;
    SELECT d.leverancier_id, i.id, d.id, public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) INTO v_lev, v_invoer, v_dossier, v_sleutel
      FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
     WHERE x.id = p_regel AND i.organization_id = p_org AND i.status = 'concept';
    IF v_lev IS NULL THEN RAISE EXCEPTION 'regel niet gevonden' USING ERRCODE = 'P0002'; END IF;
    -- Zelfde sloten als koppelen. Is de levering net geboekt of teruggedraaid, dan is het te laat.
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || v_lev, 0));
    PERFORM 1 FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
      WHERE i.id = v_invoer AND i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev FOR UPDATE OF i, d;
    IF NOT FOUND THEN RAISE EXCEPTION 'regel niet gevonden' USING ERRCODE = 'P0002'; END IF;
    -- De boekfunctie maakt per regel een product. Twee regels met hetzelfde artikel zouden er twee worden.
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer_regels x WHERE x.invoer_id = v_invoer AND x.id <> p_regel AND NOT x.overslaan
                 AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = v_sleutel) THEN
        RAISE EXCEPTION 'dit artikel staat vaker op deze levering: maak het product eerst zelf aan en koppel dan' USING ERRCODE = 'WV053';
    END IF;
    IF NOT public.kantoor_regel_koppel(p_org, v_dossier, p_regel, NULL, p_factor) THEN
        RAISE EXCEPTION 'op deze regel is al geboekt' USING ERRCODE = 'WV028';
    END IF;
    UPDATE public.kantoor_artikelkoppelingen SET actief = false, vervallen_at = now() WHERE organization_id = p_org AND leverancier_id = v_lev AND sleutel = v_sleutel AND actief;
    UPDATE public.voorraad_invoer_regels SET concept = concept || jsonb_strip_nulls(jsonb_build_object(
               'nieuw', true, 'nieuw_door', auth.uid(), 'naam', v_naam, 'type', p_type, 'alcohol_pct', round(p_alcohol_pct, 2)))
     WHERE id = p_regel AND organization_id = p_org RETURNING round(gefactureerd_aantal)::INTEGER INTO v_stuks;
    RETURN v_stuks;
END $$;

-- Na het boeken: dit artikel van de leverancier is dat nieuwe product. Geeft hoeveel artikelen er nu bij onthouden zijn.
-- Ligt hetzelfde artikel nog op een andere open levering zonder product, dan hoort het daar ook bij: anders kwam het er dubbel in.
CREATE OR REPLACE FUNCTION public.kantoor_nieuw_onthoud(p_org UUID, p_invoer UUID) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_lev    INTEGER;
    v_status TEXT;
    v_n      INTEGER := 0;
    r        RECORD;
    o        RECORD;
BEGIN
    SELECT d.leverancier_id, i.status INTO v_lev, v_status FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id WHERE i.id = p_invoer AND i.organization_id = p_org;
    IF NOT FOUND THEN RAISE EXCEPTION 'levering niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_status <> 'geboekt' THEN RAISE EXCEPTION 'deze levering is nog niet geboekt' USING ERRCODE = 'WV050'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || v_lev, 0));
    PERFORM 1 FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
      WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev ORDER BY i.id FOR UPDATE OF i, d;
    FOR r IN SELECT public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) AS sleutel, x.winkel_product_id AS product, x.omrekening AS factor, (x.concept ->> 'nieuw_door')::UUID AS door
               FROM public.voorraad_invoer_regels x
              WHERE x.invoer_id = p_invoer AND x.organization_id = p_org AND NOT x.overslaan AND x.winkel_product_id IS NOT NULL AND x.concept ->> 'nieuw' = 'true' AND x.concept ? 'nieuw_door'
              ORDER BY x.volgorde
    LOOP
        -- Al onthouden, of koos Mathijs daarna iets anders: dan blijft het zoals het is.
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.kantoor_artikelkoppelingen WHERE organization_id = p_org AND leverancier_id = v_lev AND sleutel = r.sleutel AND (actief OR winkel_product_id = r.product));
        INSERT INTO public.kantoor_artikelkoppelingen (organization_id, leverancier_id, sleutel, winkel_product_id, factor, bevestigd_door) VALUES (p_org, v_lev, r.sleutel, r.product, r.factor, r.door);
        v_n := v_n + 1;
        -- Een ander aantal per doos kan een ander product zijn: dat blijft een vraag.
        FOR o IN SELECT x.id, i.dossier_id FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
                  WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev AND x.winkel_product_id IS NULL
                    AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = r.sleutel
                    AND COALESCE(x.omrekening, (x.concept ->> 'factuur_inhoud')::NUMERIC, r.factor) = r.factor ORDER BY i.id, x.id
        LOOP
            PERFORM public.kantoor_regel_koppel(p_org, o.dossier_id, o.id, r.product, r.factor);
        END LOOP;
    END LOOP;
    RETURN v_n;
END $$;

-- Boeken en onthouden in één transactie: het lukt allebei, of er gebeurt niets. De leverancier zit vanaf het begin op slot. Staat hetzelfde
-- nieuwe bier op twee leveringen, dan kent de tweede het product dus al voor hij boekt, ook als ze tegelijk komen of de verbinding wegvalt.
-- p_gezien: de regels zoals de app ze las vóór de vraag over het schap. Hangt er intussen iets anders aan, dan wist die vraag niet welke
-- inkoopprijs het boeken overschrijft (WV055). De sloten staan in dezelfde volgorde als bij het koppelen.
CREATE OR REPLACE FUNCTION public.kantoor_levering_boek(p_org UUID, p_invoer UUID, p_gezien JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_lev INTEGER;
    v_uit JSONB;
BEGIN
    SELECT d.leverancier_id INTO v_lev FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id WHERE i.id = p_invoer AND i.organization_id = p_org;
    IF v_lev IS NOT NULL THEN
        PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || v_lev, 0));
        PERFORM 1 FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
          WHERE i.organization_id = p_org AND i.status = 'concept' AND d.leverancier_id = v_lev ORDER BY i.id FOR UPDATE OF i, d;
    END IF;
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE id = p_invoer AND organization_id = p_org AND status = 'concept')
       AND p_gezien IS DISTINCT FROM (SELECT COALESCE(jsonb_agg(jsonb_build_object('regel', volgorde, 'product', winkel_product_id, 'factor', omrekening::FLOAT8) ORDER BY volgorde, id), '[]')
                                        FROM public.voorraad_invoer_regels WHERE invoer_id = p_invoer AND organization_id = p_org) THEN
        RAISE EXCEPTION 'een regel hangt intussen aan een ander product' USING ERRCODE = 'WV055';
    END IF;
    v_uit := public.kantoor_ontvangst_boek_v2(p_org, p_invoer);
    PERFORM public.kantoor_nieuw_onthoud(p_org, p_invoer);
    RETURN v_uit;
END $$;

-- ── Naar het schap ──────────────────────────────────────────────────────────
-- De eigen kassa-artikelen van een product: per stuk, met één vak, en in dat vak één keer dit product.
-- Een pakket of een sixpack hoort hier niet bij: daar geldt een andere prijs. Ook niet een kadopakket dat aan de kassa
-- gemaakt is met één fles (toonbank_gebeurtenis_id), of een artikel dat alleen voor events is.
CREATE OR REPLACE FUNCTION public.kantoor_schap_eigen(p_org UUID, p_product UUID) RETURNS SETOF public.winkel_artikelen
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT a.* FROM public.winkel_artikelen a JOIN public.winkel_artikel_slots s ON s.artikel_id = a.id
     WHERE a.organization_id = p_org AND a.verkoop_per = 'stuk' AND s.standaard_product_id = p_product AND s.hoeveelheid = 1 AND s.eenheid = 'stuk' AND s.per = 'stuk'
       AND NOT EXISTS (SELECT 1 FROM public.winkel_artikel_slots b WHERE b.artikel_id = a.id AND b.id <> s.id)
       AND a.toonbank_gebeurtenis_id IS NULL AND a.kanalen <> ARRAY['event']
$$;

-- Een vrij adres. Zelfde regels als maakSlug (src/lib/winkel/productsoorten.ts); bezet is wat een product of een artikel al gebruikt.
CREATE OR REPLACE FUNCTION public.kantoor_schap_slug(p_org UUID, p_naam TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_basis TEXT := lower(regexp_replace(normalize(p_naam, NFD), '[\u0300-\u036f]', '', 'g'));
    v_slug  TEXT;
    n       INTEGER := 1;
BEGIN
    v_basis := btrim(regexp_replace(replace(regexp_replace(v_basis, '[''’]', '', 'g'), '&', ' en '), '[^a-z0-9]+', '-', 'g'), '-');
    v_basis := COALESCE(NULLIF(rtrim(left(v_basis, 80), '-'), ''), 'product');
    LOOP
        v_slug := v_basis || CASE WHEN n > 1 THEN '-' || n ELSE '' END;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.winkel_producten WHERE organization_id = p_org AND slug = v_slug)
              AND NOT EXISTS (SELECT 1 FROM public.winkel_artikelen WHERE organization_id = p_org AND v_slug IN (slug, website_slug));
        n := n + 1;
    END LOOP;
    RETURN v_slug;
END $$;

-- Hoe het product en zijn eigen artikelen er nu bij staan. Dit is het voor en het na in het bewijs.
-- artikel is het kassa-artikel dat je meegeeft; de rest staat bij andere_artikelen.
CREATE OR REPLACE FUNCTION public.kantoor_schap_stand(p_org UUID, p_product UUID, p_artikel UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT jsonb_build_object('prijs_cents', p.winkelprijs_incl_cents, 'btw_pct', p.btw_pct, 'statiegeld_cents', p.statiegeld_cents, 'actief', p.actief,
               'alcohol', p.alcohol, 'alcohol_pct', p.alcohol_pct, 'slug', p.slug, 'pagina_status', p.pagina_status,
               'afdeling_id', (SELECT l.locatie_id FROM public.winkel_plaatsingen l WHERE l.organization_id = p_org AND l.product_id = p.id AND l.rol = 'verkoop' ORDER BY l.created_at, l.id LIMIT 1),
               'artikel', s.eigen, 'andere_artikelen', s.andere)
      FROM public.winkel_producten p, LATERAL (
          SELECT jsonb_agg(z.j) FILTER (WHERE z.id = p_artikel) -> 0 AS eigen, COALESCE(jsonb_agg(z.j ORDER BY z.id) FILTER (WHERE z.id IS DISTINCT FROM p_artikel), '[]') AS andere
            FROM (SELECT e.id, jsonb_build_object('id', e.id, 'naam', e.naam, 'prijs_cents', e.prijs_cents, 'btw_pct', e.btw_pct, 'actief', e.actief, 'publiek', e.publiek,
                             'alcohol', e.alcohol, 'slug', e.slug, 'kanalen', e.kanalen, 'groep', e.toonbank_groep) AS j FROM public.kantoor_schap_eigen(p_org, p.id) e) z) s
     WHERE p.id = p_product AND p.organization_id = p_org
$$;

-- Hoe de producten erbij stonden toen de vraag gesteld werd, per product. Alleen bij een vraag over het schap.
ALTER TABLE public.kantoor_keuzes ADD COLUMN IF NOT EXISTS stand JSONB;

-- Zelfde als in kantoor_opslag, met de stand erbij. Elke nieuwe versie van een voorstel krijgt zijn eigen stand.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_rij(
    t public.kantoor_opdrachten, p_actie TEXT, p_bestemming TEXT, p_vraag TEXT, p_voorstel JSONB, p_waarschuwing TEXT, p_urgentie TEXT, p_uiterlijk TIMESTAMPTZ
) RETURNS UUID
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    INSERT INTO public.kantoor_keuzes (organization_id, opdracht_id, versie, actie, bestemming, vraag, voorstel, waarschuwing, urgentie, uiterlijk, opties, stand)
    VALUES (t.organization_id, t.id,
        1 + COALESCE((SELECT max(k.versie) FROM public.kantoor_keuzes k JOIN public.kantoor_opdrachten o ON o.id = k.opdracht_id
                       WHERE o.organization_id = t.organization_id AND o.dossier_id = t.dossier_id AND o.object = t.object AND o.taak_id = t.taak_id), 0),
        p_actie, p_bestemming, p_vraag, p_voorstel, NULLIF(btrim(p_waarschuwing), ''), p_urgentie, p_uiterlijk,
        '[{"letter":"A","tekst":"Akkoord"},{"letter":"B","tekst":"Terugsturen"},{"letter":"C","tekst":"Afwijzen"}]',
        CASE WHEN p_actie = 'schap' THEN (SELECT jsonb_object_agg(p.id, public.kantoor_schap_stand(t.organization_id, p.id, NULL)) FROM public.winkel_producten p
            WHERE p.organization_id = t.organization_id AND p.id::TEXT IN (SELECT lower(e ->> 'product_id')
                FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_voorstel -> 'regels') = 'array' THEN p_voorstel -> 'regels' ELSE '[]' END) e)) END)
    RETURNING id
$$;

-- Voert "Naar het schap" uit, precies zoals Mathijs het zag. Gaat er iets mis, dan is er niets gebeurd en ligt zijn ja er nog.
-- Het voorstel: type Schapvoorstel in src/lib/kantoor/dossier/schap.ts.
CREATE OR REPLACE FUNCTION public.kantoor_schap_zet(p_org UUID, p_opdracht UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    k         public.kantoor_keuzes%ROWTYPE;
    i         public.voorraad_invoer%ROWTYPE;
    t         public.kantoor_opdrachten%ROWTYPE;
    x         public.voorraad_invoer_regels%ROWTYPE;
    p         public.winkel_producten%ROWTYPE;
    a         public.winkel_artikelen%ROWTYPE;
    r         JSONB;
    v_start   JSONB;
    v_ids     UUID[];
    v_nr      INTEGER;
    v_prijs   NUMERIC;
    v_btw     NUMERIC;
    v_stat    NUMERIC;
    v_pct     NUMERIC;
    v_plek    UUID;
    v_groep   TEXT;
    v_mist    TEXT[];
    v_kassa   INTEGER;
    v_aan     INTEGER;
    v_gelijk  INTEGER;
    v_site    INTEGER;
    v_mee     UUID[];
    v_alcohol BOOLEAN;
    v_slug    TEXT;
    v_wil     JSONB;
    v_toen    JSONB;
    v_nu      JSONB;
    v_zelfde  BOOLEAN;
    v_voor    JSONB;
    v_na      JSONB;
    v_gedaan  JSONB := '{}';
    v_regels  JSONB := '[]';
    v_over    JSONB := '[]';
BEGIN
    SELECT * INTO k FROM public.kantoor_keuzes WHERE organization_id = p_org AND opdracht_id = p_opdracht ORDER BY versie DESC LIMIT 1;
    IF NOT FOUND OR k.actie <> 'schap' THEN RAISE EXCEPTION 'dit is geen besluit over het schap' USING ERRCODE = 'P0002'; END IF;
    -- Eerst de levering op slot, dan pas de taak: zelfde volgorde als boeken en goedkeuren. Een tweede aanroep wacht hier.
    SELECT * INTO i FROM public.voorraad_invoer WHERE id = (k.voorstel ->> 'invoer_id')::UUID AND organization_id = p_org FOR UPDATE;
    t := public.kantoor_taak_pak(p_org, p_opdracht);
    IF t.taakstatus IN ('uitgevoerd', 'bevestigd') THEN RETURN jsonb_build_object('al_gedaan', true) || (t.bewijs -> 'uitgevoerd'); END IF;
    IF i.id IS NULL OR i.dossier_id IS DISTINCT FROM t.dossier_id THEN RAISE EXCEPTION 'dit voorstel hoort niet bij deze levering' USING ERRCODE = 'P0002'; END IF;
    v_start := public.kantoor_besluit_start(p_org, p_opdracht);
    IF NOT public.kantoor_levering_echt(i.id) THEN RAISE EXCEPTION 'het kantoor keek bij deze levering alleen mee' USING ERRCODE = 'WV026'; END IF;
    IF i.status <> 'geboekt' THEN RAISE EXCEPTION 'deze levering is nog niet geboekt' USING ERRCODE = 'WV050'; END IF;
    IF jsonb_typeof(k.voorstel -> 'regels') IS DISTINCT FROM 'array' OR jsonb_array_length(k.voorstel -> 'regels') = 0 THEN
        RAISE EXCEPTION 'er staat niets in dit voorstel' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(k.voorstel -> 'regels') e WHERE e ->> 'regel' IS NULL OR e ->> 'soort' IS NULL OR e ->> 'soort' NOT IN ('bekend', 'nieuw'))
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(k.voorstel -> 'regels') e GROUP BY e ->> 'regel' HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'een regel in dit voorstel klopt niet' USING ERRCODE = '22023';
    END IF;

    -- Eén tegelijk per bedrijf (vrije adressen), en verder dezelfde volgorde als de webshop: eerst de artikelen, dan de producten.
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_schap:' || p_org, 0));
    SELECT COALESCE(array_agg(v.winkel_product_id), '{}') INTO v_ids FROM public.voorraad_invoer_regels v
     WHERE v.invoer_id = i.id AND v.organization_id = p_org AND v.volgorde IN (SELECT (e ->> 'regel')::INTEGER FROM jsonb_array_elements(k.voorstel -> 'regels') e);
    PERFORM 1 FROM public.winkel_artikelen WHERE organization_id = p_org AND id IN (SELECT e.id FROM unnest(v_ids) w, LATERAL public.kantoor_schap_eigen(p_org, w) e) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.winkel_producten WHERE organization_id = p_org AND id = ANY (v_ids) ORDER BY id FOR UPDATE;

    FOR r IN SELECT e FROM jsonb_array_elements(k.voorstel -> 'regels') e ORDER BY (e ->> 'regel')::INTEGER
    LOOP
        v_nr := (r ->> 'regel')::INTEGER;
        SELECT * INTO x FROM public.voorraad_invoer_regels WHERE invoer_id = i.id AND organization_id = p_org AND volgorde = v_nr;
        IF NOT FOUND THEN RAISE EXCEPTION 'regel % staat niet op deze levering', v_nr USING ERRCODE = '22023'; END IF;
        IF x.overslaan OR COALESCE(x.aantal, 0) <= 0 THEN
            v_over := v_over || jsonb_build_object('regel', v_nr, 'mist', jsonb_build_array('niet_geleverd'));
            CONTINUE;
        END IF;

        -- Wat ontbreekt rekent de database zelf na. Onbekend is geen nul. Wat bij het vragen al "gaat niet mee" was, gaat ook nu niet mee.
        v_prijs := CASE WHEN jsonb_typeof(r -> 'prijs_cents') = 'number' THEN (r ->> 'prijs_cents')::NUMERIC END;
        v_btw   := CASE WHEN jsonb_typeof(r -> 'btw_pct') = 'number' THEN (r ->> 'btw_pct')::NUMERIC END;
        v_stat  := CASE WHEN jsonb_typeof(r -> 'statiegeld_cents') = 'number' THEN (r ->> 'statiegeld_cents')::NUMERIC END;
        v_pct   := CASE WHEN jsonb_typeof(r -> 'alcohol_pct') = 'number' THEN round((r ->> 'alcohol_pct')::NUMERIC, 2) END;
        v_plek  := NULL; v_groep := NULL;
        SELECT l.id, NULLIF(btrim(left(btrim(l.naam), 40)), '') INTO v_plek, v_groep FROM public.opslag_locaties l LEFT JOIN public.opslag_locaties o ON o.id = l.parent_id
         WHERE l.organization_id = p_org AND l.id::TEXT = lower(r ->> 'afdeling_id') AND (l.soort = 'afdeling' OR o.code = 'WINKEL');
        v_mist := ARRAY(SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(r -> 'mist') = 'array' THEN r -> 'mist' ELSE '[]' END));
        IF (v_prijs BETWEEN 1 AND 9999999 AND v_prijs = trunc(v_prijs)) IS NOT TRUE THEN v_mist := v_mist || 'prijs'::TEXT; END IF;
        IF (v_btw IN (9, 21)) IS NOT TRUE THEN v_mist := v_mist || 'btw'::TEXT; END IF;
        IF (v_stat BETWEEN 0 AND 10000 AND v_stat = trunc(v_stat)) IS NOT TRUE THEN v_mist := v_mist || 'statiegeld'::TEXT; END IF;
        IF v_plek IS NULL THEN v_mist := v_mist || 'plek'::TEXT; END IF;

        SELECT * INTO p FROM public.winkel_producten WHERE id = x.winkel_product_id AND organization_id = p_org;
        IF p.id IS NULL THEN RAISE EXCEPTION 'het product van regel % bestaat niet meer', v_nr USING ERRCODE = 'WV051'; END IF;
        IF p.eenheid <> 'stuk' OR p.prijs_per <> 1 THEN v_mist := v_mist || 'gewicht'::TEXT; END IF;
        v_pct := COALESCE(CASE WHEN v_pct >= 0 AND v_pct < 100 THEN v_pct END, p.alcohol_pct);

        -- Is dit nog de regel van de kaart? Hetzelfde product (bij nieuw: dezelfde naam en soort) en dezelfde inkoop: een ander aantal per doos is een andere marge.
        v_zelfde := CASE WHEN r ->> 'product_id' IS NULL THEN x.concept ->> 'nieuw' = 'true' AND btrim(p.naam) = btrim(r ->> 'naam') AND p.type = r ->> 'type' ELSE lower(r ->> 'product_id') = p.id::TEXT END;
        IF cardinality(v_mist) = 0 AND (v_zelfde IS NOT TRUE OR (r ->> 'inkoop_cents')::NUMERIC IS DISTINCT FROM (CASE WHEN x.omrekening > 0 THEN round(x.bron_prijs_cents::NUMERIC / x.omrekening) END)) THEN
            RAISE EXCEPTION 'regel % ("%") is anders dan in het voorstel', v_nr, p.naam USING ERRCODE = 'WV051';
        END IF;

        -- Staat hetzelfde product op twee regels, dan telt het één keer. Willen ze iets anders, dan weet het kantoor niet wat Mathijs bedoelt.
        v_wil := jsonb_build_object('prijs', v_prijs, 'btw', v_btw, 'statiegeld', v_stat, 'plek', v_plek);
        IF cardinality(v_mist) = 0 AND v_gedaan ? p.id::TEXT THEN
            IF v_gedaan -> p.id::TEXT -> 'wil' <> v_wil THEN RAISE EXCEPTION 'twee regels willen voor "%" iets anders', p.naam USING ERRCODE = 'WV054'; END IF;
            v_regels := v_regels || ((v_gedaan -> p.id::TEXT -> 'uit') || jsonb_build_object('regel', v_nr));
            CONTINUE;
        END IF;

        -- Is dit nog wat Mathijs zag? Prijs, btw, statiegeld, 18+, plek en artikelen staan er nog net zo bij als toen het gevraagd werd.
        v_nu := public.kantoor_schap_stand(p_org, p.id, NULL) - ARRAY['slug', 'pagina_status'];
        -- Bestond het toen nog niet, dan is het nog precies wat de boekfunctie van deze regel maakte. alcohol_bron is het percentage dat bij het
        -- vragen bij Uitpakken stond; verbeterde Mathijs het op de kaart, dan staat zijn percentage in alcohol_pct.
        v_toen := CASE WHEN r ->> 'product_id' IS NOT NULL THEN (k.stand -> p.id::TEXT) - ARRAY['slug', 'pagina_status']
                       ELSE v_nu || jsonb_build_object('btw_pct', COALESCE(x.btw_pct, 21), 'statiegeld_cents', 0, 'afdeling_id', NULL, 'andere_artikelen', '[]'::JSONB,
                                                       'alcohol_pct', CASE WHEN r ? 'alcohol_bron' THEN round((r ->> 'alcohol_bron')::NUMERIC, 2) WHEN p.alcohol_pct IS NOT NULL THEN v_pct END) END;
        IF cardinality(v_mist) = 0 AND ((v_nu = v_toen AND p.actief = COALESCE((r -> 'oud' ->> 'actief')::BOOLEAN, false)) IS NOT TRUE OR p.winkelprijs_incl_cents IS DISTINCT FROM (r -> 'oud' ->> 'prijs_cents')::INTEGER) THEN
            RAISE EXCEPTION '"%" is veranderd sinds het voorstel', p.naam USING ERRCODE = 'WV051';
        END IF;

        -- Het kassa-artikel: het enige op de toonbank, of het enige dat aan staat, of het enige dat aan staat voor de prijs van het product. Staat er geen
        -- op de toonbank, dan het artikel van de webshop, als dat dezelfde fles is: nog zonder prijs, of voor de prijs van het product. Een artikel met een
        -- eigen prijs (een fles in een koker) blijft zoals het is. Zelfde keuze als kiesArtikel in schap.ts.
        SELECT count(*) FILTER (WHERE 'toonbank' = ANY (e.kanalen)), count(*) FILTER (WHERE 'toonbank' = ANY (e.kanalen) AND e.actief),
               count(*) FILTER (WHERE 'toonbank' = ANY (e.kanalen) AND e.actief AND e.prijs_cents = p.winkelprijs_incl_cents),
               count(*) FILTER (WHERE NOT 'toonbank' = ANY (e.kanalen) AND (e.prijs_cents IS NULL OR e.prijs_cents = p.winkelprijs_incl_cents)) INTO v_kassa, v_aan, v_gelijk, v_site
          FROM public.kantoor_schap_eigen(p_org, p.id) e;
        a := NULL;
        IF (v_kassa > 1 AND v_aan <> 1 AND v_gelijk <> 1) OR (v_kassa = 0 AND v_site > 1) THEN
            v_mist := v_mist || 'artikel'::TEXT;
        ELSE
            SELECT * INTO a FROM public.kantoor_schap_eigen(p_org, p.id) e
             WHERE 'toonbank' = ANY (e.kanalen) OR (v_kassa = 0 AND (e.prijs_cents IS NULL OR e.prijs_cents = p.winkelprijs_incl_cents)) ORDER BY e.actief DESC, (e.prijs_cents = p.winkelprijs_incl_cents) IS TRUE DESC, e.id LIMIT 1;
            -- De site haalt de prijs bij het artikel met hetzelfde adres. Is dat adres van iets anders, dan zou daar een verkeerde prijs staan.
            IF a.id IS NULL AND EXISTS (SELECT 1 FROM public.winkel_artikelen WHERE organization_id = p_org AND p.slug IN (slug, website_slug)) THEN v_mist := v_mist || 'slug'::TEXT; END IF;
            -- Iets op de site te koop zetten blijft de knop van Mathijs. Hoort dit bij een pagina die live staat of bij een adres van de website, maar is het
            -- daar nu niet te koop, dan zou dit ja dat stilletjes doen.
            IF (p.pagina_status = 'live' OR a.website_slug IS NOT NULL) AND (p.actief AND a.actief AND a.prijs_cents IS NOT NULL) IS NOT TRUE THEN v_mist := v_mist || 'site'::TEXT; END IF;
        END IF;

        -- 18+. Onbekend telt bij bier en wijn als alcohol. Bij een nieuw product zette de boekfunctie 18+ aan om de 21% btw. Een zak of een pot augurken
        -- is daarmee geen drank; bij een doos of "overig" kan er drank in zitten en blijft het aan.
        v_alcohol := CASE WHEN v_pct IS NOT NULL THEN v_pct > 0.5 WHEN p.type IN ('bier', 'wijn') THEN true
                          WHEN x.concept ->> 'nieuw' = 'true' AND NOT p.actief AND p.type NOT IN ('overig', 'doos') THEN false ELSE p.alcohol END;
        IF p.pagina_status = 'live' AND v_alcohol AND (v_pct < 15) IS NOT TRUE THEN v_mist := v_mist || 'alcoholpercentage'::TEXT; END IF;

        IF cardinality(v_mist) > 0 THEN
            v_over := v_over || jsonb_build_object('regel', v_nr, 'mist', (SELECT jsonb_agg(DISTINCT m ORDER BY m) FROM unnest(v_mist) m));
            CONTINUE;
        END IF;

        v_voor := public.kantoor_schap_stand(p_org, p.id, a.id);
        -- Eén product, één prijs: een ander eigen artikel dat dezelfde prijs had, gaat mee. Staat er een eigen prijs of nog geen prijs op, dan blijft dat zo.
        v_mee := ARRAY(SELECT e.id FROM public.kantoor_schap_eigen(p_org, p.id) e WHERE e.id <> a.id AND e.prijs_cents IN (p.winkelprijs_incl_cents, a.prijs_cents));
        v_slug := COALESCE(p.slug, CASE WHEN a.slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND NOT EXISTS (SELECT 1 FROM public.winkel_producten WHERE organization_id = p_org AND slug = a.slug) THEN a.slug END,
                           public.kantoor_schap_slug(p_org, p.naam));
        UPDATE public.winkel_producten SET winkelprijs_incl_cents = v_prijs, btw_pct = v_btw, statiegeld_cents = v_stat, actief = true, alcohol = v_alcohol, alcohol_pct = v_pct, slug = v_slug,
               pagina_status = CASE pagina_status WHEN 'geen' THEN 'concept' ELSE pagina_status END
         WHERE id = p.id AND organization_id = p_org;
        IF a.id IS NULL THEN
            INSERT INTO public.winkel_artikelen (organization_id, slug, naam, eenheid, prijs_cents, btw_pct, alcohol, actief, publiek, kanalen, toonbank_groep, verkoop_per)
            VALUES (p_org, v_slug, p.naam, 'per stuk', v_prijs, v_btw, v_alcohol, true, false, ARRAY['toonbank'], v_groep, 'stuk') RETURNING * INTO a;
            INSERT INTO public.winkel_artikel_slots (organization_id, artikel_id, volgorde, slot_type, naam, hoeveelheid, eenheid, per, standaard_product_id)
            VALUES (p_org, a.id, 1, p.type, p.naam, 1, 'stuk', 'stuk', p.id);
        ELSE
            -- Was het nog niet te koop, dan gaat het alleen op de kassa aan en niet ook op de site.
            UPDATE public.winkel_artikelen SET actief = true, publiek = publiek AND actief AND prijs_cents IS NOT NULL, toonbank_groep = v_groep,
                   kanalen = CASE WHEN 'toonbank' = ANY (kanalen) THEN kanalen ELSE kanalen || 'toonbank'::TEXT END
             WHERE id = a.id AND organization_id = p_org;
            UPDATE public.winkel_artikelen SET prijs_cents = v_prijs, btw_pct = v_btw, btw_verdeling = NULL, alcohol = v_alcohol
             WHERE organization_id = p_org AND (id = a.id OR id = ANY (v_mee));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.winkel_plaatsingen WHERE organization_id = p_org AND product_id = p.id AND rol = 'verkoop' AND locatie_id = v_plek) THEN
            UPDATE public.winkel_plaatsingen SET locatie_id = v_plek
             WHERE id = (SELECT id FROM public.winkel_plaatsingen WHERE organization_id = p_org AND product_id = p.id AND rol = 'verkoop' ORDER BY created_at, id LIMIT 1);
            IF NOT FOUND THEN INSERT INTO public.winkel_plaatsingen (organization_id, product_id, locatie_id, rol) VALUES (p_org, p.id, v_plek, 'verkoop'); END IF;
        END IF;

        -- Teruglezen (KASSA-04): product en kassa hebben dezelfde prijs en btw en staan aan. Anders gaat alles terug.
        v_na := public.kantoor_schap_stand(p_org, p.id, a.id);
        IF NOT (v_na @> jsonb_build_object('prijs_cents', v_prijs, 'btw_pct', v_btw, 'statiegeld_cents', v_stat, 'actief', true, 'alcohol', v_alcohol,
                    'artikel', jsonb_build_object('prijs_cents', v_prijs, 'btw_pct', v_btw, 'actief', true, 'alcohol', v_alcohol, 'kanalen', jsonb_build_array('toonbank'))))
           OR EXISTS (SELECT 1 FROM public.winkel_artikelen WHERE id = ANY (v_mee) AND prijs_cents <> v_prijs) THEN
            RAISE EXCEPTION 'na het schrijven staat "%" er anders bij dan bedoeld', p.naam USING ERRCODE = 'WV052';
        END IF;
        v_na := jsonb_build_object('regel', v_nr, 'product_id', p.id, 'artikel_id', a.id, 'voor', v_voor, 'na', v_na);
        v_regels := v_regels || v_na;
        v_gedaan := v_gedaan || jsonb_build_object(p.id::TEXT, jsonb_build_object('wil', v_wil, 'uit', v_na));
    END LOOP;

    v_na := jsonb_build_object('regels', v_regels, 'overgeslagen', v_over);
    PERFORM public.kantoor_besluit_klaar(p_org, p_opdracht, (v_start ->> 'uitvoering')::UUID, v_na);
    RETURN jsonb_build_object('al_gedaan', false) || v_na;
END $$;

-- ── Terugdraaien ────────────────────────────────────────────────────────────
-- Zelfde als in kantoor_terugdraaien. Nieuw: ook de vraag over het schap vervalt, want die ging over die telling.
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
    FOR t IN SELECT * FROM public.kantoor_opdrachten WHERE organization_id = p_org AND dossier_id = p_dossier AND (object LIKE 'regel:%' OR object LIKE 'schap#%')
              AND taakstatus IN ('wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd', 'teruggestuurd') ORDER BY id FOR UPDATE
    LOOP
        PERFORM public.kantoor_taak_stap(t, 'verouderd', 'registerbeheerder', NULL, NULL, NULL, NULL);
    END LOOP;
    RETURN v_invoer;
END $$;

-- ── Rechten ─────────────────────────────────────────────────────────────────
-- Alleen voor de functies hierboven.
REVOKE ALL ON FUNCTION public.kantoor_regel_koppel(UUID, UUID, UUID, UUID, NUMERIC) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_schap_eigen(UUID, UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_schap_slug(UUID, TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_schap_stand(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_besluit_rij(public.kantoor_opdrachten, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated, service_role;
-- Net als koppelen: alleen de eigenaar, met zijn eigen login.
REVOKE ALL ON FUNCTION public.kantoor_regel_nieuw(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_regel_nieuw(UUID, UUID, TEXT, TEXT, INTEGER, NUMERIC) TO authenticated;
-- Alleen de server.
REVOKE ALL ON FUNCTION public.kantoor_nieuw_onthoud(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_levering_boek(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_schap_zet(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_nieuw_onthoud(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_levering_boek(UUID, UUID, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_schap_zet(UUID, UUID) TO service_role;
