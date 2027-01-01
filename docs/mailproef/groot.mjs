// Vanuit de projectmap met node docs/mailproef/groot.mjs.
// PostgreSQL in geheugen, gesimuleerde Supabase-sessie en lokale maildienst.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID,createHash } from 'node:crypto';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const lees = naam => readFileSync(new URL(naam,import.meta.url),'utf8');
const org = '00000000-0000-4000-8000-000000000001';
const eigenaar = randomUUID();
let gebruiker = eigenaar;
const waarde = async (q,...waarden)=>(await db.query('SELECT '+q+' AS uit',waarden)).rows[0].uit;
const beheer = async sql=>db.exec('RESET ROLE; '+sql+'; SET LOCAL ROLE service_role;');
let aantal=0, bezorgd=0, fout=0;
function eis(werkelijk,verwacht) { aantal++; assert.deepEqual(werkelijk,verwacht); }
async function geenRecht(q) {
    await db.exec('SAVEPOINT poging');
    await assert.rejects(db.exec(q), e=>e.code==='42501');
    await db.exec('ROLLBACK TO poging; RELEASE SAVEPOINT poging');
    aantal++;
}

try {
    await db.exec(lees('fixture.sql'));
    await db.exec("BEGIN; CREATE TABLE public.organization_members(organization_id uuid,user_id uuid,role text,status text);");
    await db.exec(lees('../../supabase/migrations/20270101121000_weekendmail.sql'));
    await db.exec("INSERT INTO public.organization_members VALUES ('"+org+"','"+eigenaar+"','Admin','active')");
    for (const rol of ['anon','authenticated']) {
        await db.exec('SET LOCAL ROLE '+rol);
        await geenRecht("SELECT public.mail_selectie('"+org+"','"+eigenaar+"')");
        await geenRecht("SELECT public.mail_inhoud('"+org+"','"+org+"','"+org+"')");
        await geenRecht('SELECT * FROM mail_intern.inhoud');
        await db.exec('RESET ROLE');
    }
    await db.exec('SET LOCAL ROLE service_role');
    await geenRecht('SELECT * FROM mail_intern.inhoud');

    await geenRecht("SELECT mail_intern.intrekken('"+org+"','"+eigenaar+"','"+org+"')");
    const functies=new Set(['mail_selectie','mail_planning','mail_inplannen','mail_intrekken','mail_inhoud',
        'mail_pak','mail_check_brief','mail_boek_brief','mail_mag_verzenden']);
    globalThis.proefDb = {
        auth:{getUser:async()=>({data:{user:gebruiker ? {id:gebruiker}:null},error:null})},
        rpc:(naam,argumenten)=>({abortSignal:async()=>{
            try {
                assert(functies.has(naam));
                const sleutels=Object.keys(argumenten);
                assert(sleutels.every(k=>/^p_[a-z_]+$/.test(k)));
                const args=sleutels.map((k,i)=>k+' => $'+(i+1)).join(',');
                const data=await waarde('public.'+naam+'('+args+')',
                    ...sleutels.map(k=>['p_regels','p_inhoud'].includes(k) ? JSON.stringify(argumenten[k]) : argumenten[k]));
                return {data,error:null};
            } catch (e) { fout++; console.error(naam,e.code); throw e; }
        }}),
    };
    globalThis.fetch=async()=>{fout++; throw Error('Geen netwerk');};
    Object.assign(process.env,{HB_MAIL_BRUG:'aan',HB_MAIL_ORGANISATIE_ID:org,HB_MAIL_SLEUTEL:'test'.repeat(12)});
    const extra = "export * from './src/lib/mailvoorkeur/inhoud.ts'; export * from './src/lib/mailvoorkeur/planning.ts'; export * from './src/app/kantoor/week/mail/akkoord.ts';";
    const bundel=await build({
        stdin:{contents:"export * from './src/lib/mailvoorkeur/campagneBron.ts'; export * from './src/lib/mailvoorkeur/campagneServer.ts';"+extra,resolveDir:process.cwd()},
        platform:'node',format:'cjs',bundle:true,write:false,
        plugins:[{name:'proef',setup(b){
            b.onResolve({filter:/^(server-only|@\/lib\/supabase-server)$/},({path})=>({path,namespace:'proef'}));
            b.onLoad({filter:/.*/,namespace:'proef'},()=>({contents:'export const createServiceSupabase=()=>globalThis.proefDb;export const createServerSupabase=async()=>globalThis.proefDb;'}));
        }}],
    });
    const m={exports:{}};
    new Function('module','exports','require',bundel.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
    const {planningInstelling,leesBrief,bekijkPlanning,bekijkSelectie,keurCampagneGoed,trekPlanningIn,
        campagneBron,verwerkVolgende,maakBezorger,voorstelTijd,tijdstip}=m.exports;
    const winkel={org,gebruiker:eigenaar};
    const moment=voorstelTijd(Date.now());
    const invoer={...winkel,moment,sluit:moment.slice(0,10)+'T10:00',brief:{onderwerp:'Smokerbox',tekst:'Dit is een oefening.'}};
    const van='winkel@example.invalid', website='https://winkel.example.invalid';
    const sleutel='Testvoorbeeld_'.repeat(4);
    Object.assign(process.env,{HB_MAIL_PLANNING:'uit',HB_MAIL_TOKEN_SLEUTEL:sleutel,HB_MAIL_VAN:van,HB_MAIL_WEBSITE:website});
    eis(planningInstelling(),null);
    eis(await bekijkPlanning(winkel),null);
    process.env.HB_MAIL_PLANNING='aan';
    for (const key of ['kort',process.env.HB_MAIL_SLEUTEL,'*'.repeat(48)]) {
        process.env.HB_MAIL_TOKEN_SLEUTEL=key;
        eis(planningInstelling(),null);
    }
    process.env.HB_MAIL_TOKEN_SLEUTEL=sleutel;
    eis(planningInstelling(),{org,van,website});
    eis(await bekijkPlanning(winkel),null);
    await beheer(`INSERT INTO mail_intern.vrijgever(org,eigenaar) VALUES ('${org}','${eigenaar}')`);
    eis(await bekijkPlanning(winkel),[]);
    const hash=t=>createHash('sha256').update(t).digest('hex');
    async function inschrijven(adres,specials=true) {
        eis(await waarde("mail_aanmelden($1,$2,$3,'website',3,'proef')",org,adres,specials),true);
        const doelen=[];
        for (let i=0;i<(specials?2:1);i++) {
            const code=hash(randomUUID());
            const m=await waarde('mail_bevestigingsbrief($1,$2)',org,code);
            eis(m.aan,adres);
            eis(await waarde('mail_bevestig_via_link($1,$2,$3)',org,m.doel,code),true);
            doelen.push(m.doel);
        }
        eis(doelen.includes('specials'),specials);
        // Alleen de testbeheerder mag het interne nummer opzoeken.
        await db.exec('RESET ROLE');
        try {
            return await waarde("(SELECT i.id FROM mail_intern.inschrijving i JOIN mail_intern.adres a ON a.org=i.org AND a.id=i.adres WHERE i.org=$1 AND a.email=$2 AND i.doel='specials')",org,adres);
        } finally {await db.exec('SET LOCAL ROLE service_role');}
    }
    const adres='oefen@example.invalid';
    const eerste=await inschrijven(adres);
    eis(await inschrijven('alleennieuw@example.invalid',false),null);
    eis(await bekijkSelectie(invoer),null);
    await beheer(`SELECT mail_intern.eigenaar('${org}','${eigenaar}',true)`);
    eis(await bekijkSelectie({...invoer,org:randomUUID()}),null);
    gebruiker=randomUUID();
    eis(await bekijkSelectie({...invoer,gebruiker}),null);
    gebruiker=eigenaar;

    process.env.HB_MAIL_BRIEVEN_PER_MINUUT='8';
    for(let i=1;i<120;i++) await inschrijven('lijst'+i+'@example.invalid');
    const niveau=await bekijkSelectie(invoer);
    eis(niveau.aantal,120);
    eis(niveau.tempo,8);
    await db.exec('SAVEPOINT honderd');
    const opdracht=await keurCampagneGoed(invoer,niveau.bewijs,true);
    eis(opdracht.aantal,120);
    await beheer("UPDATE mail_intern.campagne SET akkoord_op=clock_timestamp()-interval '2 minutes', gepland_op=clock_timestamp()-interval '1 second'");
    const alle=new Set();
    for(let minuut=0;minuut<15;minuut++){
        await beheer("UPDATE mail_intern.campagne SET minuut=clock_timestamp()-interval '2 minutes'");
        for(let i=0;i<8;i++){
            const item=await waarde("mail_pak($1)",org);
            eis(item.campagne,opdracht.id);
            eis(alle.has(item.inschrijving),false);
            alle.add(item.inschrijving);
            eis(await waarde("mail_boek_brief($1,$2,'overgedragen')",org,item.id),true);
        }
        eis(await waarde("mail_pak($1)",org),null);
    }
    eis(alle.size,120);
    eis(await bekijkPlanning(winkel),[]);
    await db.exec('ROLLBACK TO honderd; RELEASE SAVEPOINT honderd');
    await inschrijven('extra@example.invalid');
    const teGroot=await bekijkSelectie(invoer);
    eis(teGroot.aantal,121);
    eis(await keurCampagneGoed(invoer,teGroot.bewijs,true),null);
    eis(await bekijkPlanning(winkel),[]);
    await db.exec('ROLLBACK');
    console.log('120 unieke fictieve inschrijvingen, 15 gesimuleerde klokminuten van 8 claims, 121 geweigerd. Geen provider.');
} finally { await db.close(); }
