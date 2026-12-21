/**
 * Inzicht (T10, T09): INZICHT-01, 02, 03, 04, 06, 07 en 51. Zuiver.
 * Wat niet gemeten is heet onbekend. Er wordt niets geschat en geen oorzaak bedacht.
 */
import { leesJson, maakOpdracht, type AiOpdracht } from './aitaak';
import { som } from './basis';

/* ---------- INZICHT-01 Verkoopanalist ---------- */

export interface Verkoopregel { artikelId: string; dag: string; kanaal: 'winkel' | 'online'; /** Een retour is een min-aantal. */ aantal: number }
export interface Verkoopbeeld { artikelId: string; stuks: number; perKanaal: { winkel: number; online: number }; dagen: number; perDag: number | null }
/** Per open dag. Dagen waarop de winkel dicht was, of het artikel op was (INZICHT-04), tellen niet mee. */
export function analyseerVerkoop(artikelen: string[], regels: Verkoopregel[], openDagen: string[], nietMeetellen: Record<string, string[]> = {}): Verkoopbeeld[] {
    return artikelen.map((artikelId) => {
        const dagen = [...new Set(openDagen)].filter((d) => !nietMeetellen[artikelId]?.includes(d));
        const mee = regels.filter((r) => r.artikelId === artikelId && dagen.includes(r.dag)), van = (k: string) => som(mee.filter((r) => r.kanaal === k).map((r) => r.aantal));
        const stuks = som(mee.map((r) => r.aantal));
        return { artikelId, stuks, perKanaal: { winkel: van('winkel'), online: van('online') }, dagen: dagen.length, perDag: dagen.length ? Math.round((stuks / dagen.length) * 100) / 100 : null };
    }).sort((a, b) => (b.perDag ?? -Infinity) - (a.perDag ?? -Infinity));
}

/* ---------- INZICHT-02 Margeanalist ---------- */

export interface Margeregel { aantal: number; verkoopExCents: number; /** De inkoop van dat moment. null = onbekend. */ inkoopCents: number | null }
export function analyseerMarge(regels: Margeregel[]): { margeCents: number | null; omzetGedektCents: number; omzetCents: number; gedektPct: number | null; margePct: number | null } {
    const g = regels.filter((r) => r.inkoopCents !== null), omzet = (x: Margeregel[]) => som(x.map((r) => r.aantal * r.verkoopExCents));
    const omzetCents = omzet(regels), gedekt = omzet(g), marge = g.length ? Math.round(gedekt - som(g.map((r) => r.aantal * r.inkoopCents!))) : null;
    return { margeCents: marge, omzetGedektCents: gedekt, omzetCents, gedektPct: omzetCents ? Math.round((gedekt / omzetCents) * 100) : null, margePct: marge !== null && gedekt ? Math.round((marge / gedekt) * 100) : null };
}

/* ---------- INZICHT-03 Dervingsanalist ---------- */

export interface Dervingregel { artikelId: string; op: string; aantal: number; reden: string | null; inkoopCents: number | null }
export interface Dervingstaat { maand: string; artikelId: string; reden: string; aantal: number; waardeCents: number | null; zonderPrijs: number }
export function analyseerDerving(regels: Dervingregel[]): Dervingstaat[] {
    const m = new Map<string, Dervingregel[]>();
    for (const r of regels) { const k = [r.op.slice(0, 7), r.artikelId, r.reden?.trim() || 'reden onbekend'].join('|'); m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m].map(([k, rs]) => {
        const [maand, artikelId, reden] = k.split('|'), zonder = som(rs.filter((r) => r.inkoopCents === null).map((r) => r.aantal));
        return { maand, artikelId, reden, aantal: som(rs.map((r) => r.aantal)), waardeCents: zonder ? null : Math.round(som(rs.map((r) => r.aantal * r.inkoopCents!))), zonderPrijs: zonder };
    });
}

/* ---------- INZICHT-04 Beschikbaarheidsanalist ---------- */

export type Dagbeschikbaar = { dag: string; stand: 'vrij' | 'op' | 'dicht' | 'onbekend' };
export function analyseerBeschikbaarheid(dagen: { dag: string; open: boolean; vrij: number | null }[]): { dagen: Dagbeschikbaar[]; nietMeetellen: string[]; onbekend: boolean } {
    const uit = dagen.map((d): Dagbeschikbaar => ({ dag: d.dag, stand: !d.open ? 'dicht' : d.vrij === null ? 'onbekend' : d.vrij <= 0 ? 'op' : 'vrij' }));
    return { dagen: uit, nietMeetellen: uit.filter((d) => d.stand === 'op' || d.stand === 'dicht').map((d) => d.dag), onbekend: uit.some((d) => d.stand === 'onbekend') };
}

/* ---------- INZICHT-06 Assortimentsadviseur ---------- */

export interface Assortimentscijfer { artikelId: string; naam: string; perDag: number | null; margePct: number | null; dagen: number }
/** Genoeg = minstens zoveel gemeten dagen. Mathijs stelt het in; zonder instelling komt er geen voorstel. */
const bruikbaar = (c: Assortimentscijfer[], minDagen: number | null) => (minDagen === null ? [] : c.filter((x) => x.perDag !== null && x.margePct !== null && x.dagen >= minDagen));
export function opdrachtAssortiment(c: Assortimentscijfer[], o: { minDagen: number | null; ruimte: string | null; klantvragen: string[] }): AiOpdracht | { geenVoorstel: string } {
    const g = bruikbaar(c, o.minDagen);
    if (!g.length) return { geenVoorstel: 'te weinig cijfers' };
    return maakOpdracht({
        doel: 'stel één kleine proef voor met een nieuw of vervangend product', velden: ['product', 'proef', 'stopcriterium', 'bron'], vorm: '{"product": string, "proef": string, "stopcriterium": string, "steunt_op": [regelnummer van cijfers]}',
        bronnen: [{ id: 'cijfers', soort: 'rotatie en marge', tekst: g.map((x) => `${x.naam}: ${x.perDag} per dag, marge ${x.margePct}%`).join('\n') }, ...(o.klantvragen.length ? [{ id: 'vragen', soort: 'klantvragen', tekst: o.klantvragen.join('\n') }] : [])],
        extra: ['Precies één proef, klein beginnen.', 'Er wordt niets besteld; Mathijs koopt zelf in.', 'Noem geen getallen die niet in de cijfers staan.', ...(o.ruimte ? [`Ruimte: ${o.ruimte}.`] : [])],
    });
}
export function keurAssortiment(c: Assortimentscijfer[], minDagen: number | null, antwoord: string): { product: string; proef: string; stopcriterium: string; steuntOp: string[]; bestelt: false } | { geenVoorstel: string } {
    const g = bruikbaar(c, minDagen), j = leesJson(antwoord), t = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    if (!g.length) return { geenVoorstel: 'te weinig cijfers' };
    const product = t(j?.product), proef = t(j?.proef), stopcriterium = t(j?.stopcriterium), nrs = Array.isArray(j?.steunt_op) ? j.steunt_op as unknown[] : [];
    if (!product || !proef) return { geenVoorstel: 'geen bruikbaar voorstel' };
    if (!stopcriterium) return { geenVoorstel: 'er staat niet bij wanneer de proef stopt' };
    const steun = nrs.flatMap((n) => (typeof n === 'number' && g[n - 1] ? [g[n - 1].naam] : []));
    return steun.length ? { product, proef, stopcriterium, steuntOp: steun, bestelt: false } : { geenVoorstel: 'het voorstel wijst geen cijfer aan' };
}

/* ---------- INZICHT-51 Weekrapport ---------- */

export interface Weekcijfers { week: string; omzetCents: number | null; marge: { cents: number | null; gedektPct: number | null } | null; aiCents: number | null; tijdwinstMinuten: number | null; nogMeer?: string[] }
export interface Weekrapport { week: string; regels: { naam: string; waarde: string }[]; onbekend: string[] }
export function maakWeekrapport(w: Weekcijfers): Weekrapport {
    const eur = (c: number | null | undefined) => (c === null || c === undefined ? 'onbekend' : `€ ${(c / 100).toFixed(2).replace('.', ',')}`);
    const regels = [
        { naam: 'Omzet', waarde: eur(w.omzetCents) },
        { naam: 'Marge', waarde: w.marge?.cents == null ? 'onbekend' : `${eur(w.marge.cents)}, over ${w.marge.gedektPct ?? 'onbekend'}% van de omzet` },
        { naam: 'AI-kosten', waarde: eur(w.aiCents) }, { naam: 'Tijdwinst', waarde: w.tijdwinstMinuten === null ? 'onbekend' : `${w.tijdwinstMinuten} minuten` },
    ];
    return { week: w.week, regels, onbekend: regels.filter((r) => r.waarde === 'onbekend').map((r) => r.naam) };
}

/* ---------- INZICHT-07 Campagnemeter (fase 3) ---------- */

export interface Meetdag { dag: string; open: boolean; op: boolean; stuks: number }
/** Vergelijkt gelijke weekdagen. Zegt wat er verschilt, nooit waardoor. */
export function meetCampagne(actie: Meetdag[], vergelijk: Meetdag[]): { perDagActie: number; perDagVergelijk: number; verschilPerDag: number; beperkingen: string[] } | { geenUitkomst: string } {
    const weekdag = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay(), goed = (d: Meetdag) => d.open && !d.op;
    const a = actie.filter(goed), v = vergelijk.filter((x) => goed(x) && a.some((y) => weekdag(y.dag) === weekdag(x.dag))), a2 = a.filter((x) => v.some((y) => weekdag(y.dag) === weekdag(x.dag)));
    if (!a2.length || !v.length) return { geenUitkomst: 'er is geen vergelijkbare periode' };
    const gem = (x: Meetdag[]) => som(x.map((d) => d.stuks)) / x.length, r = (n: number) => Math.round(n * 100) / 100;
    const beperkingen = [`vergeleken op ${a2.length} en ${v.length} dagen`, 'dit zegt niet waardoor het verschil komt'];
    if (a2.length < actie.length || v.length < vergelijk.length) beperkingen.push('dagen dicht, uitverkocht of zonder gelijke weekdag tellen niet mee');
    return { perDagActie: r(gem(a2)), perDagVergelijk: r(gem(v)), verschilPerDag: r(gem(a2) - gem(v)), beperkingen };
}
