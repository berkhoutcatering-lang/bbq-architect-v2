-- ====================================================================
-- Agentenkantoor: concepten van Content — 20 december 2026 (chat 6)
--
-- Alles wat de klant ziet, eerst als concept: schapkaartje, kassa-artikel,
-- sitepagina, bierkaart, quiz en socialpost. Eén regel per concept.
-- Product = één bier; quiz en post horen bij de hele levering
-- (product_sleutel = null).
--
-- Deze tabel is de enige plek waar Content schrijft. winkel_producten,
-- winkel_artikelen, de site en de Experience-app blijven onaangeroerd tot
-- jouw akkoord; het omzetten naar het echte ding is een latere stap.
--
-- Uniek op (levering_sleutel, soort, product_sleutel): dezelfde levering
-- twee keer draaien maakt geen dubbele concepten, hij werkt ze bij.
-- Alleen de service-role schrijft en leest (RLS aan, geen policies).
-- Additief: raakt geen bestaande tabel.
-- ====================================================================

create table if not exists public.kantoor_concepten (
    id               uuid primary key default gen_random_uuid(),
    organization_id  uuid        not null,
    keten_id         uuid        references public.kantoor_ketens(id) on delete cascade,
    levering_sleutel text        not null,
    soort            text        not null
                     check (soort in ('kaartje', 'kassa', 'site', 'bierkaart', 'quiz', 'post')),
    product_sleutel  text,
    titel            text        not null,
    status           text        not null default 'concept'
                     check (status in ('concept', 'goedgekeurd', 'afgekeurd')),
    inhoud           jsonb       not null default '{}'::jsonb,
    -- Pad in de bucket kantoor-concepten (pdf, png), als er een bestand bij hoort.
    bestand_pad      text,
    -- Wat de reviewer zag: [] = in orde.
    opmerkingen      jsonb       not null default '[]'::jsonb,
    -- AI-gebruik voor dit concept; de Kostenteller (chat 1) rekent het om naar geld.
    ai_model         text,
    ai_invoer_tokens integer     not null default 0,
    ai_uitvoer_tokens integer    not null default 0,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);

create unique index if not exists kantoor_concepten_uniek
    on public.kantoor_concepten (levering_sleutel, soort, coalesce(product_sleutel, ''));

create index if not exists kantoor_concepten_org_status_idx
    on public.kantoor_concepten (organization_id, status, created_at desc);

alter table public.kantoor_concepten enable row level security;

comment on table public.kantoor_concepten is
    'Agentenkantoor, Content: concepten (kaartje, kassa, site, bierkaart, quiz, post). Niets hiervan staat live (src/lib/kantoor/content/).';

-- Privé-bucket voor de bestanden (pdf van de kaartjes, beeld van de post).
insert into storage.buckets (id, name, public)
values ('kantoor-concepten', 'kantoor-concepten', false)
on conflict (id) do nothing;
