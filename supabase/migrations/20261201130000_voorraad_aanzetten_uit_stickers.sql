-- ════════════════════════════════════════════════════════════════════════════
--  Voorraad aan: de voorraad komt uit de scans — HET AANZETTEN
--  Plan: docs/voorraad-bouwplan.md §6.4 · Test: supabase/tests/voorraad_aanzetten_uit_stickers.sql
-- ════════════════════════════════════════════════════════════════════════════
--
--  ⚠ NIET DRAAIEN ZONDER EEN JA VAN MATHIJS. Dit is de schakelaar: hierna
--    boekt de winkel echt, en staat de winkelvoorraad "aan" (de eerste regel
--    in het logboek). Eerst 20261201120000 (de meldingsoort).
--
--  Mathijs, 1 december 2026: "nee moet dus per scan, ik weeg een blokje kaas
--  en ga stickeren, dan voegt de toonbank dat toe aan de bbq architect, als de
--  bestelling van veerbeek binnenkomt moet ik ze allemaal scannen, dan weet de
--  site plus bbq architect de voorraad".
--
--  Wat dit doet
--    1. "Sticker is de ontvangst" (winkel_producten.binnen_per_sticker) aan
--       voor elk product waar al eens een sticker voor is gedrukt. Vanaf dan
--       zet elke nieuwe sticker dat ene stuk met zijn gewicht erbij
--       (toonbank_verwerk_sticker, 20261103120000). Ook kaas: het blokje dat
--       gewogen en gestickerd wordt, is wat er in de winkel ligt. Boek de hele
--       kaas dan niet óók nog via Ontvangst, anders telt hij dubbel.
--    2. De start: per product dat nog niet wordt bijgehouden, een telling met
--       wat er nu gestickerd in de winkel ligt (winkel_stuks, status
--       op_voorraad): de som van de gewichten (gram) of het aantal stuks. Niets
--       geschat: alleen wat gescand is. Op 1 december waren dat 204 stuks bij 14
--       producten (140 kaas, 64 overig).
--    Veerbeek-pakjes (prijscode 21…) hoeven niets: die tellen al per pakje in
--    winkel_stuks, en de site en de afhaaltas kijken daar nu naar.
--
--  Idempotent: een product dat al wordt bijgehouden krijgt geen tweede start;
--  de sleutel `start-stickers:{product}` houdt een tweede keer tegen.
--  Toepassen: met de hand, één keer, in BEGIN/COMMIT; nooit db push.

BEGIN;

-- ── 0. Pre-flight ───────────────────────────────────────────────────────────
DO $$
BEGIN
    IF to_regprocedure('public.winkel_muteer_voorraad(uuid, uuid, text, numeric, text, text, bigint, bigint, date, integer, uuid, text, integer, bigint, uuid, timestamptz, bigint)') IS NULL THEN
        RAISE EXCEPTION 'voorraad_aanzetten: winkel_muteer_voorraad heeft niet de vorm van 20261028160000; eerst vergelijken';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'winkel_stuks' AND column_name = 'bron')
       OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'winkel_producten' AND column_name = 'binnen_per_sticker') THEN
        RAISE EXCEPTION 'voorraad_aanzetten: eerst 20261103120000_winkel_stuks en 20261118130000_winkel_prijscode';
    END IF;
    IF EXISTS (SELECT 1 FROM public.winkel_stuks WHERE bron = 'sticker' AND status = 'op_voorraad' AND gewicht_g IS NULL) THEN
        RAISE EXCEPTION 'voorraad_aanzetten: er ligt een sticker zonder gewicht; eerst nakijken';
    END IF;
END $$;

-- ── 1. Sticker is de ontvangst ──────────────────────────────────────────────
UPDATE public.winkel_producten p
   SET binnen_per_sticker = true
 WHERE NOT p.binnen_per_sticker
   AND EXISTS (SELECT 1 FROM public.winkel_stuks s WHERE s.winkel_product_id = p.id AND s.bron = 'sticker');

-- ── 2. De start: wat er gestickerd ligt ─────────────────────────────────────
DO $$
DECLARE
    r RECORD;
    v_n INTEGER := 0;
BEGIN
    FOR r IN
        SELECT p.organization_id, p.id, p.naam,
               SUM(CASE WHEN p.eenheid = 'gram' THEN s.gewicht_g ELSE 1 END)::NUMERIC AS hoeveelheid,
               COUNT(*) AS stuks
          FROM public.winkel_producten p
          JOIN public.winkel_stuks s ON s.winkel_product_id = p.id AND s.bron = 'sticker' AND s.status = 'op_voorraad'
         WHERE p.voorraad IS NULL
         GROUP BY p.organization_id, p.id, p.naam
         ORDER BY p.id
    LOOP
        PERFORM public.winkel_muteer_voorraad(r.organization_id, r.id, 'telling', r.hoeveelheid, NULL,
            format('Start uit de scans: %s gestickerde stuks in de winkel', r.stuks), NULL, NULL, NULL, NULL, NULL,
            'start-stickers:' || r.id::TEXT, NULL, NULL, NULL, now(), NULL);
        v_n := v_n + 1;
    END LOOP;
    RAISE NOTICE 'voorraad_aanzetten: % producten gestart uit de stickers', v_n;
END $$;

COMMIT;
