-- Terugweg van migratie 20270104090000_kantoor_teller. Alleen na akkoord van Mathijs.
-- Zet de functies terug zoals ze in 20270101090000_kantoor_tellen stonden.
-- Is er al iemand die alleen telt, dan gaat zijn recht eerst uit. Zonder de kolom 'alleen' zou het
-- anders een gewoon recht worden, dat vanzelf weer aangaat als hij ooit lid wordt. Hij kan daarna
-- niets meer. Komt de migratie later terug, dan nodig je hem opnieuw uit.
-- Wat er geteld is blijft staan.
BEGIN;
SET LOCAL lock_timeout = '3s';
LOCK TABLE public.kantoor_rechten IN ACCESS EXCLUSIVE MODE;
UPDATE public.kantoor_rechten SET actief = false, gezet_at = now() WHERE alleen AND actief;
DROP TRIGGER kantoor_teller_wordt_lid ON public.organization_members;
DROP FUNCTION public.kantoor_teller_wordt_lid(), public.kantoor_tel_zet(UUID, UUID, JSONB), public.kantoor_teller_erbij(UUID, UUID, UUID, TIMESTAMPTZ), public.kantoor_tel_org();
CREATE OR REPLACE FUNCTION public.kantoor_mag_tellen(p_org UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT public.kantoor_is_eigenaar(p_org) OR EXISTS (
        SELECT 1 FROM public.kantoor_rechten r JOIN public.organization_members m ON m.organization_id = r.organization_id AND m.user_id = r.user_id AND m.status = 'active'
         WHERE r.organization_id = p_org AND r.user_id = auth.uid() AND r.recht = 'tellen' AND r.actief)
$$;
CREATE OR REPLACE FUNCTION public.kantoor_recht_zet(p_org UUID, p_user UUID, p_recht TEXT, p_actief BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar geeft rechten' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = p_org AND user_id = p_user) THEN
        RAISE EXCEPTION 'deze persoon hoort niet bij de organisatie' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.kantoor_rechten (organization_id, user_id, recht, actief, gezet_door) VALUES (p_org, p_user, p_recht, p_actief, auth.uid())
    ON CONFLICT (organization_id, user_id, recht) DO UPDATE SET actief = EXCLUDED.actief, gezet_door = EXCLUDED.gezet_door, gezet_at = now();
END $$;
CREATE OR REPLACE FUNCTION public.kantoor_tel_slot() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    c_tel CONSTANT TEXT[] := ARRAY['geteld_dozen', 'geteld_inhoud', 'geteld_los', 'geteld_kapot', 'kapot_foto', 'ontvangen_aantal', 'afwijking', 'afwijking_notitie', 'afgetikt_at', 'afgetikt_door', 'ean', 'ean_gescand'];
    v_kantoor BOOLEAN;
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') THEN RETURN COALESCE(NEW, OLD); END IF;
    IF TG_TABLE_NAME = 'voorraad_invoer' THEN
        v_kantoor := (TG_OP <> 'INSERT' AND (OLD.ketting_id IS NOT NULL OR OLD.dossier_id IS NOT NULL))
                  OR (TG_OP <> 'DELETE' AND (NEW.ketting_id IS NOT NULL OR NEW.dossier_id IS NOT NULL));
        IF v_kantoor THEN RAISE EXCEPTION 'deze levering is van het kantoor en verandert hier niet' USING ERRCODE = 'WV031'; END IF;
        RETURN COALESCE(NEW, OLD);
    END IF;
    v_kantoor := (TG_OP <> 'INSERT' AND public.kantoor_is_levering(OLD.invoer_id)) OR (TG_OP <> 'DELETE' AND public.kantoor_is_levering(NEW.invoer_id));
    IF NOT v_kantoor THEN RETURN COALESCE(NEW, OLD); END IF;
    IF TG_OP <> 'UPDATE' OR (to_jsonb(NEW) - c_tel) IS DISTINCT FROM (to_jsonb(OLD) - c_tel) THEN
        RAISE EXCEPTION 'op een levering van het kantoor kun je alleen tellen' USING ERRCODE = 'WV031';
    END IF;
    IF NOT public.kantoor_mag_tellen(OLD.organization_id) THEN
        RAISE EXCEPTION 'je mag deze levering niet tellen' USING ERRCODE = '42501';
    END IF;
    IF NEW.ontvangen_aantal IS NOT NULL AND NOT (NEW.ontvangen_aantal >= 0 AND NEW.ontvangen_aantal < 'Infinity') THEN
        RAISE EXCEPTION 'dit is geen aantal' USING ERRCODE = '22023';
    END IF;
    IF NEW.geteld_kapot > 0 AND (NEW.kapot_foto IS NULL OR NEW.kapot_foto NOT LIKE OLD.organization_id || '/%') THEN
        RAISE EXCEPTION 'bij kapot hoort een foto' USING ERRCODE = '22023';
    END IF;
    IF NEW.ontvangen_aantal IS NOT NULL AND COALESCE(NEW.geteld_dozen, NEW.geteld_los, NEW.geteld_kapot) IS NOT NULL
       AND NEW.ontvangen_aantal IS DISTINCT FROM COALESCE(NEW.geteld_dozen, 0) * COALESCE(NEW.geteld_inhoud, 0) + COALESCE(NEW.geteld_los, 0) - COALESCE(NEW.geteld_kapot, 0) THEN
        RAISE EXCEPTION 'de telling telt niet op' USING ERRCODE = '22023';
    END IF;
    -- Wie telt en wanneer vult de database zelf in. Alleen een barcode scannen is niet tellen.
    IF (to_jsonb(NEW) - ARRAY['ean', 'ean_gescand']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['ean', 'ean_gescand']) THEN
        NEW.afgetikt_door := CASE WHEN NEW.ontvangen_aantal IS NOT NULL THEN auth.uid() END;
        NEW.afgetikt_at := CASE WHEN NEW.ontvangen_aantal IS NOT NULL THEN now() END;
    END IF;
    RETURN NEW;
END $$;
ALTER TABLE public.kantoor_rechten DROP COLUMN alleen;
COMMIT;
