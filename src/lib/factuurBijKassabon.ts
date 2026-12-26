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

/** Bedrag van de regels met btw, en hoeveel het mag schelen als prijzen zonder btw op de cent zijn afgerond. */
function metBtw({ items }: Pick<FactuurMin, 'items'>): { bedrag: number; speling: number; tariefMist: boolean } {
    let bedrag = 0, stuks = 0, tariefMist = false;
    for (const i of items ?? []) {
        const qty = Number(i.qty) || 0, netto = qty * (Number(i.prijs) || 0), pct = isMissingBtwPct(i.btw) ? 0 : resolveBtwPct(i.btw);
        if (netto && pct !== 9 && pct !== 21) tariefMist = true;
        bedrag += netto * (1 + pct / 100);
        stuks += Math.abs(qty);
    }
    return { bedrag: rond(bedrag), speling: 0.011 + stuks * 0.00605, tariefMist };
}
const isCredit = (f: Pick<FactuurMin, 'items'>) => metBtw(f).bedrag < 0;

/** Kan deze factuur iets met de kassa te maken hebben? Een creditfactuur altijd: die noemt vaak alleen het factuurnummer. */
export const raaktKassabon = (f: Pick<FactuurMin, 'items'>): boolean => noemtKassabon(f) || isCredit(f);

/** De kassabonnen bij een factuur. Noemt een creditfactuur alleen een factuur ("Credit bij factuur F2026-031"), dan die van die factuur. */
function zoekNummers(facturen: readonly FactuurMin[]): (f: FactuurMin) => string[] {
    const opNummer = new Map(facturen.filter((f) => f.nummer).map((f) => [f.nummer!.toUpperCase(), f]));
    return (f) => {
        const zelf = bonnummersIn(f);
        if (zelf.length || !isCredit(f)) return zelf;
        const woorden = tekstVan(f).toUpperCase().split(/[\s,;:()]+/).map((w) => w.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, ''));
        return [...new Set(woorden.flatMap((w) => { const bij = opNummer.get(w); return bij && bij !== f ? bonnummersIn(bij) : []; }))];
    };
}
/** Alle kassabonnen die nodig zijn om deze facturen te koppelen. */
export function bonnummersVoor(facturen: readonly FactuurMin[]): string[] {
    const nummersVan = zoekNummers(facturen);
    return [...new Set(facturen.filter((f) => f.status !== 'geannuleerd').flatMap(nummersVan))];
}

interface Stand {
    bonnen: ReadonlyMap<string, Kassabon>;
    /** Bon → de factuur waar hij bij hoort. */
    bezet: Map<string, string>;
    /** Bonnen op verstuurde gewone facturen, en retouren die zo'n factuur zelf al verrekende. */
    gefactureerd: ReadonlySet<string>;
    verrekend: Set<string>;
    /** Alle bonnen die op een verstuurde factuur of creditfactuur staan. */
    genoemd: ReadonlySet<string>;
    /** Aanbetaling → de factuur waar hij al van af is. */
    aanbetaling: Map<string, string>;
}
type Uitkomst = FactuurKassabon & { retour?: string[] };
const kwartaal = (dag: string) => `${dag.slice(0, 4)}-${Math.ceil(Number(dag.slice(5, 7)) / 3)}`;

/** Staat een bon alleen bij een aftrekregel ("Af: betaald, kassabon …"), dan is het een aanbetaling die al van de factuur af is. */
function aftrekVan(f: FactuurMin, nr: string, bon: Kassabon | undefined) {
    const items = (f.items ?? []).filter((i) => bonnummersIn({ items: [i] }).includes(nr));
    return bon && som(bon.regels) > 0 && items.length && items.every((i) => metBtw({ items: [i] }).bedrag < 0) ? metBtw({ items }) : null;
}

/** `elders` = retouren die op een andere factuur staan en hier dus niet meetellen. null = deze factuur telt gewoon, zonder vraag. */
function zoekDelen(f: FactuurMin, opFactuur: string[], stand: Stand, elders: ReadonlySet<string>): Uitkomst | null {
    const { bonnen, bezet } = stand, { bedrag, speling, tariefMist } = metBtw(f), credit = bedrag < 0, factuurdag = f.datum?.slice(0, 10) ?? '9999-12-31';
    const concept = f.status === 'concept', wanneer = concept ? 'na versturen' : 'nu', heel = `de factuur telt ${concept ? 'na versturen ' : ''}helemaal mee`;
    const vraag = (tekst: string): Uitkomst => ({ nummers: opFactuur, dag: null, delen: [], vraag: tekst });
    const mis = (wat: string, gevolg = credit ? `${wanneer} gaat die verkoop er misschien twee keer af` : `${wanneer} telt die verkoop misschien dubbel`) => vraag(`${wat}, dus ${gevolg}`);
    const bon = (nr: string) => bonnen.get(nr)!, waarde = (nr: string) => som(bon(nr).regels), terugVan = (nr: string) => bon(nr).terug.filter((t) => t.regels.length);
    if (!opFactuur.length) return mis('er staat geen goed kassabonnummer op (zoals T1-000012)');
    const weg = opFactuur.find((nr) => !bonnen.has(nr));
    if (weg) return mis(`kassabon ${weg} bestaat niet`);
    const leeg = opFactuur.find((nr) => Math.abs(waarde(nr)) < 0.005);
    if (leeg) return mis(`kassabon ${leeg} telt niet mee in de kassa`, opFactuur.length === 1 ? heel : undefined);
    /* Zo'n regel telt nergens in de aangifte. Trokken we de bon eraf, dan was de btw helemaal weg. */
    if (tariefMist) return mis('de factuur heeft een regel zonder btw van 9% of 21%');

    let nummers = opFactuur;
    if (credit) {
        /* Aanbetaling terug aan de kassa én een creditfactuur: dat zijn meestal twee bedragen, dus die horen niet bij elkaar. */
        for (const nr of stand.aanbetaling.keys()) {
            const terug = terugVan(nr).map((t) => t.nummer);
            if (!bezet.has(nr) && terug.length && [nr, ...terug].some((x) => opFactuur.includes(x))) return vraag(`kassabon ${nr} was een aanbetaling en is teruggeboekt met ${terug.join(' en ')}. Kijk of deze creditfactuur alleen over de rest gaat, want anders gaat de aanbetaling er ${wanneer} twee keer af`);
        }
        /* Een creditfactuur hoort bij een retour. Staat dat er niet op, dan raden we niet welk retour het is. */
        nummers = opFactuur.filter((nr) => waarde(nr) < 0);
        if (!nummers.length) {
            for (const nr of opFactuur) {
                const open = terugVan(nr).filter((t) => !stand.verrekend.has(t.nummer)).map((t) => t.nummer).join(' en ');
                if (open) return vraag(`kassabon ${nr} is teruggeboekt met ${open}. Zet ${open} op de creditfactuur die erbij hoort, want ${wanneer} gaat die verkoop er misschien twee keer af`);
            }
            const los = opFactuur.find((nr) => !stand.gefactureerd.has(nr));
            return los ? mis(`kassabon ${los} staat niet op een verstuurde factuur`, `${wanneer} gaat die verkoop er helemaal af`) : null;
        }
    } else {
        for (const nr of opFactuur) {
            const af = aftrekVan(f, nr, bon(nr)), al = stand.aanbetaling.get(nr);
            if (af && al) return mis(`kassabon ${nr} is al van factuur ${al} af`, `${wanneer} gaat die aanbetaling er misschien twee keer af`);
            if (af && Math.abs(waarde(nr) + af.bedrag) > af.speling) return mis(`kassabon ${nr} is ${euro(waarde(nr))} en daarvan gaat ${euro(-af.bedrag)} van de factuur af`, heel);
        }
        nummers = opFactuur.filter((nr) => !aftrekVan(f, nr, bon(nr)));
        if (!nummers.length) return null;
    }

    const per = new Map<9 | 21, KassaDeel>(), dagen: string[] = [], letOp: string[] = [], retour: string[] = [];
    for (const nr of nummers) {
        if (bezet.has(nr)) return mis(`kassabon ${nr} staat al op factuur ${bezet.get(nr)}`);
        /* Een retour van na de factuur haalt niets van de factuur af: anders verandert een kwartaal dat al is ingediend. */
        const terug = terugVan(nr).filter((t) => !nummers.includes(t.nummer)), eerder = terug.filter((t) => t.dag <= factuurdag && !elders.has(t.nummer));
        const later = terug.filter((t) => t.dag > factuurdag && !stand.genoemd.has(t.nummer)).map((t) => t.nummer).join(' en ');
        const regels = [...bon(nr).regels, ...eerder.flatMap((t) => t.regels)];
        if (Math.abs(som(regels)) < 0.005) return mis(`kassabon ${nr} telt niet mee in de kassa`, nummers.length === 1 ? heel : undefined);
        if (later) letOp.push(`kassabon ${nr} is na de factuur teruggeboekt met ${later}. Maak je een creditfactuur, zet dan ${later} erop`);
        if (kwartaal(regels[0].datum) > kwartaal(factuurdag)) letOp.push(`kassabon ${nr} is van een later kwartaal dan de factuur, dus dit telt pas in dat kwartaal mee`);
        retour.push(...eerder.map((t) => t.nummer));
        for (const r of regels) {
            if (r.btw_pct !== 9 && r.btw_pct !== 21) return mis(`kassabon ${nr} heeft een regel zonder btw-tarief van 9% of 21%`);
            const d = per.get(r.btw_pct) ?? { btw_pct: r.btw_pct, omzet: 0, btw: 0 };
            per.set(r.btw_pct, { ...d, omzet: rond(d.omzet + r.omzet), btw: rond(d.btw + r.btw) });
            dagen.push(r.datum);
        }
    }
    const delen = [...per.values()], kassa = som(delen), een = nummers.length === 1, lijst = `${een ? 'kassabon' : 'kassabonnen'} ${nummers.join(' en ')}`;
    if (Math.abs(bedrag - kassa) > speling) return mis(`de factuur is ${euro(bedrag)} en ${lijst} ${een ? 'is' : 'zijn'} ${euro(kassa)}`);
    /* Een aanbetaling van precies de helft: de rest is dan even hoog als de bon, en we weten niet welke van de twee het is. */
    const aftrek = (f.items ?? []).filter((i) => metBtw({ items: [i] }).bedrag < 0 && !bonnummersIn({ items: [i] }).length);
    if (!credit && [aftrek, ...aftrek.map((i) => [i])].some((items) => { const af = metBtw({ items }); return af.bedrag < 0 && Math.abs(af.bedrag + kassa) <= af.speling; })) return vraag(`er gaat al ${euro(kassa)} van de factuur af, precies ${lijst}. Zet dat nummer bij de aftrekregel als dat de aanbetaling is, want ${wanneer} telt de factuur helemaal mee`);
    return { nummers, delen, dag: dagen.sort()[0], vraag: letOp.join('; ') || null, retour };
}

/**
 * Zet op elke factuur wat er al in de kassa staat, met de kassabonnen (ook de retouren) per nummer. Eén bon hoort
 * bij één factuur: de vroegste. Daarna de creditfacturen, en een concept wacht zijn beurt af.
 */
export function koppelKassabonnen<F extends FactuurMin>(facturen: readonly F[], bonnen: ReadonlyMap<string, Kassabon>): F[] {
    const nummersVan = zoekNummers(facturen), uit = new Map<F, F>();
    const opDatum = facturen.filter((f) => noemtKassabon(f) || nummersVan(f).length).sort((a, b) => (a.datum ?? '9999').localeCompare(b.datum ?? '9999') || Number(a.id) - Number(b.id));
    const verstuurd = opDatum.filter(teltAlsOmzet), gewoon = verstuurd.filter((f) => !isCredit(f));
    const stand: Stand = { bonnen, bezet: new Map(), verrekend: new Set(), gefactureerd: new Set(gewoon.flatMap(nummersVan)), genoemd: new Set(verstuurd.flatMap(nummersVan)), aanbetaling: new Map() };
    for (const f of [...gewoon, ...verstuurd.filter(isCredit), ...opDatum.filter((x) => x.status === 'concept')]) {
        /* Past de factuur met de retouren van ervoor eraf, dan zijn die hier verrekend. Anders staan ze op een creditfactuur. */
        const met = zoekDelen(f, nummersVan(f), stand, new Set()), uitkomst = !met || met.delen.length ? met : zoekDelen(f, nummersVan(f), stand, stand.genoemd);
        if (!isCredit(f) && f.status !== 'concept') for (const nr of nummersVan(f)) if (aftrekVan(f, nr, bonnen.get(nr)) && !stand.aanbetaling.has(nr)) stand.aanbetaling.set(nr, f.nummer ?? String(f.id));
        if (!uitkomst) continue;
        const { retour = [], ...kassabon } = uitkomst;
        if (kassabon.delen.length && f.status !== 'concept') {
            for (const nr of [...kassabon.nummers, ...retour]) stand.bezet.set(nr, f.nummer ?? String(f.id));
            for (const nr of retour) stand.verrekend.add(nr);
        }
        uit.set(f, { ...f, kassabon });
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
