-- Terugweg van migratie 20270104100000_bon_logboek_alleen_leden. Alleen na akkoord van Mathijs.
-- LET OP: de functie kijkt daarna niet meer wie er belt. Doe dit dus niet als er een teller is.
-- Zet de functie terug zoals hij op 27 december 2026 op live stond. Dat is niet precies die uit
-- 20260525136000: op live mocht bonnummer 0 (een regel die niet bij één bon hoort).
BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE OR REPLACE FUNCTION public.log_bon_action(
    p_bon_id BIGINT,
    p_action TEXT,
    p_detail TEXT DEFAULT NULL,
    p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_org_id UUID;
BEGIN
    SELECT organization_id INTO v_org_id FROM bonnen WHERE id = p_bon_id;
    IF v_org_id IS NULL AND p_bon_id <> 0 THEN
        RAISE EXCEPTION 'Bon % not found', p_bon_id;
    END IF;

    INSERT INTO audit_log (
        organization_id, record_table, record_id, action, user_id, changes, metadata
    )
    VALUES (
        v_org_id, 'bonnen', p_bon_id, p_action, auth.uid(),
        CASE WHEN p_detail IS NOT NULL THEN jsonb_build_object('detail', p_detail) ELSE '{}'::jsonb END,
        p_metadata
    );
END;
$$;
COMMIT;
