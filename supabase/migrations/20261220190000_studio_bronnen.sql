-- ====================================================================
-- Studio — 20 december 2026
--
-- studio_bronnen: per bier één vaste bronfoto (Bronvastlegger). Het etiket
-- komt altijd uit deze foto (of uit Mathijs' eigen foto); AI tekent of
-- omschrijft geen etiket. Eenmalig per bier; status 'concept' tot Mathijs
-- hem goedkeurt.
--
-- studio_fotos: elke run van de Studio, met keuring en kosten. Niets is
-- live: een foto gaat pas naar kassa of site na Mathijs' akkoord.
--
-- Alleen de service-role schrijft en leest (RLS aan, geen policies).
-- Additief: raakt geen bestaande tabel.
-- ====================================================================

create table if not exists public.studio_bronnen (
    id              uuid primary key default gen_random_uuid(),
    organization_id uuid,
    sleutel         text        not null unique,
    brouwerij       text        not null,
    naam            text        not null,
    inhoud_cl       numeric     not null,
    verpakking      text        not null check (verpakking in ('blik', 'fles')),
    bron_soort      text        not null check (bron_soort in ('maker', 'eu_winkel', 'elings', 'eigen_foto')),
    pagina_url      text,
    foto_url        text,
    foto_pad        text        not null,
    sha256          text        not null,
    cl_zichtbaar    boolean,
    status          text        not null default 'concept' check (status in ('concept', 'goedgekeurd', 'afgekeurd')),
    zoekverslag     jsonb       not null default '[]'::jsonb,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

create table if not exists public.studio_fotos (
    id              uuid primary key default gen_random_uuid(),
    bron_id         uuid        references public.studio_bronnen (id) on delete set null,
    sleutel         text        not null,
    pad             text,
    goed            boolean     not null,
    pogingen        int         not null,
    keuring         jsonb       not null default '{}'::jsonb,
    kosten_eur      numeric(8, 3) not null default 0,
    status          text        not null default 'concept' check (status in ('concept', 'goedgekeurd', 'afgekeurd', 'op_lijst')),
    created_at      timestamptz not null default now()
);

create index if not exists studio_fotos_sleutel_idx on public.studio_fotos (sleutel, created_at desc);

alter table public.studio_bronnen enable row level security;
alter table public.studio_fotos enable row level security;

comment on table public.studio_bronnen is 'Studio: vaste bronfoto per bier (src/lib/kantoor/studio/keten/bronvastlegger.ts).';
comment on table public.studio_fotos is 'Studio: elke run met keuring en kosten (src/lib/kantoor/studio/keten/studio.ts).';
