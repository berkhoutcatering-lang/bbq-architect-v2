-- Betalen bij afhalen. Gebruik de bestaande toonbankorder, voorraadreservering en bon.
create schema if not exists private;
create table if not exists private.weekactie(
  id uuid primary key default gen_random_uuid(), org uuid not null, titel text not null, tekst text not null,
  van date not null, sluit timestamptz not null, prijs int not null check (prijs between 1 and 99999),
  vakken jsonb not null, regels jsonb not null, actief boolean not null default true,
  beheerder uuid not null, gemaakt timestamptz not null default now()
);
create unique index if not exists weekactie_actief on private.weekactie(org) where actief;
create table if not exists private.weekafhaal(
  org uuid not null, actie uuid not null references private.weekactie(id), vak int not null,
  aantal int not null check(aantal between 1 and 10), order_id bigint primary key references public.winkel_orders(id),
  sleutel uuid not null, unique(org,sleutel)
);
create index if not exists weekafhaal_actie on private.weekafhaal(actie,vak);
alter table private.weekactie enable row level security;
alter table private.weekafhaal enable row level security;
revoke all on private.weekactie,private.weekafhaal from public,anon,authenticated,service_role;

create or replace function private.weekruimte(a private.weekactie)
returns integer language sql stable set search_path='' as $$
 select case when count(*)=jsonb_array_length(a.regels)
   then greatest(0,least(9999999,min(div((p.voorraad-public.winkel_bezetting_product(p.id,null)-(r->>'apart')::int),(r->>'per')::numeric))))::int
   else 0 end
 from jsonb_array_elements(a.regels) r join public.winkel_producten p on p.id=(r->>'id')::uuid
 where p.organization_id=a.org and p.actief and not p.alcohol and p.voorraad is not null
   and p.eenheid=r->>'eenheid' and coalesce(p.statiegeld_cents,0)=0
   and p.winkelprijs_incl_cents>0 and p.prijs_per>0 and p.btw_pct in (0,9,21)
   and (p.tht is null or p.tht>=(select max((v->>'dag')::date) from jsonb_array_elements(a.vakken) v))
$$;
revoke all on function private.weekruimte(private.weekactie) from public,anon,authenticated,service_role;

-- Alleen vanuit de server na controle van sessie, beheerder, getoonde tekst en webconfiguratie.
create or replace function public.weekactie_plaats(p_org uuid,p_beheerder uuid,p_versie timestamptz,
 p_titel text,p_tekst text,p_prijs integer,p_opzet jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare w public.website_bijsturing; a private.weekactie; v jsonb; totaal int:=0;
 vandaag date:=(now() at time zone 'Europe/Amsterdam')::date;
 vorig timestamp; beginvak timestamp;
begin
 if not exists(select from public.organization_members where organization_id=p_org and user_id=p_beheerder and role='Admin' and status='active')
 then raise exception 'beheerder' using errcode='42501';end if;
 select * into w from public.website_bijsturing where organization_id=p_org for update;
 if w.updated_at is distinct from p_versie or w.weekaanbod_tot>=vandaag or 'weekpakket'=any(w.uitverkocht)
 or (w.sluiting_actief and (w.sluiting_tot is null or w.sluiting_tot>now()))
 then raise exception 'lopende actie of sluiting' using errcode='WP001';end if;
 if jsonb_array_length(p_opzet->'regels') not between 1 and 20 or jsonb_array_length(p_opzet->'afhalen') not between 1 and 2
 or exists(select from jsonb_array_elements(p_opzet->'regels') r where (r->>'per')::int<1 or (r->>'apart')::int<0)
 or (select count(distinct (r->>'id')::uuid) from jsonb_array_elements(p_opzet->'regels') r)<>jsonb_array_length(p_opzet->'regels')
 or (p_opzet->>'sluit')::date<=vandaag or p_prijs not between 1 and 99999
 then raise exception 'opzet' using errcode='WP002';end if;
 vorig:=(p_opzet->>'sluit')::date+(p_opzet->>'tijd')::time;
 for v in select * from jsonb_array_elements(p_opzet->'afhalen') loop
   beginvak:=(v->>'dag')::date+(v->>'van')::time;
   if beginvak<vorig or (v->>'van')::time>=(v->>'tot')::time or (v->>'dag')::date>vandaag+366 or (v->>'aantal')::int<1
   then raise exception 'afhaalmoment' using errcode='WP002';end if;
   vorig:=(v->>'dag')::date+(v->>'tot')::time;
   totaal:=totaal+(v->>'aantal')::int;
 end loop;
 update private.weekactie set actief=false where org=p_org and actief;
 insert into private.weekactie(org,titel,tekst,van,sluit,prijs,vakken,regels,beheerder)
 values(p_org,p_titel,p_tekst,vandaag,((p_opzet->>'sluit')::date+(p_opzet->>'tijd')::time) at time zone 'Europe/Amsterdam',
 p_prijs,p_opzet->'afhalen',p_opzet->'regels',p_beheerder) returning * into a;
 perform 1 from public.winkel_producten where organization_id=p_org and id in (select (r->>'id')::uuid from jsonb_array_elements(a.regels) r)
 order by id for update;
 if totaal>(p_opzet->>'keuken')::int or totaal>private.weekruimte(a)
 then raise exception 'controleer voorraad, datum, btw, statiegeld, prijs en capaciteit' using errcode='WP003';end if;
 if w.organization_id is null then
   insert into public.website_bijsturing(organization_id,weekaanbod_van,weekaanbod_tot,weekaanbod_titel,weekaanbod_tekst,weekaanbod_producten)
   values(p_org,vandaag,(p_opzet->>'sluit')::date,p_titel,p_tekst,array['weekpakket']) returning * into w;
 else
   update public.website_bijsturing set weekaanbod_van=vandaag,weekaanbod_tot=(p_opzet->>'sluit')::date,
     weekaanbod_titel=p_titel,weekaanbod_tekst=p_tekst,weekaanbod_producten=array['weekpakket'],updated_at=now()
   where organization_id=p_org returning * into w;
 end if;
 return to_jsonb(w);
end $$;
revoke all on function public.weekactie_plaats(uuid,uuid,timestamptz,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.weekactie_plaats(uuid,uuid,timestamptz,text,text,integer,jsonb) to service_role;

-- Een wijziging via de algemene websitebediening mag een oude verkoop nooit heropenen.
create or replace function private.weekactie_stop() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
   update private.weekactie set actief=false where org=old.organization_id and actief;
 else
   update private.weekactie set actief=false where org=new.organization_id and actief
   and row(titel,tekst,van,(sluit at time zone 'Europe/Amsterdam')::date,array['weekpakket'])
       is distinct from row(new.weekaanbod_titel,new.weekaanbod_tekst,new.weekaanbod_van,new.weekaanbod_tot,new.weekaanbod_producten);
 end if;
 return null;
end $$;
revoke all on function private.weekactie_stop() from public,anon,authenticated,service_role;
drop trigger if exists weekactie_sluiten on public.website_bijsturing;
create trigger weekactie_sluiten after update or delete on public.website_bijsturing for each row execute function private.weekactie_stop();

create or replace function public.weekactie_lees(p_org uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.weekactie; vrij int; vakken jsonb; winkel text;
begin
 select slug into winkel from public.organizations where id=p_org;
 select x.* into a from private.weekactie x join public.website_bijsturing w on w.organization_id=x.org
 where x.org=p_org and x.actief and x.sluit>clock_timestamp() and w.weekaanbod_producten=array['weekpakket']
 and w.weekaanbod_titel=x.titel and w.weekaanbod_tekst=x.tekst and w.weekaanbod_van=x.van
 and w.weekaanbod_tot=(x.sluit at time zone 'Europe/Amsterdam')::date
 and not 'weekpakket'=any(w.uitverkocht) and (not w.sluiting_actief or w.sluiting_tot<=now());
 if not found then return jsonb_build_object('winkel',winkel,'aanbod',null);end if;
 vrij:=private.weekruimte(a);
 select jsonb_agg(jsonb_build_object('nr',nr-1,'dag',v->>'dag','van',v->>'van','tot',v->>'tot',
   'vrij',greatest(0,least(vrij,(v->>'aantal')::int-coalesce((
     select sum(b.aantal) from private.weekafhaal b join public.winkel_orders o on o.id=b.order_id
     where b.actie=a.id and b.vak=nr-1 and o.status<>'geannuleerd'),0)))) order by nr)
 into vakken from jsonb_array_elements(a.vakken) with ordinality as vv(v,nr);
 return jsonb_build_object('winkel',winkel,'aanbod',jsonb_build_object('id',a.id,'titel',a.titel,'tekst',a.tekst,
   'prijs',a.prijs,'sluit',a.sluit,'vakken',vakken));
end $$;
revoke all on function public.weekactie_lees(uuid) from public,anon,authenticated;
grant execute on function public.weekactie_lees(uuid) to service_role;

-- Exact dezelfde vorm als de toonbankbestelling (contract 1.4).
-- Een weekpakket kan ook losse grammen bevatten zonder eigen toonbankartikel.
create or replace function public.weekactie_reserveer(p_org uuid,p_actie uuid,p_vak integer,p_aantal integer,
 p_naam text,p_telefoon text,p_sleutel uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  a private.weekactie; b private.weekafhaal; o public.winkel_orders; i public.winkel_instellingen;
  actueel jsonb; dag date; jaar int; nummer text; bedrag int; artikel uuid;
  btw int; verdeling jsonb; per_btw jsonb; regel bigint; j int;
begin
 if p_sleutel is null or p_naam is null or char_length(btrim(p_naam)) not between 1 and 60 or p_naam~'[[:cntrl:]]'
 or p_telefoon is null or p_telefoon!~'^[+]?[0-9 -]{8,23}$' or length(regexp_replace(p_telefoon,'[^0-9]','','g')) not between 8 and 15
 or p_vak is null or p_vak not in (0,1) or p_aantal is null or p_aantal not between 1 and 10
 then return null;end if;
 -- Eerst de ordernummerreeks, daarna de publicatie en de producten in dezelfde volgorde als in de kassa.
 select * into i from public.winkel_instellingen where organization_id=p_org for update;
 if not found then return null;end if;
 select * into b from private.weekafhaal where org=p_org and sleutel=p_sleutel;
 if found then
   select * into o from public.winkel_orders where id=b.order_id and organization_id=p_org;
   if o.status='geannuleerd' or row(b.actie,b.vak,b.aantal,o.contact_naam,o.contact_telefoon)
       is distinct from row(p_actie,p_vak,p_aantal,p_naam,p_telefoon)
   then return null;end if;
   return jsonb_build_object('code',o.nummer,'bedrag',o.totaal_cents);
 end if;
 perform 1 from public.website_bijsturing where organization_id=p_org for update;
 select * into a from private.weekactie where id=p_actie and org=p_org and actief for update;
 if not found then return null;end if;
 perform 1 from public.winkel_producten where organization_id=p_org and id in (select (r->>'id')::uuid from jsonb_array_elements(a.regels) r)
 order by id for update;
 actueel:=public.weekactie_lees(p_org)->'aanbod';
 if actueel->>'id' is distinct from p_actie::text or coalesce((actueel->'vakken'->p_vak->>'vrij')::int,0)<p_aantal
 then return null; end if;
 -- Ook bij twee apparaten per klant nooit stilzwijgend dezelfde bestelling verdubbelen.
 if exists(select from private.weekafhaal f join public.winkel_orders wo on wo.id=f.order_id
   where f.actie=p_actie and wo.status<>'geannuleerd' and regexp_replace(wo.contact_telefoon,'[^0-9]','','g')=regexp_replace(p_telefoon,'[^0-9]','','g'))
 then return null;end if;
 dag:=(a.vakken->p_vak->>'dag')::date;
 select max(pct),jsonb_agg(jsonb_build_object('pct',pct,'gewicht',waarde) order by pct desc)
 into btw,verdeling from (
   select p.btw_pct as pct,greatest(1,round(sum(p.winkelprijs_incl_cents::numeric*(r->>'per')::int/p.prijs_per))) as waarde
   from jsonb_array_elements(a.regels) r join public.winkel_producten p on p.id=(r->>'id')::uuid
   where p.organization_id=p_org group by p.btw_pct
 ) x;
 if jsonb_array_length(verdeling)=1 then verdeling:=null;end if;
 per_btw:=private.winkel_btw_cents(a.prijs,btw,verdeling);
 artikel:=private.toonbank_kadopakket_artikel(p_org);
 jaar:=extract(year from now() at time zone 'Europe/Amsterdam')::int;
 i.nummer_laatste:=case when i.nummer_jaar=jaar then i.nummer_laatste+1 else 1 end;
 update public.winkel_instellingen set nummer_jaar=jaar,nummer_laatste=i.nummer_laatste where organization_id=p_org;
 nummer:=i.nummer_prefix||'-'||jaar||'-'||lpad(i.nummer_laatste::text,greatest(4,length(i.nummer_laatste::text)),'0');
 bedrag:=p_aantal*a.prijs;
 insert into public.winkel_orders(organization_id,nummer,token,sleutel,status,bron,leverwijze,contact_naam,contact_email,contact_telefoon,
 subtotaal_cents,leverkosten_cents,totaal_cents,btw_cents,reservering_tot,terug_url,betaalwijze,nu_te_betalen_cents,rest_cents,status_reden)
 values(p_org,nummer,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),'weekpakket-'||p_sleutel,
 'bestelling','toonbank','afhalen',p_naam,'',p_telefoon,bedrag,0,bedrag,
 (select jsonb_object_agg(k,v::int*p_aantal) from jsonb_each_text(per_btw) t(k,v)),
 (dag+1)::timestamp at time zone 'Europe/Amsterdam','','bij_afhalen',0,0,'Weekpakket via website, betalen bij ophalen') returning * into o;
 for j in 1..p_aantal loop
   insert into public.winkel_order_regels(organization_id,order_id,artikel_id,toonbank_artikel_id,slug,naam,aantal,eenheid,stuk_cents,
    bedrag_cents,btw_pct,btw_cents,btw_verdeling,alcohol,eenheden,voorraad_eenheden,klaar_op,afhaalmoment_tekst)
   values(p_org,o.id,artikel,gen_random_uuid(),'toonbank-kadopakket-op-bestelling',left(a.titel,40),1,'per stuk',a.prijs,a.prijs,
     btw,per_btw,verdeling,false,0,0,dag,(a.vakken->p_vak->>'van')||'–'||(a.vakken->p_vak->>'tot')) returning id into regel;
   insert into public.winkel_order_regel_componenten(organization_id,order_regel_id,product_id,slot_type,naam,hoeveelheid,eenheid,statiegeld_cents)
     select p_org,regel,p.id,'overig',left(p.naam,200),(r->>'per')::int,p.eenheid,0
     from jsonb_array_elements(a.regels) r join public.winkel_producten p on p.id=(r->>'id')::uuid and p.organization_id=p_org;
 end loop;
 insert into private.weekafhaal(org,actie,vak,aantal,order_id,sleutel) values(p_org,p_actie,p_vak,p_aantal,o.id,p_sleutel);
 return jsonb_build_object('code',o.nummer,'bedrag',bedrag);
end $$;
revoke all on function public.weekactie_reserveer(uuid,uuid,integer,integer,text,text,uuid) from public,anon,authenticated;
grant execute on function public.weekactie_reserveer(uuid,uuid,integer,integer,text,text,uuid) to service_role;

-- Beheer toont de open bestellingen, ook na intrekken. De bestaande bon bepaalt of iets is afgehaald.
create or replace function public.weekactie_beheer(p_org uuid,p_gebruiker uuid,p_nummer text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare bestelling bigint; antwoord jsonb;
begin
 if auth.uid() is null or auth.uid() is distinct from p_gebruiker or not exists(select from public.organization_members
   where organization_id=p_org and user_id=p_gebruiker and status='active' and role='Admin')
 then raise exception 'beheerder' using errcode='42501';end if;
 if p_nummer is not null then
   select o.id into bestelling from private.weekafhaal f join public.winkel_orders o on o.id=f.order_id
    where f.org=p_org and o.organization_id=p_org and o.nummer=p_nummer and o.status='bestelling';
   if bestelling is null then raise exception 'controleer status' using errcode='WP004';end if;
   antwoord:=public.toonbank_bestelling_wijzigen(p_org,bestelling,'annuleren',null);
   if antwoord->>'uitkomst' is distinct from 'geannuleerd' then raise exception 'controleer kassa' using errcode='WP004';end if;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('code',o.nummer,'naam',o.contact_naam,'telefoon',o.contact_telefoon,
   'dag',r.dag,'van',a.vakken->f.vak->>'van','tot',a.vakken->f.vak->>'tot','aantal',f.aantal,'titel',a.titel,
   'bedrag',o.totaal_cents,'status',case when o.status='geannuleerd' then 'Geannuleerd' when r.af then 'Afgehaald' else 'Te ontvangen' end,
   'inhoud',(select jsonb_agg(jsonb_build_object('naam',c.naam,'hoeveelheid',c.hoeveelheid,'eenheid',c.eenheid) order by c.naam)
      from public.winkel_order_regel_componenten c where c.order_regel_id=r.eerste and c.organization_id=p_org))
   order by r.dag,a.vakken->f.vak->>'van',o.nummer)
   from private.weekafhaal f join private.weekactie a on a.id=f.actie and a.org=f.org
   join public.winkel_orders o on o.id=f.order_id and o.organization_id=f.org
   cross join lateral (select min(klaar_op) dag,min(id) eerste,bool_and(opgehaald_at is not null) af from public.winkel_order_regels
      where order_id=o.id and organization_id=p_org) r
   where f.org=p_org and ((o.status='bestelling' and not r.af) or r.dag>=((now() at time zone 'Europe/Amsterdam')::date-7))), '[]'::jsonb);
end $$;
revoke all on function public.weekactie_beheer(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.weekactie_beheer(uuid,uuid,text) to authenticated;
