-- De werkdag gebruikt de bestaande voorraad, kassabonnen, reserveringen en keukenontvangsten.
create schema if not exists private;
create table if not exists private.werkdag_opzet(
 org uuid not null references public.organizations(id), id uuid not null,
 versie int not null default 1, door uuid not null, bijgewerkt timestamptz not null default now(),
 opzet jsonb not null, ritme text not null check(ritme in ('los','week','twee','vier','maand')),
 verwijderd boolean not null default false, primary key(org,id)
);
create table if not exists private.werkdag_ronde(
 org uuid not null references public.organizations(id),id uuid not null,door uuid not null,
 vastgelegd timestamptz not null default now(), uitkomst jsonb not null,primary key(org,id)
);
alter table private.werkdag_opzet enable row level security;
alter table private.werkdag_ronde enable row level security;
revoke all on private.werkdag_opzet,private.werkdag_ronde from public,anon,authenticated,service_role;

create or replace function public.werkdag_lees(p_org uuid,p_kok uuid,p_kort boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 dag date := (now() at time zone 'Europe/Amsterdam')::date;
 b jsonb;
begin
 if auth.uid() is null or auth.uid() is distinct from p_kok or not exists(
   select from public.organization_members where organization_id=p_org and user_id=p_kok and status='active' and role='Admin')
 then raise exception 'Geen toegang' using errcode='42501';end if;
 b:=jsonb_build_object('plannen',coalesce((select jsonb_agg(jsonb_build_object('id',id,'versie',versie,
 'ritme',ritme,'pakket',opzet) order by bijgewerkt desc,id) from private.werkdag_opzet
 where org=p_org and not verwijderd),'[]'::jsonb));
 if p_kort then return b;end if;
 return b||jsonb_build_object('dag',dag,
 'producten',coalesce((with verkoop as (
    select winkel_product_id id,sum(-hoeveelheid) verkocht from public.winkel_voorraad_mutaties
    where organization_id=p_org and type in ('verkoop_kassa','verkoop_online') and hoeveelheid<0
      and gebeurd_at>=((dag-28)::timestamp at time zone 'Europe/Amsterdam')
      and gebeurd_at<(dag::timestamp at time zone 'Europe/Amsterdam') group by 1
 )
 select jsonb_agg(jsonb_build_object('id',p.id,'naam',p.naam,'ean',p.ean,'eenheid',p.eenheid,'versie',p.updated_at,
  'alcohol',p.alcohol,'voorraad',p.voorraad,'vrij',floor(v.vrij),'bezet',v.gereserveerd,'tht',p.tht,
  'drempel',p.drempel,'doel',p.par_niveau,'pakket',p.bestel_hoeveelheid,'opLijst',p.bestel_handmatig,
  'leverancier',l.naam,'verkocht',s.verkocht,'prijs',p.winkelprijs_incl_cents,'kost',p.inkoop_excl_cents,'per',p.prijs_per,
  'btw',p.btw_pct,'tekst',coalesce(cardinality(p.ingredienten)>0 and nullif(btrim(p.bewaren),'') is not null,false),
  'foto',coalesce(nullif(btrim(p.foto_url),'') is not null or p.foto is not null,false),
  'sticker',p.binnen_per_sticker) order by p.naam,p.id)
 from public.winkel_producten p join public.winkel_vrij_producten(p_org) v on v.product_id=p.id
 left join public.leveranciers l on l.id=p.leverancier_id and l.organization_id=p_org
 left join verkoop s on s.id=p.id
 where p.organization_id=p_org and p.actief and p.eenheid in ('stuk','gram')),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(k) order by k.tijd desc) from (
 select partij,recept,product,ontvangen,geregistreerd tijd,houdbaar,mutatie::text bewijs
 from private.keuken_ontvangsten where winkel=p_org order by geregistreerd desc limit 25) k),'[]'::jsonb),
 'rondes',coalesce((select jsonb_agg(x.uitkomst order by x.vastgelegd desc) from (select uitkomst,vastgelegd
 from private.werkdag_ronde where org=p_org order by vastgelegd desc limit 60) x),'[]'::jsonb),
 'website',(select jsonb_build_object('titel',weekaanbod_titel,'van',weekaanbod_van,'tot',weekaanbod_tot,
  'dicht',sluiting_actief and (sluiting_tot is null or sluiting_tot>now())) from public.website_bijsturing where organization_id=p_org),
 'mail',(select jsonb_build_object('wacht',count(*) filter(where status='wacht'),
  'onzeker',count(*) filter(where status='onzeker' or (status='bezig' and gewijzigd_op<now()-interval '10 minutes')),
  'overgedragen',count(*) filter(where status='overgedragen' and gewijzigd_op>=now()-interval '7 days'))
   from mail_intern.campagnebrief where org=p_org),
 'kassa',(select jsonb_build_object('bonnen',count(*) filter(where soort='verkoop'),'omzet',sum(omzet_incl_cents))
  from public.toonbank_bonnen where organization_id=p_org and kanaal='winkel' and status='afgerond' and bedrijfsdag=dag)
 );
end $$;

-- De korte versie wordt bij elke heropening vergeleken. Geen overschrijving door een tweede tab.
create or replace function public.werkdag_schrijf(p_org uuid,p_kok uuid,p_actie text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 sleutel uuid:=(p_data->>'id')::uuid; oud int:=(p_data->>'versie')::int;
 v int; p public.winkel_producten; r jsonb; n int; d date; vorige jsonb;
begin
 if auth.uid() is null or auth.uid() is distinct from p_kok or not exists(
   select from public.organization_members where organization_id=p_org and user_id=p_kok and status='active' and role='Admin')
 then raise exception 'Geen toegang' using errcode='42501';end if;
 if sleutel is null or octet_length(p_data::text)>40000 then raise exception 'Ongeldige invoer' using errcode='WD001';end if;
 if p_actie='ronde' then
   if jsonb_typeof(p_data->'ronde') is distinct from 'object' then raise exception 'Controleer de ronde' using errcode='WD001';end if;
   insert into private.werkdag_ronde(org,id,door,uitkomst) values(p_org,sleutel,p_kok,p_data->'ronde') on conflict do nothing;
   select uitkomst into vorige from private.werkdag_ronde where org=p_org and id=sleutel;
   if vorige is distinct from p_data->'ronde' then raise exception 'Ander resultaat' using errcode='WD002';end if;
   return jsonb_build_object('ok',true);
 elsif p_actie in ('plan','archief') then
   if p_actie='plan' and (jsonb_typeof(p_data->'pakket') is distinct from 'object' or length(btrim(coalesce(p_data#>>'{pakket,titel}','')))=0)
   then raise exception 'Ontbrekend pakket' using errcode='WD001';end if;
   if oud=0 and p_actie='plan' then
     insert into private.werkdag_opzet(org,id,door,opzet,ritme) values(p_org,sleutel,p_kok,p_data->'pakket',p_data->>'ritme')
      on conflict do nothing returning versie into v;
   else
     update private.werkdag_opzet set versie=versie+1, door=p_kok,bijgewerkt=clock_timestamp(),verwijderd=p_actie='archief',
       opzet=case when p_actie='plan' then p_data->'pakket' else opzet end,
       ritme=case when p_actie='plan' then p_data->>'ritme' else ritme end
      where org=p_org and id=sleutel and versie=oud and not verwijderd returning versie into v;
   end if;
   if v is null then raise exception 'Ververs de opzet' using errcode='WD002';end if;
   return jsonb_build_object('ok',true,'versie',v);
 elsif p_actie in ('eerste','bestel') then
   n:=(p_data->>'aantal')::int;
   if n is null or n<0 or n>9999999 or (p_data->'akkoord') is distinct from 'true'::jsonb
   then raise exception 'Controleer de invoer' using errcode='WD001';end if;
   select * into p from public.winkel_producten where id=(p_data->>'product')::uuid and organization_id=p_org and actief for update;
   if not found or p.updated_at is null or p.updated_at is distinct from (p_data->>'stand')::timestamptz
      or p.eenheid not in ('stuk','gram') then raise exception 'Stand is gewijzigd' using errcode='WD002';end if;
   if p_actie='eerste' then
     d:=(p_data->>'datum')::date;
     if p.voorraad is not null or p.binnen_per_sticker is not false or (n=0 and d is not null)
        or (n>0 and d is null and (p_data->'zonder') is distinct from 'true'::jsonb) or (d is not null and not isfinite(d))
     then raise exception 'Controleer de telling' using errcode='WD002';end if;
     r:=public.winkel_muteer_voorraad(p_org,p.id,'telling',n,p_notitie=>'Eerste telling vanuit Mijn werkdag',
          p_tht=>d,p_idempotency_key=>'werkdag:'||sleutel::text);
     if r->>'bestond' is distinct from 'false' or (r->'mutatie'->>'resultaat')::numeric is distinct from n
     then raise exception 'Controleer het logboek' using errcode='WD002';end if;
   else
     if n<1 or p.bestel_handmatig is not null or p.voorraad is null or p.leverancier_id is null
       then raise exception 'Controleer de bestellijst' using errcode='WD002';end if;
     update public.winkel_producten set bestel_handmatig=n where id=p.id and organization_id=p_org;
   end if;
   return jsonb_build_object('ok',true);
 end if;
 raise exception 'Onbekende keuze' using errcode='WD001';
end $$;
revoke all on function public.werkdag_lees(uuid,uuid,boolean),public.werkdag_schrijf(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.werkdag_lees(uuid,uuid,boolean),public.werkdag_schrijf(uuid,uuid,text,jsonb) to authenticated;
