-- Winkeltabellen zoals de migraties van september en oktober ze achterlieten,
-- ingekort tot wat de ontvangst gebruikt.
create or replace function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create table if not exists public.winkel_producten (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    naam text not null, type text not null default 'bier', omschrijving text, foto_url text,
    eenheid text not null default 'stuk', prijs_per numeric not null default 1,
    winkelprijs_incl_cents integer, inkoop_excl_cents integer, btw_pct integer not null default 21,
    alcohol boolean not null default false, alcohol_pct numeric, statiegeld_cents integer not null default 0,
    leverancier_id integer references public.leveranciers(id), ean text,
    voorraad numeric check (voorraad is null or voorraad >= 0), actief boolean not null default true,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index if not exists winkel_producten_ean_uniek on public.winkel_producten (organization_id, ean) where ean is not null;
-- De regels van een inkoopbestelling. De bestelling zelf komt uit de echte migratie, die hierna draait.
create table if not exists public.inkoop_order_lines (id uuid primary key default gen_random_uuid(), organization_id uuid not null, concept_order_id uuid not null,
    inventory_id integer, winkel_product_id uuid, naam text not null, qty_ordered numeric not null, qty_received numeric, unit text, unit_price_eur numeric, updated_at timestamptz not null default now());
create table if not exists public.winkel_orders (id bigserial primary key, organization_id uuid);
create table if not exists public.winkel_order_regels (id bigserial primary key, order_id bigint, klaar_op date);
create table if not exists public.winkel_instellingen (organization_id uuid primary key references public.organizations(id) on delete cascade);
