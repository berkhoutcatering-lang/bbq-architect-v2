-- Controle na 20261201130000_voorraad_aanzetten_uit_stickers.sql (alleen lezen).
-- Proefdraaien zonder iets vast te leggen: plak de migratie zonder COMMIT in een
-- BEGIN … ROLLBACK, met deze controle ervóór de ROLLBACK.
DO $$
DECLARE
    v_fout TEXT;
BEGIN
    -- 1. Elk product met een sticker heeft "sticker is de ontvangst" aan.
    SELECT string_agg(p.naam, ', ') INTO v_fout
      FROM public.winkel_producten p
     WHERE NOT p.binnen_per_sticker
       AND EXISTS (SELECT 1 FROM public.winkel_stuks s WHERE s.winkel_product_id = p.id AND s.bron = 'sticker');
    IF v_fout IS NOT NULL THEN RAISE EXCEPTION 'FOUT: sticker is nog geen ontvangst bij %', v_fout; END IF;

    -- 2. Wie gestart is uit de stickers: de voorraad is (minstens bij de start) wat er gestickerd lag,
    --    en het getal is de som van het logboek.
    SELECT string_agg(p.naam, ', ') INTO v_fout
      FROM public.winkel_producten p
      JOIN public.winkel_voorraad_mutaties m ON m.winkel_product_id = p.id AND m.idempotency_key = 'start-stickers:' || p.id::TEXT
     WHERE p.voorraad IS DISTINCT FROM (SELECT SUM(x.hoeveelheid) FROM public.winkel_voorraad_mutaties x WHERE x.winkel_product_id = p.id);
    IF v_fout IS NOT NULL THEN RAISE EXCEPTION 'FOUT: voorraad is niet de som van het logboek bij %', v_fout; END IF;

    -- 3. Geen product met stickers in de winkel dat nog niet wordt bijgehouden.
    SELECT string_agg(DISTINCT p.naam, ', ') INTO v_fout
      FROM public.winkel_producten p JOIN public.winkel_stuks s ON s.winkel_product_id = p.id AND s.bron = 'sticker' AND s.status = 'op_voorraad'
     WHERE p.voorraad IS NULL;
    IF v_fout IS NOT NULL THEN RAISE EXCEPTION 'FOUT: gestickerd maar niet bijgehouden: %', v_fout; END IF;

    RAISE NOTICE 'voorraad_aanzetten_uit_stickers: ok';
END $$;
