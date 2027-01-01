-- De bestaande logboekfunctie blijft de enige schrijver van winkelvoorraad.
-- Eén partijcode per winkel, ook bij een andere browser of na een afgebroken antwoord.
create schema if not exists private;
create table if not exists private.keuken_ontvangsten (
  winkel uuid not null,
  partij text not null,
  product uuid not null,
  recept text not null,
  artikel uuid not null,
  ean text not null,
  gebruiker uuid not null,
  geregistreerd timestamptz not null default now(),
  houdbaar date not null,
  gevuld integer not null,
  apart integer not null,
  ontvangen integer not null,
  mutatie bigint not null unique,
  primaire_telling integer,
  primary key (winkel,partij),
  check (gevuld - apart = ontvangen and ontvangen > 0)
);
alter table private.keuken_ontvangsten enable row level security;
revoke all on private.keuken_ontvangsten from public, anon, authenticated;

create or replace function public.keuken_ontvang_partij(
  p_org uuid, p_gebruiker uuid, p_product uuid, p_artikel uuid, p_code text, p_partij text, p_recept text,
  p_gevuld integer, p_apart integer, p_geteld integer, p_bezet integer,
  p_datum date, p_verwacht integer, p_versie timestamptz, p_nulmeting integer,
  p_oude_datum date, p_akkoord boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  partijcode text := upper(btrim(p_partij));
  p public.winkel_producten%rowtype;
  oud private.keuken_ontvangsten%rowtype;
  uit jsonb;
  sleutel text;
  vandaag date := (now() at time zone 'Europe/Amsterdam')::date;
  verkoopprijs integer;
  aantal bigint;
begin
  if uid is null or p_gebruiker is distinct from uid or not exists (
    select 1 from public.organization_members m where m.user_id=uid and m.organization_id=p_org
    and m.status='active' and m.role='Admin'
  ) then raise exception 'Geen toegang' using errcode='42501'; end if;
  if p_akkoord is not true or partijcode is null or partijcode !~ '^[A-Z0-9][A-Z0-9._/-]{0,47}$'
    or p_recept is null or p_recept !~ '^(W(0[1-9]|1[0-9]|20)|eigen-[a-zA-Z0-9-]{1,60})$'
    or p_code is null or p_code !~ '^([0-9]{8}|[0-9]{12,13})$'
    or p_gevuld is null or p_gevuld not between 1 and 999999 or p_apart is null or p_apart < 0
    or p_geteld is null or p_geteld<1 or p_gevuld-p_apart<>p_geteld
    or p_bezet is null or p_bezet not between 0 and p_geteld or p_datum is null
  then raise exception 'Ongeldige partij' using errcode='IP001'; end if;

  -- Volgorde is gelijk voor twee gelijktijdige aanroepen. Bij gelijke code
  -- hoort ook na een productwissel exact dezelfde fysieke ontvangst.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text||':'||partijcode,0));
  select * into oud from private.keuken_ontvangsten where winkel=p_org and partij=partijcode;
  if found then
    if row(oud.product,oud.recept,oud.artikel,oud.ean,oud.gevuld,oud.apart,oud.ontvangen,oud.houdbaar)
      is distinct from row(p_product,p_recept,p_artikel,p_code,p_gevuld,p_apart,p_geteld,p_datum)
    then raise exception 'Partijcode al gebruikt' using errcode='IP002'; end if;
    return jsonb_build_object('bestond',true,'mutatie',oud.mutatie::text,'aantal',oud.ontvangen,'partij',oud.partij);
  end if;
  if p_datum<vandaag or not isfinite(p_datum) then raise exception 'Controleer de datum' using errcode='IP001'; end if;
  select * into p from public.winkel_producten
    where id=p_product and organization_id=p_org for update;
  if not found or p.actief is not true or p.eenheid is distinct from 'stuk'
    or p.binnen_per_sticker is not false or p.prijscode_nr is not null or p.ean is distinct from p_code
    or p.voorraad is distinct from p_verwacht or p.updated_at is distinct from p_versie
    or p_versie is null
  then raise exception 'Scan of stand gewijzigd' using errcode='IP003'; end if;

  select a.prijs_cents into verkoopprijs from public.winkel_artikelen a
    where a.id=p_artikel and a.organization_id=p_org and a.actief and 'toonbank'=any(a.kanalen)
      and a.verkoop_per='stuk' and a.prijs_cents>0 for share;
  if not found or (p.winkelprijs_incl_cents is not null and p.winkelprijs_incl_cents<>verkoopprijs)
    or (public.scan_resolve(p_org,p_code)->>'artikel_id') is distinct from p_artikel::text
  then raise exception 'Controleer kassakoppeling en prijs' using errcode='IP004'; end if;
  select count(*) into aantal from public.winkel_artikel_slots s
    where s.artikel_id=p_artikel and s.organization_id=p_org;
  if aantal<>1 or not exists (
    select 1 from public.winkel_artikel_slots s where s.artikel_id=p_artikel and s.organization_id=p_org
      and s.standaard_product_id=p.id and s.hoeveelheid=1 and s.eenheid='stuk'
      and s.keuze='vast' and s.per='stuk'
  ) then raise exception 'Geen direct stukartikel' using errcode='IP004'; end if;
  sleutel := 'keuken:'||partijcode;
  if p.voorraad is null then
    if p_nulmeting is null or p_nulmeting not between 0 and 999999 or
       (p_nulmeting>0 and (p_oude_datum is null or p_oude_datum<vandaag or not isfinite(p_oude_datum))) or
       (p_nulmeting=0 and p_oude_datum is not null)
    then raise exception 'Controleer de eerste telling' using errcode='IP005'; end if;
    uit := public.winkel_muteer_voorraad(p_org,p.id,'telling',p_nulmeting,
      p_notitie=>'Eerste telling vóór keukenpartij '||partijcode,p_tht=>p_oude_datum,
      p_idempotency_key=>'keuken-basis:'||partijcode);
    if (uit->>'bestond')::boolean is distinct from false then
      raise exception 'Oude telling gevonden' using errcode='IP002'; end if;
  elsif p_nulmeting is not null or p_oude_datum is not null then
    raise exception 'Voorraad is al geteld' using errcode='IP003';
  end if;
  -- De ontvangst is het fysieke aantal. Reserveringen worden door de bestaande
  -- verkoopketen afgetrokken, nooit door dit scherm.
  uit := public.winkel_muteer_voorraad(p_org,p.id,'ontvangst',p_geteld,
    p_notitie=>'Inpaktafel '||partijcode||' · '||p_recept,p_tht=>p_datum,p_idempotency_key=>sleutel);
  if (uit->>'bestond')::boolean is distinct from false or (uit->'mutatie'->>'hoeveelheid')::numeric is distinct from p_geteld
    then raise exception 'Bestaande of afwijkende ontvangst' using errcode='IP002'; end if;
  insert into private.keuken_ontvangsten(winkel,partij,product,recept,artikel,ean,gebruiker,houdbaar,
      gevuld,apart,ontvangen,mutatie,primaire_telling)
    values(p_org,partijcode,p.id,p_recept,p_artikel,p_code,uid,p_datum,p_gevuld,p_apart,p_geteld,
      (uit->'mutatie'->>'id')::bigint,p_nulmeting);
  return jsonb_build_object('bestond',false,'mutatie',uit->'mutatie'->>'id','aantal',p_geteld,'partij',partijcode);
end $$;

revoke all on function public.keuken_ontvang_partij(uuid,uuid,uuid,uuid,text,text,text,integer,integer,integer,integer,date,integer,timestamptz,integer,date,boolean) from public,anon,authenticated;
grant execute on function public.keuken_ontvang_partij(uuid,uuid,uuid,uuid,text,text,text,integer,integer,integer,integer,date,integer,timestamptz,integer,date,boolean) to authenticated;
