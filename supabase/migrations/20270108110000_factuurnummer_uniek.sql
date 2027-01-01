-- ════════════════════════════════════════════════════════════════════════════
--  Een factuurnummer bestaat maar één keer per bedrijf.
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--  Alleen toevoegen: één regel. Staat er al een dubbel nummer, dan stopt hij en verandert er niets.
--  De code werkt ook zonder: die controleert het nummer zelf. Deze regel vangt twee toestellen die precies
--  tegelijk opslaan. Offertes hebben deze regel al (offertes_org_nummer_unique).
--  Terugweg: supabase/terugweg/20270108110000_factuurnummer_uniek_terug.sql
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.facturen WHERE nummer IS NOT NULL GROUP BY organization_id, nummer HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'factuurnummer_uniek: er staat al een dubbel factuurnummer in; eerst dat oplossen';
    END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS facturen_org_nummer_unique ON public.facturen (organization_id, nummer);
