-- ============================================================================
-- Agentenkantoor: één plek voor schaduw of echt.
--
-- NIET LIVE. Alleen draaien na akkoord van Mathijs. Terugweg:
-- supabase/terugweg/20261229090000_kantoor_een_stand_terug.sql
--
-- De hoofdschakelaar is kantoor_kettingsoorten.modus. Kettingen en dossiers
-- hebben hun eigen kolom modus. Deze migratie zorgt dat die kolom nooit op
-- echt kan staan terwijl de schakelaar op schaduw staat:
--   1. Nieuw werk begint in schaduw als de schakelaar op schaduw staat.
--   2. Iets op echt zetten terwijl de schakelaar op schaduw staat, wordt geweigerd.
--   3. Gaat de schakelaar naar schaduw (of verdwijnt de soort), dan gaat alles
--      wat loopt mee. Terug naar echt zet niets vanzelf weer op echt.
-- Dossiers luisteren naar de soort 'levering'. De boekfunctie
-- (kantoor_ontvangst_boek_v2) weigert al bij een dossier op schaduw en hoeft
-- dus niet te veranderen.
--
-- Eén bestaande rij verandert: de testketting van 20 december die nog op echt
-- staat, gaat naar schaduw. Verder komt er één soort bij ('levering', schaduw).
-- ============================================================================

INSERT INTO public.kantoor_kettingsoorten (soort, notitie)
VALUES ('levering', 'Van factuur tot telling: dossiers en het boeken van een levering')
ON CONFLICT (soort) DO NOTHING;

CREATE OR REPLACE FUNCTION public.kantoor_stand_bewaak() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_soort TEXT := CASE WHEN TG_TABLE_NAME = 'kantoor_dossiers' THEN 'levering' ELSE NEW.soort END;
BEGIN
    IF NEW.modus IS DISTINCT FROM 'echt' THEN RETURN NEW; END IF;
    -- FOR SHARE: de schakelaar kan niet omgaan tussen deze controle en het vastleggen.
    PERFORM 1 FROM public.kantoor_kettingsoorten WHERE soort = v_soort AND modus = 'echt' FOR SHARE;
    IF FOUND THEN RETURN NEW; END IF;
    IF TG_OP = 'INSERT' THEN
        NEW.modus := 'schaduw';
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'de soort % staat op schaduw: dit kan niet op echt', v_soort USING ERRCODE = 'WV032';
END $$;

CREATE OR REPLACE FUNCTION public.kantoor_stand_volg() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.modus = 'echt' AND NEW.soort = OLD.soort THEN RETURN NULL; END IF;
    END IF;
    UPDATE public.kantoor_ketens SET modus = 'schaduw' WHERE soort = OLD.soort AND modus = 'echt';
    IF OLD.soort = 'levering' THEN
        UPDATE public.kantoor_dossiers SET modus = 'schaduw' WHERE modus = 'echt';
    END IF;
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.kantoor_stand_bewaak() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kantoor_stand_volg() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS kantoor_stand_bewaak ON public.kantoor_ketens;
CREATE TRIGGER kantoor_stand_bewaak BEFORE INSERT OR UPDATE OF modus, soort ON public.kantoor_ketens
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_stand_bewaak();
DROP TRIGGER IF EXISTS kantoor_stand_bewaak ON public.kantoor_dossiers;
CREATE TRIGGER kantoor_stand_bewaak BEFORE INSERT OR UPDATE OF modus ON public.kantoor_dossiers
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_stand_bewaak();
DROP TRIGGER IF EXISTS kantoor_stand_volg ON public.kantoor_kettingsoorten;
CREATE TRIGGER kantoor_stand_volg AFTER UPDATE OR DELETE ON public.kantoor_kettingsoorten
    FOR EACH ROW EXECUTE FUNCTION public.kantoor_stand_volg();

-- Wat nu nog op echt staat zonder dat de schakelaar op echt staat, gaat naar schaduw.
UPDATE public.kantoor_ketens k SET modus = 'schaduw'
 WHERE k.modus = 'echt' AND NOT EXISTS (SELECT 1 FROM public.kantoor_kettingsoorten s WHERE s.soort = k.soort AND s.modus = 'echt');
UPDATE public.kantoor_dossiers SET modus = 'schaduw'
 WHERE modus = 'echt' AND NOT EXISTS (SELECT 1 FROM public.kantoor_kettingsoorten s WHERE s.soort = 'levering' AND s.modus = 'echt');
