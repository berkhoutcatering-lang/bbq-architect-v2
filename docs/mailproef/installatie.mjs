// Alleen een tijdelijke lokale PostgreSQL zonder verbinding naar de winkel of een provider.
import {strict as assert} from 'node:assert';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {stelIn} from './rooster.mjs';

const lees=naam=>readFileSync(new URL(naam,import.meta.url),'utf8');
const sql=lees('../../supabase/migrations/20270101121000_weekendmail.sql');
const tijdelijk=mkdtempSync(join(tmpdir(),'weekendmail-'));
const rooster=join(tijdelijk,'vercel.json');
try {
    const origineel={crons:[{path:'/api/cron/test',schedule:'15 4 * * *'}],regions:['fra1']};
    writeFileSync(rooster,JSON.stringify(origineel));
    assert.deepEqual(stelIn(rooster),{aan:false,gewijzigd:false});
    assert.deepEqual(stelIn(rooster,'aan'),{aan:true,gewijzigd:true});
    assert.deepEqual(stelIn(rooster,'aan'),{aan:true,gewijzigd:false});
    const planning=JSON.parse(readFileSync(rooster));
    assert.deepEqual(planning.crons[1],{path:'/api/cron/weekendmail',schedule:'* * * * *'});
    assert.deepEqual(stelIn(rooster,'uit'),{aan:false,gewijzigd:true});
    assert.deepEqual(JSON.parse(readFileSync(rooster)),origineel);
    assert.throws(()=>stelIn(rooster,'geforceerd'));
    planning.crons[1].schedule='0 * * * *';
    writeFileSync(rooster,JSON.stringify(planning));
    assert.throws(()=>stelIn(rooster,'aan'));
    assert.deepEqual(JSON.parse(readFileSync(rooster)),planning);
} finally {rmSync(tijdelijk,{recursive:true,force:true});}

const db=new PGlite();
const waarde=async (q,...waarden)=>(await db.query('SELECT '+q+' AS uit',waarden)).rows[0].uit;
const org='00000000-0000-4000-8000-000000000001';
const eigenaar='00000000-0000-4000-8000-000000000003';
const ander='00000000-0000-4000-8000-000000000004';
const brief='00000000-0000-4000-8000-000000000005';
const hash='a'.repeat(64);
try {
    await db.exec(lees('fixture.sql'));
    await assert.rejects(db.exec(sql),e=>e.code==='P0001');
    assert.equal(await waarde("to_regnamespace('mail_intern')"),null);
    await db.exec("CREATE TABLE public.organization_members(organization_id uuid,user_id uuid,role text,status text)");
    await db.exec(sql);
    assert.equal(await waarde("(SELECT count(*)::int FROM mail_intern.vrijgever)"),0);
    assert.equal(await waarde("(SELECT count(*)::int FROM mail_intern.adres)"),0);
    assert.equal(await waarde("(SELECT count(*)::int FROM pg_class WHERE relnamespace='mail_intern'::regnamespace AND relkind='r' AND NOT relrowsecurity)"),0);
    assert.equal(await waarde("(SELECT count(*)::int FROM pg_proc WHERE pronamespace='public'::regnamespace AND prosecdef)"),0);
    for(const rol of ['anon','authenticated','service_role']){
        assert.equal(await waarde("(SELECT count(*)::int FROM pg_class WHERE relnamespace='mail_intern'::regnamespace AND relkind='r' AND has_table_privilege($1::name,oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))",rol),0);
        const rpcs=await waarde("(SELECT count(*)::int FROM pg_proc WHERE pronamespace='public'::regnamespace AND has_function_privilege($1::name,oid,'execute'))",rol);
        assert.equal(rpcs,rol==='service_role'?14:0);
        for (const interne of ['mail_intern.historische_afmelding(uuid,text,text,text,timestamptz)','mail_intern.eigenaar(uuid,uuid,boolean)','mail_intern.afhandelen(uuid,uuid,text)','mail_intern.bevestigen(uuid,uuid,text,uuid)','mail_intern.plan(uuid,uuid,uuid,timestamptz,timestamptz,jsonb)'])
            assert.equal(await waarde("has_function_privilege($1::name,$2::text,'EXECUTE')",rol,interne),false);
    }
    await db.query("INSERT INTO public.organization_members VALUES ($1,$2,'Admin','active'),($1,$3,'Admin','inactive')",[org,eigenaar,ander]);
    assert.equal(await waarde('mail_intern.eigenaar($1,$2,true)',org,ander),false);
    assert.equal(await waarde('mail_intern.eigenaar($1,$2,true)',org,eigenaar),true);
    await db.exec('SET ROLE service_role');
    const aan=()=>waarde("mail_aanmelden($1,'proef@example.invalid',true,'website',3,'proef')",org);
    assert.equal(await aan(),true);
    assert.equal(await aan(),true);
    const verzoek=await waarde("mail_bevestigingsbrief($1,$2)",org,hash);
    const tweede=await waarde("mail_bevestigingsbrief($1,$2)",org,'b'.repeat(64));
    assert.notEqual(verzoek.doel,tweede.doel);
    assert.equal(await waarde('mail_bevestigingsbrief($1,$2)',org,'c'.repeat(64)),null);
    for (const [doel,h] of [[verzoek.doel,hash],[tweede.doel,'b'.repeat(64)]]){
        assert.equal(await waarde('mail_bevestig_via_link($1,$2,$3)',org,doel,h),true);
        assert.equal(await waarde('mail_bevestig_via_link($1,$2,$3)',org,doel,h),false);
    }
    const selectie=await waarde('mail_selectie($1,$2)',org,eigenaar);
    assert.equal(selectie.length,1);
    const regels=JSON.stringify([{inschrijving:selectie[0].id,kenmerk:hash,token_hash:'f'.repeat(64)}]);
    const inhoud=JSON.stringify({onderwerp:'Test',tekst:'Dit is een oefening',website:'https://winkel.example.invalid',van:'winkel@example.invalid',tempo:1});
    const plan=()=>waarde("mail_inplannen($1,$2,$3,now()+interval '1 minute',now()+interval '10 minutes',$4,$5)",org,eigenaar,brief,regels,inhoud);
    assert.equal(await plan(),true);
    assert.equal(await plan(),false);
    await db.exec("RESET ROLE; UPDATE mail_intern.campagne SET akkoord_op=clock_timestamp()-interval '2 minutes', gepland_op=clock_timestamp()-interval '1 second';SET ROLE service_role");
    const werk=await waarde('mail_pak($1)',org);
    assert.equal(werk.campagne,brief);
    assert.equal(await waarde('mail_pak($1)',org),null);
    assert.equal(await waarde('mail_check_brief($1,$2,$3)',org,werk.id,hash),true);
    assert.equal(await waarde("mail_afmelden($1,$2,'specials')",org,'f'.repeat(64)),true);
    assert.equal(await waarde('mail_check_brief($1,$2,$3)',org,werk.id,hash),false);
    await db.exec("RESET ROLE");
    assert.equal(await waarde("mail_intern.afhandelen($1,$2,'geblokkeerd')",org,werk.id),false);
    await db.exec("SET ROLE service_role");
    assert.equal(await waarde("mail_boek_brief($1,$2,'onzeker')",org,werk.id),true);
    await db.exec("RESET ROLE");
    assert.equal(await waarde("mail_intern.afhandelen($1,$2,'wacht')",org,werk.id),false);
    assert.equal(await waarde("mail_intern.afhandelen($1,$2,'geblokkeerd')",org,werk.id),true);
    assert.equal(await waarde("mail_intern.afhandelen($1,$2,'overgedragen')",org,werk.id),false);
    await db.exec(sql);
    assert.deepEqual(await waarde('mail_selectie($1,$2)',org,eigenaar),[]);
    assert.equal(await waarde("(SELECT count(*)::int FROM mail_intern.adres)"),1);
    assert.equal(await waarde("(SELECT count(*)::int FROM mail_intern.reconciliatie)"),1);
    // Onbekende link blokkeert de selectie. Een gecontroleerde koppeling
    // bewaart de blokkade, ook bij een latere aanmelding of herhaalde import.
    const oud='d'.repeat(64);
    assert.equal(await waarde("mail_afmelden($1,$2,'specials')",org,oud),false);
    assert.equal(await waarde('mail_selectie($1,$2)',org,eigenaar),null);
    const voegToe=(adres,datum)=>waarde("mail_intern.historische_afmelding($1,$2,'specials',$3,$4)",org,adres,oud,datum);
    const adres='oud@example.invalid';
    assert.equal(await voegToe(adres,'infinity'),false);
    assert.equal(await voegToe(adres,'2020-03-01T10:00:00Z'),true);
    assert.equal(await voegToe(adres,'2020-04-01T10:00:00Z'),true);
    assert.equal(await voegToe('ander@example.invalid','2020-04-01T10:00:00Z'),false);
    assert.equal(await waarde("(SELECT count(*)::int FROM mail_intern.adres)"),2);
    assert.equal(await waarde("(SELECT count(*)::int FROM mail_intern.inschrijving)"),2);
    assert.deepEqual(await waarde('mail_selectie($1,$2)',org,eigenaar),[]);
    assert.equal(await waarde("mail_aanmelden($1,$2,true,'website',3,'proef')",org,adres),true);
    assert.equal(await waarde("(SELECT i.afgemeld_op='2020-03-01T10:00:00Z'::timestamptz FROM mail_intern.inschrijving i JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres WHERE a.email=$1 AND i.doel='specials')",adres),true);
    assert.equal((await waarde("mail_bevestigingsbrief($1,$2)",org,'e'.repeat(64))).doel,'afhaalmoment');
    assert.equal(await waarde("mail_bevestigingsbrief($1,$2)",org,'9'.repeat(64)),null);
    assert.equal(await waarde("mail_intern.eigenaar($1,$2,false)",org,eigenaar),true);
    assert.equal(await waarde("mail_selectie($1,$2)",org,eigenaar),null);
    console.log('Rooster, installatie, rolgrenzen, twee bevestigingen, akkoord, claim, late afmelding, historische afmeldingen, herstel en herinstallatie geslaagd.');
} finally {await db.close();}
