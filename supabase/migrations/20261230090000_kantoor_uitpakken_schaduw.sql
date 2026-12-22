-- ============================================================================
-- Agentenkantoor: "Klaar" op het uitpakscherm boekt niets in schaduw.
-- Besluit Mathijs 22-12-2026. Bouwt voort op 20261229090000_kantoor_een_stand.
--
-- Alleen draaien na akkoord van Mathijs. Terugweg:
-- supabase/terugweg/20261230090000_kantoor_uitpakken_schaduw_terug.sql
--
-- Een levering uit het kantoor (met een ketting) wordt alleen geboekt als:
--   1. de soort 'levering' nu op echt staat;
--   2. de levering binnenkwam in diezelfde echt-periode. Wat in schaduw
--      binnenkwam (en misschien al met de hand geboekt is), wordt nooit alsnog
--      geboekt, ook niet na uit en weer aan;
--   3. haar ketting als echt begonnen is.
-- Anders gaat de hele boeking terug: geen voorraad, geen product, geen barcode.
-- Een gewone ontvangst zonder ketting verandert niet.
--
-- Erbij: twee lege kolommen en twee triggers. Raakt geen bestaande functie en
-- verandert geen bestaande gegevens.
-- ============================================================================

-- Het moment waarop de schakelaar op echt ging; leeg op schaduw. De database zet hem zelf.
-- (Niet de bestaande kolom echt_sinds: dat is een datum, en die blijft zoals hij is.)
ALTER TABLE public.kantoor_kettingsoorten ADD COLUMN IF NOT EXISTS echt_periode TIMESTAMPTZ;
-- De echt-periode waarin de levering binnenkwam; leeg = in schaduw, of geen kantoor.
ALTER TABLE public.voorraad_invoer ADD COLUMN IF NOT EXISTS kantoor_echt_periode TIMESTAMPTZ;

-- Bestond er al een kolom met deze naam maar een ander type, dan stoppen.
DO $$ BEGIN
    IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'timestamp with time zone'
         AND (table_name, column_name) IN (('kantoor_kettingsoorten', 'echt_periode'), ('voorraad_invoer', 'kantoor_echt_periode'))) <> 2 THEN
        RAISE EXCEPTION 'kolom echt_periode heeft een ander type dan verwacht';
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.kantoor_soort_sinds() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NEW.modus IS DISTINCT FROM 'echt' THEN
        NEW.echt_periode := NULL;
    ELSIF TG_OP = 'INSERT' OR OLD.modus IS DISTINCT FROM 'echt' OR OLD.soort <> NEW.soort THEN
        NEW.echt_periode := clock_timestamp();
    ELSE
        NEW.echt_periode := OLD.echt_periode;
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

REVOKE ALL ON FUNCTION public.kantoor_soort_sinds() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_uitpak_slot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS kantoor_soort_sinds ON public.kantoor_kettingsoorten;
CREATE TRIGGER kantoor_soort_sinds BEFORE INSERT OR UPDATE ON public.kantoor_kettingsoorten
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_soort_sinds();
DROP TRIGGER IF EXISTS kantoor_uitpak_slot ON public.voorraad_invoer;
CREATE TRIGGER kantoor_uitpak_slot BEFORE INSERT OR UPDATE ON public.voorraad_invoer
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_uitpak_slot();
