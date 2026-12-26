/**
 * Eén jaaromzet voor heel BBQ Architect: kassa, webshop en facturen samen, zonder btw.
 *
 * Puur, en dezelfde telling als de btw-aangifte (`computeBtwAangifte`): verkoop op de dag dat het geld
 * binnenkwam, een factuur op de factuurdatum, een concept of geannuleerde factuur niet. Daarmee is een
 * bestelling die aan de kassa is afgerekend ook hier maar één keer omzet. Van een factuur bij een kassabon
 * telt alleen wat er nog niet in de kassa stond (`factuurBijKassabon`).
 *
 * De voordeur en het weekrapport noemen omzet mét btw en zonder facturen. Dat is een ander getal; zeg er
 * daarom altijd bij wat er geteld is.
 */
import type { FactuurMin, KassaRegel } from '@/lib/financeAnalytics';
import { isMissingBtwPct, resolveBtwPct } from '@/lib/btw-rules';
import { formatEur } from '@/lib/format';

export interface OmzetDelen { kassa: number; webshop: number; facturen: number; totaal: number }
export interface OmzetMaand extends OmzetDelen { /** JJJJ-MM */ maand: string }
export interface Jaaromzet extends OmzetDelen {
    jaar: number;
    /** Zonder de facturen bij een kassabon. */
    aantalFacturen: number;
    /** Facturen bij een kassabon, en de omzet die daarom niet nog eens meetelt. */
    bijKassabon: { aantal: number; omzet: number };
    /** Facturen van dit jaar waarvan de kassabon niet past: die tellen misschien dubbel. */
    kassabonVragen: string[];
    /** Altijd twaalf, januari eerst. */
    maanden: OmzetMaand[];
}

const rond = (n: number) => Math.round(n * 100) / 100;
/** Een concept is nog niet verstuurd en een geannuleerde factuur bestaat niet meer. */
export const teltAlsOmzet = (f: Pick<FactuurMin, 'status'>) => f.status !== 'concept' && f.status !== 'geannuleerd';

/** `totDag` (JJJJ-MM-DD) telt tot en met die dag: zo kun je dit jaar eerlijk naast vorig jaar zetten. */
export function jaaromzet(facturen: readonly FactuurMin[], verkoop: readonly KassaRegel[], jaar: number, totDag = `${jaar}-12-31`): Jaaromzet {
    const maanden: OmzetMaand[] = Array.from({ length: 12 }, (_, i) => ({ maand: `${jaar}-${String(i + 1).padStart(2, '0')}`, kassa: 0, webshop: 0, facturen: 0, totaal: 0 }));
    const maandVan = (datum: string | undefined) => datum && datum.startsWith(`${jaar}-`) && datum.slice(0, 10) <= totDag ? maanden[Number(datum.slice(5, 7)) - 1] : undefined;
    const bijKassabon = { aantal: 0, omzet: 0 }, kassabonVragen: string[] = [];
    let aantalFacturen = 0;
    for (const r of verkoop) {
        const m = maandVan(r.datum);
        if (m) m[r.bron === 'webshop' ? 'webshop' : 'kassa'] += r.omzet;
    }
    for (const f of facturen) {
        const m = teltAlsOmzet(f) ? maandVan(f.datum) : undefined;
        if (!m || !f.items?.length) continue;
        if (f.kassabon?.vraag) kassabonVragen.push(`${f.nummer || String(f.id ?? '?')}: ${f.kassabon.vraag}`);
        const alInKassa = (f.kassabon?.delen ?? []).reduce((s, d) => s + d.omzet, 0);
        if (f.kassabon?.delen.length) { bijKassabon.aantal += 1; bijKassabon.omzet += alInKassa; m.facturen -= alInKassa; } else aantalFacturen += 1;
        for (const i of f.items) m.facturen += (Number(i.qty) || 0) * (Number(i.prijs) || 0);
    }
    const som = (k: 'kassa' | 'webshop' | 'facturen') => maanden.reduce((s, m) => s + m[k], 0);
    const uit = { kassa: som('kassa'), webshop: som('webshop'), facturen: som('facturen') };
    return {
        jaar, aantalFacturen, bijKassabon: { ...bijKassabon, omzet: rond(bijKassabon.omzet) }, kassabonVragen, ...delen(uit),
        maanden: maanden.map((m) => ({ maand: m.maand, ...delen(m) })),
    };
}

/** Eerst elk deel op de cent, dan optellen: zo klopt het totaal met wat ernaast staat. */
function delen({ kassa, webshop, facturen }: Omit<OmzetDelen, 'totaal'>): OmzetDelen {
    const d = { kassa: rond(kassa), webshop: rond(webshop), facturen: rond(facturen) };
    return { ...d, totaal: rond(d.kassa + d.webshop + d.facturen) };
}

/** null = vorig jaar was er niets, dus er valt niets te vergelijken. */
export function groei(nu: number, vorig: number): { absoluut: number; pct: number } | null {
    return vorig > 0 ? { absoluut: rond(nu - vorig), pct: rond(((nu - vorig) / vorig) * 100) } : null;
}

/** Duizenden kassaregels worden een handvol: per maand, bron en btw-tarief. Genoeg voor omzet, resultaat en btw per jaar. */
export function perMaand(verkoop: readonly KassaRegel[]): KassaRegel[] {
    const per = new Map<string, KassaRegel>();
    for (const r of verkoop) {
        const datum = `${r.datum.slice(0, 7)}-01`, bron = r.bron ?? 'kassa_oud', sleutel = `${datum}|${bron}|${r.btw_pct}`;
        const s = per.get(sleutel) ?? { datum, btw_pct: r.btw_pct, omzet: 0, btw: 0, bron };
        s.omzet += r.omzet;
        s.btw += r.btw;
        per.set(sleutel, s);
    }
    return [...per.values()].map((r) => ({ ...r, omzet: rond(r.omzet), btw: rond(r.btw) })).sort((a, b) => a.datum.localeCompare(b.datum));
}

/** Btw over de omzet van een jaar, hoogste tarief eerst. `null` = er is geen tarief vastgelegd; dat raden we niet. */
export function btwPerTarief(facturen: readonly FactuurMin[], verkoop: readonly KassaRegel[], jaar: number): { pct: number | null; netto: number; btw: number }[] {
    const per = new Map<number | null, { netto: number; btw: number }>();
    const tel = (pct: number | null, netto: number, btw: number) => {
        const s = per.get(pct) ?? { netto: 0, btw: 0 };
        per.set(pct, { netto: s.netto + netto, btw: s.btw + btw });
    };
    for (const r of verkoop) if (r.datum.startsWith(`${jaar}-`)) tel(r.btw_pct, r.omzet, r.btw);
    for (const f of facturen) {
        if (!f.datum?.startsWith(`${jaar}-`) || !teltAlsOmzet(f)) continue;
        for (const d of f.kassabon?.delen ?? []) tel(d.btw_pct, -d.omzet, -d.btw);
        for (const i of f.items ?? []) {
            const pct = isMissingBtwPct(i.btw) ? null : resolveBtwPct(i.btw), netto = (Number(i.qty) || 0) * (Number(i.prijs) || 0);
            tel(pct, netto, netto * (pct ?? 0) / 100);
        }
    }
    return [...per].map(([pct, s]) => ({ pct, netto: rond(s.netto), btw: rond(s.btw) })).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
}

const euro = (n: number) => formatEur(n).replace(/\s/g, ' ');
const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

/** 2026-12 → december. */
export const maandNaam = (maand: string) => MAANDEN[Number(maand.slice(5, 7)) - 1];

export const OMZET_UITLEG = 'Kassa, webshop (zodra het betaald is) en verstuurde facturen samen, zonder btw: dezelfde telling als de btw-aangifte en de pagina Financiën. Een factuur die bij zijn kassabon past, telt niet nog eens mee. De voordeur en het weekrapport noemen omzet van de Toonbank en de webshop, mét btw en zonder facturen of de oude kassa, dus die bedragen zijn anders.';

/** Verder terug (of vooruit) kan de omzet niet gevraagd worden. */
export const EERSTE_OMZETJAAR = 2020, LAATSTE_OMZETJAAR = 2099;

/** Voor de chat als de kassa er niet is: dan geen bedrag, ook geen half bedrag. */
export const OMZET_ONBEKEND = 'De omzet is nu niet te lezen. Noem geen omzetbedrag, zeg dat het ophalen niet lukte.';

/** Waar de omzet vandaan komt, alleen wat er is: "kassa € 100,00, facturen € 50,00". */
export function herkomst(d: OmzetDelen): string {
    return (['kassa', 'webshop', 'facturen'] as const).filter((k) => d[k] !== 0).map((k) => `${k} ${euro(d[k])}`).join(', ');
}

/** Dezelfde cijfers als regels tekst voor de chat, zodat die niets zelf hoeft op te tellen. */
export function jaaromzetTekst(...jaren: Jaaromzet[]): string[] {
    const regels = jaren.flatMap((j) => {
        const met = j.maanden.filter((m) => m.totaal !== 0);
        if (!met.length) return [`In ${j.jaar} staat er geen omzet in BBQ Architect.`];
        return [
            `Omzet ${j.jaar}, zonder btw: ${euro(j.totaal)} (${herkomst(j)}).`,
            ...met.map((m) => `- ${maandNaam(m.maand)}: ${euro(m.totaal)} (${herkomst(m)})`),
            ...j.kassabonVragen.map((v) => `Let op: ${v}.`),
        ];
    });
    return jaren.some((j) => j.totaal !== 0) ? [...regels, OMZET_UITLEG] : regels;
}
