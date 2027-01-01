import 'server-only';

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { instelling, token } from './ontvangst';
import { controleerVlakVoor } from './laatsteControle';
import { venster } from './planning';

const email = z.email().max(200).transform(s=>s.toLowerCase());
const onderwerp = z.string().max(135).regex(/^[^\x00-\x1f\x7f\u2028\u2029]+$/).refine(t=>!!t.trim());
const tekst = z.string().max(4000).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+$/).refine(t=>!!t.trim());
const origine = z.url().refine(s=>{
    try { const u = new URL(s); return u.protocol === 'https:' && u.origin === s; }
    catch { return false; }
});
export const opdracht = z.object({
    org:z.uuid(), campagne:z.uuid(), inschrijving:z.uuid(), email, afmeldToken:token,
    doel:z.literal('specials'), versie:z.literal(3), onderwerp, tekst,
    op:z.number().int().positive(), website:origine, van:email,
}).strict();

type Opdracht = z.infer<typeof opdracht>;
type Status = 'geblokkeerd'|'onzeker'|'overgedragen';

export type Bezorg = (brief:{aan:string; onderwerp:string; tekst:string; kenmerk:string})=>Promise<boolean>;

/** Zelfde model als de bestaande mailafhandeling. Claim en afhandeling zitten in vertrouwde opslag.
 * De opgeslagen goedkeuring komt van de bevoegde eigenaar, nooit uit een browserverzoek.
 * Claim één brief op het afgesproken tijdstip, uniek op winkel + campagne + inschrijving én op
 * winkel + campagne + genormaliseerd adres. Geen automatische vrijgave na een timeout.
 */
export interface CampagneBron {
    claim(org:string, nu:number): Promise<{id:string; inhoud:unknown} | null>;
    // Alleen true bij een actueel eigenaarsakkoord voor exact dit kenmerk, een geldig
    // reserveringsvenster en een afgehandelde historie zonder onbekende afmeldingen.
    toegestaan(id:string, kenmerk:string, nu:number):Promise<boolean>;
    afronden(id:string, status:Status):Promise<void>;
}

function levertekst(werk:Opdracht) {
    const link = new URL('/afmelden',werk.website);
    link.searchParams.set('token',werk.afmeldToken);
    link.searchParams.set('doel',werk.doel);
    return [werk.tekst,'Je ontvangt deze mail omdat je koos voor aanbiedingen van Hop & Bites.',
        'Afmelden voor aanbiedingen\n'+link.href].join('\n\n');
}

function hash(waarden:unknown[]) {
    return createHash('sha256').update(JSON.stringify(waarden),'utf8').digest('hex');
}

/** Vastleggen bij goedkeuring. De vingerafdruk is alleen een vergelijking, geen machtiging. */
export function planKenmerk(invoer:unknown) {
    const r = opdracht.safeParse(invoer);
    if (!r.success) return null;
    const w = r.data;
    return hash(['weekendmail-1',w.org,w.campagne,w.inschrijving,w.email,w.doel,w.versie,
        w.op,w.van,w.onderwerp,levertekst(w)]);
}

/** Eén stap voor een toekomstige taak. Geen route, geheime sleutel, vaste afzender of actieve tijdtaak. */
export async function verwerkVolgende(
    bron:CampagneBron, dienst:{van:string; website:string; bezorg:Bezorg}, klok:()=>number=Date.now,
): Promise<Status|'leeg'|'gestopt'> {
    const org = instelling()?.org;
    const nu = klok();
    if (!org || !Number.isSafeInteger(nu)) return 'gestopt';
    let status:Status = 'geblokkeerd';
    let taak:Awaited<ReturnType<CampagneBron['claim']>>;
    try { taak = await bron.claim(org,nu); }
    catch { return 'gestopt'; }
    if (!taak) return 'leeg';
    if (!z.uuid().safeParse(taak.id).success) return 'gestopt';
    const id = taak.id;
    try {
        const r = opdracht.safeParse(taak.inhoud);
        if (r.success) {
            const w = r.data;
            const kenmerk = planKenmerk(w);
            const geldig = (t:number)=>Number.isSafeInteger(t) && t >= w.op && t < w.op+venster;
            const controle = {inschrijving:w.inschrijving,email:w.email,afmeldToken:w.afmeldToken,
                doel:w.doel,versie:w.versie};
            if (kenmerk && w.org===org && w.van===dienst.van && w.website===dienst.website &&
                geldig(nu) && await bron.toegestaan(id,kenmerk,klok()) === true &&
                await controleerVlakVoor(w.doel,controle) === true &&
                // Toets de toestemming en de opdracht nogmaals samen in één databasemoment.
                await bron.toegestaan(id,kenmerk,klok()) === true &&
                instelling()?.org === org && geldig(klok())) {
                // Dezelfde opdracht houdt dezelfde sleutel, ook bij een herhaalde claim.
                const code = hash([w.org,w.campagne,w.inschrijving]);
                status = 'onzeker';
                if (await dienst.bezorg({aan:w.email,onderwerp:w.onderwerp,tekst:levertekst(w),
                    kenmerk:'weekendmail-'+code}) === true) status='overgedragen';
            }
        }
    } catch {
        // Geen providertekst of persoonsgegevens in het resultaat. Een mogelijk afgegeven brief
        // blijft onzeker en mag uitsluitend na handmatige controle worden hervat.
    }
    try { await bron.afronden(id,status); }
    catch { return status==='geblokkeerd' ? 'gestopt' : 'onzeker'; }
    return status;
}

// Kleinste deel van de bestaande Resend-client. De client wordt alleen van buiten aangeleverd.
type Client = {emails:{
    send(brief:{from:string;to:string[];subject:string;text:string}, opties:{idempotencyKey:string}):
        Promise<{data:{id:string}|null;error:unknown}>;
}};

export function maakBezorger(client:Client, van:string):Bezorg {
    return async brief=>{
        if (!email.safeParse(van).success || !email.safeParse(brief.aan).success ||
            !onderwerp.safeParse(brief.onderwerp).success || !brief.tekst.trim() ||
            !/^[a-zA-Z0-9_/-]{1,128}$/.test(brief.kenmerk)) return false;
        try {
            const {data,error} = await client.emails.send({
                from:van,to:[brief.aan],subject:brief.onderwerp,text:brief.tekst,
            },{idempotencyKey:brief.kenmerk});
            return error === null && !!data && typeof data.id === 'string' && data.id.trim().length>0;
        } catch { return false; }
    };
}
