// Vanuit de projectmap met node docs/mailproef/inhoud.mjs.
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
    const oud=await bekijkSelectie(invoer);
    eis(oud.aantal,1);
    eis(JSON.stringify(oud).includes(adres),false);
    eis(JSON.stringify(oud).includes('@'),false);
    eis(JSON.stringify(oud).includes(eerste),false);
    eis(await keurCampagneGoed(invoer,oud.bewijs,false),null);
    eis(await keurCampagneGoed({...invoer,brief:{...invoer.brief,tekst:'Anders'}},oud.bewijs,true),null);
    eis(await keurCampagneGoed({...invoer,sluit:moment.slice(0,10)+'T12:15'},oud.bewijs,true),null);
    const tweede=await inschrijven('ander@example.invalid');
    eis(await keurCampagneGoed(invoer,oud.bewijs,true),null);
    eis(await bekijkPlanning(winkel),[]);
    process.env.HB_MAIL_BRIEVEN_PER_MINUUT='1';
    const teKort={...invoer,sluit:moment.slice(0,10)+'T09:01'};
    const voorstelKort=await bekijkSelectie(teKort);
    eis(voorstelKort.aantal,2);
    eis(await keurCampagneGoed(teKort,voorstelKort.bewijs,true),null);
    eis(await bekijkPlanning(winkel),[]);
    process.env.HB_MAIL_BRIEVEN_PER_MINUUT='8';
    const controle=await bekijkSelectie(invoer);
    eis(controle.tempo,8);
    eis(controle.aantal,2);
    const p=await keurCampagneGoed(invoer,controle.bewijs,true);
    eis(p?.staat,'ingepland');
    eis(await keurCampagneGoed(invoer,controle.bewijs,true),null);
    eis(await keurCampagneGoed(invoer,(await bekijkSelectie(invoer)).bewijs,true),null);
    const overlap={...invoer,moment:moment.slice(0,10)+'T09:14',brief:{...invoer.brief,onderwerp:'Ander pakket'}};
    eis(await keurCampagneGoed(overlap,(await bekijkSelectie(overlap)).bewijs,true),null);
    const planning=await bekijkPlanning(winkel);
    eis(planning.length,1);
    eis(planning[0].aantal,2);
    eis(JSON.stringify(planning).includes(adres),false);
    eis(await leesBrief(org,p.id,eerste),null);
    const nu=tijdstip(moment);
    const op=async id=>beheer("UPDATE mail_intern.campagne SET akkoord_op=clock_timestamp()-interval '2 minutes', gepland_op=clock_timestamp()-interval '1 second' WHERE id='"+id+"'");
    const dienst={van,website,bezorg:maakBezorger({emails:{send:async(mail,instellingen)=>{
        eis(mail.to,[adres]);
        assert(mail.text.includes(website+'/afmelden?token='));
        assert(/^weekendmail-[0-9a-f]{64}$/.test(instellingen.idempotencyKey));
        bezorgd++;
        return {data:{id:'proef'},error:null};
    }}},van)};
    const bron=campagneBron(leesBrief);
    const stap=()=>verwerkVolgende(bron,dienst,()=>nu);
    eis(await stap(),'leeg');
    // Een verlopen campagne mag geen taak van de volgende actieve campagne opsnoepen.
    await db.exec('SAVEPOINT achterstand');
    const volgende={...overlap,moment:moment.slice(0,10)+'T09:15'};
    const vers=await keurCampagneGoed(volgende,(await bekijkSelectie(volgende)).bewijs,true);
    eis(vers.aantal,2);
    await beheer("UPDATE mail_intern.campagne SET akkoord_op=clock_timestamp()-interval '30 minutes', gepland_op=clock_timestamp()-interval '16 minutes' WHERE id='"+p.id+"'");
    await op(vers.id);
    eis((await waarde("mail_pak($1)",org)).campagne,vers.id);
    await db.exec('RESET ROLE');
    eis(await waarde("(SELECT count(*)::int FROM mail_intern.campagnebrief WHERE campagne=$1 AND status='geblokkeerd')",p.id),2);
    await db.exec('ROLLBACK TO achterstand; RELEASE SAVEPOINT achterstand');
    await op(p.id);
    await db.exec('SAVEPOINT limiet');
    await beheer("UPDATE mail_intern.campagne SET minuut=date_trunc('minute',clock_timestamp()), pogingen=tempo WHERE id='"+p.id+"'");
    eis(await waarde("mail_pak($1)",org),null);
    await beheer("UPDATE mail_intern.campagne SET minuut=clock_timestamp()-interval '2 minutes'");
    const een=await waarde("mail_pak($1)",org);
    eis(een.campagne,p.id);
    eis(await waarde("mail_pak($1)",org),null);
    eis((await bekijkPlanning(winkel))[0].bezig,1);
    eis(await waarde("mail_boek_brief($1,$2,'onzeker')",org,een.id),true);
    eis(await waarde("mail_pak($1)",org),null);
    eis((await bekijkPlanning(winkel))[0].onzeker,1);
    await db.exec('ROLLBACK TO limiet; RELEASE SAVEPOINT limiet');
    // De proefklok verplaatst de wachtrij. De goedgekeurde inhoud blijft onveranderd.
    const leesToken=async inschrijving=>{
        await db.exec("SAVEPOINT controle; RESET ROLE; UPDATE mail_intern.campagnebrief SET status='bezig'; SET LOCAL ROLE service_role");
        const a=await leesBrief(org,p.id,inschrijving);
        const b=await leesBrief(org,p.id,inschrijving);
        eis(a.afmeldToken,b.afmeldToken);
        assert(/^[A-Za-z0-9_-]{43}$/.test(a.afmeldToken));
        process.env.HB_MAIL_TOKEN_SLEUTEL='gewijzigd'.repeat(6);
        eis(await leesBrief(org,p.id,inschrijving),null);
        process.env.HB_MAIL_TOKEN_SLEUTEL=sleutel;
        await db.exec("RESET ROLE");
        for (const tabel of ['inhoud','campagnebrief','koppeling','token']) {
            eis(await waarde("NOT EXISTS(SELECT FROM mail_intern."+tabel+" x WHERE strpos(to_jsonb(x)::text,$1)>0)",a.afmeldToken),true);
        }
        await db.exec('ROLLBACK TO controle; RELEASE SAVEPOINT controle');
        return a.afmeldToken;
    };
    const t1=await leesToken(eerste), t2=await leesToken(tweede);
    eis(t1===t2,false);
    eis(await waarde("mail_afmelden($1,$2,'specials')",org,hash(t2)),true);
    eis([await stap(),await stap()].sort(),['geblokkeerd','overgedragen']);
    eis(await stap(),'leeg');
    eis(bezorgd,1);
    eis(await bekijkPlanning(winkel),[]);
    const intrek=await keurCampagneGoed(invoer,(await bekijkSelectie(invoer)).bewijs,true);
    eis(intrek.aantal,1);
    await beheer("UPDATE public.organization_members SET status='inactive'");
    eis(await trekPlanningIn(winkel,intrek.id),false);
    eis(await bekijkPlanning(winkel),null);
    await beheer("UPDATE public.organization_members SET status='active'");
    eis(await trekPlanningIn(winkel,intrek.id),true);
    eis(await bekijkPlanning(winkel),[]);
    eis(fout,0);
    await db.exec('ROLLBACK');
    eis(await waarde("to_regclass('mail_intern.inhoud')"),null);
    console.log('Geslaagd. '+aantal+' controles, één overdracht aan testdienst, één late afmelding, rollback en geen netwerk.');
} finally { await db.close(); }
