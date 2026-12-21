-- ====================================================================
-- Agentenkantoor: kettingen — 20 december 2026
--
-- Eén regel per gebeurtenis die een ketting start (nu: een gelezen
-- drankfactuur). De ketting draait eerst in schaduw: hij schrijft een
-- plan (wat nieuw is, wat bekend is, prijsvoorstel, wat ontbreekt) en
-- verandert verder niets. Mathijs keurt goed; pas dan volgt de rest.
--
-- uniek op (soort, bron_type, bron_id): een factuur krijgt nooit twee
-- kettingen. Alleen de service-role schrijft en leest (RLS aan, geen
-- policies). Additief: raakt geen bestaande tabel.
-- ====================================================================

create table if not exists public.kantoor_ketens (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid        not null,
    soort           text        not null check (soort in ('drank')),
    bron_type       text        not null,
    bron_id         uuid        not null,
    titel           text,
    status          text        not null default 'schaduw'
                    check (status in ('schaduw', 'wacht_op_jou', 'klaar', 'fout')),
    plan            jsonb       not null default '{}'::jsonb,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique (soort, bron_type, bron_id)
);

create index if not exists kantoor_ketens_org_status_idx
    on public.kantoor_ketens (organization_id, status, created_at desc);

alter table public.kantoor_ketens enable row level security;

comment on table public.kantoor_ketens is 'Agentenkantoor: één ketting per gebeurtenis (src/lib/kantoor/).';
