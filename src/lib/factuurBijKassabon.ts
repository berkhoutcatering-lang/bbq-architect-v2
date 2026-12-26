/**
 * Een factuur bij een kassabon: de klant rekende af aan de kassa en kreeg daarna een factuur. Die verkoop
 * staat dan op twee plekken en mag maar één keer omzet zijn.
 *
 * De bon blijft in de kassa staan, want daar moet de dagstaat mee kloppen. Van de factuur telt alleen het
 * verschil: meestal nul, en anders de btw die de factuur netter verdeelt dan de kassa ("Open ingave" op 9%).
 * Zo verandert een kwartaal dat al is ingediend nooit door een factuur van later.
 *
 * Puur. Een factuur noemt zijn bon in de regeltekst, en het bedrag moet passen. Past het niet, dan trekken we
 * niets af maar zeggen we het (`vraag`): gokken zou omzet laten verdwijnen.
 */
import { isMissingBtwPct, resolveBtwPct } from '@/lib/btw-rules';
import type { FactuurMin, KassaRegel } from '@/lib/financeAnalytics';
import { formatEur } from '@/lib/format';
import { teltAlsOmzet } from '@/lib/jaaromzet';

/** Wat er van een factuur al in de kassa staat, per btw-tarief. */
export interface KassaDeel { btw_pct: 9 | 21; omzet: number; btw: number }
export interface FactuurKassabon {
    nummers: string[];
    /** Leeg als er iets niet klopt: dan telt de factuur helemaal mee. */
    delen: KassaDeel[];
    /** Wat er niet klopt, of null. */
    vraag: string | null;
}

const BONNUMMER = /\bT\d+-\d{6,}\b/g;
const rond = (n: number) => Math.round(n * 100) / 100;
const euro = (n: number) => formatEur(n).replace(/\s/g, ' ');

/** De kassabonnen die in de factuurregels staan ("Factuur bij kassabon T1-000012"). */
export function bonnummersIn(f: Pick<FactuurMin, 'items'>): string[] {
    const tekst = (f.items ?? []).flatMap((i) => Object.values(i).filter((v) => typeof v === 'string')).join('\n');
    return [...new Set(tekst.match(BONNUMMER) ?? [])];
}

/** Factuurbedrag met btw, en hoeveel het mag schelen als prijzen zonder btw op de cent zijn afgerond. */
function metBtw(f: FactuurMin): { bedrag: number; speling: number } {
    let bedrag = 0, stuks = 0;
    for (const i of f.items ?? []) {
        const qty = Number(i.qty) || 0;
        bedrag += qty * (Number(i.prijs) || 0) * (1 + (isMissingBtwPct(i.btw) ? 0 : resolveBtwPct(i.btw)) / 100);
        stuks += Math.abs(qty);
    }
    return { bedrag: rond(bedrag), speling: 0.011 + stuks * 0.00605 };
}

function zoekDelen(f: FactuurMin, nummers: string[], bonnen: ReadonlyMap<string, readonly KassaRegel[]>, bezet: ReadonlyMap<string, string>): Pick<FactuurKassabon, 'delen' | 'vraag'> {
    const mis = (vraag: string) => ({ delen: [], vraag });
    const per = new Map<9 | 21, KassaDeel>();
    for (const nr of nummers) {
        const regels = bonnen.get(nr);
        if (!regels) return mis(`kassabon ${nr} bestaat niet`);
        if (!regels.length) return mis(`kassabon ${nr} telt niet mee in de kassa`);
        if (bezet.has(nr)) return mis(`kassabon ${nr} staat al op factuur ${bezet.get(nr)}`);
        for (const r of regels) {
            if (r.btw_pct !== 9 && r.btw_pct !== 21) return mis(`kassabon ${nr} heeft een regel zonder btw-tarief van 9% of 21%`);
            const d = per.get(r.btw_pct) ?? { btw_pct: r.btw_pct, omzet: 0, btw: 0 };
            per.set(r.btw_pct, { ...d, omzet: rond(d.omzet + r.omzet), btw: rond(d.btw + r.btw) });
        }
    }
    const delen = [...per.values()], kassa = rond(delen.reduce((s, d) => s + d.omzet + d.btw, 0)), { bedrag, speling } = metBtw(f);
    return Math.abs(bedrag - kassa) <= speling
        ? { delen, vraag: null }
        : mis(`de factuur is ${euro(bedrag)} en ${nummers.length === 1 ? 'kassabon' : 'kassabonnen'} ${nummers.join(' en ')} ${nummers.length === 1 ? 'is' : 'zijn'} ${euro(kassa)}`);
}

/**
 * Zet op elke factuur wat er al in de kassa staat. `bonnen`: per bonnummer de omzetregels; een lege lijst is
 * een bon die niet meetelt. Eén bon hoort bij één factuur, de eerste in de rij; een concept wacht zijn beurt af.
 */
export function koppelKassabonnen<F extends FactuurMin>(facturen: readonly F[], bonnen: ReadonlyMap<string, readonly KassaRegel[]>): F[] {
    const bezet = new Map<string, string>(), uit = new Map<F, F>();
    const beurt = (f: F, houdtBezet: boolean) => {
        const nummers = bonnummersIn(f);
        if (!nummers.length) return;
        const { delen, vraag } = zoekDelen(f, nummers, bonnen, bezet);
        if (houdtBezet && !vraag) for (const nr of nummers) bezet.set(nr, f.nummer ?? String(f.id));
        uit.set(f, { ...f, kassabon: { nummers, delen, vraag } });
    };
    for (const f of facturen) if (teltAlsOmzet(f)) beurt(f, true);
    for (const f of facturen) if (f.status === 'concept') beurt(f, false);
    return facturen.map((f) => uit.get(f) ?? f);
}

/** "F2026-031: de factuur is € 250,00 en kassabon T1-000012 is € 25,00", per factuur die niet bij zijn bon past. */
export const kassabonVragen = (facturen: readonly FactuurMin[]): string[] =>
    facturen.flatMap((f) => (f.kassabon?.vraag ? [`${f.nummer || String(f.id ?? '?')}: ${f.kassabon.vraag}`] : []));

/** Eén aftrekregel per factuur, voor een lijst waarin de kassa en de facturen allebei helemaal staan. */
export function kassabonAftrek(facturen: readonly FactuurMin[]) {
    return facturen.filter((f) => teltAlsOmzet(f) && f.kassabon?.delen.length).map((f) => {
        const { nummers, delen } = f.kassabon!, btw = (pct: number) => rond(delen.filter((d) => d.btw_pct === pct).reduce((s, d) => s - d.btw, 0)) || 0;
        const netto = rond(delen.reduce((s, d) => s - d.omzet, 0)), btw9 = btw(9), btw21 = btw(21);
        return { datum: f.datum ?? '', nummer: f.nummer ?? String(f.id), client_naam: f.client_naam ?? '', kassabon: nummers.join(' en '), netto, btw9, btw21, totaal: rond(netto + btw9 + btw21) };
    });
}

/** Alleen de koppelingen, per factuur-id: klein genoeg om naar de browser te sturen. */
export type KassabonPerFactuur = Record<string, FactuurKassabon>;
export const perFactuur = (facturen: readonly FactuurMin[]): KassabonPerFactuur =>
    Object.fromEntries(facturen.flatMap((f) => (f.kassabon && f.id != null ? [[String(f.id), f.kassabon]] : [])));

/** En weer terug op facturen die de browser zelf ophaalde. */
export const metKassabonnen = <F extends FactuurMin>(facturen: readonly F[], per: KassabonPerFactuur = {}): F[] =>
    facturen.map((f) => (per[String(f.id)] ? { ...f, kassabon: per[String(f.id)] } : f));
