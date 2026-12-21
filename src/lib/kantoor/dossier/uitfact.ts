/**
 * Verkoopfactuur voor een opdracht (T12): UITFACT-01 t/m 06. Zuiver.
 *
 * De bestaande facturen, nummers en betaalstand blijven waar ze zijn. Hier
 * staat alleen wat eraan voorafgaat. UITFACT-04 verstuurt via verzend.ts.
 * Btw-tarieven komen uit btw-rules.ts; er wordt hier niets bedacht.
 */
import { getBtwRules } from '@/lib/btw-rules';
import { isVervallen } from '@/lib/factuurStatus';
import { maakOpdracht, type AiOpdracht } from './aitaak';
import { dagenTussen, eisCenten, euro, som } from './basis';
import { concept, vreemdeDagen, type Conceptbericht } from './klant';
import { keurTekst, tekstUit } from './schrijf';
import type { Meerwerk } from './service';

/* ---------- UITFACT-01 Termijncontroleur ---------- */

export interface Termijn { naam: string; cents: number; bereikt: boolean }
/** Creditfacturen tellen als min mee. */
export function openTermijn(o: { afgesprokenCents: number | null; termijnen: Termijn[] | null; gefactureerd: { nr: string; cents: number }[] }): { openCents: number; nuCents: number; melding: string | null } | { vraag: string } {
    if (o.afgesprokenCents === null) return { vraag: 'welk bedrag is afgesproken?' };
    if (!o.termijnen?.length) return { vraag: 'wat is de betaalafspraak?' };
    const uniek = o.gefactureerd.filter((g, i) => o.gefactureerd.findIndex((x) => x.nr === g.nr) === i), al = som(uniek.map((g) => eisCenten(g.cents, g.nr))), afspraak = eisCenten(o.afgesprokenCents, 'de afspraak');
    if (som(o.termijnen.map((t) => t.cents)) !== afspraak) return { vraag: 'de termijnen zijn samen niet het afgesproken bedrag' };
    return { openCents: afspraak - al, nuCents: Math.max(0, som(o.termijnen.filter((t) => t.bereikt).map((t) => t.cents)) - al), melding: al > afspraak ? `er is ${euro(al - afspraak)} te veel gefactureerd` : null };
}

/* ---------- UITFACT-02 Meerwerkcontroleur ---------- */

export interface Factuurregel { id: string; omschrijving: string; aantal: number; prijsInclCents: number; btwPct: number | null }
export function meerwerkregels(m: Meerwerk[], alGefactureerd: string[] = []): { regels: Factuurregel[]; erbuiten: string[] } {
    const mag = m.filter((x) => x.factureerbaar && x.akkoord), nieuw = mag.filter((x, i) => !alGefactureerd.includes(x.id) && mag.findIndex((y) => y.id === x.id) === i);
    return { regels: nieuw.map((x) => ({ id: x.id, omschrijving: x.wat, aantal: x.aantal, prijsInclCents: x.prijsCents, btwPct: null })), erbuiten: m.filter((x) => !mag.includes(x)).map((x) => `${x.wat}: geen akkoord van de klant`) };
}

/* ---------- UITFACT-03 Verkoopfactuurmaker ---------- */

export interface Conceptfactuur { status: 'concept'; /** Komt pas bij het vastzetten, uit de bestaande nummering. */ nummer: null; regels: Factuurregel[]; totaalCents: number; aanbetalingCents: number; restCents: number; btw: { pct: number; inclCents: number; btwCents: number }[] }
/** Prijzen zijn inclusief btw, zoals op de offerte. De aanbetaling gaat eraf per tarief, dus die moet ook een tarief hebben. */
export function maakConceptfactuur(o: { regels: Factuurregel[]; aanbetaling: { nr: string; delen: { cents: number; btwPct: number | null }[] } | null; datum: string }): Conceptfactuur | { geenConcept: string[] } {
    const mag = new Set<number>(getBtwRules(o.datum).map((r) => r.rate_pct)), delen = o.aanbetaling?.delen ?? [], fout = (p: number | null) => (p === null ? 'geen btw-tarief' : mag.has(p) ? null : `${p}% is geen bekend btw-tarief`);
    const p = [...(o.regels.length ? [] : ['er zijn geen regels']), ...o.regels.flatMap((r) => { const f = fout(r.btwPct); return f ? [`${r.omschrijving}: ${f}`] : []; }), ...delen.flatMap((d) => { const f = fout(d.btwPct); return f ? [`aanbetaling ${o.aanbetaling!.nr}: ${f}`] : []; })];
    if (p.length) return { geenConcept: p };
    const cent = (r: Factuurregel) => Math.round(r.aantal * eisCenten(r.prijsInclCents, r.omschrijving)), totaal = som(o.regels.map(cent)), aan = som(delen.map((d) => eisCenten(d.cents, 'de aanbetaling')));
    const btw = [...new Set([...o.regels.map((r) => r.btwPct!), ...delen.map((d) => d.btwPct!)])].sort((a, b) => a - b).map((pct) => { const incl = som(o.regels.filter((r) => r.btwPct === pct).map(cent)) - som(delen.filter((d) => d.btwPct === pct).map((d) => d.cents)); return { pct, inclCents: incl, btwCents: Math.round((incl * pct) / (100 + pct)) }; });
    return { status: 'concept', nummer: null, regels: o.regels, totaalCents: totaal, aanbetalingCents: aan, restCents: totaal - aan, btw };
}

/* ---------- UITFACT-05 Nacalculator ---------- */

export const NAPOSTEN = ['verbruik', 'uren', 'rit', 'schade'] as const;
export type Naposten = Record<(typeof NAPOSTEN)[number], number | null> & { /** Zonder btw. */ verkoop: number | null };
export interface Resultaat { stand: 'compleet' | 'onvolledig'; bijdrageCents: number | null; perGastCents: number | null; onbekend: string[] }
export function resultaat(p: Naposten, gasten: number | null): Resultaat {
    const onbekend = [...(['verkoop', ...NAPOSTEN] as const).filter((k) => p[k] === null), ...(gasten ? [] : ['aantal gasten'])];
    if (onbekend.length) return { stand: 'onvolledig', bijdrageCents: null, perGastCents: null, onbekend };
    const b = eisCenten(p.verkoop!, 'verkoop') - som(NAPOSTEN.map((k) => eisCenten(p[k]!, k)));
    return { stand: 'compleet', bijdrageCents: b, perGastCents: Math.round(b / gasten!), onbekend };
}
export function nacalculeer(verwacht: { posten: Naposten; gasten: number | null }, werkelijk: { posten: Naposten; gasten: number | null }) {
    const v = resultaat(verwacht.posten, verwacht.gasten), w = resultaat(werkelijk.posten, werkelijk.gasten);
    return { verwacht: v, werkelijk: w, verschilCents: v.bijdrageCents === null || w.bijdrageCents === null ? null : w.bijdrageCents - v.bijdrageCents, perPost: (['verkoop', ...NAPOSTEN] as const).map((k) => ({ post: k, verwacht: verwacht.posten[k], werkelijk: werkelijk.posten[k] })) };
}

/* ---------- UITFACT-06 Herinneringsschrijver ---------- */

export interface OpenFactuur { nr: string; klant: string; openCents: number; status: string; vervaldatum: string | null; /** null = niet nagekeken. */ geschil: boolean | null }
const DREIGT = /\b(incasso\w*|deurwaarder|rente|advocaat|juridisch\w*|sommatie|aanmaning|rechter|rechtbank|boete|kosten in rekening)\b/i;
export function magHerinneren(f: OpenFactuur, vandaag: string): { mag: true; dagen: number } | { mag: false; reden: string } {
    if (f.openCents <= 0) return { mag: false, reden: 'er staat niets open' };
    if (f.geschil === null) return { mag: false, reden: 'loopt er een klacht over deze factuur?' };
    if (f.geschil) return { mag: false, reden: 'er loopt een klacht' };
    return isVervallen({ status: f.status, vervaldatum: f.vervaldatum }, vandaag) ? { mag: true, dagen: dagenTussen(f.vervaldatum!, vandaag) } : { mag: false, reden: 'nog niet vervallen of nooit verstuurd' };
}
const datumNl = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const herinnerfeiten = (f: OpenFactuur, dagen: number) => [`Klant: ${f.klant}`, `Factuur: ${f.nr}`, `Openstaand: ${euro(f.openCents)}`, `Vervaldatum: ${datumNl(f.vervaldatum!)}`, `Dagen voorbij: ${dagen}`];
export function opdrachtHerinnering(f: OpenFactuur, vandaag: string): AiOpdracht | { geenConcept: string } {
    const m = magHerinneren(f, vandaag);
    return 'reden' in m ? { geenConcept: m.reden } : maakOpdracht({ doel: 'schrijf een vriendelijke herinnering voor een open factuur', bronnen: [{ id: 'factuur', soort: 'gegevens van de factuur', tekst: herinnerfeiten(f, m.dagen).join('\n') }], velden: ['tekst'], vorm: '{"tekst": string}', extra: ['Vriendelijk en kort, hooguit 80 woorden. Dreig niet en noem geen extra kosten.', 'Noem het factuurnummer.', 'Sluit af met "Groet, Mathijs".'] });
}
export function maakHerinnering(f: OpenFactuur, vandaag: string, antwoord: string | null): Conceptbericht | { geenConcept: string } {
    const m = magHerinneren(f, vandaag);
    if ('reden' in m) return { geenConcept: m.reden };
    const feiten = herinnerfeiten(f, m.dagen), t = tekstUit(antwoord), d = t.match(DREIGT);
    /* Het factuurnummer mag cijfers hebben die anders als los getal zouden tellen. */
    const r = [...keurTekst(t.replaceAll(f.nr, 'NUMMER'), { feiten, maxWoorden: 80, geenBelofte: true }), ...(t && !t.includes(f.nr) ? [`"${f.nr}" ontbreekt`] : []), ...(d ? [`dreigt: "${d[0]}"`] : []), ...vreemdeDagen(t, feiten)];
    return concept(t, r, `Hallo ${f.klant},\n\nMisschien is het je ontgaan: factuur ${f.nr} van ${euro(f.openCents)} staat nog open. Wil je hem overmaken? Is het al gebeurd, dan mag je dit bericht vergeten.\n\nGroet,\nMathijs\nHop & Bites`);
}
