// Alleen PGlite in geheugen. Geen netwerkaanroepen, accounts of echte adressen.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const lees = naam => readFileSync(new URL(naam,import.meta.url),'utf8');
const proef = naam => {
    const bron = lees(naam).trimEnd();
    assert(bron.endsWith('ROLLBACK;'));
    return bron.slice(0,-'ROLLBACK;'.length);
};
const org = '00000000-0000-4000-8000-000000000001';
const ander = '00000000-0000-4000-8000-000000000002';
const e = 'keuze@example.invalid', A = 'afhaalmoment', S = 'specials';
const code = n => String(n).padStart(64,'a');
const q = async (sql,...waarden) => (await db.query('SELECT ' + sql + ' AS uit',waarden)).rows[0].uit;
const meld = (email=e,specials=true,bedrijf=org) =>
    q("public.mail_aanmelden($1,$2,$3,'website',3,'Fictief formulier')",bedrijf,email,specials);
const volgende = (nr,bedrijf=org) => q('public.mail_bevestigingsbrief($1,$2)',bedrijf,code(nr));
const kies = (nr,doel,bedrijf=org) => q('public.mail_bevestig_via_link($1,$2,$3)',bedrijf,doel,code(nr));
const id = (email,doel) => q('public.mail_inschrijving($1,$2,$3)',org,email,doel);
const bind = (i,doel) => q('public.mail_bind_token($1,$2,$3,$4)',org,i,doel,code(100));
const mag = (i,doel) => q('public.mail_mag_verzenden($1,$2,$3,$4,$5,3)',org,i,doel,e,code(100));
const stop = (email,reden) => q('public.mail_blokkeren($1,$2,$3)',org,email,reden);
let aantal = 0;
function eis(waarde,verwacht) {
    aantal++;
    assert.deepEqual(waarde,verwacht);
}
async function geweigerd(fn) {
    await db.exec('SAVEPOINT poging');
    await assert.rejects(fn, err => err.code === '42501');
    await db.exec('ROLLBACK TO poging; RELEASE SAVEPOINT poging');
    aantal++;
}
async function beheer(sql) {
    await db.exec('RESET ROLE; ' + sql + '; SET LOCAL ROLE service_role;');
}
try {
    await db.exec(lees('fixture.sql'));
    await assert.rejects(db.exec(lees('dubbel.sql')),err => err.code === 'P0001');
    await db.exec("SET hopbites.mailproef='lege-testdatabase';");
    await db.exec(proef('voorstel.sql'));
    // Een nog niet verwerkte aanmelding uit het basisvoorstel krijgt geen spontane mail.
    eis(await meld('oud@example.invalid'),true);
    await db.exec(proef('dubbel.sql'));

    for (const rol of ['anon','authenticated','service_role']) {
        await db.exec('SET LOCAL ROLE ' + rol);
        await geweigerd(() => db.query('SELECT * FROM mail_intern.bevestigingsverzoek'));
        await geweigerd(() => q('public.mail_bevestigen($1,$2,$3,$4)',org,org,A,ander));
        await geweigerd(() => q('mail_intern.bevestigen($1,$2,$3,$4)',org,org,A,ander));
        if (rol !== 'service_role') {
            await geweigerd(() => volgende(1));
            await geweigerd(() => kies(1,A));
        }
    }
    eis(await volgende(0),null);
    eis(await meld(e,false),true);
    eis(await meld(e,false),true);
    eis(await q('public.mail_bevestigingsbrief($1,$2)',org,'geen hash'),null);
    eis(await volgende(1,ander),null);
    const nieuw = await volgende(1);
    eis(nieuw.aan,e);
    eis(nieuw.doel,A);
    eis(await volgende(2),null);
    eis(await id(e,S),null);
    eis(await meld(),true);
    const aanbieding = await volgende(2);
    eis(aanbieding.doel,S);
    eis(aanbieding.aan,e);
    eis(nieuw.kenmerk !== aanbieding.kenmerk,true);
    eis(await volgende(3),null);
    eis(await kies(2,A),false);
    eis(await kies(2,S,ander),false);
    eis(await kies(3,A),false);
    eis(await kies(2,'kerst'),false);
    const a=await id(e,A), s=await id(e,S);
    eis(await bind(a,A),true);
    eis(await bind(s,S),true);
    eis(await mag(a,A),false);
    eis(await mag(s,S),false);
    eis(await kies(2,S),true);
    eis(await kies(2,S),false);
    eis(await mag(s,S),true);
    eis(await mag(a,A),false);
    eis(await kies(1,A),true);
    eis(await mag(a,A),true);
    eis(await meld(),true);
    eis(await volgende(3),null);
    eis(await q('public.mail_afmelden($1,$2,$3)',org,code(100),S),true);
    eis(await mag(s,S),false);
    eis(await mag(a,A),true);
    eis(await kies(2,S),false);
    eis(await meld(),true);
    eis(await volgende(3),null);

    const tijd='te-laat@example.invalid';
    eis(await meld(tijd,false),true);
    eis((await volgende(3)).aan,tijd);
    eis(await meld(tijd,false),true);
    eis(await volgende(4),null);
    await beheer("UPDATE mail_intern.bevestigingsverzoek SET aangevraagd_op=clock_timestamp()-interval '25 hours', uitgegeven_op=clock_timestamp()-interval '25 hours' WHERE code_hash='" + code(3) + "'");
    eis(await kies(3,A),false);
    eis(await volgende(4),null);
    eis(await meld(tijd,false),true);
    eis((await volgende(4)).aan,tijd);
    eis(await kies(3,A),false);
    eis(await kies(4,A),true);

    const laat='laat@example.invalid';
    eis(await meld(laat,false),true);
    await beheer("UPDATE mail_intern.bevestigingsverzoek SET aangevraagd_op=clock_timestamp()-interval '25 hours' WHERE code_hash IS NULL");
    eis(await volgende(5),null);
    eis(await meld(laat,false),true);
    eis((await volgende(5)).aan,laat);
    eis(await q('public.mail_bind_token($1,$2,$3,$4)',org,await id(laat,A),A,code(101)),true);
    eis(await q('public.mail_afmelden($1,$2,$3)',org,code(101),A),true);
    eis(await kies(5,A),false);
    eis(await meld(laat,false),true);
    eis(await volgende(6),null);

    for (const [nr,reden] of [[6,'klacht'],[7,'harde_bounce']]) {
        const email = reden+'@example.invalid';
        eis(await meld(email),true);
        const uitgebracht = await volgende(nr);
        eis(uitgebracht.aan,email);
        eis(await stop(email,reden),true);
        eis(await kies(nr,uitgebracht.doel),false);
        eis(await meld(email),true);
        eis(await volgende(8),null);
    }
    eis(await meld(e,false,ander),true);
    eis(await volgende(8),null);
    eis((await volgende(8,ander)).aan,e);
    eis(await kies(8,A),false);
    eis(await kies(8,A,ander),true);
    await db.exec('RESET ROLE');
    eis(await q('EXISTS (SELECT FROM mail_intern.inschrijving WHERE id=$1 AND bewijs=$2)',s,aanbieding.kenmerk),true);
    eis(await q('EXISTS (SELECT FROM mail_intern.inschrijving WHERE id=$1 AND bewijs=$2)',a,nieuw.kenmerk),true);
    await db.exec('ROLLBACK;');
    eis(await q("to_regnamespace('mail_intern') IS NULL"),true);
    console.log('Geslaagd. ' + aantal + ' controles voor dubbele bevestiging en rollback. Geen externe verbinding.');
} finally {
    await db.close();
}
