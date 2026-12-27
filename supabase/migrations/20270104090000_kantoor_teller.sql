-- ============================================================================
-- Agentenkantoor 4: iemand die alleen telt, en geen prijzen ziet.
-- NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
-- Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
-- Bouwt voort op 20270103100000_kantoor_terugdraaien. Terugweg:
-- supabase/terugweg/20270104090000_kantoor_teller_terug.sql
--
-- Een teller is GEEN lid. Hij staat alleen in kantoor_rechten, met alleen = true. Elke regel
-- die naar het lidmaatschap kijkt is voor hem dus vanzelf dicht. De server laat hem alleen
-- zien wat nodig is om te tellen, en hij schrijft alleen via kantoor_tel_zet.
--
-- LET OP: dat hij met zijn inlog geen ENKELE tabel kan lezen, volgt niet uit deze repo. In de
-- migraties staan ook tabellen zonder rijbeveiliging. Draai daarom op live, voordat de eerste
-- teller erbij komt, supabase/checks/verify_teller_leest_niets.sql (alleen lezen). Staat daar
-- nog LEK, dan gaat dat eerst dicht.
--
-- 1. kantoor_rechten.alleen: hoort dit recht bij iemand zonder lidmaatschap?
-- 2. kantoor_mag_tellen, kantoor_recht_zet en kantoor_tel_slot kennen die persoon nu.
-- 3. Nieuw: kantoor_tel_org (waar telt deze persoon?), kantoor_teller_erbij (alleen de
--    server, na een aangenomen uitnodiging) en kantoor_tel_zet (één regel tellen).
-- 4. Wordt een teller alsnog lid, dan is het weer een gewoon recht dat bij het lidmaatschap
--    hoort. Anders kon hij blijven tellen nadat hij weg is.
-- 5. Het slot weigert nu ook een teruggedraaide telling, en een barcode die niet van de
--    eigenaar komt. Dat geldt ook voor een gewoon lid met het recht om te tellen.
--
-- Eén kolom erbij, met waarde false voor wat er al staat. Voor Admin, Pitmaster en
-- Medewerker verandert er verder niets. Er komt geen enkele RLS-regel bij.
--  Foutcode erbij: WV037 deze telling is teruggedraaid
-- ============================================================================
SET LOCAL lock_timeout = '3s';
DO $$ BEGIN
    IF to_regclass('public.kantoor_rechten') IS NULL OR to_regprocedure('public.kantoor_telling_weg(uuid, uuid)') IS NULL THEN
        RAISE EXCEPTION 'kantoor_teller: eerst kantoor_tellen en kantoor_terugdraaien';
    END IF;
END $$;

ALTER TABLE public.kantoor_rechten ADD COLUMN IF NOT EXISTS alleen BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN public.kantoor_rechten.alleen IS 'true = deze persoon is geen lid en mag alleen dit. false = het recht hoort bij een lidmaatschap en werkt alleen zolang dat actief is.';

-- Een vertrokken medewerker met een oud recht blijft buiten: bij hem is alleen = false.
CREATE OR REPLACE FUNCTION public.kantoor_mag_tellen(p_org UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT public.kantoor_is_eigenaar(p_org) OR EXISTS (
        SELECT 1 FROM public.kantoor_rechten r
         WHERE r.organization_id = p_org AND r.user_id = auth.uid() AND r.recht = 'tellen' AND r.actief
           AND (r.alleen OR EXISTS (SELECT 1 FROM public.organization_members m WHERE m.organization_id = r.organization_id AND m.user_id = r.user_id AND m.status = 'active')))
$$;

-- Voor wie telt deze persoon zonder lid te zijn? Leeg = hij is geen teller.
CREATE OR REPLACE FUNCTION public.kantoor_tel_org() RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    SELECT organization_id FROM public.kantoor_rechten WHERE user_id = auth.uid() AND recht = 'tellen' AND actief AND alleen ORDER BY gezet_at, organization_id LIMIT 1
$$;

-- Iemand nam een uitnodiging om te tellen aan. Alleen de server; p_door is wie hem uitnodigde, en p_sinds
-- wanneer. Uit is uit: is het recht daarna uitgezet, dan geldt die uitnodiging niet meer en is er een nieuwe nodig.
CREATE OR REPLACE FUNCTION public.kantoor_teller_erbij(p_org UUID, p_user UUID, p_door UUID, p_sinds TIMESTAMPTZ) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = p_org AND user_id = p_door AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de eigenaar geeft rechten' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = p_org AND user_id = p_user AND status = 'active') THEN
        RAISE EXCEPTION 'deze persoon is al lid en kan prijzen zien' USING ERRCODE = '23505';
    END IF;
    INSERT INTO public.kantoor_rechten (organization_id, user_id, recht, actief, gezet_door, alleen) VALUES (p_org, p_user, 'tellen', true, p_door, true)
    ON CONFLICT (organization_id, user_id, recht) DO UPDATE SET actief = true, alleen = true, gezet_door = EXCLUDED.gezet_door, gezet_at = now()
     WHERE (kantoor_rechten.actief AND kantoor_rechten.alleen) OR kantoor_rechten.gezet_at < p_sinds;
    IF NOT FOUND THEN RAISE EXCEPTION 'deze uitnodiging geldt niet meer' USING ERRCODE = '42501'; END IF;
END $$;

-- Aan en uit, voor een lid of voor een teller die er al is. Of iemand alleen telt verandert hier nooit.
CREATE OR REPLACE FUNCTION public.kantoor_recht_zet(p_org UUID, p_user UUID, p_recht TEXT, p_actief BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF NOT public.kantoor_is_eigenaar(p_org) THEN RAISE EXCEPTION 'alleen de eigenaar geeft rechten' USING ERRCODE = '42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = p_org AND user_id = p_user)
       AND NOT EXISTS (SELECT 1 FROM public.kantoor_rechten WHERE organization_id = p_org AND user_id = p_user AND recht = p_recht AND alleen) THEN
        RAISE EXCEPTION 'deze persoon hoort niet bij de organisatie' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.kantoor_rechten (organization_id, user_id, recht, actief, gezet_door) VALUES (p_org, p_user, p_recht, p_actief, auth.uid())
    ON CONFLICT (organization_id, user_id, recht) DO UPDATE SET actief = EXCLUDED.actief, gezet_door = EXCLUDED.gezet_door, gezet_at = now();
END $$;

-- Een teller is geen lid. Wordt hij het wel, dan geldt voortaan het lidmaatschap.
CREATE OR REPLACE FUNCTION public.kantoor_teller_wordt_lid() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE public.kantoor_rechten SET alleen = false WHERE organization_id = NEW.organization_id AND user_id = NEW.user_id AND alleen;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS kantoor_teller_wordt_lid ON public.organization_members;
CREATE TRIGGER kantoor_teller_wordt_lid AFTER INSERT OR UPDATE ON public.organization_members
    FOR EACH ROW WHEN (NEW.status = 'active') EXECUTE FUNCTION public.kantoor_teller_wordt_lid();

-- ── Eén regel tellen ────────────────────────────────────────────────────────
-- p_velden: alleen wat er verandert, met de namen van de kolommen. Wie telde en wanneer
-- vult het slot in. Bestaat de levering niet, of is hij van een ander, dan is het antwoord hetzelfde.
CREATE OR REPLACE FUNCTION public.kantoor_tel_zet(p_invoer UUID, p_regel UUID, p_velden JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    c_mag CONSTANT TEXT[] := ARRAY['geteld_dozen', 'geteld_inhoud', 'geteld_los', 'geteld_kapot', 'kapot_foto', 'ontvangen_aantal', 'afwijking', 'afwijking_notitie', 'ean', 'ean_gescand'];
    v_i   public.voorraad_invoer%ROWTYPE;
    v_r   public.voorraad_invoer_regels%ROWTYPE;
    v_n   public.voorraad_invoer_regels%ROWTYPE;
BEGIN
    -- FOR SHARE: terugdraaien of boeken kan niet tussen deze controle en het tellen door.
    SELECT * INTO v_i FROM public.voorraad_invoer WHERE id = p_invoer FOR SHARE;
    IF v_i.id IS NULL OR NOT public.kantoor_mag_tellen(v_i.organization_id) THEN RAISE EXCEPTION 'je mag deze levering niet tellen' USING ERRCODE = '42501'; END IF;
    IF v_i.dossier_id IS NULL THEN RAISE EXCEPTION 'deze ontvangst is niet van het kantoor' USING ERRCODE = 'WV031'; END IF;
    IF v_i.status = 'verworpen' THEN RAISE EXCEPTION 'deze telling is teruggedraaid' USING ERRCODE = 'WV037'; END IF;
    IF v_i.status <> 'concept' THEN RAISE EXCEPTION 'deze levering is al geboekt' USING ERRCODE = 'WV008'; END IF;
    SELECT * INTO v_r FROM public.voorraad_invoer_regels WHERE id = p_regel AND invoer_id = p_invoer AND organization_id = v_i.organization_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'regel niet gevonden' USING ERRCODE = 'P0002'; END IF;
    IF jsonb_typeof(p_velden) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'geen telling' USING ERRCODE = '22023'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_velden) AS k WHERE k <> ALL (c_mag)) THEN
        RAISE EXCEPTION 'op een levering van het kantoor kun je alleen tellen' USING ERRCODE = 'WV031';
    END IF;
    IF p_velden ?| ARRAY['ean', 'ean_gescand'] AND NOT public.kantoor_is_eigenaar(v_i.organization_id) THEN
        RAISE EXCEPTION 'alleen de eigenaar koppelt een barcode' USING ERRCODE = '42501';
    END IF;
    -- Het scherm maakt een link naar deze foto. Alleen een foto uit de map van het tellen: in
    -- dezelfde opslag staan ook andere foto's van het bedrijf.
    IF p_velden ->> 'kapot_foto' IS NOT NULL AND p_velden ->> 'kapot_foto' !~ ('^' || v_i.organization_id || '/kantoor/[0-9a-f-]{36}\.jpg$') THEN
        RAISE EXCEPTION 'dit is geen foto van het tellen' USING ERRCODE = '22023';
    END IF;
    v_n := jsonb_populate_record(v_r, p_velden);
    -- Met deze vlag kijkt kantoor_tel_slot mee, ook al schrijft hier een functie.
    PERFORM set_config('app.kantoor_telt', p_regel::TEXT, true);
    UPDATE public.voorraad_invoer_regels
       SET geteld_dozen = v_n.geteld_dozen, geteld_inhoud = v_n.geteld_inhoud, geteld_los = v_n.geteld_los, geteld_kapot = v_n.geteld_kapot, kapot_foto = v_n.kapot_foto,
           ontvangen_aantal = v_n.ontvangen_aantal, afwijking = v_n.afwijking, afwijking_notitie = v_n.afwijking_notitie, ean = v_n.ean, ean_gescand = v_n.ean_gescand
     WHERE id = p_regel;
    PERFORM set_config('app.kantoor_telt', '', true);
EXCEPTION WHEN integrity_constraint_violation THEN
    -- Postgres zet bij zo'n fout de hele rij in de melding, met de prijs erbij. Die gaat hier niet naar buiten.
    RAISE EXCEPTION 'dit is geen aantal' USING ERRCODE = '22023';
END $$;

-- ── Het slot ────────────────────────────────────────────────────────────────
-- Geldt voor wie zelf ingelogd schrijft, en voor kantoor_tel_zet (die zet app.kantoor_telt). Onze
-- andere functies draaien als eigenaar van de tabel, en de server als service_role; die gaan door.
CREATE OR REPLACE FUNCTION public.kantoor_tel_slot() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    c_tel CONSTANT TEXT[] := ARRAY['geteld_dozen', 'geteld_inhoud', 'geteld_los', 'geteld_kapot', 'kapot_foto', 'ontvangen_aantal', 'afwijking', 'afwijking_notitie', 'afgetikt_at', 'afgetikt_door', 'ean', 'ean_gescand'];
    v_kantoor BOOLEAN;
BEGIN
    IF current_user NOT IN ('authenticated', 'anon') AND COALESCE(current_setting('app.kantoor_telt', true), '') = '' THEN RETURN COALESCE(NEW, OLD); END IF;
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
    IF EXISTS (SELECT 1 FROM public.voorraad_invoer WHERE id = OLD.invoer_id AND status = 'verworpen') THEN
        RAISE EXCEPTION 'deze telling is teruggedraaid' USING ERRCODE = 'WV037';
    END IF;
    -- Hier de rij zelf lezen en niet kantoor_is_eigenaar: die is alleen voor de server. Je eigen rij mag je zien.
    IF (NEW.ean IS DISTINCT FROM OLD.ean OR NEW.ean_gescand IS DISTINCT FROM OLD.ean_gescand)
       AND NOT EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = OLD.organization_id AND user_id = auth.uid() AND status = 'active' AND role = 'Admin') THEN
        RAISE EXCEPTION 'alleen de eigenaar koppelt een barcode' USING ERRCODE = '42501';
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

REVOKE ALL ON FUNCTION public.kantoor_mag_tellen(UUID), public.kantoor_recht_zet(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.kantoor_tel_org(), public.kantoor_tel_zet(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_teller_erbij(UUID, UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.kantoor_teller_wordt_lid(), public.kantoor_tel_slot() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kantoor_tel_org(), public.kantoor_tel_zet(UUID, UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kantoor_teller_erbij(UUID, UUID, UUID, TIMESTAMPTZ) TO service_role;
