-- Terugweg van migratie 20270101090000_kantoor_tellen. Alleen na akkoord van Mathijs.
-- Weigert zodra er een koppeling, een recht of een telling is: dat zou verloren gaan.
-- Leveringen die klaarstaan blijven staan; het slot erop gaat eraf.
BEGIN;
SET LOCAL lock_timeout = '3s';
LOCK TABLE public.voorraad_invoer, public.voorraad_invoer_regels, public.kantoor_artikelkoppelingen, public.kantoor_rechten IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.kantoor_artikelkoppelingen) OR EXISTS (SELECT 1 FROM public.kantoor_rechten)
       OR EXISTS (SELECT 1 FROM public.voorraad_invoer_regels WHERE geteld_dozen IS NOT NULL OR geteld_inhoud IS NOT NULL OR geteld_los IS NOT NULL OR geteld_kapot IS NOT NULL OR kapot_foto IS NOT NULL) THEN
        RAISE EXCEPTION 'er is al gekoppeld of geteld: eerst overleggen met Mathijs';
    END IF;
END $$;
DROP TRIGGER kantoor_tel_slot ON public.voorraad_invoer;
DROP TRIGGER kantoor_tel_slot ON public.voorraad_invoer_regels;
DROP FUNCTION public.kantoor_koppeling_zet(UUID, UUID, UUID, NUMERIC), public.kantoor_telling_klaarzetten(UUID, UUID, UUID, TEXT, DATE, INTEGER, JSONB),
    public.kantoor_artikelsleutel(TEXT, TEXT, TEXT), public.kantoor_tel_slot(), public.kantoor_is_levering(UUID), public.kantoor_recht_zet(UUID, UUID, TEXT, BOOLEAN), public.kantoor_mag_tellen(UUID);
DROP TABLE public.kantoor_artikelkoppelingen, public.kantoor_rechten;
ALTER TABLE public.voorraad_invoer_regels DROP COLUMN geteld_dozen, DROP COLUMN geteld_inhoud, DROP COLUMN geteld_los, DROP COLUMN geteld_kapot, DROP COLUMN kapot_foto;
COMMIT;
