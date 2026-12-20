-- ====================================================================
-- Onderhoud · stuk 1 van 2 — Kostenteller (20 december 2026)
--
-- Twee kolommen in ai_usage: bij welke ketting en welke klus van het
-- agentenkantoor een AI-aanroep hoort. Leeg = de gewone app ("overig").
-- De exacte prijs (fracties van een cent) staat in metadata.kosten_eur.
--
-- Additief: bestaande regels en code blijven werken.
-- ====================================================================

alter table public.ai_usage add column if not exists ketting text;
alter table public.ai_usage add column if not exists klus text;

create index if not exists idx_ai_usage_ketting_created
    on public.ai_usage (ketting, created_at desc);

comment on column public.ai_usage.ketting is 'Agentenkantoor: de ketting van deze aanroep (drank, studio, onderhoud …). Leeg = gewone app.';
comment on column public.ai_usage.klus is 'Agentenkantoor: de klus binnen de ketting (smaakschrijver, belichter, foutuitlegger …).';
