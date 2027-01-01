// Gebruik in een lege lokale testomgeving met @electric-sql/pglite.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const db=new PGlite(),org='11111111-1234-4321-8543-000000000001',admin='11111111-1234-4321-8543-000000000002',product='11111111-1234-4321-8543-000000000003';
const sql=readFileSync(new URL('../../supabase/migrations/20270101123000_weekpakket.sql',import.meta.url),'utf8');
const fixture=`
create role authenticated;
create role anon;
create role service_role;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql as $$ select '${admin}'::uuid $$;
create table organizations(id uuid,slug text);
insert into organizations values('${org}','oefening');
create table organization_members(organization_id uuid,user_id uuid,status text,role text);
insert into organization_members values('${org}','${admin}','active','Admin');
create table website_bijsturing(organization_id uuid primary key,weekaanbod_titel text,weekaanbod_tekst text,weekaanbod_producten text[],weekaanbod_van date,weekaanbod_tot date,sluiting_tot timestamptz,sluiting_actief boolean default false,uitverkocht text[] default '{}',updated_at timestamptz default now());
create table winkel_producten(id uuid primary key,organization_id uuid,naam text,actief boolean,eenheid text,alcohol boolean,voorraad numeric,winkelprijs_incl_cents int,btw_pct int,prijs_per int,tht date,statiegeld_cents int);
insert into winkel_producten values('${product}','${org}','Gerecht',true,'gram',false,610,1400,9,1000,null,0);
create table winkel_instellingen(organization_id uuid primary key,nummer_jaar int,nummer_laatste int,nummer_prefix text);
insert into winkel_instellingen values('${org}',null,0,'HB');
create table winkel_orders(id bigint generated always as identity primary key,organization_id uuid,nummer text,token text,sleutel text,status text,bron text,leverwijze text,contact_naam text,contact_email text,contact_telefoon text,subtotaal_cents int,leverkosten_cents int,totaal_cents int,btw_cents jsonb,reservering_tot timestamptz,terug_url text,betaalwijze text,nu_te_betalen_cents int,rest_cents int,status_reden text);
create table winkel_order_regels(id bigint generated always as identity primary key,organization_id uuid,order_id bigint,artikel_id uuid,toonbank_artikel_id uuid,slug text,naam text,aantal int,eenheid text,stuk_cents int,bedrag_cents int,btw_pct int,btw_cents jsonb,btw_verdeling jsonb,alcohol boolean,eenheden int,voorraad_eenheden int,klaar_op date,afhaalmoment_tekst text,opgehaald_at timestamptz);
create table winkel_order_regel_componenten(organization_id uuid,order_regel_id bigint,product_id uuid,slot_type text,naam text,hoeveelheid numeric,eenheid text,statiegeld_cents int);
create function public.winkel_bezetting_product(uuid,bigint) returns numeric language sql as $$
 select coalesce(sum(c.hoeveelheid),0) from public.winkel_order_regel_componenten c join public.winkel_order_regels r on r.id=c.order_regel_id
 join public.winkel_orders o on o.id=r.order_id where c.product_id=$1 and o.status='bestelling' and r.opgehaald_at is null $$;
create function private.winkel_btw_cents(integer,integer,jsonb) returns jsonb language sql as $$select '{"9":100}'::jsonb$$;
create function private.toonbank_kadopakket_artikel(uuid) returns uuid language sql as $$select gen_random_uuid()$$;
create function public.toonbank_bestelling_wijzigen(uuid,bigint,text,date) returns jsonb language plpgsql as $$
begin
 if exists(select from public.winkel_order_regels where order_id=$2 and opgehaald_at is not null) then return '{"uitkomst":"al_opgehaald"}';end if;
 update public.winkel_orders set status='geannuleerd' where id=$2 and organization_id=$1 and $3='annuleren';
 return '{"uitkomst":"geannuleerd"}';
end $$;
`;
const query=async(q,args=[])=>(await db.query('select '+q+' as resultaat',args)).rows[0].resultaat;
const dag=n=>new Date(Date.now()+86400000*n).toISOString().slice(0,10);
const opzet={regels:[{id:product,per:'300',apart:'10',eenheid:'gram'}],keuken:'2',sluit:dag(3),tijd:'13:00',afhalen:[{dag:dag(5),van:'13:00',tot:'19:00',aantal:'1'},{dag:dag(6),van:'12:00',tot:'16:00',aantal:'1'}]};
const plaats=()=>query("weekactie_plaats($1,$2,null,'Weekpakket','Inhoud',1300,$3)",[org,admin,JSON.stringify(opzet)]);
const lees=()=>query('weekactie_lees($1)',[org]).then(r=>r.aanbod);
const lijst=(code=null)=>query('weekactie_beheer($1,$2,$3)',[org,admin,code]);
const rol=r=>db.exec('reset role;set role '+r);
let id;
const koop=(vak,sleutel,telefoon='0600000000',aantal=1)=>query("weekactie_reserveer($1,$2,$3,$4,'Proef',$5,$6)",[org,id,vak,aantal,telefoon,sleutel]);
try{
 await db.exec(fixture);await db.exec(sql);await db.exec(sql);
 await rol('anon');await assert.rejects(lees(),e=>e.code==='42501');
 await rol('authenticated');await assert.rejects(plaats(),e=>e.code==='42501');
 await db.exec('reset role;update winkel_producten set voorraad=609.9999999999999999999999999');
 await rol('service_role');await assert.rejects(plaats(),e=>e.code==='WP003');
 await db.exec('reset role;update winkel_producten set voorraad=610;set role service_role');
 await plaats();await assert.rejects(plaats(),e=>e.code==='WP001');
 const start=await lees();id=start.id;assert.equal(start.prijs,1300);
 await db.exec("reset role;update website_bijsturing set sluiting_actief=true;set role service_role");
 assert.equal(await lees(),null);assert.equal(await koop(0,product),null);
 await db.exec('reset role;update website_bijsturing set sluiting_actief=false;set role service_role');
 assert.equal(await koop(0,product,undefined,2),null);
 const een=await koop(0,product);assert.equal(een.bedrag,1300);
 assert.deepEqual(await koop(0,product),een);
 assert.equal(await koop(1,product),null);assert.equal(await koop(1,admin),null);
 assert.equal(await koop(0,admin,'0600000001'),null);
 const twee=await koop(1,admin,'0600000001');assert.equal(twee.bedrag,1300);
 assert.deepEqual((await lees()).vakken.map(v=>v.vrij),[0,0]);
 await rol('authenticated');assert.equal((await lijst()).length,2);
 assert.equal((await lijst(een.code))[0].status,'Geannuleerd');
 await rol('service_role');assert.deepEqual((await lees()).vakken.map(v=>v.vrij),[1,0]);
 assert.equal(await koop(0,product),null);
 await db.exec("reset role;update winkel_order_regels set opgehaald_at=now() where order_id=2;update website_bijsturing set weekaanbod_tekst=null;set role service_role");
 assert.equal(await lees(),null);assert.deepEqual(await koop(1,admin,'0600000001'),twee);
 await rol('authenticated');assert.equal((await lijst())[1].status,'Afgehaald');
 await assert.rejects(lijst(twee.code),e=>e.code==='WP004');
 await db.exec("reset role;update organization_members set role='Medewerker';set role authenticated");
 await assert.rejects(lijst(),e=>e.code==='42501');
 console.log('Online reservering geslaagd. Testdatabase, twee tijdvakken, laatste pakket, annuleren, sluiten, rollen en opnieuw proberen.');
}finally{await db.close();}
