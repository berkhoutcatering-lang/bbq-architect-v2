-- De winkeltabellen die "van levering naar schap" nodig heeft, zoals de migraties
-- ze maken (kolommen, controles, unieke sleutels en triggers). Komt na 02_winkel_stub.
-- Weggelaten: de verwijzingen naar materieel en gerechten (die staan hier niet of met een
-- ander soort nummer), en de leesregels (RLS): daar kijkt deze test niet naar.

-- 20260927120000_winkel_sinterklaas, 20260929120000, 20261003153616_winkel_catalogus, 20261028120000_toonbank_catalogus,
-- 20261103120000_winkel_stuks, 20261104120000_winkel_bestel_handmatig en 20261119120000_winkel_prijscode_plu
alter table public.winkel_producten
    add constraint winkel_producten_type_check check (type in ('bier','wijn','worst','amandelen','crackers','marmelade','doos','vleeswaar','kaas','zuur','krokant','verpakking','overig')),
    add constraint winkel_producten_eenheid_check check (eenheid in ('stuk', 'gram')),
    add constraint winkel_producten_prijs_per_check check (prijs_per > 0),
    add constraint winkel_producten_winkelprijs_incl_cents_check check (winkelprijs_incl_cents is null or winkelprijs_incl_cents >= 0),
    add constraint winkel_producten_inkoop_excl_cents_check check (inkoop_excl_cents is null or inkoop_excl_cents >= 0),
    add constraint winkel_producten_btw_pct_check check (btw_pct in (0, 9, 21)),
    add column herkomst text check (herkomst is null or herkomst in ('lokaal', 'groothandel', 'mr_hop', 'eigen')),
    add column smaakprofiel jsonb, add column hop_and_bites_tip boolean not null default false,
    add column par_niveau numeric check (par_niveau is null or par_niveau >= 0), add column bestel_eenheid_naam text,
    add column bestel_prijs_cents integer check (bestel_prijs_cents is null or bestel_prijs_cents >= 0),
    add column bestel_handmatig numeric check (bestel_handmatig is null or bestel_handmatig > 0),
    add column prijscode_nr text check (prijscode_nr is null or (prijscode_nr ~ '^[0-9]{4}$' and prijscode_nr <> '0000')),
    add constraint winkel_producten_statiegeld_check check (statiegeld_cents >= 0 and statiegeld_cents <= 10000),
    alter column alcohol_pct type numeric(4,2),
    add constraint winkel_producten_alcohol_pct_check check (alcohol_pct is null or (alcohol_pct >= 0 and alcohol_pct < 100)),
    add column slug text check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    add column kenmerken jsonb not null default '{}'::jsonb check (jsonb_typeof(kenmerken) = 'object'),
    add column allergenen text[], add column ingredienten text[], add column bewaren text, add column lekker_bij text,
    add column foto jsonb check (foto is null or (jsonb_typeof(foto) = 'object' and foto ? 'basis' and foto ? 'maten')),
    add column pagina_status text not null default 'geen' check (pagina_status in ('geen', 'concept', 'live')),
    add column pagina_volgorde integer, add column pagina_live_at timestamptz,
    add column goedgekeurd jsonb not null default '{}'::jsonb check (jsonb_typeof(goedgekeurd) = 'object'),
    add column bronnen jsonb not null default '[]'::jsonb check (jsonb_typeof(bronnen) = 'array'),
    add column binnen_per_sticker boolean not null default false;
create unique index winkel_producten_slug_uniek on public.winkel_producten (organization_id, slug) where slug is not null;
create trigger trg_winkel_producten_updated_at before update on public.winkel_producten for each row execute function public.set_updated_at();

create or replace function public.winkel_catalogus_poort() returns trigger language plpgsql as $$
begin
    if new.pagina_status = 'live' then
        if new.slug is null then raise exception 'live vraagt een slug' using errcode = 'WC001'; end if;
        if new.alcohol and (new.alcohol_pct is null or new.alcohol_pct >= 15) then
            raise exception 'online alleen drank onder de 15 %%' using errcode = 'WC003';
        end if;
        if tg_op = 'INSERT' or old.pagina_status is distinct from 'live' then new.pagina_live_at := now(); end if;
    end if;
    return new;
end $$;
create trigger trg_winkel_catalogus_poort before insert or update on public.winkel_producten for each row execute function public.winkel_catalogus_poort();

-- 20260913120000_winkel_kassa, met alles wat er later bij kwam (vakjes, sinterklaas, wegzetten,
-- toonbank_catalogus, winkel_stuks, winkel_website_slug, toonbank_bestellingen)
create table public.winkel_artikelen (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    slug text not null, naam text not null, eenheid text not null default 'per stuk',
    telt text not null default 'stuks' check (telt in ('stuks', 'personen')),
    prijs_cents integer check (prijs_cents is null or prijs_cents >= 0),
    btw_pct integer not null default 9 check (btw_pct in (0, 9, 21)),
    minimum integer not null default 1 check (minimum > 0),
    maximum integer check (maximum is null or maximum >= minimum),
    verzendbaar boolean not null default false, gekoeld boolean not null default false,
    moment_soort text not null default 'geen' check (moment_soort in ('geen', 'moment', 'dag')),
    moment_groep text, afhaalmoment_tekst text,
    capaciteit_soort text not null default 'regel' check (capaciteit_soort in ('regel', 'aantal', 'dozen')),
    doos_klein_max integer check (doos_klein_max is null or doos_klein_max > 0),
    doos_groot integer check (doos_groot is null or doos_groot > 0),
    voorraad integer check (voorraad is null or voorraad >= 0),
    actief boolean not null default false, publiek boolean not null default true,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
    gerecht_id uuid, inventory_id integer references public.inventory(id) on delete set null,
    inkoop_per_stuk numeric check (inkoop_per_stuk is null or inkoop_per_stuk > 0),
    dieet text check (dieet is null or dieet in ('vegetarisch', 'veganistisch')), koppel_voorstel jsonb,
    segment text check (segment is null or segment in ('bier', 'wijn', 'combi')),
    vast boolean not null default true, alcohol boolean not null default false, schaal_verdeling boolean not null default false, btw_verdeling jsonb,
    verpakking_klein_cents integer check (verpakking_klein_cents is null or verpakking_klein_cents >= 0),
    verpakking_groot_cents integer check (verpakking_groot_cents is null or verpakking_groot_cents >= 0),
    afhandeling text not null default 'inpakken' constraint winkel_artikelen_afhandeling_check check (afhandeling in ('inpakken', 'wegzetten')),
    kanalen text[] not null default array['webshop']::text[] constraint winkel_artikelen_kanalen_check check (kanalen <@ array['webshop', 'toonbank', 'event']::text[]),
    toonbank_groep text constraint winkel_artikelen_toonbank_groep_check check (toonbank_groep is null or (length(btrim(toonbank_groep)) between 1 and 40)),
    toonbank_volgorde integer not null default 0, toonbank_favoriet boolean not null default false,
    verkoop_per text not null default 'stuk' check (verkoop_per in ('stuk', 'kg')),
    kiloprijs_cents integer check (kiloprijs_cents is null or (kiloprijs_cents > 0 and kiloprijs_cents <= 99999)),
    sticker_plu integer check (sticker_plu is null or sticker_plu between 1 and 99999), etiket jsonb,
    website_slug text check (website_slug is null or website_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    website_factor numeric not null default 1 check (website_factor > 0 and website_factor <= 1000),
    toonbank_gebeurtenis_id uuid,
    constraint winkel_artikelen_slug_uniek unique (organization_id, slug),
    constraint winkel_artikelen_moment_groep check (moment_soort = 'geen' or moment_groep is not null),
    constraint winkel_artikelen_dozen_config check (capaciteit_soort <> 'dozen' or (doos_klein_max is not null and doos_groot is not null and doos_klein_max < doos_groot)),
    constraint winkel_artikelen_een_koppeling check (gerecht_id is null or inventory_id is null),
    constraint winkel_artikelen_kg_compleet check (verkoop_per = 'stuk' or (kiloprijs_cents is not null and sticker_plu is not null)));
create unique index winkel_artikelen_sticker_plu_uniek on public.winkel_artikelen (organization_id, sticker_plu) where sticker_plu is not null;
create unique index winkel_artikelen_website_slug_uniek on public.winkel_artikelen (organization_id, website_slug) where website_slug is not null;
create unique index winkel_artikelen_toonbank_gebeurtenis_uniek on public.winkel_artikelen (organization_id, toonbank_gebeurtenis_id) where toonbank_gebeurtenis_id is not null;
create trigger trg_winkel_artikelen_updated_at before update on public.winkel_artikelen for each row execute function public.set_updated_at();

create table public.winkel_artikel_slots (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    artikel_id uuid not null references public.winkel_artikelen(id) on delete cascade,
    volgorde integer not null default 0,
    slot_type text not null check (slot_type in ('bier','wijn','worst','amandelen','crackers','marmelade','doos','vleeswaar','kaas','zuur','krokant','verpakking','overig')),
    naam text not null, hoeveelheid numeric not null check (hoeveelheid > 0),
    eenheid text not null default 'stuk' check (eenheid in ('stuk', 'gram')), per text not null default 'stuk' check (per in ('stuk', 'persoon')),
    standaard_product_id uuid references public.winkel_producten(id) on delete set null,
    wisselbaar boolean not null default false, alternatieven uuid[] not null default '{}',
    created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index winkel_artikel_slots_artikel_idx on public.winkel_artikel_slots (artikel_id, volgorde);
create trigger trg_winkel_artikel_slots_updated_at before update on public.winkel_artikel_slots for each row execute function public.set_updated_at();

-- 20260908120000_receptstappen_drift_vastleggen en 20261102120000_winkel_plekken
create table public.opslag_locaties (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    materieel_id integer, code text not null, naam text not null, volgorde integer not null default 0, soort text not null default 'lade',
    temp_min_c numeric, temp_max_c numeric, gn_capaciteit jsonb, max_belading_kg numeric, notitie text,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
    parent_id uuid references public.opslag_locaties(id) on delete restrict, bewaren text, foto_url text, plan jsonb,
    constraint opslag_locaties_organization_id_code_key unique (organization_id, code),
    constraint opslag_locaties_soort_geldig check (soort = any (array['lade', 'deurvak', 'plank', 'zone', 'rooster', 'bak', 'ruimte', 'afdeling', 'vitrine', 'stelling', 'kast', 'vrieskist'])),
    constraint opslag_locaties_bewaren_geldig check (bewaren is null or bewaren = any (array['kamertemperatuur', 'koel', 'diepvries'])),
    constraint opslag_locaties_niet_eigen_ouder check (parent_id is null or parent_id <> id));
create table public.winkel_plaatsingen (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    product_id uuid not null references public.winkel_producten(id) on delete cascade,
    locatie_id uuid not null references public.opslag_locaties(id) on delete cascade,
    rol text not null default 'verkoop' check (rol in ('verkoop', 'showmodel', 'reserve')),
    volgorde integer not null default 0, facings integer check (facings is null or facings > 0),
    created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
    unique (product_id, locatie_id, rol));
create trigger trg_winkel_plaatsingen_updated_at before update on public.winkel_plaatsingen for each row execute function public.set_updated_at();
create or replace function private.winkel_plaatsing_bewaken() returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if not exists (select 1 from public.winkel_producten where id = new.product_id and organization_id = new.organization_id) then
        raise exception 'Het product hoort niet bij deze organisatie' using errcode = '23514';
    end if;
    if not exists (select 1 from public.opslag_locaties where id = new.locatie_id and organization_id = new.organization_id) then
        raise exception 'De plek hoort niet bij deze organisatie' using errcode = '23514';
    end if;
    return new;
end $$;
create trigger trg_winkel_plaatsing_bewaken before insert or update of organization_id, product_id, locatie_id on public.winkel_plaatsingen
    for each row execute function private.winkel_plaatsing_bewaken();

-- 20261028120000_toonbank_catalogus: de teller waaraan de kassa ziet dat er iets nieuws is. De triggers
-- hangt 65_kantoor_schap.test er zelf aan: ze zijn uitgesteld, en dan weigert een ALTER TABLE in een andere test.
create table public.winkel_catalogus_versie (
    organization_id uuid primary key references public.organizations(id) on delete cascade,
    versie bigint not null default 0 check (versie >= 0), gewijzigd_at timestamptz, laatste_reden text);
create or replace function private.winkel_catalogus_versie_omhoog() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := coalesce(new.organization_id, old.organization_id); v_vlag text := 'app.cv_' || replace(v_org::text, '-', '');
begin
    if coalesce(current_setting(v_vlag, true), '') = 'ja' then return null; end if;
    perform set_config(v_vlag, 'ja', true);
    insert into public.winkel_catalogus_versie as v (organization_id, versie, gewijzigd_at, laatste_reden)
    select v_org, 1, clock_timestamp(), tg_argv[0] where exists (select 1 from public.organizations where id = v_org)
    on conflict (organization_id) do update set versie = v.versie + 1, gewijzigd_at = excluded.gewijzigd_at, laatste_reden = excluded.laatste_reden;
    return null;
end $$;
