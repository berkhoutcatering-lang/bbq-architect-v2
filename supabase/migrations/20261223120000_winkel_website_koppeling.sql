-- ════════════════════════════════════════════════════════════════════════════
--  De website koppelen aan de kassa: 80 artikelen die de afhaaltas niet vond
-- ════════════════════════════════════════════════════════════════════════════
--
--  Van de 149 artikelen op de website vond de afhaaltas er 87 niet: de kassa
--  kent ze onder een andere slug, of ze stonden niet open voor de website.
--  Deze wijziging vult alleen website_slug en website_factor, en alleen waar
--  die nog leeg zijn. Geen prijs, geen voorraad, geen vinkje verandert; de
--  kassa merkt er niets van (geen van beide kolommen zit in haar catalogus).
--
--  Elke koppeling is nagekeken op naam en verpakking. Per kilo aan de kassa en
--  per 100 gram op de site: website_factor 0,1 (de app rekent dan 100 gram).
--  NIET gekoppeld, want geen zeker kassa-artikel: pretzelmix en de zes
--  marmelades. Die komen als regel zonder prijs in de bestelling.
--
--  Eerst de app met de kilo-omrekening live, dan pas deze wijziging.
--  Toepassen: met de hand, één keer; nooit db push.
--
--  Terugweg: zet website_slug op NULL en website_factor op 1 voor precies deze
--  slugs (blok onderaan).
BEGIN;

CREATE TEMP TABLE koppeling (kassa_slug TEXT PRIMARY KEY, site_slug TEXT UNIQUE NOT NULL, factor NUMERIC NOT NULL, per TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO koppeling VALUES
    ('baked-milk-caramel-bbfb', 'baked-milk-caramel', 0.1, 'kg'),
    ('hertog-jan-bierkaas-74d1', 'bierkaas', 0.1, 'kg'),
    ('boereneiersalade-2d1b', 'boereneiersalade', 0.1, 'kg'),
    ('hanze-fenegriek-b8ed', 'boerenkaas-fenegriek', 0.1, 'kg'),
    ('mastenbroeker-jong-8809', 'boerenkaas-jong', 0.1, 'kg'),
    ('mastenbroeker-jong-belegen-5968', 'boerenkaas-jong-belegen', 0.1, 'kg'),
    ('oude-kaas-mastenbroeker-mh4m', 'boerenkaas-oud', 0.1, 'kg'),
    ('bretonse-kipsalade-20ba', 'bretonse-kipsalade', 0.1, 'kg'),
    ('brie-de-fleur-60-5be0', 'brie', 0.1, 'kg'),
    ('schoonoords-dippie-6c7d', 'geheime-dip', 0.1, 'kg'),
    ('gran-padano-b0f0', 'grana-padano', 0.1, 'kg'),
    ('olijven-italia-mix-37c7', 'groene-olijven-italiaanse-mix', 0.1, 'kg'),
    ('hollandse-vleessalade-e80c', 'hollandse-vleessalade', 0.1, 'kg'),
    ('hooibloemkaas-469f', 'hooibloemkaas', 0.1, 'kg'),
    ('kip-kerriesalade-140d', 'kip-kerriesalade', 0.1, 'kg'),
    ('komijn-jong-9752', 'komijnekaas-jong', 0.1, 'kg'),
    ('koningsolijven-knoflook-basilicum-99e9', 'koningsolijven-knoflook-basilicum', 0.1, 'kg'),
    ('toverkaas-prei-dip-96b5', 'kruidenkaasdip', 0.1, 'kg'),
    ('tapenade-oude-kaas-b6cf', 'tapenade-oude-kaas', 0.1, 'kg'),
    ('groene-pesto-tapenade-2e3f', 'tapenade-pesto-cashew', 0.1, 'kg'),
    ('tapenade-tomaat-basilicum-6d42', 'tapenade-tomaat-basilicum', 0.1, 'kg'),
    ('olijven-zoet-met-sjalot-999b', 'zoete-olijven-ui', 0.1, 'kg'),
    ('amandelfeest-140-g-bfe6', 'amandelfeest', 1, 'stuk'),
    ('barmix-270-g-ee7e', 'barmix', 1, 'stuk'),
    ('abracadabra', 'beynat-abracadabra-bio', 1, 'stuk'),
    ('cacaotruffel-choco-100-g-913b', 'cacaotruffels', 1, 'stuk'),
    ('cashewnoten-gezouten-150-g-3e5b', 'cashewnoten-gezouten', 1, 'stuk'),
    ('chocoladereep-melk-100-g-48e0', 'chocoladereep-melk', 1, 'stuk'),
    ('chocoladereep-puur-100-g-5c88', 'chocoladereep-puur', 1, 'stuk'),
    ('chocoladereep-wit-100-g-2c81', 'chocoladereep-wit', 1, 'stuk'),
    ('cocktailnoten-140-g-396b', 'cocktailnoten', 1, 'stuk'),
    ('drentsche-notenmix-340-g-3006', 'drentsche-notenmix', 1, 'stuk'),
    ('fudge-karamel-zeezout-180-g-15dc', 'fudge-karamel-zeezout', 1, 'stuk'),
    ('fudge-vanille-180-g-7f02', 'fudge-vanille', 1, 'stuk'),
    ('molkerei-geit-naturel-potje-91f6', 'geitenkaas-naturel', 1, 'stuk'),
    ('lion-noir', 'grand-launay-lion-noir-bio', 1, 'stuk'),
    ('haknougat-120-g-5012', 'haknougat', 1, 'stuk'),
    ('huismix-180-g-5e4f', 'huismix', 1, 'stuk'),
    ('sainte-radegonde-rouge', 'jean-faux-sainte-radegonde-rouge-bio', 1, 'stuk'),
    ('kaasbollen-90-g-0b28', 'kaasbollen', 1, 'stuk'),
    ('kwint-mafkees', 'kwint-mafkees', 1, 'stuk'),
    ('la-pinturera-garnacha-blanca', 'la-pinturera-garnacha-blanca', 1, 'stuk'),
    ('pinot-noir-lenne', 'lenne-pinot-noir', 1, 'stuk'),
    ('locus-falanghina', 'locus-falanghina', 1, 'stuk'),
    ('bourgogne-aligote', 'loichet-bourgogne-aligote-bio', 1, 'stuk'),
    ('grande-cuvee-brut', 'louis-de-grenelle-grande-cuvee-brut', 1, 'stuk'),
    ('macadamiamix-gezouten-140-g-367e', 'macadamiamix-gezouten', 1, 'stuk'),
    ('oranje-notenmix-220-g-30f9', 'oranje-notenmix', 1, 'stuk'),
    ('cava-rosado-brut', 'oriol-rossell-cava-rosado-brut-bio', 1, 'stuk'),
    ('pesto-sticks-70-g-78e0', 'pesto-sticks', 1, 'stuk'),
    ('pindarotsen-melk-140-g-c9af', 'pindarotsen-melk', 1, 'stuk'),
    ('pindarotsen-puur-140-g-27d2', 'pindarotsen-puur', 1, 'stuk'),
    ('pindarotsen-wit-140-g-f169', 'pindarotsen-wit', 1, 'stuk'),
    ('ratjetoe-140-g-bd41', 'ratjetoe', 1, 'stuk'),
    ('riceballs-choco-gemengd-130-g-9c4d', 'riceballs-choco', 1, 'stuk'),
    ('lar-de-sotomayor-rioja-blanco', 'rioja-blanco-lar-de-sotomayor', 1, 'stuk'),
    ('lar-de-sotomayor-rioja-gran-reserva', 'rioja-gran-reserva-lar-de-sotomayor', 1, 'stuk'),
    ('roeg-olde-meindert', 'roeg-olde-meindert', 1, 'stuk'),
    ('roeg-quadruppeltje-winkel', 'roeg-quadruppeltje', 1, 'stuk'),
    ('serradayres-reserva-tinto', 'serradayres-reserva-tinto', 1, 'stuk'),
    ('sporthaver-180-g-a49d', 'sporthaver', 1, 'stuk'),
    ('stoere-vrouwenmix-130-g-ff8e', 'stoere-vrouwenmix', 1, 'stuk'),
    ('studentenhaver-naturel-200-g-12f2', 'studentenhaver-naturel', 1, 'stuk'),
    ('suikerpinda-s-180-g-c15b', 'suikerpindas', 1, 'stuk'),
    ('sushi-cheese-80-g-7138', 'sushi-cheese', 1, 'stuk'),
    ('les-novices-faugeres', 'sylva-plana-les-novices-faugeres-bio', 1, 'stuk'),
    ('bombino-spumante-brut-millesimato', 'teanum-bombino-spumante-brut', 1, 'stuk'),
    ('ma-roat-valpolicella-ripasso', 'tezza-ma-roat-ripasso-bio', 1, 'stuk'),
    ('ripasso-valpantena-superiore', 'tezza-ripasso-valpantena-superiore-bio', 1, 'stuk'),
    ('vrolijcke-joncker-blonde', 'vrolijcke-joncker-blonde', 1, 'stuk'),
    ('vrolijcke-joncker-edele', 'vrolijcke-joncker-edele', 1, 'stuk'),
    ('vrolijcke-joncker-gulle', 'vrolijcke-joncker-gulle', 1, 'stuk'),
    ('vrolijcke-joncker-koppige', 'vrolijcke-joncker-koppige', 1, 'stuk'),
    ('vrolijcke-joncker-malle', 'vrolijcke-joncker-malle', 1, 'stuk'),
    ('vrolijcke-joncker-nuchtere', 'vrolijcke-joncker-nuchtere', 1, 'stuk'),
    ('vrolijcke-joncker-rode', 'vrolijcke-joncker-rode', 1, 'stuk'),
    ('vrolijcke-joncker-stoute', 'vrolijcke-joncker-stoute', 1, 'stuk'),
    ('vrolijcke-joncker-zwarte', 'vrolijcke-joncker-zwarte', 1, 'stuk'),
    ('wilde-mannenmix-120-g-c7de', 'wilde-mannenmix', 1, 'stuk'),
    ('zeistermix-220-g-9354', 'zeistermix', 1, 'stuk');

DO $$
DECLARE
    v_org UUID;
    v_n   INTEGER;
BEGIN
    SELECT id INTO STRICT v_org FROM public.organizations WHERE slug = 'hop-en-bites';

    /* Alles of niets: is er een artikel weg, uit, al gekoppeld of van eenheid veranderd, dan stopt het hier. */
    SELECT count(*) INTO v_n
      FROM koppeling k
      JOIN public.winkel_artikelen a ON a.organization_id = v_org AND a.slug = k.kassa_slug
     WHERE a.actief AND a.website_slug IS NULL AND a.website_factor = 1 AND a.verkoop_per = k.per AND a.prijs_cents IS NOT NULL;
    IF v_n <> 80 THEN
        RAISE EXCEPTION 'winkel_website_koppeling: % van 80 artikelen passen nog; niets gewijzigd', v_n;
    END IF;

    UPDATE public.winkel_artikelen a
       SET website_slug = k.site_slug, website_factor = k.factor
      FROM koppeling k
     WHERE a.organization_id = v_org AND a.slug = k.kassa_slug;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 80 THEN
        RAISE EXCEPTION 'winkel_website_koppeling: % rijen geraakt, 80 verwacht', v_n;
    END IF;
END $$;

COMMIT;

-- ── Terugweg (met de hand) ──────────────────────────────────────────────────
-- UPDATE public.winkel_artikelen SET website_slug = NULL, website_factor = 1
--  WHERE organization_id = (SELECT id FROM public.organizations WHERE slug = 'hop-en-bites')
--    AND website_slug IN ('baked-milk-caramel', 'bierkaas', 'boereneiersalade', 'boerenkaas-fenegriek', 'boerenkaas-jong', 'boerenkaas-jong-belegen', 'boerenkaas-oud', 'bretonse-kipsalade', 'brie', 'geheime-dip', 'grana-padano', 'groene-olijven-italiaanse-mix', 'hollandse-vleessalade', 'hooibloemkaas', 'kip-kerriesalade', 'komijnekaas-jong', 'koningsolijven-knoflook-basilicum', 'kruidenkaasdip', 'tapenade-oude-kaas', 'tapenade-pesto-cashew', 'tapenade-tomaat-basilicum', 'zoete-olijven-ui', 'amandelfeest', 'barmix', 'beynat-abracadabra-bio', 'cacaotruffels', 'cashewnoten-gezouten', 'chocoladereep-melk', 'chocoladereep-puur', 'chocoladereep-wit', 'cocktailnoten', 'drentsche-notenmix', 'fudge-karamel-zeezout', 'fudge-vanille', 'geitenkaas-naturel', 'grand-launay-lion-noir-bio', 'haknougat', 'huismix', 'jean-faux-sainte-radegonde-rouge-bio', 'kaasbollen', 'kwint-mafkees', 'la-pinturera-garnacha-blanca', 'lenne-pinot-noir', 'locus-falanghina', 'loichet-bourgogne-aligote-bio', 'louis-de-grenelle-grande-cuvee-brut', 'macadamiamix-gezouten', 'oranje-notenmix', 'oriol-rossell-cava-rosado-brut-bio', 'pesto-sticks', 'pindarotsen-melk', 'pindarotsen-puur', 'pindarotsen-wit', 'ratjetoe', 'riceballs-choco', 'rioja-blanco-lar-de-sotomayor', 'rioja-gran-reserva-lar-de-sotomayor', 'roeg-olde-meindert', 'roeg-quadruppeltje', 'serradayres-reserva-tinto', 'sporthaver', 'stoere-vrouwenmix', 'studentenhaver-naturel', 'suikerpindas', 'sushi-cheese', 'sylva-plana-les-novices-faugeres-bio', 'teanum-bombino-spumante-brut', 'tezza-ma-roat-ripasso-bio', 'tezza-ripasso-valpantena-superiore-bio', 'vrolijcke-joncker-blonde', 'vrolijcke-joncker-edele', 'vrolijcke-joncker-gulle', 'vrolijcke-joncker-koppige', 'vrolijcke-joncker-malle', 'vrolijcke-joncker-nuchtere', 'vrolijcke-joncker-rode', 'vrolijcke-joncker-stoute', 'vrolijcke-joncker-zwarte', 'wilde-mannenmix', 'zeistermix');
