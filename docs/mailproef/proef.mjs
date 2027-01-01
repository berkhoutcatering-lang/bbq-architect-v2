// PGlite opent zonder pad een lege, tijdelijke database. Geen externe verbindingen.
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const lokaal = (naam) => readFileSync(new URL(naam, import.meta.url), 'utf8');
const voorstel = lokaal('voorstel.sql');
const terug = voorstel.lastIndexOf('ROLLBACK;');
const org = '00000000-0000-4000-8000-000000000001';
const ander = '00000000-0000-4000-8000-000000000002';
const ontbreekt = '00000000-0000-4000-8000-000000000003';
const een = 'proef@example.invalid', twee = 'tweede@example.invalid';
const bewijs1 = '00000000-0000-4000-8000-000000000011';
const bewijs2 = '00000000-0000-4000-8000-000000000012';
const bewijs3 = '00000000-0000-4000-8000-000000000013';
// Vaste testwaarden voor de vormcontrole. Geen echte tokens of berekende hashes.
const oud = 'a'.repeat(64), extra = 'b'.repeat(64), later = 'c'.repeat(64), uit = 'd'.repeat(64);
const A = 'afhaalmoment', S = 'specials';
const dossier = 'Fictieve tekst van het formulier\nTweede regel\nDerde regel';
const db = new PGlite();
const waarde = async (q, args = []) => (await db.query(q, args)).rows[0].uitkomst;
const aanmelden = (o, e, s, herkomst = 'website', versie = 3, tekst = dossier) =>
    waarde('SELECT public.mail_aanmelden($1,$2,$3,$4,$5,$6) AS uitkomst', [o,e,s,herkomst,versie,tekst]);
const zoek = (o, e, d) => waarde('SELECT public.mail_inschrijving($1,$2,$3) AS uitkomst',[o,e,d]);
const bevestig = (o, i, d, b) => waarde('SELECT public.mail_bevestigen($1,$2,$3,$4) AS uitkomst',[o,i,d,b]);
const bind = (o, i, d, h) => waarde('SELECT public.mail_bind_token($1,$2,$3,$4) AS uitkomst',[o,i,d,h]);
const af = (o, h, d) => waarde('SELECT public.mail_afmelden($1,$2,$3) AS uitkomst',[o,h,d]);
const stop = (o, e, r) => waarde('SELECT public.mail_blokkeren($1,$2,$3) AS uitkomst',[o,e,r]);
const mag = (o,i,d,e,h,v=3) => waarde('SELECT public.mail_mag_verzenden($1,$2,$3,$4,$5,$6) AS uitkomst',[o,i,d,e,h,v]);

let controles = 0;
let stap = 'lege proefdatabase';
function eis(waar) {
    controles++;
    if (waar !== true) throw Error();
}
async function geweigerd(probeer, code) {
    await db.exec('SAVEPOINT weigering');
    let afgewezen = false;
    try { await probeer(); } catch (e) { afgewezen = e.code === code; }
    await db.exec('ROLLBACK TO SAVEPOINT weigering; RELEASE SAVEPOINT weigering;');
    eis(afgewezen);
}

try {
    eis(terug > 0 && voorstel.slice(terug).trim() === 'ROLLBACK;');
    await db.exec(lokaal('fixture.sql'));
    let gestopt = false;
    try { await db.exec(voorstel); } catch (e) { gestopt = e.code === 'P0001'; }
    eis(gestopt);
    await db.exec("ROLLBACK; SET hopbites.mailproef = 'lege-testdatabase';");
    await db.exec(voorstel.slice(0,terug));

    stap = 'functierechten en rijbeveiliging';
    eis(await waarde(`
        SELECT count(*) = 7 AND bool_and(NOT p.prosecdef AND p.proconfig = ARRAY['search_path=""']
           AND NOT has_function_privilege('anon', p.oid,'execute')
           AND NOT has_function_privilege('authenticated', p.oid,'execute')
           AND has_function_privilege('service_role', p.oid,'execute')) AS uitkomst
          FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname LIKE 'mail_%'`));
    eis(await waarde(`
        SELECT bool_and(p.proconfig = ARRAY['search_path=""']
           AND NOT has_function_privilege('anon', p.oid,'execute')
           AND NOT has_function_privilege('authenticated', p.oid,'execute')) AS uitkomst
          FROM pg_proc p WHERE p.pronamespace='mail_intern'::regnamespace`));
    eis(await waarde(`
        SELECT count(*) = 4 AND bool_and(c.relrowsecurity
           AND NOT has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
           AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
           AND NOT has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE')) AS uitkomst
          FROM pg_class c WHERE c.relnamespace='mail_intern'::regnamespace AND c.relkind='r'`));
    for (const rol of ['anon','authenticated']) {
        await db.exec('SET LOCAL ROLE '+rol);
        await geweigerd(() => aanmelden(org,een,true),'42501');
        await geweigerd(() => af(org,oud,S),'42501');
        await db.exec('RESET ROLE');
    }
    await db.exec('SET LOCAL ROLE service_role');
    await geweigerd(() => db.query('SELECT 1 FROM mail_intern.adres'),'42501');
    await geweigerd(() => db.query('UPDATE mail_intern.inschrijving SET afgemeld_op=NULL'),'42501');

    stap = 'invoer en grenzen';
    for (const fout of [
        [ontbreekt,een,false], [null,een,false], [org,'onvolledig',true], [org,null,true],
        [org,'spatie hier@example.invalid',true], [org,een,null], [org,een,false,''],
        [org,een,false,'x'.repeat(121)], [org,een,false,'fout\n'], [org,een,true,'web',2],
        [org,een,true,'web',null], [org,een,true,'web',3,'   '], [org,een,true,'web',3,'x'.repeat(1001)],
    ]) eis(await aanmelden(...fout) === false);
    eis(await zoek(org,een,A) === null);
    eis(await aanmelden(org,'grens@example.invalid',false,'x'.repeat(120),3,'x'.repeat(1000)));
    for (const h of [null, 'a'.repeat(63), 'F'.repeat(64), 'z'.repeat(64), oud+'0'])
        eis(await af(org,h,S) === null);
    eis(await af(org,oud,'overig') === null);
    eis(await af(org,oud,null) === null);
    eis(await af(null,oud,S) === null);
    eis(await af(ontbreekt,oud,S) === null);
    await db.exec('RESET ROLE');
    eis(await waarde('SELECT NOT EXISTS(SELECT FROM mail_intern.koppeling) AS uitkomst'));
    await db.exec('SET LOCAL ROLE service_role');

    stap = 'doelen, eerste dossier en idempotentie';
    eis(await aanmelden(org,'  PROEF@example.invalid  ',false));
    const a = await zoek(org,een,A);
    eis(Boolean(a) && await zoek(org,een,S) === null);
    eis(await aanmelden(org,een,true,'winkel',3,'Tweede dossier'));
    const s = await zoek(org,een,S);
    eis(Boolean(s) && a !== s && await zoek(org,een,A) === a);
    eis(await aanmelden(org,een,true,'import'));
    await db.exec('RESET ROLE');
    eis(await waarde(`
        SELECT count(*)=2 AND bool_and(status='wacht' AND versie=3 AND
            ((id=$1 AND herkomst='website' AND tekst=$3) OR
             (id=$2 AND herkomst='winkel' AND tekst='Tweede dossier'))) AS uitkomst
        FROM mail_intern.inschrijving WHERE id IN ($1,$2)`,[a,s,dossier]));
    await db.exec('SET LOCAL ROLE service_role');

    stap = 'binding en bevestiging per doel';
    eis(await bind(org,a,S,oud) === false);
    eis(await bind(org,a,A,oud.toUpperCase()) === false);
    eis(await bind(org,a,A,oud));
    eis(await bind(org,a,A,oud));
    eis(await bind(org,s,S,oud));
    eis(await bind(org,s,S,extra));
    eis(await mag(org,s,S,een,oud) === false);
    eis(await bevestig(org,a,A,null) === false);
    eis(await bevestig(org,a,S,bewijs1) === false);
    eis(await bevestig(ander,a,A,bewijs1) === false);
    eis(await bevestig(org,a,A,bewijs1));
    eis(await bevestig(org,a,A,bewijs1));
    eis(await bevestig(org,a,A,bewijs2) === false);
    eis(await bevestig(org,s,S,bewijs1) === false);
    eis(await mag(org,a,A,een,oud));
    eis(await mag(org,s,S,een,oud) === false);
    eis(await bevestig(org,s,S,bewijs2));
    eis(await mag(org,s,S,een,oud));
    eis(await mag(org,s,S,een,extra));
    eis(await mag(org,a,A,een,extra) === false);
    eis(await mag(org,s,S,een,oud,2) === false);
    eis(await mag(org,s,S,twee,oud) === false);
    eis(await mag(org,a,S,een,oud) === false);
    eis(await mag(org,a,A,een,later) === false);

    stap = 'andere organisatie en adres';
    eis(await aanmelden(org,twee,true));
    const tweede = await zoek(org,twee,S);
    eis(await bind(org,tweede,S,oud) === false);
    eis(await zoek(ander,een,A) === null);
    eis(await mag(ander,a,A,een,oud) === false);
    eis(await af(ander,oud,A) === false);
    eis(await aanmelden(ander,een,true));
    const vreemd = await zoek(ander,een,A);
    eis(vreemd !== a && await bind(ander,vreemd,A,oud) === false);
    eis(await bind(ander,vreemd,A,uit));
    eis(await bevestig(ander,vreemd,A,bewijs3));
    eis(await mag(ander,vreemd,A,een,uit));
    eis(await mag(org,a,A,een,oud));

    stap = 'ontbrekende update geeft geen ontvangstbewijs';
    await db.exec(`
        RESET ROLE;
        SAVEPOINT afgebroken;
        CREATE FUNCTION mail_intern.geen_update() RETURNS trigger LANGUAGE plpgsql
            SET search_path = '' AS $$ BEGIN RETURN NULL; END $$;
        CREATE TRIGGER onderbreek BEFORE UPDATE ON mail_intern.inschrijving
            FOR EACH ROW EXECUTE FUNCTION mail_intern.geen_update();
        SET LOCAL ROLE service_role;
    `);
    eis(await af(org,oud,S) === null);
    // De opgeslagen intrekking blijft beslissend, zelfs als de statusupdate mislukte.
    eis(await mag(org,s,S,een,extra) === false);
    eis(await bevestig(org,s,S,bewijs2) === false);
    eis(await zoek(org,een,S) === null);
    await db.exec('RESET ROLE; ROLLBACK TO SAVEPOINT afgebroken; RELEASE SAVEPOINT afgebroken; SET LOCAL ROLE service_role');

    stap = 'intrekking na inplannen en oude link';
    const planning = [org,s,S,een,extra,3];
    eis(await mag(...planning));
    eis(await af(org,oud,S));
    eis(await af(org,oud,S));
    eis(await mag(...planning) === false);
    eis(await mag(org,a,A,een,oud));
    eis(await aanmelden(org,een,true,'import'));
    eis(await zoek(org,een,S) === null);
    eis(await bevestig(org,s,S,bewijs2) === false);
    eis(await mag(org,s,S,een,oud) === false);
    eis(await mag(ander,vreemd,A,een,uit));

    stap = 'afmelding met de link van het andere doel';
    const drie = 'kruis@example.invalid', t1 = '1'.repeat(64), t2 = '2'.repeat(64);
    const bA = '00000000-0000-4000-8000-000000000021', bS = '00000000-0000-4000-8000-000000000022';
    eis(await aanmelden(org,drie,true));
    const iA = await zoek(org,drie,A), iS = await zoek(org,drie,S);
    eis(await bind(org,iA,A,t1));
    eis(await bind(org,iS,S,t2));
    eis(await bevestig(org,iA,A,bA));
    eis(await bevestig(org,iS,S,bS));
    eis(await mag(org,iS,S,drie,t2));
    eis(await mag(org,iS,S,drie,t1) === false);
    eis(await af(org,t1,S));
    eis(await af(org,t1,S));
    eis(await mag(org,iS,S,drie,t2) === false);
    eis(await mag(org,iA,A,drie,t1));
    eis(await zoek(org,drie,S) === null);
    eis(await bevestig(org,iS,S,bS) === false);
    eis(await aanmelden(org,drie,true,'import'));
    eis(await zoek(org,drie,S) === null);
    eis(await af(org,t2,A));
    eis(await mag(org,iA,A,drie,t1) === false);
    await db.exec('RESET ROLE');
    eis(await waarde(`SELECT count(*)=2 AND bool_and(status='afgemeld') AS uitkomst
        FROM mail_intern.inschrijving WHERE id IN ($1,$2)`,[iA,iS]));
    await db.exec('SET LOCAL ROLE service_role');

    stap = 'afmelding vóór de eerste inschrijving voor dat doel';
    const vier = 'voorinschrijving@example.invalid', t3 = '3'.repeat(64);
    eis(await aanmelden(org,vier,false));
    const vierA = await zoek(org,vier,A);
    eis(await bind(org,vierA,A,t3));
    eis(await af(org,t3,S));
    eis(await aanmelden(org,vier,true));
    eis(await zoek(org,vier,S) === null);
    eis(await zoek(org,vier,A) === vierA);

    stap = 'oud verzoek vóór koppeling';
    eis(await af(org,later,S) === false);
    eis(await af(org,later,S) === false);
    await db.exec('RESET ROLE');
    eis(await waarde(`SELECT count(*) = 1 AS uitkomst FROM mail_intern.koppeling
        WHERE org = $1 AND hash = $2 AND doel = $3 AND verzoek_op IS NOT NULL AND inschrijving IS NULL`,
        [org,later,S]));
    await db.exec('SET LOCAL ROLE service_role');
    const tweedeA = await zoek(org,twee,A);
    const eigenLink = '4'.repeat(64), eigenBewijs = '00000000-0000-4000-8000-000000000024';
    eis(await bind(org,tweede,S,eigenLink));
    eis(await bevestig(org,tweede,S,eigenBewijs));
    eis(await mag(org,tweede,S,twee,eigenLink));
    eis(await bind(org,tweedeA,A,later));
    // De identiteit is nu bekend via doel A. Het eerdere verzoek voor S geldt direct.
    eis(await mag(org,tweede,S,twee,eigenLink) === false);
    eis(await bevestig(org,tweede,S,eigenBewijs) === false);
    eis(await zoek(org,twee,S) === null);
    await db.exec('RESET ROLE');
    eis(await waarde(`SELECT status='afgemeld' AS uitkomst FROM mail_intern.inschrijving WHERE id=$1`,[tweede]));
    await db.exec('SET LOCAL ROLE service_role');
    eis(await bevestig(org,tweedeA,A,bewijs3));
    eis(await mag(org,tweedeA,A,twee,later));
    eis(await bind(org,tweede,S,later));
    eis(await af(org,later,S));
    eis(await zoek(org,twee,S) === null);
    eis(await bevestig(org,tweede,S,'00000000-0000-4000-8000-000000000014') === false);
    eis(await mag(org,tweedeA,A,twee,later));

    stap = 'nagekomen oude afmeldlink bij al bevestigde inschrijving';
    const historisch = 'e'.repeat(64);
    eis(await mag(ander,vreemd,A,een,uit));
    eis(await af(ander,historisch,A) === false);
    eis(await bind(ander,vreemd,A,historisch));
    eis(await mag(ander,vreemd,A,een,uit) === false);
    eis(await bevestig(ander,vreemd,A,bewijs3) === false);

    stap = 'klacht en harde bounce';
    eis(await stop(org,een,'tijdelijke_bounce') === false);
    eis(await stop(org,een,'klacht'));
    eis(await stop(org,een,'klacht'));
    eis(await mag(org,a,A,een,oud) === false);
    eis(await bevestig(org,a,A,bewijs1) === false);
    eis(await aanmelden(org,een,true,'import'));
    eis(await zoek(org,een,A) === null);
    eis(await mag(ander,vreemd,A,een,uit) === false);
    eis(await stop(org,twee,'harde_bounce'));
    eis(await mag(org,tweedeA,A,twee,later) === false);
    const vooraf = 'vooraf@example.invalid';
    eis(await stop(org,vooraf,'harde_bounce'));
    eis(await aanmelden(org,vooraf,true));
    eis(await zoek(org,vooraf,A) === null && await zoek(org,vooraf,S) === null);

    stap = 'terugweg';
    await db.exec(voorstel.slice(terug));
    eis(await waarde("SELECT to_regnamespace('mail_intern') IS NULL AS uitkomst"));
    eis(await waarde("SELECT NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'mail_%') AS uitkomst"));
    console.log(`Geslaagd. ${controles} controles en rollback. Geen bericht verstuurd.`);
} catch (e) {
    // Nooit een e-mail, token, SQL-detail of dossier in de uitvoer.
    console.error(`Controle ${controles} gestopt bij ${stap}. Code ${e.code ?? 'verwachting'}.`);
    process.exitCode = 1;
} finally {
    await db.close();
}
