/**
 * Herkomst (T08): TRACE-01 t/m 05. Zuiver.
 * Wat niet te herleiden is heet onbekend. Berichten verstuurt Mathijs zelf.
 */
import { leesJson, maakOpdracht, aantalWoorden, type AiOpdracht } from './aitaak';
import { som, type Persoon } from './basis';
import type { Verbruik } from './batch';

/* ---------- TRACE-01 Herkomstonderzoeker ---------- */

export interface Bronpartij { grondstof: string; partij: string; via: string }
/** Loopt door tussenproducten heen: een batch die een andere batch gebruikte. */
export function zoekHerkomst(batch: string, verbruik: Verbruik[]): { bronnen: Bronpartij[]; onbekend: string[] } {
    const bronnen: Bronpartij[] = [], onbekend: string[] = [], gezien = new Set<string>();
    const loop = (b: string) => {
        if (gezien.has(b)) return;
        gezien.add(b);
        const v = verbruik.filter((x) => x.batch === b);
        if (!v.length) { onbekend.push(`${b}: geen verbruik vastgelegd`); return; }
        for (const x of v) {
            if (!x.partij) onbekend.push(`${b}: partij van ${x.grondstof} is onbekend`);
            else if (verbruik.some((y) => y.batch === x.partij)) loop(x.partij);
            else if (!bronnen.some((y) => y.partij === x.partij && y.grondstof === x.grondstof)) bronnen.push({ grondstof: x.grondstof, partij: x.partij, via: b });
        }
    };
    loop(batch);
    return { bronnen, onbekend };
}

/* ---------- TRACE-02 Bestemmingsonderzoeker ---------- */

export interface Bestemd { waar: 'bon' | 'doos' | 'event' | 'voorraad' | 'derving'; id: string; aantal: number; /** Staat de partij of stukcode erbij? */ herleidbaar: boolean }
export function zoekBestemming(gemaakt: number, bestemd: Bestemd[]): { bekend: Bestemd[]; bekendAantal: number; onbekend: { aantal: number; waarom: string }[]; sluit: boolean } {
    const uniek = bestemd.filter((b, i) => bestemd.findIndex((x) => x.waar === b.waar && x.id === b.id) === i), bekend = uniek.filter((b) => b.herleidbaar), n = som(bekend.map((b) => b.aantal));
    const zonder = uniek.filter((b) => !b.herleidbaar), onbekend = zonder.map((b) => ({ aantal: b.aantal, waarom: `${b.waar} ${b.id} zonder stukcode` })), rest = gemaakt - som(uniek.map((b) => b.aantal));
    if (rest > 0) onbekend.push({ aantal: rest, waarom: 'nergens vastgelegd' });
    if (rest < 0) onbekend.push({ aantal: rest, waarom: 'er staat meer vastgelegd dan er is gemaakt' });
    return { bekend, bekendAantal: n, onbekend, sluit: n === gemaakt && !onbekend.length };
}

/* ---------- TRACE-03 Blokkadebeheerder ---------- */

export interface Kanaal { naam: string; online: boolean }
export interface Blokkade { partij: string; kanaal: string; stand: 'dicht' | 'wacht tot online' | 'opgeheven'; sinds: string }
/** Zet elke betrokken partij in elk kanaal apart en meldt het direct, ook tijdens winkeluren. */
export function zetApart(partijen: string[], kanalen: Kanaal[], op: string, eigenaar = 'Mathijs'): { blokkades: Blokkade[]; melding: { aan: string; soort: 'voedselveiligheid'; tekst: string } } {
    const p = [...new Set(partijen)], offline = kanalen.filter((k) => !k.online).map((k) => k.naam);
    return {
        blokkades: p.flatMap((partij) => kanalen.map((k): Blokkade => ({ partij, kanaal: k.naam, stand: k.online ? 'dicht' : 'wacht tot online', sinds: op }))),
        melding: { aan: eigenaar, soort: 'voedselveiligheid', tekst: `${p.join(', ')} staat apart.${offline.length ? ` Let op: ${offline.join(', ')} is offline en verkoopt door tot hij weer online is.` : ''}` },
    };
}
export const kanaalOnline = (b: Blokkade[], kanaal: string): Blokkade[] => b.map((x) => (x.kanaal === kanaal && x.stand === 'wacht tot online' ? { ...x, stand: 'dicht' } : x));
export const isGeblokkeerd = (b: Blokkade[], partij: string, kanaal: string) => b.some((x) => x.partij === partij && x.kanaal === kanaal && x.stand !== 'opgeheven');
export function hefOp(b: Blokkade[], partij: string, door: Persoon): Blokkade[] {
    if (door.rol !== 'mathijs') throw new Error('een blokkade heft alleen Mathijs op');
    return b.map((x) => (x.partij === partij ? { ...x, stand: 'opgeheven' } : x));
}

/* ---------- TRACE-04 Berichtvoorbereider ---------- */

export interface Feit { tekst: string; bevestigd: boolean }
export interface Bericht { status: 'concept'; aan: string; tekst: string; bron: 'ai' | 'sjabloon' }
const zeker = (f: Feit[]) => f.filter((x) => x.bevestigd && x.tekst.trim()).map((x) => x.tekst.trim());
export const opdrachtBericht = (aan: string, feiten: Feit[]): AiOpdracht | { geenConcept: string } => (zeker(feiten).length ? maakOpdracht({
    doel: `schrijf een kort, rustig bericht aan ${aan}`, bronnen: [{ id: 'feiten', soort: 'bevestigde feiten', tekst: zeker(feiten).join('\n') }], velden: ['tekst'], vorm: '{"tekst": string}',
    extra: ['Alleen deze feiten. Noem geen oorzaak, geen vermoeden en geen toezegging.', 'Hooguit 120 woorden.'],
}) : { geenConcept: 'er zijn nog geen bevestigde feiten' });
const VERMOEDEN = /\b(waarschijnlijk|vermoed\w*|mogelijk\w*|misschien|wellicht|lijkt|zou kunnen|oorzaak|veroorzaakt|doordat|omdat|als gevolg van|komt door|door een)\b/i;
const TOEZEGGING = /\b(vergoed\w*|garander\w*|beloven|beloof|geld terug|aansprakelijk\w*)\b/i;
/** Keurt de tekst. Klopt hij niet, dan komt het sjabloon met alleen de bevestigde feiten. */
export function maakBericht(aan: string, feiten: Feit[], antwoord: string | null): { bericht: Bericht; redenen: string[] } | { geenConcept: string } {
    const f = zeker(feiten), t = antwoord ? leesJson(antwoord)?.tekst : null, tekst = typeof t === 'string' ? t.trim() : '', bron = f.join(' '), redenen: string[] = [];
    if (!f.length) return { geenConcept: 'er zijn nog geen bevestigde feiten' };
    if (antwoord !== null && !tekst) redenen.push('geen tekst gekregen');
    for (const [r, wat] of [[VERMOEDEN, 'noemt een oorzaak of vermoeden'], [TOEZEGGING, 'doet een toezegging']] as const) { const m = tekst.match(r); if (m && !bron.toLowerCase().includes(m[0].toLowerCase())) redenen.push(`${wat}: "${m[0]}"`); }
    for (const g of tekst.match(/\d+(?:[.,]\d+)?/g) ?? []) if (!new RegExp(`(?<![\\d.,])${g.replace('.', '\\.')}(?![\\d])`).test(bron)) redenen.push(`het getal ${g} staat niet in de feiten`);
    for (const x of feiten.filter((y) => !y.bevestigd && y.tekst.trim())) if (tekst.toLowerCase().includes(x.tekst.trim().toLowerCase())) redenen.push('noemt iets dat niet bevestigd is');
    if (aantalWoorden(tekst) > 120) redenen.push('te lang');
    if (tekst && !redenen.length) return { bericht: { status: 'concept', aan, tekst, bron: 'ai' }, redenen };
    return { bericht: { status: 'concept', aan, tekst: `Hallo ${aan},\n\n${f.map((x) => (/[.!?]$/.test(x) ? x : `${x}.`)).join('\n')}\n\nWe laten het weten als er meer duidelijk is.\n\nGroet,\nMathijs\nHop & Bites`, bron: 'sjabloon' }, redenen };
}

/* ---------- TRACE-05 Incidentcoördinator ---------- */

export type Partijbesluit = 'afgekeurd' | 'vrijgegeven' | 'teruggehaald';
export interface Incident { id: string; partijen: { id: string; besluit: Partijbesluit | null }[]; stappen: { wat: string; door: string; op: string }[]; gesloten: { door: string; op: string } | null }
export const openIncident = (id: string, partijen: string[]): Incident => ({ id, partijen: [...new Set(partijen)].map((p) => ({ id: p, besluit: null })), stappen: [], gesloten: null });
const alleenMathijs = (door: Persoon) => { if (door.rol !== 'mathijs') throw new Error('dit legt alleen Mathijs vast'); };
export function legStapVast(i: Incident, s: { wat: string; door: Persoon; op: string; partij?: string; besluit?: Partijbesluit }): Incident {
    alleenMathijs(s.door);
    if (i.gesloten) throw new Error('dit incident is gesloten');
    if (s.partij && !i.partijen.some((p) => p.id === s.partij)) throw new Error('die partij hoort niet bij dit incident');
    return { ...i, partijen: i.partijen.map((p) => (p.id === s.partij && s.besluit ? { ...p, besluit: s.besluit } : p)), stappen: [...i.stappen, { wat: s.wat, door: s.door.naam, op: s.op }] };
}
export function sluitIncident(i: Incident, door: Persoon, op: string): Incident | { open: string[] } {
    alleenMathijs(door);
    const open = i.partijen.filter((p) => !p.besluit).map((p) => p.id);
    return open.length || !i.partijen.length ? { open } : { ...i, gesloten: i.gesloten ?? { door: door.naam, op } };
}
