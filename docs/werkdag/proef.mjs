// Node 24, @electric-sql/pglite. Alleen geheugen, zonder netwerk, .env of bedrijfsgegevens.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const sql = readFileSync(new URL('../../supabase/migrations/20270101131000_werkdag.sql',import.meta.url),'utf8');
const uuid = n => '11111111-1234-4321-8543-'+String(n).padStart(12,'0');
const org=uuid(1), ander=uuid(2), kok=uuid(3), artikel=uuid(4), tweede=uuid(5), planId=uuid(6);
const versie='2026-01-01T10:00:00+00:00';
const datum="(now() at time zone 'Europe/Amsterdam')::date";
const fixture=`
create role authenticated; create role anon; create role service_role;
create schema auth; create schema private; create schema mail_intern;
create function auth.uid() returns uuid language sql as $$ select '${kok}'::uuid $$;
create table organizations(id uuid primary key);
insert into organizations values('${org}'),('${ander}');
create table organization_members(organization_id uuid,user_id uuid,status text,role text);
insert into organization_members values('${org}','${kok}','active','Admin'),('${ander}','${kok}','active','Medewerker');
create table leveranciers(id uuid primary key,organization_id uuid,naam text);
insert into leveranciers values('${uuid(9)}','${org}','Proefleverancier');
create table winkel_producten(id uuid primary key,organization_id uuid,naam text,actief boolean,eenheid text,
 ean text,updated_at timestamptz not null default '${versie}',alcohol boolean default false,voorraad numeric,
 tht date,drempel numeric,par_niveau numeric,bestel_hoeveelheid numeric,bestel_handmatig numeric,leverancier_id uuid,
 winkelprijs_incl_cents integer,inkoop_excl_cents integer,prijs_per integer,btw_pct int,
 ingredienten text[],bewaren text,foto_url text,foto text,binnen_per_sticker boolean default false);
insert into winkel_producten(id,organization_id,naam,actief,eenheid,leverancier_id) values
 ('${artikel}','${org}','Bakje',true,'stuk','${uuid(9)}'),('${tweede}','${ander}','Andere winkel',true,'gram',null),
 ('${uuid(7)}','${org}','Vervallen',false,'stuk',null),('${uuid(8)}','${org}','Sticker',true,'stuk',null);
update winkel_producten set binnen_per_sticker=true where id='${uuid(8)}';
update winkel_producten set ingredienten=array['Proef'],bewaren='Test',foto_url='voorbeeld',drempel=5,par_niveau=12,
 bestel_hoeveelheid=4,prijs_per=1,btw_pct=9,winkelprijs_incl_cents=500,inkoop_excl_cents=150 where id='${artikel}';
create table winkel_voorraad_mutaties(organization_id uuid,winkel_product_id uuid,type text,hoeveelheid numeric,
 gebeurd_at timestamptz default now(),idempotency_key text,unique(organization_id,idempotency_key));
insert into winkel_voorraad_mutaties(organization_id,winkel_product_id,type,hoeveelheid,gebeurd_at) values
 ('${org}','${artikel}','verkoop_kassa',-2,(${datum}-28)::timestamp at time zone 'Europe/Amsterdam'),
 ('${org}','${artikel}','verkoop_online',-3,(${datum}-1)::timestamp at time zone 'Europe/Amsterdam'),
 ('${org}','${artikel}','verkoop_online',-50,(${datum}-29)::timestamp at time zone 'Europe/Amsterdam'),
 ('${org}','${artikel}','verkoop_kassa',-40,now()),('${ander}','${tweede}','verkoop_kassa',-60,now()-interval '2 days');
create function winkel_vrij_producten(p_org uuid)
 returns table(product_id uuid,naam text,eenheid text,ligt_er numeric,gereserveerd numeric,vrij numeric,bijgehouden boolean)
 language sql as $$select id,p.naam,p.eenheid,voorraad,2::numeric,voorraad-2,voorraad is not null
 from public.winkel_producten p where organization_id=p_org$$;
-- De testdubbel schrijft eerst product en mutatie. Bij een afwijkend logboekantwoord moeten beide terugdraaien.
create function winkel_muteer_voorraad(p_org uuid,p_product_id uuid,p_type text,p_hoeveelheid numeric,
 p_notitie text default null,p_tht date default null,p_idempotency_key text default null)
 returns jsonb language plpgsql as $$
begin
 update public.winkel_producten set voorraad=p_hoeveelheid,updated_at=clock_timestamp(),tht=p_tht
 where id=p_product_id and organization_id=p_org;
 insert into public.winkel_voorraad_mutaties(organization_id,winkel_product_id,type,hoeveelheid,idempotency_key)
 values(p_org,p_product_id,p_type,p_hoeveelheid,p_idempotency_key);
 return jsonb_build_object('mutatie',jsonb_build_object('resultaat',case when p_hoeveelheid=99 then 98 else p_hoeveelheid end),'bestond',false);
end $$;
create table private.keuken_ontvangsten(winkel uuid,partij text,recept text,product uuid,ontvangen int,geregistreerd timestamptz,houdbaar date,mutatie bigint);
insert into private.keuken_ontvangsten select '${org}', 'P-'||n,'W01','${artikel}',4,now()-make_interval(mins=>n),${datum}+5,n from generate_series(1,27) n;
insert into private.keuken_ontvangsten values('${ander}','ANDERS','W02','${tweede}',5,now(),${datum}+4,200);
create table website_bijsturing(organization_id uuid,weekaanbod_titel text,weekaanbod_van date,weekaanbod_tot date,sluiting_actief boolean,sluiting_tot timestamptz);
insert into website_bijsturing values('${org}','Testactie',${datum},${datum}+3,true,null);
create table mail_intern.campagnebrief(org uuid,status text,gewijzigd_op timestamptz);
insert into mail_intern.campagnebrief values('${org}','wacht',now()),('${org}','onzeker',now()),
 ('${org}','bezig',now()-interval '11 minutes'),('${org}','bezig',now()),
 ('${org}','overgedragen',now()),('${org}','overgedragen',now()-interval '8 days'),('${ander}','wacht',now());
create table toonbank_bonnen(organization_id uuid,kanaal text,status text,bedrijfsdag date,soort text,omzet_incl_cents int);
insert into toonbank_bonnen values('${org}','winkel','afgerond',${datum},'verkoop',999),
 ('${org}','winkel','afgerond',${datum},'tegenbon',-49),('${ander}','winkel','afgerond',${datum},'verkoop',500),
 ('${org}','winkel','afgerond',${datum}-1,'verkoop',499);
`;
const query=async(q,args=[]) => (await db.query('select '+q+' as resultaat',args)).rows[0].resultaat;
const lees=(winkel=org,kort=false,id=kok)=>query('werkdag_lees($1,$2,$3)',[winkel,id,kort]);
const schrijf=(actie,data,winkel=org,id=kok)=>query('werkdag_schrijf($1,$2,$3,$4)',[winkel,id,actie,JSON.stringify(data)]);
const blok=(werk,code='42501')=>assert.rejects(werk,e=>e.code===code);
const plan={id:planId,versie:0,ritme:'week',pakket:{versie:1,titel:'Test',zin:'',prijs:'10,00',keuken:'3',
 regels:[{id:artikel,eenheid:'stuk',per:'1',apart:'0'}],sluit:'2099-01-01',tijd:'13:00',afhalen:[{dag:'2099-01-02',van:'10:00',tot:'14:00',aantal:'3'}]}};
const telling={id:uuid(10),product:artikel,stand:versie,aantal:6,akkoord:true,datum:'2099-01-02',zonder:false};
try{
 await db.exec(fixture);await db.exec(sql);await db.exec(sql);
 for(const rol of ['anon','service_role']){
   await db.exec('reset role; set role '+rol);
   await blok(lees());await blok(schrijf('eerste',telling));
 }
 await db.exec('reset role;set role authenticated');
 await blok(db.query('select * from private.werkdag_opzet'));
 await blok(lees(ander));await blok(lees(org,true,tweede));await blok(schrijf('plan',plan,ander));
 await blok(schrijf('plan',plan,org,artikel));
 await blok(schrijf('fout',plan),'WD001');await blok(schrijf('plan',{}),'WD001');
 const start=await lees();
 assert.equal(start.producten.length,2);
 const bak=start.producten[0];
 assert.equal(bak.voorraad,null);assert.equal(bak.vrij,null);assert.equal(bak.verkocht,5);
 assert.equal(bak.tekst,true);assert.equal(bak.foto,true);assert.equal(bak.leverancier,'Proefleverancier');
 assert.equal(start.website.dicht,true);
 assert.deepEqual(start.mail,{wacht:1,onzeker:2,overgedragen:1});
 assert.deepEqual(start.kassa,{bonnen:1,omzet:950});
 assert.equal(start.recent.length,25);assert.equal(start.recent[0].bewijs,'1');assert.equal(start.recent[24].partij,'P-25');
 assert.deepEqual(await lees(org,true),{plannen:[]});
 assert.deepEqual(await schrijf('plan',plan),{ok:true,versie:1});
 await blok(schrijf('plan',plan),'WD002');
 const gewijzigd={...plan,versie:1,ritme:'maand'};
 assert.equal((await schrijf('plan',gewijzigd)).versie,2);
 assert.deepEqual((await lees(org,true)).plannen,[{...gewijzigd,versie:2}]);
 await blok(schrijf('archief',{id:planId,versie:1}),'WD002');
 assert.equal((await schrijf('archief',{id:planId,versie:2})).versie,3);
 assert.deepEqual((await lees()).plannen,[]);
 await blok(schrijf('plan',{...plan,versie:3}),'WD002');
 const ronde={id:uuid(11),ronde:{naam:'Proef',dag:start.dag,aantal:5,minuten:20,afval:0,opbrengst:1000,inkoop:200,extra:50,uurtarief:1200,notitie:''}};
 await schrijf('ronde',ronde);await schrijf('ronde',ronde);
 await blok(schrijf('ronde',{...ronde,ronde:{...ronde.ronde,minuten:21}}),'WD002');
 assert.deepEqual((await lees()).rondes,[ronde.ronde]);
 await blok(schrijf('eerste',{...telling,akkoord:false}),'WD001');
 for(const verschil of [{product:tweede},{product:uuid(8)},{datum:null},{aantal:0},{aantal:99},{stand:'2025-12-01'}])
   await blok(schrijf('eerste',{...telling,...verschil}),'WD002');
 assert.equal((await lees()).producten[0].voorraad,null);
 await db.exec('reset role');
 assert.equal(await query("(select count(*)::int from winkel_voorraad_mutaties where type='telling')"),0);
 await db.exec('set role authenticated');
 await blok(schrijf('bestel',telling),'WD002');
 assert.deepEqual(await schrijf('eerste',telling),{ok:true});
 const geteld=(await lees()).producten[0];
 assert.equal(geteld.voorraad,6);assert.equal(geteld.vrij,4);assert.equal(geteld.tht,telling.datum);
 await blok(schrijf('eerste',telling),'WD002');await blok(schrijf('bestel',telling),'WD002');
 const bestelling={id:uuid(12),product:artikel,stand:geteld.versie,aantal:8,akkoord:true};
 await schrijf('bestel',bestelling);await blok(schrijf('bestel',bestelling),'WD002');
 assert.equal((await lees()).producten[0].opLijst,8);
 await db.exec("reset role;update organization_members set role='Admin';set role authenticated");
 await schrijf('plan',plan,ander);
 await schrijf('eerste',{...telling,product:tweede,datum:null,aantal:0},ander);
 const buur=await lees(ander);
 assert.equal(buur.producten.length,1);assert.equal(buur.producten[0].voorraad,0);
 assert.equal(buur.plannen.length,1);assert.deepEqual(buur.rondes,[]);assert.equal(buur.recent[0].partij,'ANDERS');
 assert.equal(buur.website,null);assert.equal(buur.kassa.omzet,500);
 assert.equal((await lees()).producten[0].voorraad,6);assert.equal((await lees()).plannen.length,0);
 await db.exec("reset role;update organization_members set status='inactive';set role authenticated");
 await blok(lees());await blok(schrijf('ronde',ronde));
 console.log('Werkdag geslaagd. Twee winkels, rollen, kort en volledig overzicht, historie, planversies, archiveren, resultaat, eerste telling, rollback en bestellijst.');
}finally{await db.close();}
