-- ============================================================================
-- Agentenkantoor: "Klaar" op het uitpakscherm boekt niets in schaduw.
-- Besluit Mathijs 22-12-2026. Bouwt voort op 20261229090000_kantoor_een_stand.
--
-- Alleen draaien na akkoord van Mathijs. Terugweg:
-- supabase/terugweg/20261230090000_kantoor_uitpakken_schaduw_terug.sql
--
-- Een levering uit het kantoor (met een ketting) wordt alleen geboekt als de
-- soort 'levering' op echt staat én haar ketting als echt begonnen is. Anders
-- gaat de hele boeking terug: geen voorraad, geen product, geen barcode.
-- Een levering met een dossier heeft al haar eigen slot (kantoor_invoer_slot).
-- Een gewone ontvangst zonder ketting verandert niet.
--
-- Raakt geen enkele bestaande rij, functie of tabel: alleen één trigger erbij.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.kantoor_uitpak_slot() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_ketting UUID := NEW.ketting_id;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        v_ketting := COALESCE(OLD.ketting_id, NEW.ketting_id);
        -- De ketting eraf halen zou het slot openen. Wordt de ketting zelf opgeruimd, dan mag het.
        IF NEW.ketting_id IS DISTINCT FROM OLD.ketting_id AND OLD.ketting_id IS NOT NULL AND auth.uid() IS NOT NULL
           AND EXISTS (SELECT 1 FROM public.kantoor_ketens WHERE id = OLD.ketting_id) THEN
            RAISE EXCEPTION 'een levering blijft bij haar ketting' USING ERRCODE = 'WV031';
        END IF;
        IF OLD.status = 'geboekt' THEN RETURN NEW; END IF;
    END IF;
    IF NEW.status IS DISTINCT FROM 'geboekt' OR v_ketting IS NULL OR NEW.dossier_id IS NOT NULL THEN RETURN NEW; END IF;
    -- FOR SHARE: de stand kan niet omgaan tussen deze controle en het vastleggen.
    PERFORM 1 FROM public.kantoor_kettingsoorten WHERE soort = 'levering' AND modus = 'echt' FOR SHARE;
    IF FOUND THEN
        PERFORM 1 FROM public.kantoor_ketens WHERE id = v_ketting AND modus = 'echt' FOR SHARE;
        IF FOUND THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION 'Het kantoor kijkt nu alleen mee: de voorraad is niet veranderd.' USING ERRCODE = 'WV033';
END $$;

REVOKE ALL ON FUNCTION public.kantoor_uitpak_slot() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS kantoor_uitpak_slot ON public.voorraad_invoer;
CREATE TRIGGER kantoor_uitpak_slot BEFORE INSERT OR UPDATE ON public.voorraad_invoer
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_uitpak_slot();
