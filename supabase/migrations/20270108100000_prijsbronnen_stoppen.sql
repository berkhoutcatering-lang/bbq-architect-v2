-- ════════════════════════════════════════════════════════════════════════════
--  Webprijzen: een link kunnen stoppen (verkeerde pagina, andere verpakking).
--  NOG NIET LIVE. Alleen draaien na apart akkoord van Mathijs.
--  Draai dit bestand in één transactie: alles of niets. Ook de wachttijd (lock_timeout) werkt alleen dan.
--  Alleen toevoegen: één kolom. De code werkt ook zonder; dan is er geen knop "Stop".
--  Terugweg: supabase/terugweg/20270108100000_prijsbronnen_stoppen_terug.sql
-- ════════════════════════════════════════════════════════════════════════════
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.winkel_prijsbronnen ADD COLUMN IF NOT EXISTS gestopt BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN public.winkel_prijsbronnen.gestopt IS 'Deze link wordt niet meer gelezen en telt niet meer mee in de vergelijking. De gelezen prijzen blijven bewaard.';
GRANT UPDATE (gestopt) ON TABLE public.winkel_prijsbronnen TO service_role;
