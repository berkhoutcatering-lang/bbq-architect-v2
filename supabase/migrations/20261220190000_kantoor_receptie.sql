-- ====================================================================
-- Agentenkantoor: receptie en ochtendlijst — 20 december 2026
--
-- Alleen toevoegen; raakt geen bestaande gegevens.
--
-- 1. kantoor_ketens krijgt:
--    - modus: 'schaduw' (maakt concepten, nooit een pushmelding, niet in de
--      drie keuzes) of 'echt'. Status is daarmee alleen nog voortgang.
--    - akkoord_niveau 0..3 (plandoc: 0 vrij, 1 lijst, 2 los, 3 alleen jij).
--    - gepusht_at: wanneer de Pusher voor deze ketting een melding stuurde.
--    - soort is vrij (kleine letters), want er komen nog vijftien kettingen.
--    - status 'afgewezen' erbij (jij koos "niet doen").
-- 2. kantoor_kettingsoorten: per soort of hij in schaduw of echt draait.
-- 3. kantoor_afzenders: wat jij koos voor een afzender die de Poortwachter
--    niet kende. Daarna kent hij hem wel; de Twijfelrechter vraagt het niet nog eens.
-- 4. kantoor_lijsten + kantoor_keuzes: het ochtendlijstje en jouw A, B of C.
-- 5. kantoor_push_abonnementen: de telefoons die een melding krijgen.
--
-- Alles RLS aan zonder policies: alleen de server (service role) leest en schrijft.
-- ====================================================================

-- 1. kantoor_ketens -----------------------------------------------------
alter table public.kantoor_ketens
    add column if not exists modus text not null default 'schaduw',
    add column if not exists akkoord_niveau smallint not null default 1,
    add column if not exists gepusht_at timestamptz;

alter table public.kantoor_ketens drop constraint if exists kantoor_ketens_modus_check;
alter table public.kantoor_ketens add constraint kantoor_ketens_modus_check
    check (modus in ('schaduw', 'echt'));

alter table public.kantoor_ketens drop constraint if exists kantoor_ketens_akkoord_niveau_check;
alter table public.kantoor_ketens add constraint kantoor_ketens_akkoord_niveau_check
    check (akkoord_niveau between 0 and 3);

alter table public.kantoor_ketens drop constraint if exists kantoor_ketens_soort_check;
alter table public.kantoor_ketens add constraint kantoor_ketens_soort_check
    check (soort ~ '^[a-z][a-z_]{1,40}$');

alter table public.kantoor_ketens drop constraint if exists kantoor_ketens_status_check;
alter table public.kantoor_ketens add constraint kantoor_ketens_status_check
    check (status in ('schaduw', 'wacht_op_jou', 'klaar', 'fout', 'afgewezen'));

create index if not exists kantoor_ketens_wacht_idx
    on public.kantoor_ketens (organization_id, modus, status, created_at)
    where status = 'wacht_op_jou';

-- 2. kantoor_kettingsoorten ----------------------------------------------
create table if not exists public.kantoor_kettingsoorten (
    soort      text primary key check (soort ~ '^[a-z][a-z_]{1,40}$'),
    modus      text not null default 'schaduw' check (modus in ('schaduw', 'echt')),
    schaduw_sinds date not null default current_date,
    echt_sinds date,
    notitie    text,
    updated_at timestamptz not null default now()
);
alter table public.kantoor_kettingsoorten enable row level security;

insert into public.kantoor_kettingsoorten (soort, notitie) values
    ('drank', 'Drankketen v1 (factuur van een drankleverancier)'),
    ('twijfel', 'Twijfelrechter: voorstel bij een onbekende afzender')
on conflict (soort) do nothing;

-- 3. kantoor_afzenders ---------------------------------------------------
create table if not exists public.kantoor_afzenders (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid not null,
    -- e-mailadres of @domein, kleine letters
    afzender        text not null,
    -- een kettingsoort, of 'negeren'
    ketting         text not null check (ketting ~ '^[a-z][a-z_]{1,40}$'),
    bron_keten_id   uuid references public.kantoor_ketens (id) on delete set null,
    created_at      timestamptz not null default now(),
    unique (organization_id, afzender)
);
alter table public.kantoor_afzenders enable row level security;

-- 4. ochtendlijst ---------------------------------------------------------
create table if not exists public.kantoor_lijsten (
    organization_id uuid not null,
    datum           date not null,
    gemaakt_at      timestamptz not null default now(),
    gepusht_at      timestamptz,
    aantal          smallint not null default 0,
    doorgeschoven   smallint not null default 0,
    primary key (organization_id, datum)
);
alter table public.kantoor_lijsten enable row level security;

create table if not exists public.kantoor_keuzes (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid not null,
    datum           date not null,
    positie         smallint not null check (positie between 1 and 3),
    keten_id        uuid not null references public.kantoor_ketens (id) on delete cascade,
    vraag           text not null,
    -- [{ "letter": "A", "tekst": "..." }, ...]
    opties          jsonb not null,
    gekozen         text check (gekozen in ('A', 'B', 'C')),
    gekozen_at      timestamptz,
    created_at      timestamptz not null default now(),
    unique (organization_id, datum, keten_id),
    unique (organization_id, datum, positie)
);
create index if not exists kantoor_keuzes_keten_idx on public.kantoor_keuzes (keten_id);
alter table public.kantoor_keuzes enable row level security;

-- 5. push ------------------------------------------------------------------
create table if not exists public.kantoor_push_abonnementen (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid not null,
    user_id         uuid not null,
    endpoint        text not null unique,
    p256dh          text not null,
    auth            text not null,
    apparaat        text,
    created_at      timestamptz not null default now(),
    laatst_ok_at    timestamptz
);
create index if not exists kantoor_push_org_idx on public.kantoor_push_abonnementen (organization_id);
alter table public.kantoor_push_abonnementen enable row level security;

comment on table public.kantoor_keuzes is 'Agentenkantoor: hooguit drie keuzes per ochtend (src/lib/kantoor/lijstmaker.ts).';
comment on table public.kantoor_push_abonnementen is 'Agentenkantoor: telefoons voor de Pusher (src/lib/kantoor/pusher.ts).';
