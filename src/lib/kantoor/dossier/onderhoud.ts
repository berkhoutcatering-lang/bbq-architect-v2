/**
 * Onderhoud (T02) — toegang, offline-stand, kosten, logboek en storingen.
 * Zuiver: geen database, geen AI.
 */

import { VELDEN } from './regel';

/* ---------- SYNC-01 Toegangscontroleur ---------- */

export type Rolsoort = 'eigenaar' | 'medewerker' | 'teller' | 'kantoorrol';

/** Wat een ander dan de eigenaar mag zien (H5, Ontvangst). Alles wat hier niet staat wordt geweigerd, ook een nieuw veld. */
const MAG_ZIEN = ['orgId', 'product', ...VELDEN.Ontvangst];

export type Toegang<T> = { ok: true; data: Partial<T>; geweigerd: string[] } | { ok: false; reden: string };

/** Geeft alleen de velden die deze rol voor deze taak nodig heeft; weigert de rest en zegt welke. */
export function geefToegang<T extends Record<string, unknown>>(
    v: { orgId: string; rol: Rolsoort; nodig?: string[] },
    data: T & { orgId: string },
): Toegang<T> {
    if (data.orgId !== v.orgId) return { ok: false, reden: 'andere organisatie' };
    const uit: Partial<T> = {};
    const geweigerd: string[] = [];
    for (const [k, w] of Object.entries(data)) {
        // Een vakje met van alles erin kan een prijs verbergen: alleen losse waarden gaan mee.
        const geheim = v.rol !== 'eigenaar' && (!MAG_ZIEN.includes(k) || (typeof w === 'object' && w !== null));
        const nietNodig = v.nodig !== undefined && k !== 'orgId' && !v.nodig.includes(k);
        if (geheim || nietNodig) geweigerd.push(k);
        else (uit as Record<string, unknown>)[k] = w;
    }
    return { ok: true, data: uit, geweigerd };
}

/* ---------- SYNC-05 Offlinebeheerder (leest de Toonbank, bouwt niets) ---------- */

/**
 * De verzendbak zit in de Toonbank. Het kantoor kijkt alleen: wacht er nog
 * iets, en ontbreken er bonnen terwijl de bak leeg is (dan: alarm).
 */
export function verzendbakStand(o: { wachtend: number; bonnummers: number[] }): { wachtend: number; ontbrekend: number[]; alarm: boolean } {
    const n = [...new Set(o.bonnummers)].sort((a, b) => a - b);
    const ontbrekend: number[] = [];
    for (let i = 1; i < n.length; i++) for (let x = n[i - 1] + 1; x < n[i]; x++) ontbrekend.push(x);
    return { wachtend: o.wachtend, ontbrekend, alarm: o.wachtend === 0 && ontbrekend.length > 0 };
}

/* ---------- SYNC-07 Kostenbewaker AI ---------- */

export const DAGSTOP_CENTS = 1000; // € 10 per dag, besloten 20-12-2026
export interface AiAanroep { taak: string; vraagHash: string; cents: number; dag: string }
export type Kostenmelding = { soort: 'herhaling'; taak: string; keer: number } | { soort: 'dagstop'; dag: string; cents: number };

export function bewaakKosten(aanroepen: AiAanroep[], grens = DAGSTOP_CENTS): { stop: boolean; meldingen: Kostenmelding[] } {
    const meldingen: Kostenmelding[] = [];
    const herhaal = new Map<string, number>();
    const perDag = new Map<string, number>();
    for (const a of aanroepen) {
        const k = `${a.taak}|${a.vraagHash}`;
        herhaal.set(k, (herhaal.get(k) ?? 0) + 1);
        perDag.set(a.dag, (perDag.get(a.dag) ?? 0) + a.cents);
    }
    for (const [k, keer] of herhaal) if (keer >= 3) meldingen.push({ soort: 'herhaling', taak: k.split('|')[0], keer });
    let stop = false;
    for (const [dag, cents] of perDag) if (cents >= grens) { stop = true; meldingen.push({ soort: 'dagstop', dag, cents }); }
    return { stop, meldingen };
}

/* ---------- SYNC-08 Logboekbeheerder ---------- */

export interface Logregel { nr: number; wie: string; wat: string; taak: string | null; versie: number | null; wanneer: string; uitkomst: string }

/** Alleen aanvullen. Geen inhoud van documenten: een te lange tekst wordt geweigerd. */
export class Logboek {
    #regels: Logregel[] = [];
    schrijf(r: Omit<Logregel, 'nr'>): Readonly<Logregel> {
        if (r.wat.length > 200 || r.uitkomst.length > 200) throw new Error('logboek: geen documentinhoud in het log');
        const regel = Object.freeze({ ...r, nr: this.#regels.length + 1 });
        this.#regels.push(regel);
        return regel;
    }
    get regels(): readonly Readonly<Logregel>[] { return Object.freeze([...this.#regels]); }
    wijzig(): never { throw new Error('logboek: alleen aanvullen, nooit wijzigen'); }
    /** Acties buiten het kantoor (voorraad, kassa, site, mail). In schaduw moet dit 0 zijn. */
    get buitenKantoor(): number { return this.#regels.filter((r) => r.wat.startsWith('buiten:')).length; }
}

/* ---------- SYNC-09 Storingsmelder ---------- */

export interface Fout { oorzaak: string; taak: string; wanneer: string; vast?: string }
export interface Incident { oorzaak: string; aantal: number; eigenaar: string; vaststaat: string[]; open: string }

export function bundel(fouten: Fout[], eigenaar = 'Onderhoud'): Incident[] {
    const m = new Map<string, Fout[]>();
    for (const f of fouten) m.set(f.oorzaak, [...(m.get(f.oorzaak) ?? []), f]);
    return [...m.entries()].map(([oorzaak, fs]) => ({
        oorzaak, aantal: fs.length, eigenaar,
        vaststaat: [...new Set(fs.map((f) => f.vast).filter((x): x is string => !!x))],
        open: `${new Set(fs.map((f) => f.taak)).size} taken geraakt; of het vanzelf herstelt is nog onbekend`,
    }));
}
