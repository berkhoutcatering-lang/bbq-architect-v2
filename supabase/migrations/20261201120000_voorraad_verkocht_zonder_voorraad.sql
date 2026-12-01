-- ════════════════════════════════════════════════════════════════════════════
--  Voorraad aan, V1: de melding "Verkocht zonder voorraad"
--  Plan: docs/voorraad-bouwplan.md §6 · Opdracht: docs/OPDRACHT-BBQ-ARCHITECT-VOORRAAD-AAN.md
-- ════════════════════════════════════════════════════════════════════════════
--
--  Aan de Toonbank verkocht, maar er ging niets van de voorraad af: het
--  product is nog niet geteld, het artikel hangt aan geen product, of het was
--  een open prijs. src/lib/voorraad/meldingRegels.ts (verkochtZonderVoorraad-
--  Meldingen) rekent het uit; hier komt alleen de soort erbij in de staat.
--
--  Additief: de bestaande soorten blijven. Toepassen: met de hand, één keer,
--  in BEGIN/COMMIT; nooit db push. Pas als Mathijs de voorraad aanzet.
BEGIN;

-- ── 0. Pre-flight ───────────────────────────────────────────────────────────
DO $$
BEGIN
    IF to_regclass('public.voorraad_melding_staat') IS NULL THEN
        RAISE EXCEPTION 'verkocht_zonder_voorraad: voorraad_melding_staat ontbreekt (eerst 20260928120200)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.voorraad_melding_staat'::REGCLASS
                      AND conname = 'voorraad_melding_staat_soort_check'
                      AND pg_get_constraintdef(oid) LIKE '%tht_verlopen%') THEN
        RAISE EXCEPTION 'verkocht_zonder_voorraad: de soort-check is niet die van 20261103120000; eerst vergelijken';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.voorraad_melding_staat'::REGCLASS
                  AND pg_get_constraintdef(oid) LIKE '%verkocht_zonder_voorraad%') THEN
        RAISE EXCEPTION 'verkocht_zonder_voorraad: deze migratie is al gedraaid';
    END IF;
END $$;

-- ── 1. De soort erbij ───────────────────────────────────────────────────────
ALTER TABLE public.voorraad_melding_staat DROP CONSTRAINT voorraad_melding_staat_soort_check;
ALTER TABLE public.voorraad_melding_staat ADD CONSTRAINT voorraad_melding_staat_soort_check
    CHECK (soort IN ('voorraad_laag', 'voorraad_op', 'artikel_dicht', 'voorraad_tekort_vooruit', 'voorraad_tellen',
                     'tht_bijna', 'tht_verlopen', 'verkocht_zonder_voorraad'));

-- ── 2. Controle ─────────────────────────────────────────────────────────────
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'public.voorraad_melding_staat'::REGCLASS
                      AND conname = 'voorraad_melding_staat_soort_check'
                      AND pg_get_constraintdef(oid) LIKE '%verkocht_zonder_voorraad%'
                      AND pg_get_constraintdef(oid) LIKE '%tht_verlopen%') THEN
        RAISE EXCEPTION 'verkocht_zonder_voorraad: de nieuwe check staat er niet goed';
    END IF;
END $$;

COMMIT;
