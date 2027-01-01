-- ════════════════════════════════════════════════════════════════════════════
--  Pakjes over de datum schoon tellen, zonder verzonnen derving.
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--
--  1. winkel_stuks_schoon_tellen: een pakje dat er niet meer ligt, gaat van de lijst. De voorraad en de
--     derving veranderen niet: niemand weet of het verkocht, opgegeten of weggegooid is. Welke producten een
--     bijgehouden voorraad hebben, komt terug; die tel je daarna opnieuw.
--  2. winkel_stuk_afboeken strandde bij een voorraad van 0 (een mutatie van niets mag niet), en telde bij een
--     voorraad onder 0 zelfs iets bij. Nu verandert de voorraad alleen als er iets af kan.
--
--  Alleen toevoegen: één functie erbij, één voorwaarde strenger. De code werkt ook zonder; dan zegt het scherm
--  dat schoon tellen nog niet kan.
--  Terugweg: supabase/terugweg/20270108120000_pakjes_schoon_tellen_terug.sql
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';

CREATE FUNCTION public.winkel_stuks_schoon_tellen(p_org UUID, p_stuk_ids UUID[], p_notitie TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_vandaag   DATE := (now() AT TIME ZONE 'Europe/Amsterdam')::DATE;
    v_gevraagd  INTEGER;
    v_gevonden  INTEGER;
    v_afgeboekt INTEGER;
    v_tellen    JSONB;
BEGIN
    PERFORM private.vereis_org(p_org);
    SELECT count(DISTINCT x) INTO v_gevraagd FROM unnest(p_stuk_ids) x;
    IF v_gevraagd = 0 OR v_gevraagd > 1000 THEN
        RAISE EXCEPTION 'schoon tellen: 1 tot 1000 pakjes per keer' USING ERRCODE = '22023';
    END IF;

    -- Op slot, altijd in dezelfde volgorde: een verkoop aan de kassa wacht even in plaats van vast te lopen.
    PERFORM 1 FROM public.winkel_stuks WHERE organization_id = p_org AND id = ANY (p_stuk_ids) ORDER BY id FOR UPDATE;
    SELECT count(*) INTO v_gevonden FROM public.winkel_stuks WHERE organization_id = p_org AND id = ANY (p_stuk_ids);
    IF v_gevonden <> v_gevraagd THEN
        RAISE EXCEPTION 'Dit stuk bestaat niet' USING ERRCODE = 'P0002';
    END IF;
    IF EXISTS (SELECT 1 FROM public.winkel_stuks WHERE organization_id = p_org AND id = ANY (p_stuk_ids)
                 AND status = 'op_voorraad' AND (tht IS NULL OR tht >= v_vandaag)) THEN
        RAISE EXCEPTION 'schoon tellen: alleen pakjes over de datum' USING ERRCODE = '22023';
    END IF;

    WITH weg AS (
        UPDATE public.winkel_stuks
           SET status = 'afgeschreven', afgeboekt_at = now(), afgeboekt_door = auth.uid(),
               notitie = left(concat_ws(' · ', notitie, NULLIF(btrim(COALESCE(p_notitie, '')), '')), 500)
         WHERE organization_id = p_org AND id = ANY (p_stuk_ids) AND status = 'op_voorraad'
        RETURNING winkel_product_id, bron
    ), hertel AS (
        SELECT DISTINCT p.id, p.naam FROM weg JOIN public.winkel_producten p ON p.id = weg.winkel_product_id
         WHERE p.voorraad IS NOT NULL AND weg.bron = 'sticker'
    )
    SELECT (SELECT count(*) FROM weg), COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'naam', naam) ORDER BY naam) FROM hertel), '[]'::JSONB)
      INTO v_afgeboekt, v_tellen;

    RETURN jsonb_build_object('afgeboekt', v_afgeboekt, 'al_weg', v_gevonden - v_afgeboekt, 'opnieuw_tellen', v_tellen);
END $$;
COMMENT ON FUNCTION public.winkel_stuks_schoon_tellen(UUID, UUID[], TEXT) IS
    'Pakjes over de datum die er niet meer liggen van de lijst halen. Geen voorraadmutatie en geen derving; opnieuw_tellen noemt de producten met een bijgehouden voorraad. Alles of niets, en een tweede keer verandert niets.';
REVOKE ALL ON FUNCTION public.winkel_stuks_schoon_tellen(UUID, UUID[], TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.winkel_stuks_schoon_tellen(UUID, UUID[], TEXT) TO authenticated, service_role;

DO $$
DECLARE
    v_def TEXT := pg_get_functiondef('public.winkel_stuk_afboeken(uuid,uuid,text,text)'::REGPROCEDURE);
    v_oud CONSTANT TEXT := $q$IF v_product.voorraad IS NOT NULL AND v_stuk.bron = 'sticker' THEN$q$;
    v_n   INTEGER := (length(v_def) - length(replace(v_def, v_oud, ''))) / length(v_oud);
BEGIN
    IF v_n <> 1 THEN
        RAISE EXCEPTION 'pakjes_schoon_tellen: winkel_stuk_afboeken is anders dan verwacht (% keer gevonden)', v_n;
    END IF;
    EXECUTE replace(v_def, v_oud, $q$IF v_product.voorraad > 0 AND v_stuk.bron = 'sticker' THEN$q$);
END $$;
