// Wijzigt uitsluitend de lokale Vercel-configuratie na een expliciete keuze.
// Zonder argument toont het script de status. Het verstuurt of publiceert niets.
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const pad='/api/cron/weekendmail';
const rooster='* * * * *';

export function stelIn(bestand,keuze='status') {
    if (!['aan','uit','status'].includes(keuze)) throw new Error('Gebruik status, aan of uit.');
    const oud=readFileSync(bestand,'utf8');
    const vel=JSON.parse(oud);
    if (!Array.isArray(vel.crons) || !vel.crons.every(x=>typeof x?.path==='string' && typeof x.schedule==='string'))
        throw new Error('Ongeldige roosterlijst. Geen wijziging.');
    const actief=vel.crons.filter(t=>t.path.split('?')[0].replace(/\/+$/,'')===pad);
    if (actief.length>1 || actief.some(t=>t.path!==pad || t.schedule!==rooster))
        throw new Error('Er staat al een andere weekendmailtaak in het bestand. Controleer die eerst.');
    const staatAan=actief.length===1;
    if (keuze==='status' || staatAan===(keuze==='aan')) return {aan:staatAan,gewijzigd:false};
    if (keuze==='aan') vel.crons.push({path:pad,schedule:rooster});
    else vel.crons=vel.crons.filter(t=>t.path!==pad);
    const tijdelijk=bestand+'.'+randomUUID()+'.tmp';
    try {
        writeFileSync(tijdelijk,JSON.stringify(vel,null,4)+(oud.endsWith('\n')?'\n':''),{flag:'wx'});
        if (readFileSync(bestand,'utf8')!==oud) throw new Error('Rooster is intussen gewijzigd.');
        renameSync(tijdelijk,bestand);
    } finally {try {unlinkSync(tijdelijk);} catch {/* Succesvol hernoemd */}}
    return {aan:!staatAan,gewijzigd:true};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
    try {
        if (process.argv.length>3) throw new Error('Gebruik status, aan of uit.');
        const {aan,gewijzigd}=stelIn(resolve('vercel.json'),process.argv[2]);
        console.log('Weekendmail in lokale vercel.json '+(aan?'iedere minuut.':'uit.'));
        if (gewijzigd) console.log('Controleer git diff -- vercel.json. Alleen een productie-uitrol past het echte rooster aan.');
        console.log('De verzendschakelaar HB_MAIL_TAAK blijft ongewijzigd.');
    } catch (e) {
        console.error(e.message);
        process.exitCode=1;
    }
}
