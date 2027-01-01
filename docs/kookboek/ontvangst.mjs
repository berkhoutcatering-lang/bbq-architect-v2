// Lege in-memory database. De test kan geen verbinding met een echte winkel openen.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const db=new PGlite();
const org='11111111-1234-4321-8543-000000000001', gebruiker='11111111-1234-4321-8543-000000000002';
const product='11111111-1234-4321-8543-000000000003', artikel='11111111-1234-4321-8543-000000000004';
const ean='4006381333931',versie='2026-12-30T01:02:03.001+00:00';
const sql=readFileSync(new URL('../../supabase/migrations/20270101120000_inpakontvangst.sql',import.meta.url),'utf8');
const basis=`
create role authenticated;
create role anon;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql set search_path=public as $$  select '${gebruiker}'::uuid $$;
create function private.vereis_org(uuid) returns void language plpgsql set search_path=public as $$  begin
  if $1 <> '${org}' then raise exception 'andere winkel'; end if;
end $$;
create table organization_members(organization_id uuid,user_id uuid,status text,role text);
insert into organization_members values('${org}','${gebruiker}','active','Admin');
create table winkel_producten(id uuid primary key,organization_id uuid,naam text,actief boolean,eenheid text,
    binnen_per_sticker boolean,prijscode_nr text,ean text,voorraad numeric,updated_at timestamptz,
    winkelprijs_incl_cents integer,inkoop_excl_cents integer,prijs_per integer default 1,tht date,
    inventory_id integer,laatste_beweging_at timestamptz);
insert into winkel_producten(id,organization_id,naam,actief,eenheid,binnen_per_sticker,ean,updated_at,winkelprijs_incl_cents)
values('${product}','${org}','Test',true,'stuk',false,'${ean}','${versie}',699);
create table winkel_artikelen(id uuid primary key,organization_id uuid,actief boolean,kanalen text[],verkoop_per text,
    prijs_cents integer,toonbank_favoriet boolean,toonbank_volgorde integer,naam text);
insert into winkel_artikelen values('${artikel}','${org}',true,'{toonbank}','stuk',699,false,1,'Voorbeeld');
create table winkel_artikel_slots(artikel_id uuid,organization_id uuid,standaard_product_id uuid,hoeveelheid numeric,eenheid text,keuze text,per text);
insert into winkel_artikel_slots values('${artikel}','${org}','${product}',1,'stuk','vast','stuk');
create table voorraad_plekken(id uuid,organization_id uuid,soort text);
create table winkel_voorraad_mutaties(id bigint generated always as identity, organization_id uuid,plek_id uuid,winkel_product_id uuid,
 type text,reden text,hoeveelheid numeric,resultaat numeric,waarde_cents integer,tht date,order_id bigint,
 order_regel_id bigint,inventory_id integer,stock_movement_id bigint,inkoop_order_id uuid,door_user_id uuid,notitie text,
 idempotency_key text,gebeurd_at timestamptz,toonbank_bon_regel_id bigint,unique(organization_id,idempotency_key));
`;
const simulatie=`
create function scan_resolve(p_org uuid,p_code text) returns jsonb language sql set search_path=public as $$
 select jsonb_build_object('artikel_id',a.id) from winkel_artikelen a join winkel_artikel_slots s on s.artikel_id=a.id
 join winkel_producten p on p.id=s.standaard_product_id where a.organization_id=p_org and p.ean=p_code limit 1
$$;
create function winkel_muteer_voorraad(p_org uuid,p_product_id uuid,p_type text,p_hoeveelheid numeric,
 p_notitie text default null,p_tht date default null,p_idempotency_key text default null) returns jsonb language plpgsql set search_path=public as $$
declare m winkel_voorraad_mutaties;
begin
 if exists(select from winkel_voorraad_mutaties where organization_id=p_org and idempotency_key=p_idempotency_key)
 then return '{"bestond":true}'; end if;
 update winkel_producten set voorraad=case when p_type='telling' then p_hoeveelheid else voorraad+p_hoeveelheid end,
 tht=least(tht,p_tht) where id=p_product_id and organization_id=p_org;
 insert into winkel_voorraad_mutaties(organization_id,winkel_product_id,type,hoeveelheid,idempotency_key,tht)
 values(p_org,p_product_id,p_type,p_hoeveelheid,p_idempotency_key,p_tht) returning * into m;
 return jsonb_build_object('mutatie',to_jsonb(m),'bestond',false);
end $$;
`;
const start=[org,gebruiker,product,artikel,ean,'P-001','W05',108,2,106,8,'2099-12-21',null,versie,4,'2099-12-10',true];
const boek=(waarden={})=>db.query('select public.keuken_ontvang_partij('+start.map((_,i)=>'$'+(i+1)).join(',')+') as bon',
   Object.assign([...start],waarden)).then(r=>r.rows[0].bon);
const stand=async()=>Number((await db.query('select voorraad from winkel_producten')).rows[0].voorraad);
const regels=async()=>Number((await db.query('select count(*) as n from winkel_voorraad_mutaties')).rows[0].n);
const stop=(code,args)=>assert.rejects(boek(args),e=>e.code===code);
try{
 await db.exec(basis);
 await db.exec(simulatie);
 await db.exec(sql);await db.exec(sql);
 await db.exec('set role anon');
 await stop('42501',{});
 await db.exec('reset role;set role authenticated');
 await stop('42501',{1:artikel});
 await stop('IP001',{16:false});
 await stop('IP001',{9:98});
 await stop('IP001',{10:107});
 await stop('IP005',{14:null});
 await stop('IP005',{15:null});
 await db.exec("reset role;update winkel_producten set binnen_per_sticker=true;set role authenticated");
 await stop('IP003',{});
 await db.exec("reset role;update winkel_producten set binnen_per_sticker=false;update winkel_artikelen set prijs_cents=700;set role authenticated");
 await stop('IP004',{});
 await db.exec("reset role;update winkel_artikelen set prijs_cents=699");
 // Simuleer een databasefout ná de nulmeting. De eerste telling moet ook terugdraaien.
 await db.exec("alter table winkel_voorraad_mutaties add constraint onderbroken check (type<>'ontvangst');set role authenticated");
 await stop('23514',{});
 await db.exec("reset role;alter table winkel_voorraad_mutaties drop constraint onderbroken");
 assert.equal(await regels(),0);
 assert.equal((await db.query("select voorraad from winkel_producten")).rows[0].voorraad,null);
 await db.exec("set role authenticated");
 const [eerste,tweede]=await Promise.all([boek(),boek({5:' p-001 '})]);
 assert.equal(eerste.bestond,false);assert.equal(tweede.bestond,true);
 assert.equal(eerste.mutatie,tweede.mutatie);assert.equal(eerste.aantal,106);
 await stop('IP002',{7:109,9:107});
 await stop('IP003',{5:'P-002'});
 await db.exec('reset role');
 assert.equal(await regels(),2);assert.equal(await stand(),110);
 assert.equal((await db.query('select tht::text as t from winkel_producten')).rows[0].t,'2099-12-10');
 await db.exec("set role authenticated");
 const derde=await boek({5:'P-002',12:110,14:null,15:null});
 assert.equal(derde.bestond,false);
 await db.exec("reset role");
 assert.equal(await regels(),3);assert.equal(await stand(),216);
 await db.exec("update organization_members set role='Medewerker';set role authenticated");
 await stop('42501',{});
 console.log('Ontvangst geslaagd. Toegang, nulmeting, rollback, herhaling, kassaprijs, oudere datum, nieuwe voorraad en artikel via sticker.');
}finally{await db.close();}
