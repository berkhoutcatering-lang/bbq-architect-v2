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
--  Gevuld alleen wat zeker hetzelfde is (zelfde naam, per stuk, zelfde prijs
--  op de site): Roomschijf en Zigeunerschijf. De rest vult Mathijs in, bij het
--  artikel in Webshop → Artikelen (veld "Slug op de website").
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
    ADD COLUMN website_slug TEXT CHECK (website_slug IS NULL OR website_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
CREATE UNIQUE INDEX winkel_artikelen_website_slug_uniek
    ON public.winkel_artikelen (organization_id, website_slug) WHERE website_slug IS NOT NULL;
COMMENT ON COLUMN public.winkel_artikelen.website_slug IS
    'De slug waaronder de website dit artikel verkoopt, als die anders is dan slug (kassa-import met achtervoegsel). Uniek per organisatie; leeg = slug.';

-- Zeker hetzelfde: zelfde naam, per stuk, € 1,75 op de site en aan de kassa.
UPDATE public.winkel_artikelen a
   SET website_slug = v.site
  FROM (VALUES ('roomschijf-7795', 'roomschijf'), ('zigeunerschijf-2b9c', 'zigeunerschijf')) AS v(kassa, site)
 WHERE a.slug = v.kassa
   AND a.verkoop_per = 'stuk' AND a.prijs_cents = 175
   AND NOT EXISTS (SELECT 1 FROM public.winkel_artikelen b WHERE b.organization_id = a.organization_id AND b.slug = v.site);

COMMIT;
