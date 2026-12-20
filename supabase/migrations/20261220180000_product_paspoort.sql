-- ====================================================================
-- Agentenkantoor: het productpaspoort — 20 december 2026 (chat 4)
--
-- Eén paspoort per product. Elk vakje heeft een status: leeg, concept of
-- klaar. Een concept blijft hier; kassa en site lezen winkel_producten en
-- zien het dus niet. Pas als Mathijs een vakje op klaar zet en daarna
-- "naar de winkel" kiest, schrijft de app de waarde in winkel_producten.
--
-- Vorm van een vakje (src/lib/kantoor/paspoort/vakjes.ts):
--   {"status": "leeg|concept|klaar", "waarde": ..., "door": "code|claude|jij",
--    "op": "<iso>", "bron": {"url": "...", "titel": "..."}, "melding": "..."}
--
-- Harde regels, ook hier in de database (de app zegt het eerst):
--   PP001  allergenen, barcode, hb_cijfer en proefnotitie: alleen door jou
--   PP002  geen bron van Untappd
--   PP003  een vakje heeft een bekende status
--
-- Additief: raakt geen bestaande tabel. Alleen de service-role leest en
-- schrijft (RLS aan, geen policies), net als kantoor_ketens.
-- ====================================================================

create table if not exists public.product_paspoort (
    id              uuid        primary key default gen_random_uuid(),
    organization_id uuid        not null,
    product_id      uuid        not null references public.winkel_producten(id) on delete cascade,
    vakjes          jsonb       not null default '{}'::jsonb check (jsonb_typeof(vakjes) = 'object'),
    -- De vier stappen van de ontvangst; vult Inkoop (chat 3).
    stap            text        not null default 'gefactureerd'
                    check (stap in ('besteld', 'gefactureerd', 'ontvangen', 'verkoopbaar')),
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    unique (product_id)
);

create index if not exists product_paspoort_org_idx
    on public.product_paspoort (organization_id, updated_at desc);

alter table public.product_paspoort enable row level security;

comment on table public.product_paspoort is
    'Agentenkantoor: één paspoort per product, per vakje leeg/concept/klaar met bron (src/lib/kantoor/paspoort/).';

create or replace function public.product_paspoort_poort()
returns trigger
language plpgsql
as $$
declare
    k text;
    v jsonb;
begin
    for k, v in select key, value from jsonb_each(new.vakjes) loop
        if jsonb_typeof(v) <> 'object' or coalesce(v->>'status', '') not in ('leeg', 'concept', 'klaar') then
            raise exception 'PP003: vakje % heeft geen geldige status', k using errcode = 'P0001';
        end if;
        if k in ('allergenen', 'barcode', 'hb_cijfer', 'proefnotitie')
           and v->>'status' <> 'leeg' and coalesce(v->>'door', '') <> 'jij' then
            raise exception 'PP001: % vult alleen Mathijs zelf', k using errcode = 'P0001';
        end if;
        if coalesce(v#>>'{bron,url}', '') ~* 'untappd\.' then
            raise exception 'PP002: geen Untappd als bron (vakje %)', k using errcode = 'P0001';
        end if;
    end loop;
    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists product_paspoort_poort on public.product_paspoort;
create trigger product_paspoort_poort
    before insert or update on public.product_paspoort
    for each row execute function public.product_paspoort_poort();
