-- Souschef: wanneer Ja begon (geclaimd_at). Bleef een voorstel 'bezig' hangen
-- (time-out, deploy), dan mag het na 2 minuten opnieuw. Additief.
-- Toepassen: npx supabase db query --linked -f <dit bestand> (nooit db push).
ALTER TABLE public.souschef_voorstellen ADD COLUMN IF NOT EXISTS geclaimd_at TIMESTAMPTZ;
COMMENT ON COLUMN public.souschef_voorstellen.geclaimd_at IS
    'Moment van de laatste Ja (status → bezig). Een voorstel dat langer dan 2 minuten bezig is, mag opnieuw.';
