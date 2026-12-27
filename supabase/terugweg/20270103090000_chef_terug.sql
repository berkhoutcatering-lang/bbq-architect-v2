-- Terugweg van migratie 20270103090000_chef. Alleen na akkoord van Mathijs.
-- Weigert zodra er iets echts in staat (een vaste versie, partij, weging, verwachting, melding, oordeel of besluit): dat zou verloren gaan.
-- Bronnen en oefenwerk tellen niet: die zijn opnieuw te maken.
BEGIN;
SET LOCAL lock_timeout = '3s';
LOCK TABLE public.chef_metingen, public.chef_beoordelingen, public.chef_besluiten, public.chef_controles, public.chef_proeven, public.chef_versies, public.chef_runs, public.chef_voorspellingen, public.chef_afwijkingen, public.chef_standen IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.chef_metingen WHERE NOT is_fictief) OR EXISTS (SELECT 1 FROM public.chef_controles)
       OR EXISTS (SELECT 1 FROM public.chef_versies WHERE status = 'vastgelegd') OR EXISTS (SELECT 1 FROM public.chef_runs WHERE NOT is_fictief) OR EXISTS (SELECT 1 FROM public.chef_standen)
       OR EXISTS (SELECT 1 FROM public.chef_afwijkingen a JOIN public.chef_runs r ON r.id = a.run_id WHERE NOT r.is_fictief)
       OR EXISTS (SELECT 1 FROM public.chef_voorspellingen v JOIN public.chef_proeven p ON p.id = v.proef_id WHERE NOT p.is_fictief)
       OR EXISTS (SELECT 1 FROM public.chef_beoordelingen b JOIN public.chef_proeven p ON p.id = b.proef_id WHERE NOT p.is_fictief)
       OR EXISTS (SELECT 1 FROM public.chef_besluiten b LEFT JOIN public.chef_proeven p ON p.id = b.proef_id WHERE NOT coalesce(p.is_fictief, false)) THEN
        RAISE EXCEPTION 'er staat al echt werk in het chefdossier: eerst overleggen met Mathijs';
    END IF;
END $$;
DROP FUNCTION public.chef_porties_maken(UUID, UUID, JSONB, UUID);
DROP TABLE public.chef_vragen, public.chef_beweringen, public.chef_passages, public.chef_bronnen, public.chef_afwijkingen, public.chef_controles, public.chef_standen, public.chef_besluiten,
    public.chef_beoordelingen, public.chef_voorspellingen, public.chef_metingen, public.chef_afstamming, public.chef_sleutels, public.chef_porties, public.chef_varianten, public.chef_proeven,
    public.chef_runs, public.chef_versieregels, public.chef_versies, public.chef_producten;
DO $$ DECLARE f RECORD; BEGIN
    FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN
        ('chef_org_weg','chef_vast','chef_stempel','chef_product_bewaken','chef_versie_bewaken','chef_versieregel_bewaken','chef_run_bewaken','chef_proef_dicht','chef_proef_bewaken','chef_variant_bewaken','chef_portie_bewaken','chef_meting_bewaken',
         'chef_afstamming_bewaken','chef_voorspelling_bewaken','chef_beoordeling_bewaken','chef_besluit_bewaken','chef_besluit_na','chef_stand_bewaken','chef_controle_bewaken','chef_afwijking_bewaken','chef_vraag_bewaken',
         'chef_mijn','chef_sleutel','chef_presentatie','chef_zoek') LOOP
        EXECUTE format('DROP FUNCTION %s', f.sig);
    END LOOP;
END $$;
COMMIT;
