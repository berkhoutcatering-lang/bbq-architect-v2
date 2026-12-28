-- ============================================================================
-- Het logboek van een bon: alleen een lid van dat bedrijf schrijft erin.
-- NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs, en voordat er een teller bij komt.
-- Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
-- Terugweg: supabase/terugweg/20270104100000_bon_logboek_alleen_leden_terug.sql
--
-- log_bon_action kijkt met private.vereis_org wie er belt, net als de andere functies. Wie er
-- niet bij hoort krijgt hetzelfde antwoord als bij een bon die niet bestaat. Voor een lid en
-- voor de server blijft een regel bij een bon zoals hij was.
--
-- Bonnummer 0 is een regel die niet bij één bon hoort: een deellink maken in het archief. Dat
-- mag een lid nog steeds. Het bedrijf staat er nu bij; eerst bleef dat leeg.
-- ============================================================================
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.log_bon_action(p_bon_id BIGINT, p_action TEXT, p_detail TEXT DEFAULT NULL, p_metadata JSONB DEFAULT '{}'::jsonb) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_org_id UUID;
BEGIN
    IF p_bon_id = 0 THEN
        SELECT o INTO v_org_id FROM private.user_org_ids() o LIMIT 1;
    ELSE
        SELECT organization_id INTO v_org_id FROM public.bonnen WHERE id = p_bon_id;
    END IF;
    BEGIN
        PERFORM private.vereis_org(v_org_id);
    EXCEPTION WHEN insufficient_privilege THEN
        v_org_id := NULL;
    END;
    IF v_org_id IS NULL THEN
        RAISE EXCEPTION 'Bon % not found', p_bon_id;
    END IF;

    INSERT INTO public.audit_log (organization_id, record_table, record_id, action, user_id, changes, metadata)
    VALUES (
        v_org_id, 'bonnen', p_bon_id, p_action, auth.uid(),
        CASE WHEN p_detail IS NOT NULL THEN jsonb_build_object('detail', p_detail) ELSE '{}'::jsonb END,
        p_metadata
    );
END $$;
REVOKE ALL ON FUNCTION public.log_bon_action(BIGINT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_bon_action(BIGINT, TEXT, TEXT, JSONB) TO authenticated, service_role;
