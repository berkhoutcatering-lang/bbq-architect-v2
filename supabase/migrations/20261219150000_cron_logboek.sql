-- ====================================================================
-- Logboek van de geplande taken (Vercel Cron) — 19 december 2026
--
-- Elke cron schrijft na afloop één regel (src/lib/cron/logboek.ts):
-- wanneer, hoe lang, gelukt of niet, en waarom. Basis voor de conciërge:
-- per taak de laatste run en of die lukte. Geen org-kolom: de taken
-- lopen over alle organisaties heen.
--
-- Alleen de service-role schrijft en leest (RLS aan, geen policies).
-- Additief: raakt geen bestaande tabel.
-- ====================================================================

create table if not exists public.cron_runs (
    id          uuid primary key default gen_random_uuid(),
    taak        text        not null,
    gestart_at  timestamptz not null,
    klaar_at    timestamptz not null default now(),
    gelukt      boolean     not null,
    http_status integer,
    melding     text,
    uitslag     jsonb
);

create index if not exists cron_runs_taak_gestart_idx on public.cron_runs (taak, gestart_at desc);

alter table public.cron_runs enable row level security;

comment on table public.cron_runs is 'Logboek van de geplande taken: één regel per run (src/lib/cron/logboek.ts).';
