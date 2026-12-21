-- ====================================================================
-- Onderhoud · stuk 2 van 2 — meldingen en het logboek van pg_cron
-- (20 december 2026)
--
-- 1. onderhoud_meldingen: één regel per fout (rood bolletje), rode
--    koppeling, kostenpiek of noodrem. `sleutel` is uniek, zodat dezelfde
--    fout nooit twee meldingen (en twee foutuitleggen) geeft.
-- 2. logboek_pgcron(): leest het eigen log van pg_cron, zodat de
--    Logboeklezer ook de taken in de database ziet zonder dat die elke vijf
--    minuten een extra regel schrijven. Alleen voor de service-role.
-- 3. logboek_opruimen: elke nacht cron_runs ouder dan 90 dagen weg.
--
-- RLS aan, geen policies: alleen de server leest en schrijft.
-- Additief: raakt geen bestaande tabel.
-- ====================================================================

create table if not exists public.onderhoud_meldingen (
    id           uuid primary key default gen_random_uuid(),
    soort        text        not null check (soort in ('fout', 'koppeling', 'kosten', 'noodrem')),
    sleutel      text        not null unique,
    taak         text        not null,
    kleur        text        not null check (kleur in ('oranje', 'rood')),
    status       text        not null default 'nieuw' check (status in ('nieuw', 'bekeken', 'bouwen', 'opgelost', 'door')),
    uitleg       jsonb,
    door_tot_eur numeric(8, 2),
    issue_url    text,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now()
);

create index if not exists onderhoud_meldingen_status_idx on public.onderhoud_meldingen (status, created_at desc);

alter table public.onderhoud_meldingen enable row level security;
revoke all on public.onderhoud_meldingen from anon, authenticated;

comment on table public.onderhoud_meldingen is 'Onderhoud: één melding per fout, rode koppeling, kostenpiek of noodrem (src/lib/onderhoud/).';

-- Het log van pg_cron: per taak de laatste 30 runs van de laatste p_dagen
-- dagen. Ook taken zonder run komen terug (start_time null), zodat de lezer
-- weet dat ze bestaan.
create or replace function public.logboek_pgcron(p_dagen integer default 14)
returns table (jobname text, start_time timestamptz, status text, bericht text)
language sql
security definer
set search_path = ''
as $$
    select x.jobname, x.start_time, x.status, x.bericht from (
        select j.jobname::text as jobname, d.start_time, d.status::text as status, left(d.return_message, 500) as bericht,
               row_number() over (partition by j.jobid order by d.start_time desc nulls last) as nr
        from cron.job j
        left join cron.job_run_details d
          on d.jobid = j.jobid and d.start_time > now() - make_interval(days => greatest(1, least(p_dagen, 60)))
    ) x
    where x.nr <= 30
    order by x.start_time desc nulls last
$$;

revoke all on function public.logboek_pgcron(integer) from public, anon, authenticated;
grant execute on function public.logboek_pgcron(integer) to service_role;

-- Logboek opruimen: elke nacht om 03:20 UTC, alles ouder dan 90 dagen.
do $$
begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        perform cron.unschedule('logboek_opruimen') where exists (select 1 from cron.job where jobname = 'logboek_opruimen');
        perform cron.schedule('logboek_opruimen', '20 3 * * *', $job$
            delete from public.cron_runs where gestart_at < now() - interval '90 days';
        $job$);
    end if;
end $$;
