// Eén ophaalronde voor één gebruiker: nieuwe mail binnenhalen en concepten klaarzetten.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { schrijfOntbrekendeConcepten } from './concepten';
import { GmailTeDrukFout, type Gmail } from './gmailApi';
import { telGmailAntwoorden, type GmailTelling } from './leerlogServer';
import { haalMailOp, hersorteer, type AiKies, type OphaalUitslag } from './ophalen';
import { maakOpslag, maakSlot, type MailSlot } from './opslag';
import { haalOudeFacturen, type OudUitslag } from './oudeFacturen';
import { kiesMapMetAi } from './sorteerAi';

/** Concepten pas als alle mail binnen is: tot dan gaat het tegoed bij Google naar ophalen, en een antwoord op een half gesprek heeft geen zin. */
export const conceptenNu = (uitslag: { nogTeDoen: number }, max: number): number => (uitslag.nogTeDoen === 0 ? max : 0);

/** Het werk alleen doen als er geen andere ronde loopt; het slot gaat daarna altijd terug, ook als het werk stukloopt. */
export async function metSlot<T>(slot: MailSlot, ms: number, werk: () => Promise<T>): Promise<T | { bezig: true }> {
    if (!(await slot.claim(ms))) return { bezig: true };
    try {
        return await werk();
    } finally {
        /* Lukt teruggeven niet, dan verloopt het slot vanzelf; de uitslag van het werk telt. */
        await slot.geefVrij().catch((e: unknown) => console.error('[mail/slot]', e instanceof Error ? e.message : e));
    }
}

/**
 * Opnieuw sorteren is extra: mislukt het, dan telt de ophaalronde gewoon en probeert de volgende ronde het weer.
 * Alleen een verbroken koppeling gaat door, want dat moet het scherm weten.
 * Geeft false als Google om rust vroeg: dan vraagt deze ronde Gmail niets meer (ook geen concepten).
 */
export async function probeerHersorteren(werk: () => Promise<{ bekeken: number; verplaatst: number }>): Promise<boolean> {
    try {
        const r = await werk();
        if (r.verplaatst > 0) console.log('[mail/hersorteren]', `${r.verplaatst} van ${r.bekeken} mails naar een ander mapje`);
        return true;
    } catch (e) {
        if (e instanceof GmailToegangFout) throw e;
        console.error('[mail/hersorteren]', e instanceof Error ? e.message : e);
        return !(e instanceof GmailTeDrukFout);
    }
}

/** Terugkijken is extra: mislukt het, dan telt de ronde gewoon en probeert de volgende ochtend het weer. De reden staat dan in Onderhoud. */
export async function probeerOudeFacturen(werk: () => Promise<OudUitslag>): Promise<OudUitslag | { fout: string }> {
    try {
        return await werk();
    } catch (e) {
        if (e instanceof GmailToegangFout) throw e;
        const fout = e instanceof Error ? e.message : String(e);
        console.error('[mail/oude-facturen]', fout);
        return { fout };
    }
}

/**
 * Antwoorden uit Gmail naast het concept leggen is extra: de mail van vandaag gaat voor. Alleen een verbroken koppeling
 * gaat door. `rust`: Google vroeg om rust, dan vraagt deze ronde Gmail niets meer.
 */
export async function probeerLeerlog(werk: () => Promise<GmailTelling>): Promise<GmailTelling | { fout: string; rust?: true }> {
    try {
        return await werk();
    } catch (e) {
        if (e instanceof GmailToegangFout) throw e;
        const fout = e instanceof Error ? e.message : String(e);
        console.error('[mail/leerlog]', fout);
        return { fout, ...(e instanceof GmailTeDrukFout ? { rust: true as const } : {}) };
    }
}

export type RondeUitslag = (OphaalUitslag & { concepten: number; leerlog?: GmailTelling | { fout: string }; oud?: OudUitslag | { fout: string } }) | { bezig: true };

/**
 * `maxMs`: zo lang mag het ophalen in deze aanroep duren. Is er dan nog mail over (de eerste keer, of na een week
 * zonder koppeling), dan zegt `nogTeDoen` hoeveel, en gaat de volgende aanroep verder waar deze ophield.
 * `slotMs`: zo lang houdt deze ronde het slot hooguit vast. Standaard de ophaaltijd plus ruimte voor de portie die
 * nog loopt en de concepten. Loopt er al een ronde voor deze gebruiker, dan doet deze niets en zegt hij `bezig`.
 * `hersorteren`: zijn de vaste sorteerregels veranderd sinds de wachtende mail is gesorteerd, dan gaat die er opnieuw
 * langs zodra alle mail binnen is. Dat kost één keer extra tijd; daarna doet het niets meer tot de regels weer veranderen.
 * `oudeFacturen`: is al het andere klaar en is er nog tijd, dan ook oude facturen die nooit zijn binnengekomen (oudeFacturen.ts).
 * `leerlog`: is al het andere klaar, dan tellen wat hij in Gmail met een concept deed (leerlogServer.ts).
 * Die twee alleen voor de ochtendronde: wie het mailscherm opent hoort daar niet op te wachten.
 */
export async function mailRonde(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string; maxConcepten: number; maxMs?: number; slotMs?: number; hersorteren?: boolean; leerlog?: boolean; oudeFacturen?: boolean }): Promise<RondeUitslag> {
    const start = Date.now();
    const maxMs = o.maxMs;
    return metSlot(maakSlot(svc, o.userId, o.orgId), o.slotMs ?? (maxMs ?? 30_000) + 150_000, async () => {
        const opslag = maakOpslag(svc, o.userId, o.orgId);
        const aiKies: AiKies = (feiten, tekst) => kiesMapMetAi({ orgId: o.orgId, feiten, tekst });
        const tijdOp = maxMs ? () => Date.now() - start > maxMs : undefined;
        const uitslag = await haalMailOp(gmail, opslag, { nu: new Date(), aiKies, tijdOp });
        const rustig = o.hersorteren && uitslag.nogTeDoen === 0 ? await probeerHersorteren(() => hersorteer(gmail, opslag, aiKies)) : true;
        const max = rustig ? conceptenNu(uitslag, o.maxConcepten) : 0;
        const c = max > 0 ? await schrijfOntbrekendeConcepten(svc, gmail, { userId: o.userId, orgId: o.orgId, max }) : { geschreven: 0 };
        const tellen = o.leerlog && rustig && uitslag.nogTeDoen === 0 && !tijdOp?.();
        const leerlog = tellen ? await probeerLeerlog(() => telGmailAntwoorden(svc, gmail, { userId: o.userId, orgId: o.orgId, nu: new Date(), tijdOp })) : undefined;
        const terug = o.oudeFacturen && rustig && uitslag.nogTeDoen === 0 && !(leerlog && 'rust' in leerlog) && !tijdOp?.();
        const oud = terug ? await probeerOudeFacturen(() => haalOudeFacturen(gmail, opslag, { nu: new Date(), tijdOp })) : undefined;
        return { ...uitslag, concepten: c.geschreven, ...(leerlog ? { leerlog } : {}), ...(oud ? { oud } : {}) };
    });
}

export type CronResultaat = { ok: true; leerlog?: GmailTelling | { fout: string }; oud?: OudUitslag | { fout: string } } | { ok: false; fout: string };

/** Wat er aan oude facturen is teruggehaald, voor het logboek. Niets als er niets te melden is. */
function telOud(resultaten: CronResultaat[]): { oude_facturen?: Partial<OudUitslag> & { fout?: string } } {
    const oud = resultaten.flatMap((r) => (r.ok && r.oud ? [r.oud] : []));
    const fout = oud.flatMap((x) => ('fout' in x ? [x.fout] : [])).join('; ');
    const som = (k: keyof OudUitslag) => oud.reduce((n, x) => n + ('fout' in x ? 0 : x[k]), 0);
    const telling = { opgehaald: som('opgehaald'), facturen: som('facturen'), nogTeDoen: som('nogTeDoen'), mislukt: som('mislukt') };
    if (!fout && !Object.values(telling).some(Boolean)) return {};
    return { oude_facturen: { ...telling, ...(fout ? { fout } : {}) } };
}

/** Hoeveel antwoorden uit Gmail zijn geteld, voor het logboek. Niets als er niets te melden is. */
function telLeerlog(resultaten: CronResultaat[]): { leerlog?: { geteld: number; fout?: string } } {
    const alle = resultaten.flatMap((r) => (r.ok && r.leerlog ? [r.leerlog] : []));
    const fout = alle.flatMap((x) => ('fout' in x ? [x.fout] : x.mislukt ? [`${x.mislukt} ${x.mislukt === 1 ? 'gesprek' : 'gesprekken'} niet te lezen`] : [])).join('; ');
    const geteld = alle.reduce((n, x) => n + ('fout' in x ? 0 : x.geteld), 0);
    return fout || geteld ? { leerlog: { geteld, ...(fout ? { fout } : {}) } } : {};
}

/** Samenvatting van de ochtendronde: één mislukte gebruiker stopt de rest niet. */
export function naCron(resultaten: CronResultaat[]) {
    const fouten = [...new Set(resultaten.flatMap((r) => (r.ok === false ? [r.fout] : [])))];
    const oud = telOud(resultaten);
    const { fout, mislukt: gemist } = oud.oude_facturen ?? {};
    const waarom = fout ?? (gemist ? `${gemist} ${gemist === 1 ? 'mail' : 'mails'} niet op te halen` : null);
    /* De mail van vandaag is er, maar hij moet wel weten dat er facturen ontbreken: Onderhoud leest `error`. Ging de gewone ronde ook mis, dan staat dat voorop. */
    const geteld = telLeerlog(resultaten);
    const mis = [...(waarom ? [`Oude facturen ophalen lukte niet: ${waarom}`] : []), ...(geteld.leerlog?.fout ? [`Antwoorden uit Gmail tellen lukte niet: ${geteld.leerlog.fout}`] : [])];
    const melding = mis.length && !fouten.length ? { ok: false as const, error: `Nieuwe mail is binnen. ${mis.join('. ')}` } : {};
    return { gebruikers: resultaten.length, gelukt: resultaten.filter((r) => r.ok).length, mislukt: resultaten.filter((r) => !r.ok).length, fouten, ...geteld, ...oud, ...melding };
}
