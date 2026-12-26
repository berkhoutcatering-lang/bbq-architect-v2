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
    /** De dag van de eerste bon, of null als er niets afgaat. */
    dag: string | null;
    /** Leeg als de bon niet past: dan telt de factuur helemaal mee. */
    delen: KassaDeel[];
    /** Wat er nagekeken moet worden en wat dat met de omzet doet, of null. */
    vraag: string | null;
}
/** Een kassabon met zijn omzetregels, en wat er later van is teruggeboekt. Zonder regels telt hij niet mee. */
export interface Kassabon {
    regels: readonly KassaRegel[];
    terug: ReadonlyArray<{ nummer: string; dag: string; regels: readonly KassaRegel[] }>;
}

const BONNUMMER = /\bT\d+-\d{6,}\b/gi;
const rond = (n: number) => Math.round(n * 100) / 100;
const euro = (n: number) => formatEur(n).replace(/\s/g, ' ');
const som = (regels: readonly { omzet: number; btw: number }[]) => rond(regels.reduce((s, r) => s + r.omzet + r.btw, 0));
const tekstVan = (f: Pick<FactuurMin, 'items'>) => (f.items ?? []).flatMap((i) => Object.values(i).filter((v) => typeof v === 'string')).join('\n');

/** De kassabonnen die in de factuurregels staan ("Factuur bij kassabon T1-000012"). */
export const bonnummersIn = (f: Pick<FactuurMin, 'items'>): string[] => [...new Set((tekstVan(f).match(BONNUMMER) ?? []).map((nr) => nr.toUpperCase()))];
/** Ook waar als het nummer verkeerd is overgetikt: dan moet iemand ernaar kijken. */
export const noemtKassabon = (f: Pick<FactuurMin, 'items'>): boolean => bonnummersIn(f).length > 0 || /kassabon/i.test(tekstVan(f));

/** Factuurbedrag met btw, en hoeveel het mag schelen als prijzen zonder btw op de cent zijn afgerond. */
function metBtw(f: FactuurMin): { bedrag: number; speling: number; tariefMist: boolean } {
    let bedrag = 0, stuks = 0, tariefMist = false;
    for (const i of f.items ?? []) {
        const qty = Number(i.qty) || 0, netto = qty * (Number(i.prijs) || 0), pct = isMissingBtwPct(i.btw) ? 0 : resolveBtwPct(i.btw);
        if (netto && pct !== 9 && pct !== 21) tariefMist = true;
        bedrag += netto * (1 + pct / 100);
        stuks += Math.abs(qty);
    }
    return { bedrag: rond(bedrag), speling: 0.011 + stuks * 0.00605, tariefMist };
}

type Uitkomst = Omit<FactuurKassabon, 'nummers'>;

/** null = een creditfactuur op een factuur die al bij de bon hoort: die telt gewoon, daar is niets aan te vragen. */
function zoekDelen(f: FactuurMin, nummers: string[], bonnen: ReadonlyMap<string, Kassabon>, bezet: ReadonlyMap<string, string>, genoemd: ReadonlySet<string>): Uitkomst | null {
    const mis = (wat: string, gevolg = `${f.status === 'concept' ? 'na versturen' : 'nu'} telt die verkoop misschien dubbel`): Uitkomst => ({ dag: null, delen: [], vraag: `${wat}, dus ${gevolg}` });
    if (!nummers.length) return mis('er staat geen goed kassabonnummer op (zoals T1-000012)');
    const { bedrag, speling, tariefMist } = metBtw(f), factuurdag = f.datum?.slice(0, 10) ?? '9999-12-31';
    const per = new Map<9 | 21, KassaDeel>(), dagen: string[] = [], later: string[] = [];
    for (const nr of nummers) {
        const bon = bonnen.get(nr);
        if (!bon) return mis(`kassabon ${nr} bestaat niet`);
        if (bezet.has(nr)) return bedrag < 0 ? null : mis(`kassabon ${nr} staat al op factuur ${bezet.get(nr)}`);
        /* Een retour van na de factuur haalt niets van de factuur af: anders verandert een kwartaal dat al is ingediend. */
        const terug = bon.terug.filter((t) => t.regels.length && !nummers.includes(t.nummer)), eerder = terug.filter((t) => t.dag <= factuurdag);
        const regels = [...bon.regels, ...eerder.flatMap((t) => t.regels)];
        if (Math.abs(som(regels)) < 0.005) return mis(`kassabon ${nr} telt niet mee in de kassa`, 'de factuur telt helemaal mee');
        if (terug.some((t) => t.dag > factuurdag && !genoemd.has(t.nummer))) later.push(nr);
        for (const r of regels) {
            if (r.btw_pct !== 9 && r.btw_pct !== 21) return mis(`kassabon ${nr} heeft een regel zonder btw-tarief van 9% of 21%`);
            const d = per.get(r.btw_pct) ?? { btw_pct: r.btw_pct, omzet: 0, btw: 0 };
            per.set(r.btw_pct, { ...d, omzet: rond(d.omzet + r.omzet), btw: rond(d.btw + r.btw) });
            dagen.push(r.datum);
        }
    }
    const delen = [...per.values()], kassa = som(delen), een = nummers.length === 1;
    /* Zo'n regel telt nergens in de aangifte. Trokken we de bon eraf, dan was de btw helemaal weg. */
    if (tariefMist) return mis('de factuur heeft een regel zonder btw van 9% of 21%');
    if (Math.abs(bedrag - kassa) > speling) return mis(`de factuur is ${euro(bedrag)} en ${een ? 'kassabon' : 'kassabonnen'} ${nummers.join(' en ')} ${een ? 'is' : 'zijn'} ${euro(kassa)}`);
    return { delen, dag: dagen.sort()[0], vraag: later.length ? `kassabon ${later.join(' en ')} is na de factuur teruggeboekt, dus kijk of de factuur nog klopt` : null };
}

/**
 * Zet op elke factuur wat er al in de kassa staat, met de kassabonnen per nummer. Eén bon hoort bij één factuur:
 * de vroegste. Een concept wacht zijn beurt af.
 */
export function koppelKassabonnen<F extends FactuurMin>(facturen: readonly F[], bonnen: ReadonlyMap<string, Kassabon>): F[] {
    const bezet = new Map<string, string>(), uit = new Map<F, F>();
    const opDatum = facturen.filter(noemtKassabon).sort((a, b) => (a.datum ?? '9999').localeCompare(b.datum ?? '9999') || Number(a.id) - Number(b.id));
    const verstuurd = opDatum.filter(teltAlsOmzet), genoemd = new Set(verstuurd.flatMap(bonnummersIn));
    for (const f of [...verstuurd, ...opDatum.filter((x) => x.status === 'concept')]) {
        const nummers = bonnummersIn(f), uitkomst = zoekDelen(f, nummers, bonnen, bezet, genoemd);
        if (!uitkomst) continue;
        if (uitkomst.delen.length && f.status !== 'concept') for (const nr of nummers) bezet.set(nr, f.nummer ?? String(f.id));
        uit.set(f, { ...f, kassabon: { nummers, ...uitkomst } });
    }
    return facturen.map((f) => uit.get(f) ?? f);
}

/** "F2026-031: de factuur is € 250,00 en kassabon T1-000012 is € 25,00, dus nu telt …", per factuur die nagekeken moet worden. */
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
