-- ============================================================================
-- Agentenkantoor 3: terugdraaien wat verkeerd gekozen is, en niets dubbel.
-- NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
-- Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
-- Dit nummer was eerst 20270103090000. Dat is van de chef (#380), en die staat al live.
-- EERST DEZE MIGRATIE, DAN PAS DE CODE. Staat de code eerder live, dan plaatst de ochtendronde geen facturen en
-- doen "Goed" en "Verkeerde leverancier" het niet. Andersom is veilig: de oude code werkt met deze migratie erin.
-- Bouwt voort op 20270102090000_kantoor_inhoud. Terugweg:
-- supabase/terugweg/20270103100000_kantoor_terugdraaien_terug.sql
--
-- 1. kantoor_dossier_terug: een verkeerd bevestigde leverancier (of koppeling) gaat terug
--    naar de vraag "van wie is dit?". Alleen zolang er niets geboekt is.
-- 2. kantoor_dossier_zelfde: "dit is dezelfde levering", ook als de factuur eerst geboekt
--    is en de pakbon later komt. De geboekte blijft staan, de andere hangt eraan.
-- 3. Een factuurnummer dat een jaar later terugkomt, is een vraag. Eerst verdween zo'n
--    factuur stil in het dossier van vorig jaar. Kolom factuurdatum erbij.
-- 4. Een nieuw dossier krijgt de stand van de schakelaar. Eerst stond elk dossier altijd op
--    schaduw, ook met de schakelaar op echt: er had nooit iets geboekt kunnen worden.
-- 5. kantoor_besluit_tik: "Goed" op een verschil zet het akkoord meteen op de levering, in één handeling.
-- 6. Omzeilen dicht: een levering die het kantoor telt, gaat er niet nog eens in als
--    gewone ontvangst, en een ketting met een levering kan niet gewist worden.
-- 7. kantoor_ontvangst_boek_v2: de inkoopprijs klopt ook bij een prijs per 100 gram, iets kapot wacht op een ja,
--    opnieuw tellen wist een oud ja, en na het boeken ligt er geen vraag meer.
-- 8. Een levering die vastliep kan verder: kantoor_regel_aantal_zet (aantal op de factuur niet te lezen),
--    kantoor_dossier_apart en kantoor_dossier_al_ingevoerd (er lag al een eigen ontvangst).
--
-- Eén kolom erbij (leeg). Verder alleen functies en twee triggers. Bestaande rijen blijven
-- zoals ze zijn. Er wordt niets geboekt; kantoor_ontvangst_boek_v2 blijft op slot.
--  Foutcodes erbij: WV034 dit kan niet meer terug: er is al geboekt, of er loopt nog iets
--                   WV035 het kantoor telt deze levering al
--                   WV036 een ketting met een levering wordt niet gewist
-- ============================================================================
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF to_regprocedure('public.kantoor_koppeling_zet(uuid, uuid, uuid, numeric)') IS NULL OR to_regprocedure('public.kantoor_taak_stap(public.kantoor_opdrachten, text, text, jsonb, jsonb, text, uuid)') IS NULL THEN
        RAISE EXCEPTION 'kantoor_terugdraaien: eerst kantoor_inhoud';
    END IF;
END $$;

ALTER TABLE public.kantoor_dossiers ADD COLUMN IF NOT EXISTS factuurdatum DATE;
COMMENT ON COLUMN public.kantoor_dossiers.factuurdatum IS 'De datum op het papier. Leeg = niet gelezen. Hiermee is een nummer dat een jaar later terugkomt te herkennen.';

-- ── Nummers en jaren ────────────────────────────────────────────────────────
-- "12 (2027)" is nummer 12, met het jaar dat het kantoor er zelf achter zette.
CREATE OR REPLACE FUNCTION public.kantoor_nummer_kaal(p TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT regexp_replace(p, ' \(\d{4}\)$', '') $$;

CREATE OR REPLACE FUNCTION public.kantoor_factuurdatum(p_dossier UUID) RETURNS DATE
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT COALESCE(d.factuurdatum, (SELECT i.datum FROM public.voorraad_invoer i WHERE i.dossier_id = d.id AND i.datum IS NOT NULL ORDER BY i.created_at LIMIT 1))
      FROM public.kantoor_dossiers d WHERE d.id = p_dossier
$$;

-- Wanneer het eerste stuk van dit dossier binnenkwam.
CREATE OR REPLACE FUNCTION public.kantoor_binnen_op(p_dossier UUID) RETURNS DATE
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT min(p.aankomst)::DATE FROM public.kantoor_dossier_bronnen b JOIN public.kantoor_post p ON p.id::TEXT = b.bron_id AND p.organization_id = b.organization_id
     WHERE b.dossier_id = p_dossier AND b.bron_type = 'post'
$$;

-- Staat dit nummer er al van een ander jaar, dan krijgt het zijn jaar erbij: "12 (2027)".
-- Kennen we beide datums van het papier, dan telt het kalenderjaar. Anders kijken we naar de
-- dag van binnenkomst, en dan alleen als er meer dan 300 dagen tussen zit.
CREATE OR REPLACE FUNCTION public.kantoor_nummer_met_jaar(p_org UUID, p_leverancier_id INTEGER, p_nummer TEXT, p_zelf UUID, p_datum DATE, p_binnen DATE) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM public.kantoor_dossiers d CROSS JOIN LATERAL (SELECT public.kantoor_factuurdatum(d.id) AS datum, public.kantoor_binnen_op(d.id) AS binnen) x
         WHERE d.organization_id = p_org AND d.leverancier_id = p_leverancier_id AND d.status <> 'voorlopig' AND d.id IS DISTINCT FROM p_zelf
           AND d.factuurnummer_norm = NULLIF(upper(regexp_replace(COALESCE(p_nummer, ''), '\s', '', 'g')), '')
           AND CASE WHEN p_datum IS NOT NULL AND x.datum IS NOT NULL THEN date_part('year', p_datum) <> date_part('year', x.datum)
                    ELSE abs(COALESCE(p_datum, p_binnen) - COALESCE(x.datum, x.binnen)) > 300 END)
    THEN p_nummer || ' (' || date_part('year', COALESCE(p_datum, p_binnen)) || ')' ELSE p_nummer END
$$;

CREATE OR REPLACE FUNCTION public.kantoor_dossier_twijfel(p_org UUID, p_leverancier_id INTEGER, p_factuurnummer TEXT, p_zelf UUID, p_boeken BOOLEAN)
RETURNS TABLE (dossier UUID, vraag TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_nrs TEXT[];
    v_los UUID[] := '{}';
    v_datum DATE := public.kantoor_factuurdatum(p_zelf);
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
             WHEN v_nrs <> '{}' AND n.nrs <> '{}' AND date_part('year', v_datum) <> date_part('year', g.datum)
                  AND upper(regexp_replace(public.kantoor_nummer_kaal(v_nrs[1]), '\s', '', 'g')) = upper(regexp_replace(public.kantoor_nummer_kaal(n.nrs[1]), '\s', '', 'g'))
                 THEN format('factuurnummer %s was er ook al op %s, deze is van %s: is dit dezelfde factuur?', public.kantoor_nummer_kaal(n.nrs[1]), to_char(g.datum, 'DD-MM-YYYY'), to_char(v_datum, 'DD-MM-YYYY'))
             WHEN v_nrs <> '{}' AND n.nrs <> '{}' THEN format('factuurnummer %s lijkt op %s: is dit dezelfde factuur?', v_nrs[1], n.nrs[1])
             WHEN v_nrs <> '{}' THEN format('hoort factuur %s bij de levering die al geboekt is (dossier %s)?', v_nrs[1], d.id)
             WHEN n.nrs <> '{}' THEN format('is deze levering al geboekt met factuur %s?', n.nrs[1])
             ELSE format('is deze levering al geboekt (dossier %s)?', d.id) END
      FROM public.kantoor_dossiers d
      CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.kantoor_plafonds p WHERE p.dossier_id = d.id AND p.geboekt > 0) AS al, public.kantoor_factuurdatum(d.id) AS datum) g
      CROSS JOIN LATERAL (SELECT COALESCE(array_agg(x.nr), '{}') AS nrs FROM (
                              SELECT d.factuurnummer AS nr WHERE d.factuurnummer_norm IS NOT NULL
                              UNION ALL SELECT f.factuurnummer FROM public.kantoor_dossiers f WHERE f.hoort_bij = d.id AND f.id IS DISTINCT FROM p_zelf
                                           AND public.kantoor_levering_gedekt(p_org, d.id, false)) x WHERE x.nr IS NOT NULL) n
     WHERE d.organization_id = p_org AND d.leverancier_id = p_leverancier_id AND d.id IS DISTINCT FROM p_zelf
       AND d.id <> ALL (COALESCE(v_los, '{}')) AND (p_zelf IS NULL OR p_zelf <> ALL (d.los_van))
       -- Een factuur die aan deze levering hangt, is geen andere levering.
       AND (p_zelf IS NULL OR d.hoort_bij IS DISTINCT FROM p_zelf)
       AND CASE WHEN v_nrs <> '{}' AND n.nrs <> '{}'
                THEN (g.al OR (NOT p_boeken AND d.factuurnummer_norm IS NOT NULL))
                     AND EXISTS (SELECT 1 FROM unnest(v_nrs) a, unnest(n.nrs) b WHERE public.kantoor_nummer_lijkt(public.kantoor_nummer_kaal(a), public.kantoor_nummer_kaal(b)))
                ELSE g.al END
     ORDER BY (d.factuurnummer_norm IS NULL), d.created_at, d.id;
    -- Wat buiten het kantoor om met de oude boekfunctie is geboekt.
    RETURN QUERY
    SELECT i.id, format('%s is al geboekt zonder dossier op %s: is dit dezelfde levering?', COALESCE('factuur ' || i.factuurnummer, 'een levering'), to_char(i.geboekt_at, 'DD-MM-YYYY'))
      FROM public.voorraad_invoer i
     WHERE i.organization_id = p_org AND i.dossier_id IS NULL AND i.status = 'geboekt' AND i.id <> ALL (COALESCE(v_los, '{}'))
       AND (((i.leverancier_id IS NULL OR i.leverancier_id = p_leverancier_id)
             AND EXISTS (SELECT 1 FROM unnest(v_nrs) a WHERE public.kantoor_nummer_lijkt(public.kantoor_nummer_kaal(a), i.factuurnummer)))
            -- Aan één van beide kanten geen nummer: dan zegt alleen de leverancier iets.
            OR (i.leverancier_id = p_leverancier_id AND (v_nrs = '{}' OR NULLIF(btrim(i.factuurnummer), '') IS NULL)))
     ORDER BY i.created_at;
END $$;

-- Leverancier bevestigen: een nummer van een ander jaar is een vraag, geen botsing.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_leverancier(p_org UUID, p_dossier_id UUID, p_leverancier_id INTEGER)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_d   public.kantoor_dossiers%ROWTYPE;
    v_ander UUID;
    v_vraag TEXT;
    v_nr    TEXT;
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
        UPDATE public.kantoor_dossiers SET leverancier_id = p_leverancier_id, updated_at = now(),
               vraag = 'geen factuurnummer: voorlopig dossier, koppelen doet Mathijs' WHERE id = v_d.id;
        RETURN jsonb_build_object('ok', true);
    END IF;
    IF v_d.status <> 'wacht_op_leverancier' OR p_leverancier_id IS NULL THEN
        RAISE EXCEPTION 'dossier wacht niet op een leverancier (%)', v_d.status USING ERRCODE = '22023';
    END IF;
    -- Zelfde nummer, maar van een ander jaar: dan hoort het jaar erbij, en komt er een vraag in plaats van "staat er al".
    v_nr := public.kantoor_nummer_met_jaar(p_org, p_leverancier_id, v_d.factuurnummer, v_d.id, v_d.factuurdatum, public.kantoor_binnen_op(v_d.id));
    IF v_nr IS DISTINCT FROM v_d.factuurnummer THEN
        UPDATE public.kantoor_dossiers SET factuurnummer = v_nr WHERE id = v_d.id RETURNING * INTO v_d;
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

-- Als kantoor_post_plaats, maar met de datum van het papier.
CREATE OR REPLACE FUNCTION public.kantoor_post_plaats_op(
    p_org UUID, p_post UUID, p_leverancier_id INTEGER, p_factuurnummer TEXT, p_leverancier_gelezen TEXT, p_dossiersoort TEXT, p_taken JSONB, p_datum DATE
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_nr TEXT := p_factuurnummer;
    v_r  JSONB;
BEGIN
    IF p_leverancier_id IS NOT NULL THEN
        -- Twee stukken van dezelfde leverancier gaan hier na elkaar door, zodat het tweede het eerste ziet.
        PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_dossier:' || p_org || ':' || p_leverancier_id, 0));
        v_nr := public.kantoor_nummer_met_jaar(p_org, p_leverancier_id, p_factuurnummer, NULL, p_datum, (SELECT aankomst::DATE FROM public.kantoor_post WHERE id = p_post AND organization_id = p_org));
    END IF;
    v_r := public.kantoor_post_plaats(p_org, p_post, p_leverancier_id, v_nr, p_leverancier_gelezen, p_dossiersoort, p_taken);
    -- De eerste gelezen datum blijft staan.
    UPDATE public.kantoor_dossiers SET factuurdatum = p_datum WHERE id = (v_r ->> 'dossier_id')::UUID AND factuurdatum IS NULL AND p_datum IS NOT NULL;
    -- Nieuw werk krijgt de stand van de schakelaar. Eerst stond elk dossier altijd op schaduw en kon er nooit iets geboekt worden.
    -- FOR SHARE: de schakelaar kan niet omgaan tussen deze controle en het vastleggen.
    IF (v_r ->> 'nieuw')::BOOLEAN THEN
        PERFORM 1 FROM public.kantoor_kettingsoorten WHERE soort = 'levering' AND modus = 'echt' FOR SHARE;
        IF FOUND THEN
            UPDATE public.kantoor_dossiers SET modus = 'echt' WHERE id = (v_r ->> 'dossier_id')::UUID;
            UPDATE public.kantoor_opdrachten SET modus = 'echt' WHERE dossier_id = (v_r ->> 'dossier_id')::UUID;
        END IF;
    END IF;
    -- De vraag werd gesteld voordat de datum bekend was: opnieuw, nu met allebei de datums erin.
    IF (v_r ->> 'nieuw')::BOOLEAN AND v_r ->> 'vraag' IS NOT NULL AND v_nr IS DISTINCT FROM p_factuurnummer THEN
        UPDATE public.kantoor_dossiers d SET vraag = COALESCE((SELECT t.vraag FROM public.kantoor_dossier_twijfel(p_org, p_leverancier_id, d.factuurnummer, d.id, false) t LIMIT 1), d.vraag)
         WHERE d.id = (v_r ->> 'dossier_id')::UUID RETURNING v_r || jsonb_build_object('vraag', d.vraag) INTO v_r;
    END IF;
    RETURN v_r;
END $$;

-- ── Terugdraaien ────────────────────────────────────────────────────────────
-- Een levering die nog niet geboekt is, van de telplank halen. Ze blijft bestaan als "verworpen".
-- De aanroeper heeft het dossier op slot en heeft nagekeken dat er niets geboekt is.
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

CREATE OR REPLACE FUNCTION public.kantoor_dossier_terug(p_org UUID, p_dossier UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_d        public.kantoor_dossiers%ROWTYPE;
    v_lev      INTEGER;
    v_invoer   public.voorraad_invoer%ROWTYPE;
    v_artikels INTEGER := 0;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar draait dit terug' USING ERRCODE = '42501'; END IF;
    -- Zelfde volgorde van sloten als koppelen en klaarzetten: leverancier, levering, dossier.
    SELECT leverancier_id INTO v_lev FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org;
    PERFORM pg_advisory_xact_lock(hashtextextended('kantoor_koppeling:' || p_org || ':' || COALESCE(v_lev, 0), 0));
    SELECT * INTO v_invoer FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier AND status = 'concept' FOR UPDATE;
    SELECT * INTO v_d FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_lev IS NULL OR v_d.leverancier_id IS DISTINCT FROM v_lev THEN RAISE EXCEPTION 'er is geen leverancier om terug te draaien' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = p_dossier AND geboekt > 0)
       OR EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier AND status = 'geboekt') THEN
        RAISE EXCEPTION 'deze levering is al geboekt' USING ERRCODE = 'WV034';
    END IF;
    IF EXISTS (SELECT 1 FROM public.kantoor_dossiers WHERE hoort_bij = p_dossier) THEN
        RAISE EXCEPTION 'er hangt nog een andere factuur aan deze levering' USING ERRCODE = 'WV034';
    END IF;
    IF v_invoer.id IS NOT NULL THEN
        -- Wat er bij het tellen van deze levering onthouden is over de artikelen, hoorde bij de verkeerde leverancier.
        -- Gebruikt een andere levering het ook, dan blijft het staan.
        UPDATE public.kantoor_artikelkoppelingen k SET actief = false, vervallen_at = now()
         WHERE k.organization_id = p_org AND k.leverancier_id = v_lev AND k.actief AND k.bevestigd_at >= v_invoer.created_at
           AND EXISTS (SELECT 1 FROM public.voorraad_invoer_regels x WHERE x.invoer_id = v_invoer.id AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = k.sleutel)
           AND NOT EXISTS (SELECT 1 FROM public.voorraad_invoer_regels x JOIN public.voorraad_invoer i ON i.id = x.invoer_id
                            WHERE i.organization_id = p_org AND i.id <> v_invoer.id AND i.leverancier_id = v_lev AND i.dossier_id IS NOT NULL AND i.status <> 'verworpen'
                              AND public.kantoor_artikelsleutel(x.leverancier_code, x.bron_naam, x.bron_eenheid) = k.sleutel);
        GET DIAGNOSTICS v_artikels = ROW_COUNT;
    END IF;
    PERFORM public.kantoor_telling_weg(p_org, p_dossier);
    -- Hier is niets op geboekt: dit is alleen wat er verwacht werd.
    DELETE FROM public.kantoor_plafonds WHERE dossier_id = p_dossier;
    -- Met een vraag erbij kiest het kantoor niet zelf opnieuw: anders stond morgen dezelfde leverancier er weer.
    UPDATE public.kantoor_dossiers SET leverancier_id = NULL, hoort_bij = NULL, los_van = '{}', factuurnummer = public.kantoor_nummer_kaal(factuurnummer),
           status = CASE WHEN factuurnummer_norm IS NULL THEN 'voorlopig' ELSE 'wacht_op_leverancier' END,
           vraag = 'leverancier teruggedraaid: van wie is deze factuur?', updated_at = now()
     WHERE id = p_dossier;
    RETURN jsonb_build_object('ok', true, 'leverancier_was', v_lev, 'telling_weg', v_invoer.id IS NOT NULL, 'artikelen_vergeten', v_artikels);
END $$;

-- ── Dezelfde levering ───────────────────────────────────────────────────────
-- Mathijs zegt: a en b zijn dezelfde levering. Wat geboekt is, is de levering; de ander hangt eraan
-- en wordt niet nog eens geteld. Is er niets geboekt, dan hangt a aan b.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_zelfde(p_org UUID, p_a UUID, p_b UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_f    public.kantoor_dossiers%ROWTYPE;
    v_l    public.kantoor_dossiers%ROWTYPE;
    v_wissel public.kantoor_dossiers%ROWTYPE;
    v_uit  JSONB;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar koppelt' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id IN (p_a, p_b) ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.kantoor_dossiers WHERE organization_id = p_org AND id IN (p_a, p_b, (SELECT hoort_bij FROM public.kantoor_dossiers WHERE id = p_b)) ORDER BY id FOR UPDATE;
    SELECT * INTO v_f FROM public.kantoor_dossiers WHERE id = p_a AND organization_id = p_org;
    SELECT * INTO v_l FROM public.kantoor_dossiers WHERE organization_id = p_org AND id = (SELECT COALESCE(hoort_bij, id) FROM public.kantoor_dossiers WHERE id = p_b AND organization_id = p_org);
    IF v_f.id IS NULL OR v_l.id IS NULL THEN RAISE EXCEPTION 'dossier niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_f.id = v_l.id OR v_f.hoort_bij IS NOT NULL THEN RAISE EXCEPTION 'deze hangt al aan een levering' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = v_f.id AND geboekt > 0) THEN
        IF EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = v_l.id AND geboekt > 0) THEN
            RAISE EXCEPTION 'deze twee zijn allebei al geboekt' USING ERRCODE = 'WV034';
        END IF;
        v_wissel := v_f; v_f := v_l; v_l := v_wissel;
    END IF;
    IF v_f.leverancier_id IS NULL OR v_f.leverancier_id IS DISTINCT FROM v_l.leverancier_id THEN RAISE EXCEPTION 'andere leverancier: niet koppelen' USING ERRCODE = '22023'; END IF;
    PERFORM public.kantoor_telling_weg(p_org, v_f.id);
    IF v_f.factuurnummer_norm IS NOT NULL THEN
        v_uit := public.kantoor_dossier_koppel(p_org, v_f.id, v_l.id);
    ELSE
        -- Een pakbon zonder nummer: hij hoort erbij, meer niet.
        IF v_l.hoort_bij IS NOT NULL OR EXISTS (SELECT 1 FROM public.kantoor_dossiers WHERE hoort_bij = v_f.id) THEN
            RAISE EXCEPTION 'geen ketting van koppelingen: koppel direct aan de levering die geboekt is' USING ERRCODE = '22023';
        END IF;
        UPDATE public.kantoor_dossiers SET hoort_bij = v_l.id, vraag = NULL, updated_at = now() WHERE id = v_f.id;
        v_uit := jsonb_build_object('verschillen', '[]'::JSONB);
    END IF;
    RETURN v_uit || jsonb_build_object('factuur', v_f.id, 'levering', v_l.id);
END $$;

-- ── Eén tik: goedkeuren en meteen uitvoeren ─────────────────────────────────
-- Mag het kantoor deze levering nu echt boeken? Zelfde regel als kantoor_uitpak_slot en de boekfunctie samen.
CREATE OR REPLACE FUNCTION public.kantoor_levering_echt(p_invoer UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT EXISTS (SELECT 1 FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id JOIN public.kantoor_ketens t ON t.id = i.ketting_id
                     JOIN public.kantoor_kettingsoorten k ON k.soort = 'levering'
                    WHERE i.id = p_invoer AND k.modus = 'echt' AND k.echt_periode = i.kantoor_echt_periode AND d.modus = 'echt' AND t.modus = 'echt')
$$;

-- "Goed" van Mathijs op de besluitenlijst. Gaat het over een verschil en is de levering echt, dan komt het akkoord
-- in dezelfde handeling op de levering. Kan dat niet, dan is er ook niet goedgekeurd: er blijft nooit iets half staan.
-- In schaduw blijft het bij het antwoord. Er wordt hier niets geboekt.
CREATE OR REPLACE FUNCTION public.kantoor_besluit_tik(p_org UUID, p_besluit UUID, p_versie INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    k        public.kantoor_keuzes%ROWTYPE;
    v_uit    JSONB;
    v_start  JSONB;
    v_invoer UUID;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar beslist' USING ERRCODE = '42501'; END IF;
    SELECT * INTO k FROM public.kantoor_keuzes WHERE id = p_besluit AND organization_id = p_org AND opdracht_id IS NOT NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'besluit niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF k.actie = 'verschil_akkoord' THEN v_invoer := (k.voorstel ->> 'invoer_id')::UUID; END IF;
    -- Eerst de levering op slot, net als bij het boeken: dan wachten die twee nooit op elkaar. Daarna de regel: er wordt niet onder de tik door geteld.
    IF v_invoer IS NOT NULL THEN
        PERFORM 1 FROM public.voorraad_invoer WHERE id = v_invoer AND organization_id = p_org FOR UPDATE;
        PERFORM 1 FROM public.voorraad_invoer_regels WHERE invoer_id = v_invoer AND volgorde = (k.voorstel ->> 'regel')::INTEGER FOR UPDATE;
    END IF;
    v_uit := public.kantoor_besluit_kies(p_org, p_besluit, p_versie, 'goedkeuren', NULL);
    IF (v_uit ->> 'ok')::BOOLEAN IS NOT TRUE OR v_invoer IS NULL OR NOT public.kantoor_levering_echt(v_invoer) THEN
        RETURN v_uit || jsonb_build_object('uitgevoerd', false);
    END IF;
    -- Is er intussen een ander aantal kapot, dan ging het ja daar niet over.
    IF k.voorstel ? 'kapot' AND EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE invoer_id = v_invoer AND volgorde = (k.voorstel ->> 'regel')::INTEGER
                                           AND COALESCE(geteld_kapot, 0) <> (k.voorstel ->> 'kapot')::NUMERIC) THEN
        RAISE EXCEPTION 'er is intussen anders geteld' USING ERRCODE = '22023';
    END IF;
    v_start := public.kantoor_besluit_start(p_org, k.opdracht_id);
    PERFORM public.kantoor_besluit_klaar(p_org, k.opdracht_id, (v_start ->> 'uitvoering')::UUID,
        public.kantoor_verschil_akkoord(p_org, v_invoer, (k.voorstel ->> 'regel')::INTEGER, (k.voorstel ->> 'geteld')::NUMERIC));
    RETURN jsonb_build_object('ok', true, 'uitgevoerd', true, 'invoer_id', v_invoer);
END $$;

-- ── Niet omzeilen ───────────────────────────────────────────────────────────
-- Telt het kantoor deze levering zelf al? Dan de reden waarom een gewone ontvangst niet geboekt wordt.
-- Alleen als het kantoor haar geboekt heeft, of nu nog mag boeken. In schaduw zegt dit niets: dan boekt Mathijs met de hand.
CREATE OR REPLACE FUNCTION public.kantoor_telt_al(p_org UUID, p_zelf UUID, p_leverancier_id INTEGER, p_factuurnummer TEXT, p_datum DATE) RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    -- Al geboekt: tellen kan daar niet meer. Kwam er later nog een deel, dan krijgt dat een eigen nummer.
    SELECT CASE WHEN i.status = 'geboekt' THEN format('factuur %s is al geboekt door het kantoor. Kwam de rest later binnen? Zet dan "nalevering" achter het factuurnummer en vul alleen in wat er nu bij komt', p_factuurnummer)
                WHEN NULLIF(btrim(p_factuurnummer), '') IS NOT NULL THEN format('factuur %s staat al bij het kantoor: tel hem daar', p_factuurnummer)
                ELSE 'er staat nog een levering bij het kantoor klaar: zet leverancier en factuurnummer erbij, of laat de eigenaar dit boeken' END
      FROM public.voorraad_invoer i JOIN public.kantoor_dossiers d ON d.id = i.dossier_id
     WHERE i.organization_id = p_org AND i.id <> p_zelf AND (p_leverancier_id IS NULL OR d.leverancier_id = p_leverancier_id)
       AND (auth.uid() IS NULL OR p_org IN (SELECT private.user_org_ids()))
       AND (i.status = 'geboekt' OR public.kantoor_levering_echt(i.id))
       AND CASE WHEN NULLIF(btrim(p_factuurnummer), '') IS NOT NULL
                THEN i.status IN ('concept', 'geboekt') AND public.kantoor_nummer_lijkt(p_factuurnummer, public.kantoor_nummer_kaal(i.factuurnummer))
                     AND date_part('year', COALESCE(p_datum, i.datum)) IS NOT DISTINCT FROM date_part('year', COALESCE(i.datum, p_datum))
                ELSE i.status = 'concept' AND NOT public.kantoor_is_eigenaar(p_org) END
     LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.kantoor_invoer_slot() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
    v_oud UUID; v_was TEXT; v_nee TEXT;
BEGIN
    IF TG_OP = 'UPDATE' THEN v_oud := OLD.dossier_id; v_was := OLD.status; END IF;
    IF NEW.dossier_id IS NULL AND v_oud IS NULL THEN
        -- Een gewone ontvangst. Telt het kantoor deze levering al, dan komt hij er niet langs deze weg nog eens bij.
        IF NEW.status = 'geboekt' AND v_was IS DISTINCT FROM 'geboekt' THEN
            v_nee := public.kantoor_telt_al(NEW.organization_id, NEW.id, NEW.leverancier_id, NEW.factuurnummer, NEW.datum);
            IF v_nee IS NOT NULL THEN RAISE EXCEPTION '%', v_nee USING ERRCODE = 'WV035'; END IF;
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.status = 'geboekt' AND (v_was IS DISTINCT FROM 'geboekt' OR NEW.dossier_id IS DISTINCT FROM v_oud)
       AND COALESCE(current_setting('app.kantoor_boekt', true), '') <> NEW.id::TEXT THEN
        RAISE EXCEPTION 'deze levering hoort bij een dossier en wordt alleen door het kantoor geboekt' USING ERRCODE = 'WV031';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.dossier_id IS DISTINCT FROM v_oud AND auth.uid() IS NOT NULL THEN
        RAISE EXCEPTION 'een levering blijft bij haar dossier' USING ERRCODE = 'WV031';
    END IF;
    RETURN NEW;
END $$;

-- Een teruggedraaide levering mag wel van haar ketting af; anders kan er geen nieuwe klaargezet worden.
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
        IF NEW.ketting_id IS DISTINCT FROM OLD.ketting_id AND OLD.ketting_id IS NOT NULL AND auth.uid() IS NOT NULL AND NEW.status IS DISTINCT FROM 'verworpen'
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

DROP TRIGGER IF EXISTS kantoor_invoer_slot ON public.voorraad_invoer;
CREATE TRIGGER kantoor_invoer_slot BEFORE INSERT OR UPDATE ON public.voorraad_invoer
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_invoer_slot();

-- Wordt een ketting gewist, dan werd haar levering een gewone ontvangst en golden de regels niet meer.
CREATE OR REPLACE FUNCTION public.kantoor_keten_blijft() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    -- Gaat de hele organisatie weg, dan mag alles weg.
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE ketting_id = OLD.id) AND EXISTS (SELECT 1 FROM public.organizations WHERE id = OLD.organization_id) THEN
        RAISE EXCEPTION 'aan deze ketting hangt een levering' USING ERRCODE = 'WV036';
    END IF;
    RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS kantoor_keten_blijft ON public.kantoor_ketens;
CREATE TRIGGER kantoor_keten_blijft BEFORE DELETE ON public.kantoor_ketens FOR EACH ROW EXECUTE FUNCTION public.kantoor_keten_blijft();

-- ── Klaarzetten: een verworpen levering telt niet meer ───────────────────────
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
    SELECT id INTO v_invoer FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier AND status <> 'verworpen' LIMIT 1;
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

-- ── Boeken: de goede prijs, geen oud ja, en geen vraag die blijft staan ──────
-- Is een levering geboekt, dan valt er over de verschillen niets meer te beslissen. Een vraag die er nog lag, vervalt.
-- De aanroeper heeft de levering op slot.
CREATE OR REPLACE FUNCTION public.kantoor_verschilvragen_dicht(p_org UUID, p_dossier UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    t public.kantoor_opdrachten%ROWTYPE;
BEGIN
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    FOR t IN SELECT * FROM public.kantoor_opdrachten WHERE organization_id = p_org AND dossier_id = p_dossier AND taak_id = 'VERSCHIL-01'
              AND taakstatus IN ('wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd', 'teruggestuurd') ORDER BY id FOR UPDATE
    LOOP
        PERFORM public.kantoor_taak_stap(t, 'verouderd', 'registerbeheerder', NULL, NULL, NULL, NULL);
    END LOOP;
END $$;

-- Wordt een regel opnieuw geteld, dan is het ja op de vorige telling voorbij. Ook als er later weer hetzelfde uit komt.
CREATE OR REPLACE FUNCTION public.kantoor_akkoord_vervalt() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE public.kantoor_plafonds p SET akkoord_invoer_id = NULL, akkoord_aantal = NULL, akkoord_rest = NULL, akkoord_product = NULL, akkoord_door = NULL, akkoord_at = NULL, updated_at = now()
      FROM public.voorraad_invoer i
     WHERE i.id = NEW.invoer_id AND i.status = 'concept' AND p.dossier_id = i.dossier_id AND p.regel = NEW.volgorde AND p.akkoord_invoer_id = i.id;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS kantoor_akkoord_vervalt ON public.voorraad_invoer_regels;
CREATE TRIGGER kantoor_akkoord_vervalt AFTER UPDATE ON public.voorraad_invoer_regels FOR EACH ROW
    WHEN (OLD.ontvangen_aantal IS DISTINCT FROM NEW.ontvangen_aantal OR OLD.geteld_kapot IS DISTINCT FROM NEW.geteld_kapot)
    EXECUTE FUNCTION public.kantoor_akkoord_vervalt();

-- Als in kantoor_plafond, met vier dingen anders: de inkoopprijs volgt prijs_per van het product, bij twee regels
-- van hetzelfde product telt de hoogste inkoop, iets kapot wacht ook op een ja, en na het boeken ligt er geen vraag
-- meer over deze levering.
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
    v_per      NUMERIC;
    v_was      INTEGER;
    v_hoogste  JSONB := '{}'::jsonb;
    v_kapot    NUMERIC;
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
        PERFORM public.kantoor_verschilvragen_dicht(p_org, v_invoer.dossier_id);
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
        -- Besluit B1: elk verschil is één tik van Mathijs, op precies dit aantal. Iets kapot is ook een verschil,
        -- ook als er daarnaast precies genoeg heel binnen is.
        v_kapot   := COALESCE(r.geteld_kapot, 0);
        v_akkoord := v_nu <> v_rest OR v_kapot > 0;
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
        SELECT voorraad, prijs_per, inkoop_excl_cents INTO v_voor, v_per, v_was FROM public.winkel_producten WHERE id = v_id FOR UPDATE;
        IF v_voor IS NULL THEN
            PERFORM public.winkel_muteer_voorraad(p_org, v_id, 'telling', 0,
                p_notitie => 'Start bij eerste ontvangst', p_door_user_id => v_uid,
                p_idempotency_key => 'kantoor:' || v_d.id || ':start:p' || v_id);
        END IF;
        v_prijs  := CASE WHEN r.bron_prijs_cents IS NULL OR COALESCE(r.omrekening, 0) <= 0 THEN NULL ELSE r.bron_prijs_cents::NUMERIC / r.omrekening END;
        -- Winkelprijzen gelden per prijs_per eenheden: een prijs per 100 gram blijft een prijs per 100 gram.
        v_inkoop := CASE WHEN v_prijs IS NULL THEN NULL ELSE round(v_prijs * COALESCE(v_per, 1))::INTEGER END;
        PERFORM public.winkel_muteer_voorraad(p_org, v_id, 'ontvangst', v_nu,
            p_inkoop_excl_cents => v_inkoop,
            p_notitie => COALESCE(v_invoer.leverancier_naam || ' · ', '') || r.bron_naam
                || CASE WHEN v_akkoord THEN format(' · akkoord Mathijs: %s van %s', v_nu, v_rest) || CASE WHEN v_kapot > 0 THEN format(', %s kapot', v_kapot) ELSE '' END ELSE '' END,
            p_idempotency_key => v_sleutel, p_door_user_id => v_uid);
        -- In het logboek staat de prijs van de regel zelf. Op het product blijft de hoogste van deze levering, zoals de
        -- kaart rekent: gratis of goedkoper erbij is niet wat het bier kost. Alles gratis: de prijs die er al stond.
        IF v_inkoop > 0 THEN
            v_hoogste := v_hoogste || jsonb_build_object(v_id::TEXT, GREATEST(v_inkoop, (v_hoogste ->> v_id::TEXT)::INTEGER));
        END IF;
        v_inkoop := COALESCE((v_hoogste ->> v_id::TEXT)::INTEGER, v_was);
        UPDATE public.winkel_producten SET inkoop_excl_cents = v_inkoop WHERE id = v_id AND inkoop_excl_cents IS DISTINCT FROM v_inkoop;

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
    PERFORM public.kantoor_verschilvragen_dicht(p_org, v_d.id);
    RETURN jsonb_build_object('al_geboekt', false, 'nieuwe_producten', v_nieuw, 'barcodes', v_codes, 'bewijs', v_bewijs);
END $$;

-- ── Vastgelopen leveringen ──────────────────────────────────────────────────
-- Staat er op de factuur een aantal dat niet te lezen of niet te bewijzen is, dan zegt de eigenaar wat er staat.
-- Alleen dan: een aantal dat het kantoor wel las, verandert hier niet.
CREATE OR REPLACE FUNCTION public.kantoor_regel_aantal_zet(p_org UUID, p_regel UUID, p_aantal NUMERIC) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_i      public.voorraad_invoer%ROWTYPE;
    r        public.voorraad_invoer_regels%ROWTYPE;
    v_pl     public.kantoor_plafonds%ROWTYPE;
    v_stuks  NUMERIC;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar zegt wat er op de factuur staat' USING ERRCODE = '42501'; END IF;
    IF p_aantal IS NULL OR p_aantal <= 0 OR p_aantal > 10000 OR p_aantal = 'NaN' THEN RAISE EXCEPTION 'hoeveel staan er op de factuur?' USING ERRCODE = '22023'; END IF;
    -- Zelfde volgorde van sloten als het boeken: levering, dossier, regel, plafond.
    SELECT * INTO v_i FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id IS NOT NULL
       AND id = (SELECT invoer_id FROM public.voorraad_invoer_regels WHERE id = p_regel AND organization_id = p_org) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'regel niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF v_i.status <> 'concept' THEN RAISE EXCEPTION 'deze ontvangst is al %', v_i.status USING ERRCODE = 'WV008'; END IF;
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = v_i.dossier_id FOR UPDATE;
    SELECT * INTO r FROM public.voorraad_invoer_regels WHERE id = p_regel FOR UPDATE;
    IF r.bron_aantal IS NOT NULL AND r.concept ->> 'aantal_door' IS NULL THEN
        RAISE EXCEPTION 'dit aantal is van de factuur gelezen' USING ERRCODE = '22023';
    END IF;
    v_stuks := p_aantal * r.omrekening;
    SELECT * INTO v_pl FROM public.kantoor_plafonds WHERE dossier_id = v_i.dossier_id AND regel = r.volgorde FOR UPDATE;
    IF FOUND AND v_pl.geboekt > 0 THEN RAISE EXCEPTION 'deze regel is al geboekt' USING ERRCODE = 'WV034'; END IF;
    IF v_stuks IS NOT NULL THEN
        IF v_pl.id IS NULL THEN
            PERFORM public.kantoor_plafond_zet(p_org, v_i.dossier_id, r.volgorde, 'factuur', v_stuks, r.winkel_product_id);
        ELSIF v_pl.bron = 'factuur' AND v_pl.aantal <> v_stuks THEN
            UPDATE public.kantoor_plafonds SET aantal = v_stuks, updated_at = now(),
                   akkoord_invoer_id = NULL, akkoord_aantal = NULL, akkoord_rest = NULL, akkoord_product = NULL, akkoord_door = NULL, akkoord_at = NULL
             WHERE id = v_pl.id;
        END IF;
    END IF;
    UPDATE public.voorraad_invoer_regels SET bron_aantal = p_aantal, gefactureerd_aantal = v_stuks,
           concept = COALESCE(concept, '{}') || jsonb_build_object('aantal_door', auth.uid(), 'aantal_op', now()),
           afwijking = CASE WHEN ontvangen_aantal IS NULL OR v_stuks IS NULL THEN afwijking WHEN geteld_kapot > 0 THEN 'kapot' WHEN ontvangen_aantal = v_stuks THEN NULL
                            WHEN ontvangen_aantal = 0 THEN 'niet_geleverd' WHEN ontvangen_aantal < v_stuks THEN 'te_weinig' ELSE 'te_veel' END
     WHERE id = r.id;
    RETURN jsonb_build_object('ok', true, 'stuks', v_stuks);
END $$;

-- "Nee, dat is een andere levering", gezegd over een ontvangst die Mathijs zelf invoerde. Het antwoord blijft bij het
-- dossier staan; anders vraagt het boeken het na het tellen nog eens. Ook als die ontvangst zelf nog niet geboekt is.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_apart(p_org UUID, p_dossier UUID, p_invoer UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar beantwoordt deze vraag' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org AND hoort_bij IS NULL FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE id = p_invoer AND organization_id = p_org AND dossier_id IS NULL) THEN
        RAISE EXCEPTION 'dossier of ontvangst niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.kantoor_dossiers SET los_van = los_van || p_invoer, updated_at = now() WHERE id = p_dossier AND p_invoer <> ALL (los_van);
    RETURN jsonb_build_object('ok', true);
END $$;

-- "Ja, dat is dezelfde levering", terwijl het kantoor haar al op de tellijst had staan. De telling gaat eraf;
-- wat Mathijs zelf invoerde blijft. Er wordt niets geboekt.
CREATE OR REPLACE FUNCTION public.kantoor_dossier_al_ingevoerd(p_org UUID, p_dossier UUID, p_invoer UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_weg UUID;
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar beantwoordt deze vraag' USING ERRCODE = '42501'; END IF;
    PERFORM 1 FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier ORDER BY id FOR UPDATE;
    PERFORM 1 FROM public.kantoor_dossiers WHERE id = p_dossier AND organization_id = p_org FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE id = p_invoer AND organization_id = p_org AND dossier_id IS NULL AND status <> 'verworpen') THEN
        RAISE EXCEPTION 'dossier of ontvangst niet gevonden' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.kantoor_plafonds WHERE dossier_id = p_dossier AND geboekt > 0)
       OR EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE organization_id = p_org AND dossier_id = p_dossier AND status = 'geboekt') THEN
        RAISE EXCEPTION 'deze levering is al geboekt' USING ERRCODE = 'WV034';
    END IF;
    v_weg := public.kantoor_telling_weg(p_org, p_dossier);
    DELETE FROM public.kantoor_plafonds WHERE dossier_id = p_dossier;
    RETURN jsonb_build_object('ok', true, 'telling_weg', v_weg IS NOT NULL);
END $$;

-- De vragen die het boeken nu tegenhouden (WV030), zodat de besluitenlijst ze kan laten zien.
CREATE OR REPLACE FUNCTION public.kantoor_boekvragen(p_org UUID, p_dossier UUID) RETURNS JSONB
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT COALESCE(jsonb_agg(jsonb_build_object('dossier', t.dossier, 'vraag', t.vraag)), '[]')
      FROM public.kantoor_dossiers d CROSS JOIN LATERAL public.kantoor_dossier_twijfel(p_org, d.leverancier_id, d.factuurnummer, d.id, true) t
     WHERE d.id = p_dossier AND d.organization_id = p_org
$$;

-- Alleen voor de server of voor de andere functies.
REVOKE ALL ON FUNCTION public.kantoor_nummer_kaal(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_factuurdatum(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_binnen_op(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_nummer_met_jaar(UUID, INTEGER, TEXT, UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_telling_weg(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_levering_echt(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_keten_blijft() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_verschilvragen_dicht(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_akkoord_vervalt() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_ontvangst_boek_v2(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_boekvragen(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_boekvragen(UUID, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.kantoor_post_plaats_op(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, JSONB, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_post_plaats_op(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, JSONB, DATE) TO service_role;
-- Deze controleren zelf dat het de eigenaar is.
REVOKE ALL ON FUNCTION public.kantoor_dossier_terug(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_dossier_zelfde(UUID, UUID, UUID) FROM PUBLIC, anon;
-- Net als kantoor_besluit_kies: alleen met de eigen login, nooit de server.
REVOKE ALL ON FUNCTION public.kantoor_regel_aantal_zet(UUID, UUID, NUMERIC) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.kantoor_dossier_apart(UUID, UUID, UUID) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.kantoor_dossier_al_ingevoerd(UUID, UUID, UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_regel_aantal_zet(UUID, UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_apart(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_al_ingevoerd(UUID, UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.kantoor_besluit_tik(UUID, UUID, INTEGER) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_besluit_tik(UUID, UUID, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_terug(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_dossier_zelfde(UUID, UUID, UUID) TO authenticated, service_role;
-- Het slot op de ontvangst vraagt dit namens wie er boekt.
REVOKE ALL ON FUNCTION public.kantoor_telt_al(UUID, UUID, INTEGER, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.kantoor_telt_al(UUID, UUID, INTEGER, TEXT, DATE) TO authenticated, service_role;
