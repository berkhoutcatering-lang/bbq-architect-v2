-- Agentenkantoor: het opdrachtenbord (21 dec 2026).
--
-- Elke kamer van het kantoor heeft een bord. Een opdracht is één klus van één
-- agent (of de werkbon van een kamer) binnen een ketting. De status hoort bij
-- de opdracht, niet bij het poppetje: zo kan de Studio tegelijk met het ene
-- bier klaar zijn en bij het andere vastlopen.
--
-- Alleen toevoegen: raakt geen bestaande tabel. Lezen en schrijven gebeurt met
-- de service-rol, altijd gefilterd op organisatie (zoals kantoor_ketens).
-- Zonder deze tabel werkt alles gewoon door; het kantoor-scherm leidt de stand
-- dan af uit kantoor_ketens en cron_runs.

create table if not exists public.kantoor_opdrachten (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid        not null,
    keten_id        uuid        references public.kantoor_ketens(id) on delete cascade,
    -- Kamer en wie: een agent-id uit src/lib/kantoor/hotel/register.ts,
    -- of 'manager' (de werkbon van de kamer) of het id van de reviewer.
    kamer           text        not null,
    wie             text        not null,
    -- Waar het over gaat, voor op het bord: een biernaam, een factuurnummer.
    onderwerp       text,
    status          text        not null default 'wacht'
                    check (status in ('wacht', 'bezig', 'klaar', 'vast', 'wacht_op_jou')),
    poging          integer     not null default 1,
    kosten_cents    numeric     not null default 0,
    -- Kort wat eruit kwam, of waarom hij vastliep. Geen persoonsgegevens.
    uitkomst        jsonb       not null default '{}'::jsonb,
    fout            text,
    modus           text        not null default 'schaduw' check (modus in ('schaduw', 'echt')),
    gestart_at      timestamptz,
    klaar_at        timestamptz,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

create index if not exists kantoor_opdrachten_bord_idx
    on public.kantoor_opdrachten (organization_id, kamer, created_at desc);

create index if not exists kantoor_opdrachten_keten_idx
    on public.kantoor_opdrachten (keten_id);

alter table public.kantoor_opdrachten enable row level security;

comment on table public.kantoor_opdrachten is
    'Agentenkantoor: het opdrachtenbord per kamer. Eén regel per klus of werkbon (src/lib/kantoor/hotel/opdrachten.ts).';
