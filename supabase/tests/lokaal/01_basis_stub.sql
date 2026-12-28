-- Minimale basistabellen van vóór de migratiemap (die stonden al in de
-- database). Alleen de kolommen die de keten van de ontvangst gebruikt.
create table if not exists public.organizations (id uuid primary key default gen_random_uuid(), name text, slug text, created_at timestamptz default now());
create table if not exists public.organization_members (id uuid primary key default gen_random_uuid(), organization_id uuid references public.organizations(id), user_id uuid, role text default 'Admin', status text default 'active', created_at timestamptz default now());
create table if not exists public.profiles (id uuid primary key, organization_id uuid, full_name text);
create schema if not exists private;
create or replace function private.user_org_ids() returns setof uuid language sql stable security definer as $$
  select organization_id from public.organization_members where user_id = auth.uid() and status = 'active' $$;
create table if not exists public.leveranciers (id serial primary key, organization_id uuid references public.organizations(id), naam text, name text, created_at timestamptz default now());
create table if not exists public.bonnen (id bigserial primary key, organization_id uuid references public.organizations(id), leverancier_id integer, datum date, totaal numeric, status text default 'inbox', image_hash text, file_path text, created_at timestamptz default now());
create table if not exists public.inventory (id serial primary key, organization_id uuid references public.organizations(id), name text, naam text, unit text, last_price_eur numeric, purchase_price numeric, quantity numeric default 0, current_stock numeric default 0, created_at timestamptz default now());
create table if not exists public.stock_movements (id bigserial primary key, organization_id uuid, inventory_id integer references public.inventory(id), qty numeric, quantity numeric, type text, reden text, reason text, note text, by_user_id uuid, resulting_stock numeric, unit_price numeric, order_line_id uuid, created_at timestamptz default now());
create table if not exists public.gerechten (id serial primary key, organization_id uuid, naam text);
create table if not exists public.settings (id serial primary key, organization_id uuid);
create or replace function public.eenheid_factor(van text, naar text) returns numeric language sql immutable as $$ select case when van = naar then 1::numeric else null end $$;
