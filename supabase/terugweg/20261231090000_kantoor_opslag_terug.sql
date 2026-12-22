-- Terugweg van migratie 20261231090000_kantoor_opslag. Alleen na akkoord van Mathijs.
-- Weigert zodra er post, een taak in het logboek of een besluit is: dat zou verloren gaan.
-- Draai deze vóór de terugweg van oudere kantoormigraties.
BEGIN;
SET LOCAL lock_timeout = '3s';
LOCK TABLE public.kantoor_keuzes, public.kantoor_opdrachten, public.kantoor_post, public.kantoor_logboek IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.kantoor_post) OR EXISTS (SELECT 1 FROM public.kantoor_logboek)
       OR EXISTS (SELECT 1 FROM public.kantoor_keuzes WHERE opdracht_id IS NOT NULL) THEN
        RAISE EXCEPTION 'er is al post, een taak of een besluit: eerst overleggen met Mathijs';
    END IF;
END $$;
DROP TRIGGER kantoor_alleen_functie ON public.kantoor_keuzes;
DROP TRIGGER kantoor_alleen_functie ON public.kantoor_opdrachten;
DROP FUNCTION public.kantoor_besluit_kies(UUID, UUID, INTEGER, TEXT, TEXT), public.kantoor_besluit_teruggelezen(UUID, UUID, BOOLEAN, JSONB),
    public.kantoor_besluit_klaar(UUID, UUID, UUID, JSONB), public.kantoor_besluit_start(UUID, UUID), public.kantoor_besluit_wijzig(UUID, UUID, TEXT, JSONB, TEXT),
    public.kantoor_besluit_vraag(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ), public.kantoor_taak_zet(UUID, UUID, TEXT, TEXT, TEXT, JSONB, JSONB, TEXT, UUID),
    public.kantoor_post_plaats(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, JSONB), public.kantoor_taken_maak(UUID, UUID, JSONB),
    public.kantoor_post_ontvang(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, BOOLEAN, TEXT),
    public.kantoor_besluit_rij(public.kantoor_opdrachten, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, TIMESTAMPTZ),
    public.kantoor_taak_stap(public.kantoor_opdrachten, TEXT, TEXT, JSONB, JSONB, TEXT, UUID),
    public.kantoor_taken_startbaar(UUID, TEXT[]), public.kantoor_taak_pak(UUID, UUID), public.kantoor_taak_mag_starten(public.kantoor_opdrachten),
    public.kantoor_overgang_mag(TEXT, TEXT, TEXT), public.kantoor_alleen_functie();
DROP TABLE public.kantoor_post, public.kantoor_logboek;
-- Het recht om dossiers en bronnen te wissen komt niet terug: dat is de veilige kant.
ALTER TABLE public.kantoor_keuzes DROP CONSTRAINT kantoor_keuze_soort,
    DROP COLUMN opdracht_id, DROP COLUMN versie, DROP COLUMN actie, DROP COLUMN bestemming, DROP COLUMN voorstel, DROP COLUMN waarschuwing,
    DROP COLUMN urgentie, DROP COLUMN uiterlijk, DROP COLUMN reden, DROP COLUMN gekozen_door, DROP COLUMN echt_periode,
    ALTER COLUMN datum SET NOT NULL, ALTER COLUMN positie SET NOT NULL, ALTER COLUMN keten_id SET NOT NULL;
ALTER TABLE public.kantoor_opdrachten DROP COLUMN voorgangers, DROP COLUMN uitvoering, DROP COLUMN uitvoering_at;
COMMIT;
