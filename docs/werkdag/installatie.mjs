// Zonder argumenten alleen PGlite in geheugen. --psql gebruikt uitsluitend de lokale Unix-socket.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const bestanden=[
 '20270101120000_inpakontvangst.sql',
 '20270101121000_weekendmail.sql',
 '20270101121500_voorraad_grenzen.sql',
 '20270101123000_weekpakket.sql',
 '20270101130000_keukenboek.sql',
 '20270101131000_werkdag.sql',
 '20270101132000_mailhistorie.sql',
];
const scripts=bestanden.map(naam=>{
 const sql=readFileSync(new URL('../../supabase/migrations/'+naam,import.meta.url),'utf8');
 // De transactie zelf behoort uitsluitend aan dit proefscript.
 assert.ok(sql.trim()&&!/^\s*(?:\\|(?:begin|commit|rollback|end transaction|start transaction)\s*;)/im.test(sql),'Controleer transactie in '+naam);
 return sql;
});
const mode=process.argv[2]??'--geheugen';
assert.ok(['--geheugen','--psql'].includes(mode)&&process.argv.length<=3,'Gebruik zonder parameters of met --psql');
const lokaal=mode==='--psql';
const winkel='00000000-0000-4000-8000-000000000001',kok='00000000-0000-4000-8000-000000000002';
const start=`
begin;
set local lock_timeout='3s';
set local statement_timeout='40s';
do $controle$
declare naam text;
begin
 ${lokaal?`if current_database()<>'hb_werkdag_test' or inet_server_addr() is not null or pg_is_in_recovery() then
    raise exception 'Alleen de lokale testdatabase via Unix-socket';end if;`:''}
 if current_setting('server_version_num')::integer<150000 then raise exception 'PostgreSQL 15 of hoger vereist'; end if;
 if exists(select from unnest(array['anon','authenticated','service_role']) x where to_regrole(x) is null)
 or to_regprocedure('auth.uid()') is null then raise exception 'Supabase-rollen of auth.uid ontbreken';end if;
 foreach naam in array array['organizations','organization_members','winkel_producten','winkel_artikelen','winkel_artikel_slots',
    'winkel_slot_opties','winkel_instellingen','winkel_orders','winkel_order_regels','winkel_order_regel_componenten',
    'winkel_voorraad_mutaties','website_bijsturing','leveranciers','toonbank_bonnen'] loop
   if to_regclass('public.'||naam) is null then raise exception 'Basistabel ontbreekt %',naam;end if;
 end loop;
 if exists(select from public.organizations) or exists(select from public.winkel_orders)
    or exists(select from public.organization_members) then raise exception 'Gebruik een lege testkopie zonder winkelgegevens';end if;
 if to_regnamespace('mail_intern') is not null or to_regclass('private.keuken_ontvangsten') is not null
    or to_regclass('private.weekactie') is not null or to_regclass('private.werkdag_opzet') is not null
    or to_regclass('private.keukenboek_stukken') is not null then raise exception 'Gebruik een schone uitgangsversie van vóór v9';end if;
 foreach naam in array array['public.winkel_vrij_artikelen(uuid)','public.winkel_vrij_producten(uuid)','public.winkel_bezetting_product(uuid,bigint)'
 ${lokaal?`,'private.vereis_org(uuid)','private.winkel_btw_cents(integer,integer,jsonb)','private.toonbank_kadopakket_artikel(uuid)',
 'public.toonbank_bestelling_wijzigen(uuid,bigint,text,date)','public.scan_resolve(uuid,text)',
 'public.winkel_muteer_voorraad(uuid,uuid,text,numeric,text,text,bigint,bigint,date,integer,uuid,text,integer,bigint,uuid,timestamptz,bigint)'`:''}] loop
   if to_regprocedure(naam) is null then raise exception 'Basisfunctie ontbreekt %',naam;end if;
 end loop;
end $controle$;
create temp table uitgang on commit drop as select prosrc,proacl from pg_proc where oid='public.winkel_vrij_artikelen(uuid)'::regprocedure;
`;
const controle=`
do $controle$
declare naam text; id oid; lid boolean;
begin
 foreach naam in array array['keuken_ontvang_partij','keukenboek_kopie','werkdag_lees','werkdag_schrijf','weekactie_beheer',
 'weekactie_lees','weekactie_plaats','weekactie_reserveer','mail_historie','mail_afmelden','mail_blokkeren','mail_mag_verzenden',
 'mail_aanmelden','mail_bevestigingsbrief','mail_bevestig_via_link','mail_pak','mail_check_brief','mail_boek_brief',
 'mail_selectie','mail_inplannen','mail_inhoud','mail_planning','mail_intrekken'] loop
   select p.oid into strict id from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=naam;
   lid:=naam=any(array['keuken_ontvang_partij','keukenboek_kopie','werkdag_lees','werkdag_schrijf','weekactie_beheer']);
   if has_function_privilege('anon',id,'execute') or has_function_privilege('authenticated',id,'execute')<>lid
    or (not lid and not has_function_privilege('service_role',id,'execute'))
   then raise exception 'Controleer uitvoerrechten %',naam;end if;
 end loop;
 foreach naam in array array['private.keuken_ontvangsten','private.keukenboek_stukken','private.weekactie','private.weekafhaal',
 'private.werkdag_opzet','private.werkdag_ronde','mail_intern.archiefcontact','mail_intern.campagnebrief','mail_intern.adres'] loop
   id:=naam::regclass;
   if has_table_privilege('anon',id,'select,insert,update,delete') or has_table_privilege('authenticated',id,'select,insert,update,delete')
    or not (select relrowsecurity from pg_class where oid=id)
   then raise exception 'Controleer tabelrechten %',naam;end if;
 end loop;
 if not exists(select from mail_intern.weekendmail_20270101121000 where gereed)
 or not exists(select from pg_trigger where tgrelid='public.website_bijsturing'::regclass and tgname='weekactie_sluiten')
 or not exists(select from pg_proc p,uitgang u where p.oid='public.winkel_vrij_artikelen(uuid)'::regprocedure
    and p.proacl is not distinct from u.proacl and p.prosrc like '%div(%')
 then raise exception 'Register, trigger of voorraadcontrole onvolledig';end if;
end $controle$;
`;
const terug=`
rollback;
do $controle$
begin
 if to_regnamespace('mail_intern') is not null or to_regclass('private.weekactie') is not null
 or to_regclass('private.keuken_ontvangsten') is not null or to_regclass('private.keukenboek_stukken') is not null
 or to_regclass('private.werkdag_opzet') is not null then raise exception 'Terugdraaien niet bevestigd';end if;
end $controle$;
`;
if(lokaal){
 // Vaste waarden en een lege libpq-omgeving. Geen DSN, profiel, wachtwoord, netwerk of projectvariabelen.
 const proces=spawnSync('psql',['-X','-w','--set=ON_ERROR_STOP=1','-h','/var/run/postgresql','-p','5432','-d','hb_werkdag_test'],{
    env:{PATH:process.env.PATH,HOME:'/nonexistent',PGPASSFILE:'/nonexistent'},
    input:[start,...scripts,controle,terug].join('\n'),encoding:'utf8',timeout:120000});
 if(proces.status!==0)throw Error(proces.error?.message??proces.stderr.slice(-800));
 console.log('Lokale PostgreSQL-proef geslaagd. Zeven migraties en controles teruggedraaid.');
}else{
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();
 // Alleen de vorm die de installatie en lege werkdag nodig hebben. De voorraadbasis
 // komt uit de meegeleverde nieuwe versie. De volledige migratie draait daarna ongewijzigd.
 const basis=scripts[2].slice(scripts[2].indexOf('CREATE OR REPLACE FUNCTION public.winkel_vrij_artikelen'));
 const schema=`
 create role authenticated; create role anon; create role service_role;
 create schema private; create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${kok}'::uuid$$;
 create table organizations(id uuid primary key,slug text);
 create table organization_members(organization_id uuid,user_id uuid,status text,role text);
 create table winkel_producten(id uuid primary key,organization_id uuid,naam text,actief boolean,eenheid text,
    ean text,updated_at timestamptz,alcohol boolean,voorraad numeric,tht date,drempel numeric,par_niveau numeric,
    bestel_hoeveelheid numeric,bestel_handmatig numeric,leverancier_id uuid,winkelprijs_incl_cents int,
    inkoop_excl_cents int,prijs_per int,btw_pct int,ingredienten text[],bewaren text,foto_url text,foto text,
    binnen_per_sticker boolean,statiegeld_cents int);
 create table winkel_artikelen(id uuid primary key);
 create table winkel_artikel_slots(id uuid primary key);
 create table winkel_slot_opties(slot_id uuid);
 create table winkel_instellingen(organization_id uuid primary key);
 create table winkel_orders(id bigint primary key);
 create table winkel_order_regels(id bigint primary key);
 create table winkel_order_regel_componenten(id bigint primary key);
 create table winkel_voorraad_mutaties(organization_id uuid,winkel_product_id uuid,type text,hoeveelheid numeric,gebeurd_at timestamptz);
 create table website_bijsturing(organization_id uuid,weekaanbod_titel text,weekaanbod_tekst text,weekaanbod_producten text[],
    weekaanbod_van date,weekaanbod_tot date,sluiting_tot timestamptz,sluiting_actief boolean,uitverkocht text[],updated_at timestamptz);
 create table leveranciers(id uuid primary key,organization_id uuid,naam text);
 create table toonbank_bonnen(organization_id uuid,soort text,kanaal text,status text,bedrijfsdag date,omzet_incl_cents int);
 create function public.winkel_bezetting_product(uuid,bigint) returns numeric language sql as $$select 0::numeric$$;
 create function public.winkel_vrij_producten(uuid) returns table(product_id uuid,vrij numeric,gereserveerd numeric)
 language sql as $$select id,voorraad,0::numeric from public.winkel_producten where organization_id=$1$$;
 ${basis}`;
 let stap='basis';
 try{
    await db.exec(schema);
    stap='uitgangssituatie';await db.exec(start);
    for(const [i,sql] of scripts.entries()){stap=bestanden[i];await db.exec(sql);}
    stap='rechten';await db.exec(controle);
    stap='werkdag';
    await db.exec(`insert into organizations values('${winkel}','proef');
     insert into organization_members values('${winkel}','${kok}','active','Admin');set local role authenticated;`);
    const dag=(await db.query('select public.werkdag_lees($1,$2,false) as dag',[winkel,kok])).rows[0].dag;
    assert.deepEqual(dag.plannen,[]);assert.deepEqual(dag.producten,[]);assert.deepEqual(dag.recent,[]);
    assert.equal(dag.mail.wacht,0);assert.equal(dag.kassa.bonnen,0);
    stap='terugdraaien';await db.exec(terug);
    await db.exec(start);await db.exec('rollback;');
    console.log('PGlite geslaagd. Zeven migraties op volgorde, 23 functies, negen beschermde tabellen, lege werkdag en rollback.');
 }catch(e){throw Error(stap+' — '+e.message);}finally{await db.close();}
}
