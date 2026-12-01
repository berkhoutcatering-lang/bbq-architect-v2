-- ════════════════════════════════════════════════════════════════════════════
--  Voorraad aan: de slug van de website naast de slug van de kassa
--  Plan: docs/voorraad-bouwplan.md §6.5
-- ════════════════════════════════════════════════════════════════════════════
--
--  De website (hopbites.nl) verkoopt 183 artikelen onder haar eigen slugs. De
--  kassa-import maakte slugs met een achtervoegsel (`roomschijf-7795`), en een
--  deel staat aan de kassa per kilo terwijl de site per stuk of per 100 gram
--  verkoopt. winkel_artikelen.website_slug zegt: dit artikel is wat de site
--  onder deze slug verkoopt. De afhaaltas en GET …/beschikbaarheid zoeken eerst
--  hierop, dan op slug. Leeg = de slug zelf.
--
--  winkel_artikelen.website_factor zegt hoeveel van dit artikel één eenheid op
--  de site is (de site verkoopt per 4, of een bakje van ± 500 g, de kassa per
--  stuk of per 100 gram). De afhaaltas rekent ermee; de beschikbaarheid ook.
--
--  Gevuld alleen waar naam en eenheid passen (zie de VALUES hieronder). De rest
--  vult Mathijs in, bij het artikel in Webshop → Artikelen.
--
--  Additief. Toepassen: met de hand, één keer, in BEGIN/COMMIT; nooit db push.
BEGIN;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'winkel_artikelen' AND column_name = 'website_slug') THEN
        RAISE EXCEPTION 'winkel_website_slug: deze migratie is al gedraaid';
    END IF;
END $$;

ALTER TABLE public.winkel_artikelen
    ADD COLUMN website_slug TEXT CHECK (website_slug IS NULL OR website_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    ADD COLUMN website_factor NUMERIC NOT NULL DEFAULT 1 CHECK (website_factor > 0 AND website_factor <= 1000);
CREATE UNIQUE INDEX winkel_artikelen_website_slug_uniek
    ON public.winkel_artikelen (organization_id, website_slug) WHERE website_slug IS NOT NULL;
COMMENT ON COLUMN public.winkel_artikelen.website_slug IS
    'De slug waaronder de website dit artikel verkoopt, als die anders is dan slug (kassa-import met achtervoegsel). Uniek per organisatie; leeg = slug.';
COMMENT ON COLUMN public.winkel_artikelen.website_factor IS
    'Hoeveel van dit artikel één eenheid op de website is: per 4 = 4 × per stuk; een bakje van ± 250 g = 2,5 × per 100 gram. Standaard 1.';

-- Gevuld uit de verpakkingen van de site (lib/content/vlees.ts, VERPAKKINGEN, 1 dec 2026), alleen waar de
-- eenheid aan de kassa past: "per stuk" bij "per N", "per 100 gram" bij een bakje van ± G gram (factor G/100),
-- "per verpakking van 500 gram" bij een zakje van 500 gram. Het gewicht van een bakje is wat de site de klant
-- belooft (± G gram); bij het afhalen geldt het etiket.
UPDATE public.winkel_artikelen a
   SET website_slug = v.site, website_factor = v.factor
  FROM (VALUES
        -- per stuk ↔ per 4 of per 2
        ('slavink', NULL, 4, 'per stuk'), ('katenvlinder', NULL, 4, 'per stuk'), ('metschijf', NULL, 4, 'per stuk'),
        ('varkenssaucijs', NULL, 4, 'per stuk'), ('gehaktbal', NULL, 2, 'per stuk'),
        ('roomschijf-7795', 'roomschijf', 4, 'per stuk'), ('zigeunerschijf-2b9c', 'zigeunerschijf', 4, 'per stuk'),
        -- per 100 gram ↔ bakje van ± G gram
        ('entrecote', NULL, 2.5, 'per 100 gram'), ('rib-eye', NULL, 2.5, 'per 100 gram'), ('kogelbiefstuk', NULL, 2.5, 'per 100 gram'),
        ('haasbiefstuk', NULL, 1.7, 'per 100 gram'), ('sucadelap', NULL, 3, 'per 100 gram'), ('rolladelapjes', NULL, 7, 'per 100 gram'),
        ('schnitzel-gepaneerd', NULL, 5.75, 'per 100 gram'), ('speklap-zonder-zwoerd', NULL, 5, 'per 100 gram'),
        ('houthakkerssteak', NULL, 4, 'per 100 gram'), ('varkenshaas', NULL, 3, 'per 100 gram'), ('verse-worst-grof', NULL, 2.8, 'per 100 gram'),
        ('scharrelkipfilet', NULL, 5, 'per 100 gram'), ('scharrelkip-schnitzel', NULL, 3.5, 'per 100 gram'),
        ('half-om-half-gehakt', NULL, 5, 'per 100 gram'), ('grillworst-ham-kaas', NULL, 5, 'per 100 gram'), ('boerenachterham', NULL, 5, 'per 100 gram'),
        ('cowboyvlees-6eb4', 'cowboyvlees', 5, 'per 100 gram'), ('javaanse-bites-294b', 'javaanse-bites', 5, 'per 100 gram'),
        ('gebraden-rosbief-17e6', 'gebraden-rosbief', 5, 'per 100 gram'), ('speenvarken-5247', 'speenvarken', 5, 'per 100 gram'),
        ('kipfilet-indiana-9c87', 'kipfilet-indiana', 3.2, 'per 100 gram')
       ) AS v(kassa, site, factor, eenheid)
 WHERE a.slug = v.kassa
   AND a.eenheid = v.eenheid AND a.verkoop_per = 'stuk'
   AND (v.site IS NULL OR NOT EXISTS (SELECT 1 FROM public.winkel_artikelen b WHERE b.organization_id = a.organization_id AND b.slug = v.site));

COMMIT;
