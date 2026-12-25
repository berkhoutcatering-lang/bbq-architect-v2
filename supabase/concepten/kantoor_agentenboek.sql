-- CONCEPT, NIET TOEGEPAST. Pas na akkoord van Mathijs verplaatsen naar supabase/migrations/ met een datum-naam.
--
-- Agentenboek: fundering (dossier, bronnen, taakregister, deelbesluiten).
-- Alleen toevoegen: nieuwe tabellen en nieuwe, lege kolommen. Geen bestaande
-- constraint of kolom verandert. kantoor_opdrachten.status (5 lampjes) blijft;
-- boekstatus (14) komt ernaast. Ochtendlijst: één keuze per dossier
-- (kantoor_keuzes ongewijzigd); deelbesluiten hangen eraan via keuze_id.
-- Alleen de service-rol leest en schrijft (RLS aan, geen policies).

-- 1. Dossier: één map per bedrijfsgebeurtenis.
create table if not exists public.kantoor_dossiers (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid        not null,
    soort           text        not null check (soort in ('levering', 'klant', 'partij', 'evenement')),
    -- Stabiele zakelijke referentie, bijv. leverancier + factuurnummer.
    referentie      text        not null,
    titel           text,
    keten_id        uuid        references public.kantoor_ketens (id) on delete set null,
    modus           text        not null default 'schaduw' check (modus in ('schaduw', 'echt')),
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique (organization_id, soort, referentie)
);
create index if not exists kantoor_dossiers_keten_idx on public.kantoor_dossiers (keten_id);
alter table public.kantoor_dossiers enable row level security;

-- 2. Bronnen: PDF, UBL en foto van dezelfde factuur in één dossier.
create table if not exists public.kantoor_dossier_bronnen (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid        not null,
    dossier_id      uuid        not null references public.kantoor_dossiers (id) on delete cascade,
    bron_type       text        not null check (bron_type in ('pdf', 'ubl', 'foto', 'scan', 'mail', 'upload')),
    -- Verwijzing naar het origineel (mail_berichten, bonnenkistje, opslag).
    bron_ref        text        not null,
    -- sha256 van het bestand: dezelfde bijlage komt nooit twee keer binnen.
    kenmerk         text        not null,
    pagina_van      smallint,
    pagina_tot      smallint,
    created_at      timestamptz not null default now(),
    unique (organization_id, kenmerk)
);
create index if not exists kantoor_dossier_bronnen_dossier_idx on public.kantoor_dossier_bronnen (dossier_id);
alter table public.kantoor_dossier_bronnen enable row level security;

-- 3. Taakregister: nieuwe, lege kolommen op het bestaande opdrachtenbord.
alter table public.kantoor_opdrachten
    add column if not exists dossier_id    uuid references public.kantoor_dossiers (id) on delete cascade,
    add column if not exists taak_code     text check (taak_code ~ '^[A-Z]{2,10}-[0-9]{2}$'),
    add column if not exists taak_type     text check (taak_type in ('C', 'A', 'H', 'G')),
    add column if not exists bron_id       uuid references public.kantoor_dossier_bronnen (id) on delete set null,
    add column if not exists bronregel_id  text,
    add column if not exists object_id     text,
    add column if not exists objectversie  integer check (objectversie >= 1),
    add column if not exists sleutel       text,
    add column if not exists boekstatus    text check (boekstatus in (
        'wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd',
        'uitvoering_onzeker', 'uitgevoerd', 'bevestigd', 'teruggestuurd', 'afgewezen', 'verouderd', 'overgeslagen')),
    add column if not exists bewijs        jsonb not null default '[]'::jsonb,
    add column if not exists besluit_id    uuid,
    add column if not exists resultaat_id  text;

-- Eén taak per sleutel (organisatie | gebeurtenis | object | taakcode | versie).
create unique index if not exists kantoor_opdrachten_sleutel_uniek
    on public.kantoor_opdrachten (organization_id, sleutel) where sleutel is not null;
create index if not exists kantoor_opdrachten_dossier_idx on public.kantoor_opdrachten (dossier_id);

-- 4. Deelbesluiten: losse akkoorden in de map, één keuze per dossier op het lijstje.
create table if not exists public.kantoor_besluiten (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid        not null,
    dossier_id      uuid        not null references public.kantoor_dossiers (id) on delete cascade,
    -- De keuze op het ochtendlijstje waaronder dit besluit valt (één per dossier).
    keuze_id        uuid        references public.kantoor_keuzes (id) on delete set null,
    soort           text        not null check (soort in (
        'archief', 'ontvangst_boeken', 'nalevering_of_credit', 'prijs', 'kassaversie', 'foto', 'webkaart')),
    taak_code       text        check (taak_code ~ '^[A-Z]{2,10}-[0-9]{2}$'),
    object_id       text        not null,
    objectversie    integer     not null check (objectversie >= 1),
    -- Waar het besluit op leunt: [{ "objectId": "...", "versie": 1 }].
    leunt_op        jsonb       not null default '[]'::jsonb,
    voorstel        jsonb       not null default '{}'::jsonb,
    status          text        not null default 'open'
                    check (status in ('open', 'goedgekeurd', 'aangepast', 'afgewezen', 'teruggestuurd', 'verouderd')),
    -- Waarom, in Mathijs' woorden. Wordt nooit vanzelf een regel.
    reden           text,
    besloten_at     timestamptz,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique (dossier_id, soort, object_id, objectversie)
);
create index if not exists kantoor_besluiten_keuze_idx on public.kantoor_besluiten (keuze_id);
create index if not exists kantoor_besluiten_open_idx
    on public.kantoor_besluiten (organization_id, status, created_at) where status = 'open';
alter table public.kantoor_besluiten enable row level security;

comment on table public.kantoor_dossiers is 'Agentenboek: één map per bedrijfsgebeurtenis (src/lib/kantoor/boek/).';
comment on table public.kantoor_besluiten is 'Agentenboek: deelbesluit per soort, object en versie; hangt onder één keuze per dossier.';
