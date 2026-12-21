/**
 * Klant (T12): VRAAG-01 t/m 05 en KLANT-02 t/m 06. Zuiver.
 *
 * Komt bovenop wat er al is: de mailbox haalt op en sorteert, `leads` en
 * `offertes` bewaren de aanvraag. Hier staan alleen de keuringen. Het systeem
 * leest en zet klaar; Mathijs verstuurt (verzend.ts).
 */
import { vindDatums } from '@/lib/mail/datums';
import { keurPlekwaarde, leesJson, maakOpdracht, verdachteRegels, type AiBron, type AiOpdracht, type Gekeurd, type Leeg } from './aitaak';
import { dagenTussen, Eenmalig, isDag, Meldgeheugen, plusDagen } from './basis';
import { heelWoord } from './plek';
import { getallenIn, keurTekst, tekstUit } from './schrijf';
import { tel } from './vindbaar';

/* ---------- VRAAG-01 Klantzoeker ---------- */

export interface Klant { id: string; naam: string; mail: string[]; telefoon: string[] }
export type Klantvoorstel = { soort: 'voorstel'; klantId: string; op: string } | { soort: 'kies'; kandidaten: string[]; reden: string } | { soort: 'nieuw' };
const mailSleutel = (m: string | null | undefined) => { const t = (m ?? '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+$/.test(t) ? t : null; };
const achternaam = (n: string) => n.trim().toLowerCase().split(/\s+/).at(-1) ?? '';
/** Alleen mailadres en telefoonnummer koppelen. Een naam is nooit genoeg. */
export function zoekKlant(c: { mail?: string | null; telefoon?: string | null; naam?: string | null }, klanten: Klant[]): Klantvoorstel {
    const m = mailSleutel(c.mail), t = tel(c.telefoon ?? null);
    const opMail = m ? klanten.filter((k) => k.mail.some((x) => mailSleutel(x) === m)) : [], opTel = t ? klanten.filter((k) => k.telefoon.some((x) => tel(x) === t)) : [];
    const raak = [...new Set([...opMail, ...opTel])];
    if (raak.length === 1) return { soort: 'voorstel', klantId: raak[0].id, op: opMail.length ? 'mailadres' : 'telefoonnummer' };
    if (raak.length > 1) return { soort: 'kies', kandidaten: raak.map((k) => k.id), reden: 'mailadres en telefoonnummer horen bij meer klanten' };
    const zelfde = c.naam?.trim() ? klanten.filter((k) => achternaam(k.naam) === achternaam(c.naam!)) : [];
    return zelfde.length ? { soort: 'kies', kandidaten: zelfde.map((k) => k.id), reden: 'alleen de naam lijkt; er wordt niets samengevoegd' } : { soort: 'nieuw' };
}

/* ---------- VRAAG-02 Aanvraaglezer ---------- */

export const VELDEN = ['datum', 'tijd', 'plaats', 'aantal', 'budget', 'soort'] as const;
export type Veld = (typeof VELDEN)[number];
type G<T extends string | number> = Gekeurd<T> | Leeg;
export interface Briefing {
    datum: G<string>; tijd: G<string>; plaats: G<string>; aantal: G<number> & { ongeveer?: boolean }; /** In hele centen. */ budget: G<number> & { perPersoon?: boolean }; soort: G<string>;
    wensen: Gekeurd<string>[]; nietGevonden: Veld[];
    /** Regels over eten dat iemand niet mag: gaan letterlijk naar Mathijs (OFFERTE-02). AI vult hier niets in. */
    dieetregels: string[]; verdacht: string[];
}
const DIEET = /allerg|intoleran|coeliakie|glutenvrij|lactosevrij|notenvrij|halal|kosher|koosjer|vegetari|vega\b|vegan|zwanger|dieet/i;
export const opdrachtAanvraag = (b: AiBron): AiOpdracht => maakOpdracht({
    doel: 'lees uit deze aanvraag de datum, tijd, plaats, het aantal gasten, het budget, de soort klus en de wensen', bronnen: [b], velden: [...VELDEN, 'wensen'],
    vorm: '{"datum": P, "tijd": P, "plaats": P, "aantal": P, "budget": P, "soort": P, "wensen": [P]} met P = {"w": string, "bron": string, "p": getal, "r": getal} of null',
    extra: ['Neem elke waarde precies zo over als hij er staat, ook een datum of bedrag.'],
});
const leeg = (reden: string): Leeg => ({ waarde: null, reden });
const lijkt = <T extends string | number>(g: Gekeurd, waarde: T): Gekeurd<T> => ({ ...g, waarde });
const bedragCents = (t: string): number | null => { const n = getallenIn(t); return n.length === 1 && Number(n[0]) > 0 && !n[0].includes(':') ? Math.round(Number(n[0]) * 100) : null; };
function leesTijd(g: Gekeurd): G<string> {
    const m = String(g.waarde).match(/^(?:om\s+)?(\d{1,2})(?:[:.](\d{2}))?(?:\s*uur)?$/i), u = m ? Number(m[1]) : NaN, mi = m ? Number(m[2] ?? 0) : NaN;
    if (!m || u > 23 || mi > 59) return leeg('geen tijd');
    if (u >= 1 && u < 8 && !/ochtend/i.test(g.passage)) return leeg(`${g.waarde}: ochtend of middag?`);
    return lijkt(g, `${String(u).padStart(2, '0')}:${String(mi).padStart(2, '0')}`);
}
/** De AI wijst aan; de software haalt de regel zelf op en zet datum, tijd en bedrag om. */
export function keurBriefing(b: AiBron, antwoord: string, nu: Date): Briefing {
    const j = leesJson(antwoord) ?? {}, v = (k: string) => keurPlekwaarde([b], j[k]);
    const op = <T extends string | number>(k: string, f: (g: Gekeurd) => G<T>): G<T> => { const g = v(k); return 'reden' in g ? g : f(g); };
    const datum = op<string>('datum', (g) => { const d = vindDatums(String(g.waarde), nu); return d.length === 1 ? lijkt(g, d[0]) : leeg(d.length ? 'meer dan één datum' : `"${g.waarde}" is geen hele datum`); });
    const aantal: Briefing['aantal'] = op<number>('aantal', (g) => {
        const n = getallenIn(String(g.waarde));
        if (n.length !== 1 || !/^\d+$/.test(n[0]) || Number(n[0]) === 0) return leeg('geen los aantal');
        if (new RegExp(`${n[0]}\\s*(?:à|a|-|–|tot|of)\\s*\\d|\\d\\s*(?:à|a|-|–|tot|of)\\s*${n[0]}\\b`, 'i').test(g.passage)) return leeg('er staat een bereik: welk aantal?');
        if (!new RegExp(`(?<![\\d.,])(?<!€\\s*)${n[0]}\\s*(?:(?!per\\b|euro\\b)\\w+\\s+)?(?:personen|persoon|pers\\b|gasten|mensen|man\\b|volwassenen|eters)`, 'i').test(g.passage)) return leeg('dit getal hoort niet bij gasten');
        return lijkt(g, Number(n[0]));
    });
    if ('passage' in aantal && /ongeveer|circa|\bca\b|±|rond de|zo'n/i.test(aantal.passage)) aantal.ongeveer = true;
    const budget: Briefing['budget'] = op<number>('budget', (g) => { const c = bedragCents(String(g.waarde)); return c === null ? leeg('geen los bedrag') : /€|euro|budget/i.test(g.passage) ? lijkt(g, c) : leeg('dit getal is geen bedrag'); });
    if ('passage' in budget) budget.perPersoon = /per persoon|p\.?\s?p\.?(?![a-z])|per gast/i.test(budget.passage);
    const tekst = (k: string) => op<string>(k, (g) => lijkt(g, String(g.waarde)));
    const uit = { datum, tijd: op<string>('tijd', leesTijd), plaats: tekst('plaats'), aantal, budget, soort: tekst('soort') };
    const wensen = (Array.isArray(j.wensen) ? j.wensen : []).map((w) => keurPlekwaarde([b], w)).flatMap((g) => ('reden' in g ? [] : [lijkt(g, String(g.waarde))]));
    return { ...uit, wensen, nietGevonden: VELDEN.filter((k) => uit[k].waarde === null), dieetregels: b.tekst.split(/[\n\f]/).map((r) => r.trim()).filter((r) => DIEET.test(r)), verdacht: verdachteRegels([b]) };
}

/* ---------- VRAAG-03 Compleetheidscontroleur ---------- */

export type Bekend = Partial<Record<Veld, string | number | null>>;
export const VRAGEN: Record<Veld, string> = { datum: 'Op welke datum is het?', tijd: 'Hoe laat wil je beginnen?', plaats: 'Waar is het?', aantal: 'Met hoeveel gasten?', budget: 'Heb je een budget in gedachten?', soort: 'Wat voor gelegenheid is het?' };
/** Dezelfde kernvelden als de bestaande aanvraaglezer (kamers/klant.ts). Per dienst instelbaar door Mathijs. */
export const KERNVELDEN: Veld[] = ['datum', 'tijd', 'plaats', 'aantal', 'budget'];
export const bekendUit = (b: Briefing): Bekend => Object.fromEntries(VELDEN.map((k) => [k, b[k].waarde]));
export const maakVragen = (b: Bekend, vereist: Veld[] = KERNVELDEN) => [...new Set(vereist)].filter((k) => b[k] === null || b[k] === undefined || b[k] === '').map((veld) => ({ veld, vraag: VRAGEN[veld] }));

/* ---------- VRAAG-04 Agendacontroleur ---------- */

export interface Klus { id: string; dag: string; van: string | null; tot: string | null; adres: string }
const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const venster = (k: Klus, t0: string): [number, number] | null => { if (!k.van || !k.tot) return null; const d = dagenTussen(t0, k.dag) * 1440, a = min(k.van), z = min(k.tot); return [d + a, d + (z <= a ? z + 1440 : z)]; };
/** Meldt dubbel en te krap. Zegt nooit zelf iets toe. `reistijd` geeft alleen minuten die Mathijs vastlegde. */
export function checkAgenda(n: Klus, bestaand: Klus[], reistijd: (a: string, b: string) => number | null, vandaag: string): { uitkomst: 'haalbaar' } | { uitkomst: 'melding'; punten: string[] } {
    if (!isDag(n.dag)) return { uitkomst: 'melding', punten: ['er is nog geen datum'] };
    const p: string[] = n.dag < vandaag ? ['de datum is al geweest'] : [], mij = venster(n, n.dag);
    for (const k of bestaand.filter((x) => x.id !== n.id && Math.abs(dagenTussen(n.dag, x.dag)) <= 1)) {
        const zelfde = k.dag === n.dag, v = venster(k, n.dag);
        if (!mij || !v) { if (zelfde) p.push(`${k.id} is op dezelfde dag en de tijden zijn niet bekend`); continue; }
        if (mij[0] < v[1] && v[0] < mij[1]) { p.push(`dubbel met ${k.id}`); continue; }
        const gat = mij[0] >= v[1] ? mij[0] - v[1] : v[0] - mij[1], reis = mij[0] >= v[1] ? reistijd(k.adres, n.adres) : reistijd(n.adres, k.adres);
        if (reis === null) { if (zelfde) p.push(`${k.id}: de reistijd ertussen is niet vastgelegd`); } else if (gat < reis) p.push(`te krap met ${k.id}: ${gat} minuten, de rit duurt ${reis}`);
    }
    return p.length ? { uitkomst: 'melding', punten: p } : { uitkomst: 'haalbaar' };
}

/* ---------- VRAAG-05 Antwoordschrijver ---------- */

export interface Conceptbericht { status: 'concept'; tekst: string; bron: 'ai' | 'sjabloon'; redenen: string[] }
export const concept = (tekst: string, redenen: string[], sjabloon: string): Conceptbericht => (tekst && !redenen.length ? { status: 'concept', tekst, bron: 'ai', redenen } : { status: 'concept', tekst: sjabloon, bron: 'sjabloon', redenen });
const DAGWOORD = /\b(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|vandaag|morgen|overmorgen)\b/gi;
/** Een dag of maand die niet in de feiten staat, is verzonnen. */
export const vreemdeDagen = (t: string, feiten: string[]) => [...new Set((t.match(DAGWOORD) ?? []).map((x) => x.toLowerCase()))].filter((d) => !feiten.join(' ').toLowerCase().includes(d)).map((d) => `noemt ${d}, dat staat niet in de feiten`);
const TOEZEG = /\b(we|wij|ik)\s+(komen|kom|leveren|lever|reserveren|reserveer|zijn er)\b|\b(komen|kom|leveren|lever|reserveren|reserveer) (we|wij|ik)\b|\bzijn (we|wij) (er|vrij)\b|\b(we|wij) zijn (die dag )?vrij\b|\bkunnen (we|wij) (dan|die dag)\b|\bde datum is vrij\b/i;
export const opdrachtAntwoord = (feiten: string[], vragen: string[]): AiOpdracht => maakOpdracht({
    doel: 'schrijf een kort, persoonlijk antwoord op een aanvraag, met de open vragen erin', bronnen: [{ id: 'bekend', soort: 'wat we al weten', tekst: feiten.join('\n') || '(niets)' }, { id: 'vragen', soort: 'open vragen', tekst: vragen.join('\n') || '(geen)' }],
    velden: ['tekst'], vorm: '{"tekst": string}', extra: ['Neem elke open vraag letterlijk over en stel geen andere vraag.', 'Beloof geen datum en noem geen prijs.', 'Je-vorm, hooguit 120 woorden, sluit af met "Groet, Mathijs".'],
});
export function maakAntwoord(feiten: string[], vragen: string[], antwoord: string | null): Conceptbericht {
    const t = tekstUit(antwoord), zonder = vragen.reduce((s, v) => s.replace(v, ' '), t);
    const r = keurTekst(t, { feiten: [...feiten, ...vragen], maxWoorden: 120, geenBelofte: true, moetErin: vragen });
    if (t) r.push(...keurTekst(zonder || ' .', { feiten: [...feiten, ...vragen], maxWoorden: 999, geenPrijs: true }).filter((x) => x.startsWith('noemt een prijs')), ...vreemdeDagen(t, feiten), ...(TOEZEG.test(zonder) ? ['zegt een datum of levering toe'] : []), ...(zonder.includes('?') ? ['stelt een vraag die niet op de lijst staat'] : []));
    return concept(t, r, `Hallo,\n\nBedankt voor je aanvraag.${vragen.length ? ` Ik heb nog ${vragen.length === 1 ? 'een vraag' : 'een paar vragen'}:\n\n${vragen.map((v) => `- ${v}`).join('\n')}` : ' Ik kijk ernaar en laat het je weten.'}\n\nGroet,\nMathijs\nHop & Bites`);
}

/* ---------- KLANT-02 Orderzoeker ---------- */

export interface Orderkort { ref: string; mail: string }
export const VERIFICATIE = 'Kun je je bestelnummer sturen, vanaf het mailadres waarmee je besteld hebt?';
/** Onbekend nummer, geen nummer of een ander adres geeft steeds dezelfde vraag, zodat niemand kan raden wat bestaat. */
export function zoekOrder(tekst: string, afzender: string, orders: Orderkort[]): { dossier: string } | { verificatievraag: string } {
    const genoemd = orders.filter((o) => heelWoord(tekst, o.ref, false) && !new RegExp(`${o.ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\w`, 'i').test(tekst)), a = mailSleutel(afzender);
    return genoemd.length === 1 && a !== null && mailSleutel(genoemd[0].mail) === a ? { dossier: genoemd[0].ref } : { verificatievraag: VERIFICATIE };
}

/* ---------- KLANT-03 Klachtmelder ---------- */

const MELDING: [string, RegExp][] = [
    ['ziek', /\b(ziek|zieke|ziekte|misselijk\w*|overgeven|overgegeven|braken|gebraakt|diarree|buikpijn|buikkramp\w*|voedselvergiftig\w*|voedselinfectie|naar het ziekenhuis|huisarts|spoedpost)\b/i],
    /* Een vreemd ding met "zat", "vond" of "in het ..." erbij, of iets dat bedorven is. Alleen "bier in glas" telt niet. */
    ['iets in het eten', /\b(glas|metaal|plastic|splinter\w*|haar|haren|steentje\w*|insect\w*|kakkerlak|vliegje\w*|botsplinter\w*)\b[^.!?\n]*\b(zat|zit|zaten|vond\w*|gevonden|aangetroffen|in (mijn|de|het|onze|ons|een))\b|\b(zat|zit|zaten|vond\w*|gevonden|aangetroffen)\b[^.!?\n]*\b(glas|metaal|plastic|splinter\w*|haar|haren|steentje\w*|insect\w*|kakkerlak|vliegje\w*|botsplinter\w*)\b|\b(bedorven|\w*schimmel\w*)\b/i],
    ['allergie', /\ballerg\w*|\banafyla\w*|\bepipen\b/i],
];
export interface Escalatie { aan: 'Mathijs'; soort: 'voedselveiligheid'; ookTijdensWinkeluren: true; wat: string[]; passage: string; start: 'TRACE-01'; producten: string[]; vraag: string | null }
/** Vaste woorden, geen AI. Bij twijfel wel melden: een keer te veel is beter dan een keer te weinig. */
export class Klachtmelder {
    private gemeld = new Eenmalig<Escalatie>();
    bekijk(m: { id: string; tekst: string; producten: string[] }): { escalatie: Escalatie; nieuw: boolean } | { escalatie: null } {
        const raak = MELDING.filter(([, r]) => r.test(m.tekst));
        if (!raak.length) return { escalatie: null };
        const passage = m.tekst.split(/(?<=[.!?\n])\s*/).find((z) => raak.some(([, r]) => r.test(z)))?.trim() ?? m.tekst.trim();
        const { nieuw, uit } = this.gemeld.doe(m.id, () => ({ aan: 'Mathijs', soort: 'voedselveiligheid', ookTijdensWinkeluren: true, wat: raak.map(([w]) => w), passage, start: 'TRACE-01', producten: m.producten, vraag: m.producten.length ? null : 'welk product was het?' }));
        return { escalatie: uit, nieuw };
    }
}

/* ---------- KLANT-04 Serviceassistent ---------- */

const dossierbron = (feiten: string[]): AiBron => ({ id: 'dossier', soort: 'bevestigde feiten', tekst: feiten.join('\n') });
export const opdrachtReactie = (vraag: string, feiten: string[]): AiOpdracht => maakOpdracht({
    doel: 'schrijf een kort antwoord op de vraag van een klant met alleen feiten uit het dossier', bronnen: [{ id: 'vraag', soort: 'vraag van de klant', tekst: vraag }, dossierbron(feiten)], velden: ['tekst', 'feit'],
    vorm: '{"feit": {"w": string, "bron": "dossier", "p": getal, "r": getal} of null, "tekst": string}', extra: ['Wijs in "feit" de regel uit het dossier aan die het antwoord geeft. Staat het antwoord er niet: feit is null.', 'Doe geen toezegging.', 'Hooguit 100 woorden, sluit af met "Groet, Mathijs".'],
});
export const UITZOEKEN = 'Hallo,\n\nBedankt voor je bericht. Dat zoek ik voor je uit. Je hoort van me.\n\nGroet,\nMathijs\nHop & Bites';
/** Geen feit in het dossier: dan altijd de vaste tekst dat het wordt uitgezocht. */
export function maakReactie(feiten: string[], antwoord: string | null): Conceptbericht {
    const j = antwoord ? leesJson(antwoord) : null, f = keurPlekwaarde([dossierbron(feiten)], j?.feit), t = tekstUit(antwoord);
    if ('reden' in f) return concept('', [`geen antwoord in het dossier: ${f.reden}`], UITZOEKEN);
    return concept(t, [...keurTekst(t, { feiten, maxWoorden: 100, geenBelofte: true, moetErin: [String(f.waarde)] }), ...vreemdeDagen(t, feiten)], `Hallo,\n\n${/[.!?]$/.test(f.passage) ? f.passage : `${f.passage}.`}\n\nGroet,\nMathijs\nHop & Bites`);
}

/* ---------- KLANT-06 Opvolgingsbewaker ---------- */
/* KLANT-05 staat in verzend.ts: één manier van versturen voor alles. */

export interface Belofte { id: string; klant: string; wat: string; uiterlijk: string | null; afgehandeld: boolean }
export class Opvolger {
    private geheugen = new Meldgeheugen();
    taken(b: Belofte[], vandaag: string): { taken: { belofteId: string; tekst: string; teLaat: number }[]; zonderDatum: string[] } {
        const open = b.filter((x) => !x.afgehandeld), op = open.filter((x) => x.uiterlijk !== null && x.uiterlijk < plusDagen(vandaag, 1)), nieuw = this.geheugen.bekijk(op.map((x) => x.id));
        return { taken: nieuw.map((id) => op.find((x) => x.id === id)!).map((x) => ({ belofteId: x.id, tekst: `${x.klant}: ${x.wat}`, teLaat: dagenTussen(x.uiterlijk!, vandaag) })), zonderDatum: open.filter((x) => x.uiterlijk === null).map((x) => x.id) };
    }
}
