// Vanuit de projectmap met node docs/mailproef/campagne.mjs.
// PostgreSQL in geheugen, gesimuleerde Supabase-sessie en lokale maildienst.
import { strict as assert } from 'node:assert';
import { existsSync,readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID,createHash } from 'node:crypto';
import { setTimeout as wacht } from 'node:timers/promises';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const dubbel = existsSync(new URL('dubbel.sql',import.meta.url));
if (process.argv.includes('--met-bevestiging')) assert(dubbel,'De bevestigingsproef ontbreekt');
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
    await assert.rejects(db.exec(lees('campagne.sql')), e=>e.code==='P0001');
    const basis = lees('voorstel.sql').trimEnd();
    assert(basis.endsWith('ROLLBACK;'));
    await db.exec("SET hopbites.mailproef='lege-testdatabase'; CREATE TABLE public.organization_members(organization_id uuid,user_id uuid,role text,status text);");
    await db.exec(basis.slice(0,-'ROLLBACK;'.length));
    if (dubbel) {
        const bevestiging=lees('dubbel.sql').trimEnd();
        assert(bevestiging.endsWith('ROLLBACK;'));
        await db.exec(bevestiging.slice(0,-'ROLLBACK;'.length));
    }
    await db.exec(lees('campagne.sql'));
    await db.exec("INSERT INTO public.organization_members VALUES ('"+org+"','"+eigenaar+"','Admin','active')");
    await db.exec("INSERT INTO mail_intern.vrijgever(org,eigenaar) VALUES ('"+org+"','"+eigenaar+"')");
    for (const rol of ['anon','authenticated']) {
        await db.exec('SET LOCAL ROLE '+rol);
        await geenRecht("SELECT public.mail_pak('"+org+"')");
        await geenRecht('SELECT * FROM mail_intern.campagnebrief');
        await db.exec('RESET ROLE');
    }
    await db.exec('SET LOCAL ROLE service_role');
    await geenRecht('SELECT * FROM mail_intern.campagnebrief');

    const functies = new Set(['mail_plan','mail_pak','mail_check_brief','mail_boek_brief','mail_intrekken','mail_mag_verzenden']);
    if (dubbel) {
        functies.add('mail_bevestigingsbrief');
        functies.add('mail_bevestig_via_link');
    }
    globalThis.proefDb = {
        auth:{getUser:async()=>({data:{user:gebruiker ? {id:gebruiker}:null},error:null})},
        rpc:(naam,argumenten)=>({abortSignal:async()=>{
            try {
                assert(functies.has(naam));
                const sleutels=Object.keys(argumenten);
                assert(sleutels.every(k=>/^p_[a-z_]+$/.test(k)));
                const args=sleutels.map((k,i)=>k+' => $'+(i+1)).join(',');
                const data=await waarde('public.'+naam+'('+args+')',
                    ...sleutels.map(k=>k==='p_regels' ? JSON.stringify(argumenten[k]) : argumenten[k]));
                return {data,error:null};
            } catch (e) { fout++; console.error(naam,e.code); throw e; }
        }}),
    };
    globalThis.fetch=async()=>{fout++; throw Error('Geen netwerk');};
    Object.assign(process.env,{HB_MAIL_BRUG:'aan',HB_MAIL_ORGANISATIE_ID:org,HB_MAIL_SLEUTEL:'test'.repeat(12)});
    const extra = dubbel ? "export { verstuurVolgendeBevestiging } from './src/lib/mailvoorkeur/bevestigen.ts'; export { POST,GET } from './src/app/api/public-mailvoorkeur/bevestigen/route.ts';" : '';
    const bundel=await build({
        stdin:{contents:"export * from './docs/mailproef/oudAkkoord.ts'; export * from './src/lib/mailvoorkeur/campagneBron.ts'; export * from './src/lib/mailvoorkeur/campagneServer.ts';"+extra,resolveDir:process.cwd()},
        platform:'node',format:'cjs',bundle:true,write:false,
        plugins:[{name:'proef',setup(b){
            b.onResolve({filter:/^(server-only|@\/lib\/supabase-server)$/},({path})=>({path,namespace:'proef'}));
            b.onLoad({filter:/.*/,namespace:'proef'},()=>({contents:'export const createServiceSupabase=()=>globalThis.proefDb;export const createServerSupabase=async()=>globalThis.proefDb;'}));
        }}],
    });
    const m={exports:{}};
    new Function('module','exports','require',bundel.outputFiles[0].text)(m,m.exports,createRequire(import.meta.url));
    const {legAkkoordVast,trekAkkoordIn,campagneBron,verwerkVolgende,maakBezorger}=m.exports;
    const adres='oefen@example.invalid';
    const token='Z'.repeat(32);
    const hash=createHash('sha256').update(token).digest('hex');
    eis(await waarde("mail_aanmelden($1,$2,true,'website',3,'proef')",org,adres),true);
    const keuze=await waarde("mail_inschrijving($1,$2,'specials')",org,adres);
    eis(await waarde("mail_bind_token($1,$2,'specials',$3)",org,keuze,hash),true);
    const van='winkel@example.invalid', website='https://winkel.example.invalid';
    const dienst={van,website,bezorg:maakBezorger({emails:{send:async(mail,instellingen)=>{
        eis(mail.to,[adres]);
        assert(mail.text.includes(website+'/afmelden?token='+token+'&doel=specials'));
        assert(/^weekendmail-[0-9a-f]{64}$/.test(instellingen.idempotencyKey));
        bezorgd++;
        return {data:{id:'proef'},error:null};
    }}},van)};
    const op=Date.now()+1800;
    const sluit=op+3600000;
    const brief=()=>({org,campagne:randomUUID(),inschrijving:keuze,afmeldToken:token,email:adres,
        onderwerp:'Smokerbox',tekst:'Dit is een proef.',van,website,doel:'specials',versie:3,op});
    const plan=brief();
    const inhoud=new Map();
    const bron=campagneBron(async(o,c,i)=>o===org && i===keuze ? inhoud.get(c) : null);
    const stap=()=>verwerkVolgende(bron,dienst);
    eis(await legAkkoordVast([plan],sluit),false);
    await beheer('UPDATE mail_intern.vrijgever SET historie_nagekeken_op=clock_timestamp()');
    eis(await legAkkoordVast([plan],sluit),false);
    if (dubbel) {
        const origin='https://kantoor.example.invalid';
        Object.assign(process.env,{HB_MAIL_BEVESTIGING:'aan',HB_MAIL_BEVESTIGINGSORIGIN:origin});
        const ontvangen=new Map();
        const testdienst=maakBezorger({emails:{send:async(mail,instellingen)=>{
            eis(mail.to,[adres]);
            assert(instellingen.idempotencyKey.startsWith('bevestiging/'));
            const link=new URL(mail.text.split('\n').find(r=>r.startsWith(origin+'/')));
            const [doel,code]=link.hash.slice(1).split('.');
            assert(doel && code);
            link.hash='';
            ontvangen.set(doel,{doel,code,url:link.href});
            return {data:{id:'proef'},error:null};
        }}},van);
        const {verstuurVolgendeBevestiging,GET,POST}=m.exports;
        eis(await verstuurVolgendeBevestiging(testdienst),'overgedragen');
        eis(await verstuurVolgendeBevestiging(testdienst),'overgedragen');
        eis(await verstuurVolgendeBevestiging(testdienst),'leeg');
        eis(ontvangen.size,2);
        const {url,doel,code}=ontvangen.get('specials');
        const bevestig=async()=>POST(new Request(url,{method:'POST',
            headers:{origin,'Content-type':'application/json'},body:JSON.stringify({doel,code})}));
        eis((await GET(new Request(url))).status,200);
        eis(await legAkkoordVast([plan],sluit),false);
        eis((await bevestig()).status,200);
        eis((await bevestig()).status,410);
    } else {
        eis(await waarde("mail_bevestigen($1,$2,'specials',$3)",org,keuze,randomUUID()),true);
    }
    gebruiker=null;
    eis(await legAkkoordVast([plan],sluit),false);
    gebruiker=randomUUID();
    eis(await legAkkoordVast([plan],sluit),false);
    gebruiker=eigenaar;
    eis(await legAkkoordVast([plan,plan],sluit),false);
    eis(await legAkkoordVast([plan],op),false);
    eis(await legAkkoordVast([{...plan,afmeldToken:'Y'.repeat(32)}],sluit),false);
    eis(await legAkkoordVast([plan],sluit),true);
    eis(await legAkkoordVast([plan],sluit),false);
    inhoud.set(plan.campagne,plan);
    eis(await stap(),'leeg');
    await wacht(Math.max(0,op-Date.now()+30));
    eis(await stap(),'overgedragen');
    eis(await stap(),'leeg');
    eis(bezorgd,1);

    // Elk nieuw geval heeft een eigen campagne. Alleen de fixture mag de databaseklok
    // voor een bestaande taak simuleren. De app krijgt dezelfde gesimuleerde tijd.
    async function klaar() {
        const p={...brief(),op:Date.now()+60000};
        eis(await legAkkoordVast([p],sluit),true);
        inhoud.set(p.campagne,p);
        await beheer("UPDATE mail_intern.campagne SET akkoord_op=clock_timestamp()-interval '2 minutes', gepland_op=clock_timestamp()-interval '1 second' WHERE id='"+p.campagne+"'");
        return {p,voer:(b=bron)=>verwerkVolgende(b,dienst,()=>p.op)};
    }
    let geval=await klaar();
    inhoud.get(geval.p.campagne).onderwerp='gewijzigd';
    eis(await geval.voer(),'geblokkeerd');
    geval=await klaar();
    const halverwege={...bron,async toegestaan(...args){
        const mag=await bron.toegestaan(...args);
        await trekAkkoordIn(geval.p.campagne);
        return mag;
    }};
    eis(await geval.voer(halverwege),'geblokkeerd');
    geval=await klaar();
    await beheer("UPDATE mail_intern.campagne SET sluit_op=clock_timestamp()-interval '0.1 second' WHERE id='"+geval.p.campagne+"'");
    // Een verlopen brief wordt al in de claim geblokkeerd, zonder overdracht.
    eis(await geval.voer(),'leeg');
    await db.exec('RESET ROLE');
    eis(await waarde('(SELECT status FROM mail_intern.campagnebrief WHERE org=$1 AND campagne=$2)',org,geval.p.campagne),'geblokkeerd');
    await db.exec('SET LOCAL ROLE service_role');
    geval=await klaar();
    gebruiker=randomUUID();
    eis(await trekAkkoordIn(geval.p.campagne),false);
    gebruiker=eigenaar;
    eis(await trekAkkoordIn(geval.p.campagne),true);
    eis(await geval.voer(),'leeg');
    geval=await klaar();
    await beheer("UPDATE public.organization_members SET status='inactive'");
    eis(await geval.voer(),'geblokkeerd');
    await beheer("UPDATE public.organization_members SET status='active'");
    geval=await klaar();
    eis(await waarde("mail_afmelden($1,$2,'afhaalmoment')",org,'a'.repeat(64)),false);
    eis(await geval.voer(),'geblokkeerd');
    const anderDoel=await waarde("mail_inschrijving($1,$2,'afhaalmoment')",org,adres);
    eis(await waarde("mail_bind_token($1,$2,'afhaalmoment',$3)",org,anderDoel,'a'.repeat(64)),true);
    geval=await klaar();
    eis(await waarde("mail_afmelden($1,$2,'specials')",org,hash),true);
    eis(await geval.voer(),'geblokkeerd');
    eis(await geval.voer(),'leeg');
    eis(bezorgd,1);
    eis(fout,0);
    await db.exec('ROLLBACK');
    eis(await waarde("to_regclass('mail_intern.campagne')"),null);
    console.log('Geslaagd. '+aantal+' controles, '+(dubbel?'twee bevestigingen en ':'')+'één aanbieding aan de testdienst, rollback en geen netwerk.');
} finally { await db.close(); }
