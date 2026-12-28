-- Een bestelling kan ook via WhatsApp binnenkomen.
--
-- Alleen ruimer: alle bestaande waarden blijven toegestaan en geen enkele rij
-- verandert. De app werkt ook zonder deze migratie (dan staat er 'anders', met
-- WhatsApp in de opmerking). Terugdraaien: eerst 'whatsapp' op 'anders' zetten,
-- dan de oude lijst terug.
ALTER TABLE public.winkel_orders DROP CONSTRAINT IF EXISTS winkel_orders_bron_check;
ALTER TABLE public.winkel_orders ADD CONSTRAINT winkel_orders_bron_check
    CHECK (bron IS NULL OR bron = ANY (ARRAY['website', 'mail', 'telefoon', 'whatsapp', 'balie', 'anders', 'toonbank']));
