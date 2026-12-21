/**
 * Productieplan (T08): MAAK-01 t/m 08 en 51. Zuiver.
 *
 * De bestaande keukenplanner (lib/keukenplanner) plant de dag van een event.
 * Hier staan de regels van de kaarten: vraag, voorraad, capaciteit en
 * conflicten. Onbekend blijft open; er wordt niets stil opgelost.
 */
import type { Aandacht } from '../../keukenplanner/types';
import { kostprijs as speedyKostprijs, uitDeVriezer, type Bouwsteen, type Grondstof, type PlanRegel, type Product } from '../../speedy/rekenen';
import { som, type Persoon } from './basis';
import { pakvolgorde, type Datumpartij } from './voorraad';

/* ---------- MAAK-01 Vraagbundelaar ---------- */

export interface Vraagbron { id: string; bron: 'order' | 'event' | 'winkel'; product: string; dag: string; aantal: number; status?: 'open' | 'geleverd' | 'geannuleerd' }
export function bundelVraag(bronnen: Vraagbron[]): { dag: string; product: string; aantal: number; uit: string[] }[] {
    const m = new Map<string, { dag: string; product: string; aantal: number; uit: string[] }>(), gezien = new Set<string>();
    for (const b of bronnen) {
        const eigen = `${b.bron}|${b.id}|${b.product}`;
        if (gezien.has(eigen) || (b.status ?? 'open') !== 'open') continue;
        gezien.add(eigen);
        const k = `${b.dag}|${b.product}`, r = m.get(k) ?? { dag: b.dag, product: b.product, aantal: 0, uit: [] };
        r.aantal += b.aantal; r.uit.push(b.id); m.set(k, r);
    }
    return [...m.values()];
}

/* ---------- MAAK-02 Diepvriesplanner ---------- */

/** Alleen vrijgegeven partijen met een bevestigde datum die nog niet voorbij is. De rest wordt genoemd. */
export function pakOfMaak(vraag: number, partijen: (Datumpartij & { aantal: number })[], dag: string): { pakken: { partij: string; aantal: number }[]; pakAantal: number; maken: number; telNiet: { partij: string; reden: string }[] } {
    const v = pakvolgorde(partijen), aantal = new Map(partijen.map((p) => [p.id, p.aantal])), pakken: { partij: string; aantal: number }[] = [];
    const telNiet = [...v.nietVrij.map((p) => ({ partij: p.id, reden: 'niet vrijgegeven' })), ...v.datumOnbekend.map((p) => ({ partij: p.id, reden: 'datum onbekend' }))];
    let nog = vraag;
    for (const p of v.volgorde) {
        if (p.datum! < dag) { telNiet.push({ partij: p.id, reden: 'over de datum' }); continue; }
        const n = Math.min(nog, aantal.get(p.id)!);
        if (n > 0) { pakken.push({ partij: p.id, aantal: n }); nog -= n; }
    }
    return { pakken, pakAantal: vraag - nog, maken: nog, telNiet };
}

/* ---------- MAAK-03 Mise-en-placeplanner ---------- */

export interface Miseproduct { product: string; aantal: number; stappen: { bewerking: string; grondstof: string; perStuk: number | null; eenheid: string }[] | null }
export function bundelStappen(producten: Miseproduct[]): { lijst: { bewerking: string; grondstof: string; hoeveelheid: number | null; eenheid: string; voor: string[] }[]; apart: { product: string; melding: string }[] } {
    const m = new Map<string, { bewerking: string; grondstof: string; hoeveelheid: number | null; eenheid: string; voor: string[] }>(), apart: { product: string; melding: string }[] = [];
    for (const p of producten) {
        if (!p.stappen?.length) { apart.push({ product: p.product, melding: 'stappen ontbreken' }); continue; }
        for (const s of p.stappen) {
            const k = [s.bewerking, s.grondstof, s.eenheid].join('|').toLowerCase(), r = m.get(k) ?? { bewerking: s.bewerking, grondstof: s.grondstof, hoeveelheid: 0, eenheid: s.eenheid, voor: [] };
            r.hoeveelheid = r.hoeveelheid === null || s.perStuk === null ? null : Math.round((r.hoeveelheid + s.perStuk * p.aantal) * 1000) / 1000;
            if (!r.voor.includes(p.product)) r.voor.push(p.product);
            m.set(k, r);
        }
    }
    return { lijst: [...m.values()], apart };
}

/* ---------- MAAK-04 Batchplanner ---------- */

export function planLadingen(hoeveelheid: number, capaciteit: number | null): { ladingen: number[] } | { vraag: string } {
    if (!capaciteit || capaciteit <= 0) return { vraag: 'hoeveel past er in één lading van dit apparaat?' };
    const n = Math.ceil(Math.round((hoeveelheid / capaciteit) * 1e6) / 1e6);
    return { ladingen: Array.from({ length: n }, (_, i) => Math.round(Math.min(capaciteit, hoeveelheid - i * capaciteit) * 1000) / 1000) };
}

/* ---------- MAAK-05 Apparatuurplanner ---------- */

export interface Lading { id: string; apparaat: string; product: string; van: string; tot: string }
/** Overlap is een conflict, tenzij Mathijs die twee producten samen toestond. Er wordt niets verschoven. */
export function maakRooster(ladingen: Lading[], magSamen: [string, string][] = []): { rooster: Lading[]; conflicten: { apparaat: string; ladingen: [string, string] }[] } {
    const rooster = [...ladingen].sort((a, b) => a.apparaat.localeCompare(b.apparaat) || a.van.localeCompare(b.van)), conflicten: { apparaat: string; ladingen: [string, string] }[] = [];
    for (const l of ladingen) if (l.tot <= l.van) throw new Error(`${l.id}: het einde ligt voor het begin`);
    const samen = (a: string, b: string) => magSamen.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    rooster.forEach((a, i) => { for (const b of rooster.slice(i + 1)) if (a.apparaat === b.apparaat && a.van < b.tot && b.van < a.tot && !samen(a.product, b.product)) conflicten.push({ apparaat: a.apparaat, ladingen: [a.id, b.id] }); });
    return { rooster, conflicten };
}

/* ---------- MAAK-06 Terugplanner ---------- */

const min = (t: string, m: number) => new Date(Date.parse(`${t}:00Z`) - m * 60_000).toISOString().slice(0, 16);
/** Tijden zijn wandkloktijd (JJJJ-MM-DDTUU:MM). Vóór een stap zonder duur is geen starttijd bekend. */
export function planTerug(uitlevering: string, stappen: { id: string; minuten: number | null }[]): { start: string | null; stappen: { id: string; uiterlijk: string | null }[]; onbekend: string[] } {
    let t: string | null = uitlevering;
    const uit = [...stappen].reverse().map((s) => { t = t === null || s.minuten === null ? null : min(t, s.minuten); return { id: s.id, uiterlijk: t }; }).reverse();
    return { start: stappen.length ? uit[0].uiterlijk : null, stappen: uit, onbekend: stappen.filter((s) => s.minuten === null).map((s) => s.id) };
}

/* ---------- MAAK-07 Aandachtsplanner (fase 3, alleen logica) ---------- */

export interface Wachtstap { id: string; medewerker: string; minuten: number | null; aandacht: Aandacht }
export interface Klusje { id: string; minuten: number | null }
/** Alleen als de medewerker echt weg kan lopen. Samen nooit langer dan de wachttijd. */
export function vulWachttijd(stappen: Wachtstap[], klusjes: Klusje[]): { stap: string; medewerker: string; klusjes: string[]; minuten: number }[] {
    const over = klusjes.filter((k) => k.minuten !== null && k.minuten > 0).sort((a, b) => b.minuten! - a.minuten!);
    return stappen.filter((s) => s.aandacht === 'passief_vrij' && s.minuten !== null).map((s) => {
        const gekozen: Klusje[] = [];
        for (const k of [...over]) if (som(gekozen.map((x) => x.minuten!)) + k.minuten! <= s.minuten!) { gekozen.push(k); over.splice(over.indexOf(k), 1); }
        return { stap: s.id, medewerker: s.medewerker, klusjes: gekozen.map((k) => k.id), minuten: som(gekozen.map((k) => k.minuten!)) };
    });
}

/* ---------- MAAK-08 Chef van de dag ---------- */

export interface Dagplan { dag: string; versie: number; conflicten: string[]; openVragen: string[]; status: 'concept' | 'vrijgegeven'; vrij: { door: string; op: string; redenen: Record<string, string> } | null }
export function geefDagVrij(p: Dagplan, b: { door: Persoon; op: string; versie: number; /** Per conflict of vraag los beslist. */ redenen?: Record<string, string> }): Dagplan | { nietVrij: string } {
    if (b.door.rol !== 'mathijs') return { nietVrij: 'de dag geeft alleen Mathijs vrij' };
    if (p.status === 'vrijgegeven') return p;
    if (b.versie !== p.versie) return { nietVrij: 'het plan is intussen veranderd' };
    const open = [...p.conflicten, ...p.openVragen].filter((c) => !b.redenen?.[c]?.trim());
    return open.length ? { nietVrij: `eerst los beslissen: ${open.join('; ')}` } : { ...p, status: 'vrijgegeven', vrij: { door: b.door.naam, op: b.op, redenen: b.redenen ?? {} } };
}

/* ---------- MAAK-51 Speedy-planner ---------- */

export type Kleurband = { vanafPct: number; kleur: string };
/**
 * Rekent met de bestaande Speedy-module. Die telt een onbekende grondstof als
 * nul; hier geeft dat geen kostprijs en geen kleur. De kleuren stelt Mathijs in.
 */
export function planSpeedy(plan: PlanRegel[], producten: Map<string, Product>, grondstoffen: Map<string, Grondstof>, bouwstenen: Map<string, Bouwsteen>, banden: Kleurband[] | null): { uitVriezer: ReturnType<typeof uitDeVriezer>; regels: { productId: string; stuks: number; kostCents: number | null; margePct: number | null; kleur: string | null; mist: string[] }[] } {
    return {
        uitVriezer: uitDeVriezer(plan, producten, grondstoffen),
        regels: plan.map((r) => {
            const p = producten.get(r.product_id), mist: string[] = [];
            if (!p) return { productId: r.product_id, stuks: r.stuks, kostCents: null, margePct: null, kleur: null, mist: ['product'] };
            if (!((p.grondstof_id && grondstoffen.get(p.grondstof_id)?.prijs_per_kg_cents) || 0)) mist.push('grondstofprijs');
            for (const b of p.bouwstenen) if (!bouwstenen.has(b.bouwsteen_id)) mist.push(`bouwsteen ${b.bouwsteen_id}`);
            if (mist.length) return { productId: p.id, stuks: r.stuks, kostCents: null, margePct: null, kleur: null, mist };
            const k = speedyKostprijs(p, grondstoffen, bouwstenen), margePct = k.marge === null ? null : Math.round(k.marge * 1000) / 10;
            const kleur = margePct === null || !banden ? null : [...banden].sort((a, b) => b.vanafPct - a.vanafPct).find((b) => margePct >= b.vanafPct)?.kleur ?? null;
            return { productId: p.id, stuks: r.stuks, kostCents: Math.round(k.totaal_cents), margePct, kleur, mist };
        }),
    };
}
