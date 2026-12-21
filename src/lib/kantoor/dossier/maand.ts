/**
 * Maand en jaar (T10): BANK-04, 51, 52, 06 en GELD-51, 52, 53. Zuiver.
 *
 * Het systeem telt op en zet klaar. Alleen Mathijs sluit een maand of opent
 * hem weer (B13). Er wordt niets ingediend. Welke belastingregels gelden staat
 * hier bewust niet: elk stuk noemt wat een deskundige moet nakijken.
 */
import { som, VEILIGE_KEUZES, type Keuzes, type Persoon } from './basis';

/* ---------- BANK-04 Periodecontroleur ---------- */

export interface Periodedag { dag: string; bonnen: number; dagstaten: { apparaat: string }[]; apparatenMetBonnen: string[]; /** Reden waarom de dag niet meetelt, bijvoorbeeld een testdag. */ uitgesloten?: string | null }
export interface Omzetbron { kanaal: 'dagstaat' | 'webshop' | 'factuur' | 'tegenbon'; id: string; /** Waar het bedrag over gaat, bijvoorbeeld de order. */ over: string | null; cents: number }
export interface Uitzondering { kanaal: string; tekst: string }
export function controleerPeriode(o: { dagen: Periodedag[]; bronnen: Omzetbron[] }): { uitzonderingen: Uitzondering[]; verkoopdagen: number; metDagstaat: number; nietMeegeteld: { dag: string; reden: string }[]; perKanaal: Record<string, number> } {
    const uit: Uitzondering[] = [], nietMeegeteld = o.dagen.filter((d) => d.uitgesloten).map((d) => ({ dag: d.dag, reden: d.uitgesloten! }));
    const mee = o.dagen.filter((d) => !d.uitgesloten), verkoop = mee.filter((d) => d.bonnen > 0);
    for (const d of verkoop) {
        for (const a of d.apparatenMetBonnen) if (!d.dagstaten.some((s) => s.apparaat === a)) uit.push({ kanaal: 'dagstaat', tekst: `${d.dag}: ${a} heeft bonnen maar geen dagstaat` });
        if (!d.apparatenMetBonnen.length && !d.dagstaten.length) uit.push({ kanaal: 'dagstaat', tekst: `${d.dag}: wel bonnen, geen dagstaat` });
    }
    for (const d of mee) for (const a of new Set(d.dagstaten.map((s) => s.apparaat))) if (d.dagstaten.filter((s) => s.apparaat === a).length > 1) uit.push({ kanaal: 'dagstaat', tekst: `${d.dag}: ${a} heeft meer dan één dagstaat` });
    const perKanaal: Record<string, number> = {}, gezien = new Map<string, Omzetbron>();
    for (const b of o.bronnen) {
        const er = gezien.get(`${b.kanaal}|${b.id}`);
        if (er) { uit.push({ kanaal: b.kanaal, tekst: `${b.id} staat er dubbel in` }); continue; }
        const zelfde = b.over && b.kanaal !== 'tegenbon' ? [...gezien.values()].find((x) => x.over === b.over && x.kanaal !== b.kanaal && x.kanaal !== 'tegenbon') : undefined;
        if (zelfde) uit.push({ kanaal: b.kanaal, tekst: `${b.over} telt bij ${zelfde.kanaal} én ${b.kanaal}` });
        gezien.set(`${b.kanaal}|${b.id}`, b);
        perKanaal[b.kanaal] = (perKanaal[b.kanaal] ?? 0) + b.cents;
    }
    return { uitzonderingen: uit, verkoopdagen: verkoop.length, metDagstaat: verkoop.filter((d) => d.dagstaten.length > 0).length, nietMeegeteld, perKanaal };
}

/* ---------- GELD-53 Ritten- en urenlezer ---------- */

export interface Activiteit { id: string; datum: string; plek: 'eigen winkel' | 'elders'; geenRitNodig?: { door: Persoon; reden: string } | null }
export interface Rit { id: string; activiteitId: string | null; datum: string; km: number | null }
export interface Dienst { id: string; datum: string; uren: number | null }
export interface Rittenstaat { maand: string; km: { bekend: number; ritten: number; onbekend: number }; uren: { bekend: number; diensten: number; onbekend: number }; gaten: { soort: 'rit ontbreekt' | 'kilometers ontbreken' | 'uren ontbreken'; id: string; datum: string }[] }
/** Leest alleen. Een gat wordt gemeld en nooit ingevuld; onbekend telt niet als nul. */
export function leesRitten(maand: string, o: { activiteiten: Activiteit[]; ritten: Rit[]; diensten: Dienst[] }): Rittenstaat {
    const in_ = <T extends { datum: string }>(x: T[]) => x.filter((y) => y.datum.startsWith(maand));
    const ritten = in_(o.ritten), diensten = in_(o.diensten), gaten: Rittenstaat['gaten'] = [];
    for (const a of in_(o.activiteiten)) {
        const nietNodig = a.plek === 'eigen winkel' || (a.geenRitNodig?.door.rol === 'mathijs' && !!a.geenRitNodig.reden.trim());
        if (!nietNodig && !o.ritten.some((r) => r.activiteitId === a.id)) gaten.push({ soort: 'rit ontbreekt', id: a.id, datum: a.datum });
    }
    for (const r of ritten) if (r.km === null) gaten.push({ soort: 'kilometers ontbreken', id: r.id, datum: r.datum });
    for (const d of diensten) if (d.uren === null) gaten.push({ soort: 'uren ontbreken', id: d.id, datum: d.datum });
    const tel = (w: (number | null)[]) => ({ bekend: Math.round(som(w.filter((x): x is number => x !== null)) * 100) / 100, onbekend: w.filter((x) => x === null).length });
    return { maand, km: { ...tel(ritten.map((r) => r.km)), ritten: ritten.length }, uren: { ...tel(diensten.map((d) => d.uren)), diensten: diensten.length }, gaten };
}

/* ---------- BANK-51 Maandcontrole ---------- */

export const PUNTEN = ['dagstaten', 'verzendbakken', 'bankregels', 'geldstand', 'bonnen', 'te controleren', 'ritten en uren'] as const;
export type Puntnaam = (typeof PUNTEN)[number];
export interface Controlepunt { punt: Puntnaam; stand: 'goed' | 'open' | 'onbekend'; details: string[] }
/** null betekent overal: niet gelezen. */
export interface Maandinvoer {
    maand: string; uitzonderingen: Uitzondering[] | null; verzendbakken: { apparaat: string; wachtend: number | null }[] | null;
    bank: { ingelezen: boolean; nietGekoppeld: string[] } | null; geldverschillen: string[] | null; bonnenZonderCategorie: string[] | null; teControleren: string[] | null; rittenGaten: string[] | null;
}
export interface Maandcontrole { maand: string; punten: Controlepunt[]; voorlopig: boolean; advies: 'afsluiten' | 'niet afsluiten'; }

export function controleerMaand(i: Maandinvoer): Maandcontrole {
    const p = (punt: Puntnaam, lijst: string[] | null): Controlepunt => ({ punt, stand: lijst === null ? 'onbekend' : lijst.length ? 'open' : 'goed', details: lijst ?? ['niet gelezen'] });
    const bak = i.verzendbakken, bankOk = i.bank?.ingelezen === true;
    const punten: Controlepunt[] = [
        p('dagstaten', i.uitzonderingen?.map((u) => u.tekst) ?? null),
        !bak?.length || (bak.some((b) => b.wachtend === null) && !bak.some((b) => (b.wachtend ?? 0) > 0)) ? { punt: 'verzendbakken', stand: 'onbekend', details: bak?.filter((b) => b.wachtend === null).map((b) => `${b.apparaat}: niet te lezen`) ?? ['niet gelezen'] }
            : p('verzendbakken', bak.filter((b) => b.wachtend !== 0).map((b) => (b.wachtend === null ? `${b.apparaat}: niet te lezen` : `${b.apparaat}: ${b.wachtend} bonnen wachten`))),
        p('bankregels', bankOk ? i.bank!.nietGekoppeld : null),
        p('geldstand', i.geldverschillen), p('bonnen', i.bonnenZonderCategorie), p('te controleren', i.teControleren), p('ritten en uren', i.rittenGaten),
    ];
    return { maand: i.maand, punten, voorlopig: !bankOk, advies: punten.every((x) => x.stand === 'goed') ? 'afsluiten' : 'niet afsluiten' };
}

/* ---------- Stukken met versies: pakket, btw-concept, jaaroverzicht ---------- */

export interface Stuk<T> { soort: string; periode: string; versie: number; op: string; inhoud: T }
/** Een nieuwe versie komt ernaast; de oude blijft bewaard. Dezelfde inhoud geeft geen nieuwe versie. */
export class Stukkenkast {
    readonly stukken: Stuk<unknown>[] = [];
    leg<T>(soort: string, periode: string, inhoud: T, op: string): Stuk<T> {
        const vorige = this.versies<T>(soort, periode).at(-1);
        if (vorige && JSON.stringify(vorige.inhoud) === JSON.stringify(inhoud)) return vorige;
        const s: Stuk<T> = { soort, periode, versie: (vorige?.versie ?? 0) + 1, op, inhoud: structuredClone(inhoud) };
        this.stukken.push(s);
        return s;
    }
    versies<T>(soort: string, periode: string) { return this.stukken.filter((s) => s.soort === soort && s.periode === periode) as Stuk<T>[]; }
}

/* ---------- BANK-06 Dossiermaker ---------- */

export interface Tarief { pct: number; grondslagCents: number; btwCents: number }
export interface Maandcijfers { maand: string; omzet: Tarief[]; /** Btw die wij zelf betaalden. null = niet compleet gelezen. */ voorbelasting: Tarief[] | null; inkoopExclCents: number | null; kosten: { categorie: string; exclCents: number }[]; bonnen: number; uitgeslotenDagen: string[] }
export const DESKUNDIGE = ['de rekenwijze van de btw', 'welke regelingen gelden'];
export interface Pakket { naam: string; voorlopig: boolean; openPunten: string[]; omzet: Tarief[]; bonnen: number; correcties: string[]; deskundige: string[]; versturen: 'doet Mathijs zelf' }
export function maakPakket(c: Maandcijfers, stand: { gesloten: boolean; controle: Maandcontrole; redenen: Partial<Record<Puntnaam, string>>; correcties: string[] }): Pakket {
    const openPunten = stand.controle.punten.filter((p) => p.stand !== 'goed').map((p) => `${p.punt} (${p.stand}): ${p.details.join('; ')}${stand.redenen[p.punt] ? `. Reden: ${stand.redenen[p.punt]}` : ''}`);
    return { naam: `Pakket ${c.maand}${stand.gesloten ? '' : ' (voorlopig)'}`, voorlopig: !stand.gesloten, openPunten, omzet: c.omzet, bonnen: c.bonnen, correcties: stand.correcties, deskundige: DESKUNDIGE, versturen: 'doet Mathijs zelf' };
}

/* ---------- BANK-52 Maand afsluiten of heropenen ---------- */

export interface Maandversie { maand: string; versie: number; stand: 'gesloten' | 'heropend' | 'controle nodig'; door: string; op: string; controle: Maandcontrole | null; redenen: Partial<Record<Puntnaam, string>>; reden: string | null; correcties: string[] }

export class Maandboek {
    readonly versies: Maandversie[] = [];
    private gezien = new Set<string>();
    constructor(readonly kast = new Stukkenkast(), private keuzes: Keuzes = VEILIGE_KEUZES) {}
    stand(maand: string): Maandversie | null { return this.versies.filter((v) => v.maand === maand).at(-1) ?? null; }
    isDicht(maand: string) { return this.stand(maand)?.stand === 'gesloten'; }

    sluit(c: Maandcijfers, controle: Maandcontrole, o: { door: Persoon; op: string; redenen?: Partial<Record<Puntnaam, string>> }): Maandversie {
        if (o.door.rol !== 'mathijs') throw new Error('een maand sluit alleen Mathijs');
        if (controle.maand !== c.maand) throw new Error('deze controle hoort bij een andere maand');
        const nu = this.stand(c.maand);
        if (nu?.stand === 'gesloten') return nu;
        if (controle.voorlopig) throw new Error('de bank is nog niet ingelezen: de maand blijft voorlopig');
        const open = controle.punten.filter((p) => p.stand !== 'goed'), redenen = o.redenen ?? {};
        if (open.length && !this.keuzes.maandDichtMetVerschil) throw new Error('een maand kan alleen dicht zonder open verschillen');
        const mist = open.filter((p) => !redenen[p.punt]?.trim());
        if (mist.length) throw new Error(`geef een reden bij: ${mist.map((p) => p.punt).join(', ')}`);
        const v = this.zet({ maand: c.maand, stand: 'gesloten', door: o.door.naam, op: o.op, controle, redenen, reden: null, correcties: nu?.correcties ?? [] });
        this.kast.leg('pakket', c.maand, maakPakket(c, { gesloten: true, controle, redenen, correcties: v.correcties }), o.op);
        return v;
    }

    heropen(maand: string, o: { door: Persoon; op: string; reden: string }): Maandversie {
        if (o.door.rol !== 'mathijs') throw new Error('een maand opent alleen Mathijs');
        if (!o.reden.trim()) throw new Error('geef een reden');
        const nu = this.stand(maand);
        if (nu?.stand !== 'gesloten') throw new Error('deze maand is niet gesloten');
        return this.zet({ ...nu, stand: 'heropend', door: o.door.naam, op: o.op, reden: o.reden.trim(), controle: null, redenen: {} });
    }

    /**
     * Er komt na het afsluiten nog iets binnen. De correctie is zichtbaar, het
     * pakket krijgt een nieuwe versie en de maand moet opnieuw worden bekeken.
     */
    laat(b: { id: string; maand: string; cents: number; bron: string }, cijfers: Maandcijfers, op: string): Maandversie | null {
        const nu = this.stand(b.maand);
        if (!nu || nu.stand === 'heropend' || this.gezien.has(b.id)) return null;
        this.gezien.add(b.id);
        const correcties = [...nu.correcties, `${b.bron} ${b.id} van ${b.cents} cent kwam na het afsluiten binnen`];
        const laatste = this.versies.filter((v) => v.maand === b.maand && v.controle).at(-1)!;
        const v = this.zet({ ...nu, stand: 'controle nodig', door: 'het systeem', op, reden: 'late correctie', correcties, controle: null, redenen: {} });
        this.kast.leg('pakket', b.maand, maakPakket(cijfers, { gesloten: false, controle: laatste.controle!, redenen: {}, correcties }), op);
        return v;
    }
    private zet(v: Omit<Maandversie, 'versie'>): Maandversie {
        const n = { ...v, versie: (this.stand(v.maand)?.versie ?? 0) + 1 };
        this.versies.push(n);
        return n;
    }
}

/* ---------- GELD-51 Btw-klaarzetter ---------- */

export const maandenVan = (jaar: number, kwartaal?: 1 | 2 | 3 | 4) => Array.from({ length: kwartaal ? 3 : 12 }, (_, i) => `${jaar}-${String((kwartaal ? (kwartaal - 1) * 3 : 0) + i + 1).padStart(2, '0')}`);
const telTarieven = (lijst: Tarief[][]): Tarief[] => {
    const m = new Map<number, Tarief>();
    for (const t of lijst.flat()) { const x = m.get(t.pct) ?? { pct: t.pct, grondslagCents: 0, btwCents: 0 }; x.grondslagCents += t.grondslagCents; x.btwCents += t.btwCents; m.set(t.pct, x); }
    return [...m.values()].sort((a, b) => b.pct - a.pct);
};
export interface Maandbron { cijfers: Maandcijfers | null; gesloten: boolean; versie: number }
export interface Btwconcept { periode: string; voorlopig: boolean; nietDicht: string[]; ontbreekt: string[]; verschuldigd: Tarief[]; voorbelastingCents: number | null; saldoCents: number | null; uitgeslotenDagen: string[]; uitVersies: Record<string, number>; deskundige: string[]; indienen: 'doet Mathijs zelf' }
/** Telt alleen op wat de bronnen al zeggen; de rekenwijze zelf staat in de bestaande btw-aangifte. */
export function maakBtwconcept(jaar: number, kwartaal: 1 | 2 | 3 | 4, maanden: Record<string, Maandbron | undefined>): Btwconcept {
    const nodig = maandenVan(jaar, kwartaal), er = nodig.flatMap((m) => (maanden[m]?.cijfers ? [maanden[m]!.cijfers!] : []));
    const ontbreekt = nodig.filter((m) => !maanden[m]?.cijfers), nietDicht = nodig.filter((m) => !maanden[m]?.gesloten);
    const verschuldigd = telTarieven(er.map((c) => c.omzet));
    const voorbelastingCents = ontbreekt.length || er.some((c) => c.voorbelasting === null) ? null : som(er.flatMap((c) => c.voorbelasting!.map((t) => t.btwCents)));
    return {
        periode: `${jaar}-K${kwartaal}`, voorlopig: nietDicht.length > 0, nietDicht, ontbreekt, verschuldigd, voorbelastingCents, saldoCents: voorbelastingCents === null ? null : som(verschuldigd.map((t) => t.btwCents)) - voorbelastingCents,
        uitgeslotenDagen: er.flatMap((c) => c.uitgeslotenDagen), uitVersies: Object.fromEntries(nodig.filter((m) => maanden[m]).map((m) => [m, maanden[m]!.versie])), deskundige: DESKUNDIGE, indienen: 'doet Mathijs zelf',
    };
}

/* ---------- GELD-52 Jaarwerk-klaarzetter ---------- */

export interface Jaarapart { investeringen: { naam: string; cents: number }[] | null; privegebruikCents: number | null; ritten: Rittenstaat[]; openPosten: { nummer: string; cents: number }[] | null }
export interface Jaaroverzicht { jaar: number; voorlopig: boolean; nietDicht: string[]; omzetExclCents: number; inkoopExclCents: number | null; kosten: { categorie: string; exclCents: number }[]; resultaatCents: number | null; apart: { investeringen: Jaarapart['investeringen']; privegebruikCents: number | null; km: number; kmOnbekend: number; uren: number; urenOnbekend: number; openPosten: Jaarapart['openPosten'] }; onbekend: string[]; deskundige: string[]; indienen: 'doet Mathijs zelf' }
export function maakJaaroverzicht(jaar: number, maanden: Record<string, Maandbron | undefined>, apart: Jaarapart): Jaaroverzicht {
    const nodig = maandenVan(jaar), er = nodig.flatMap((m) => (maanden[m]?.cijfers ? [maanden[m]!.cijfers!] : [])), compleet = er.length === 12;
    const omzet = som(er.flatMap((c) => c.omzet.map((t) => t.grondslagCents))), kosten = new Map<string, number>();
    for (const k of er.flatMap((c) => c.kosten)) kosten.set(k.categorie, (kosten.get(k.categorie) ?? 0) + k.exclCents);
    const inkoop = !compleet || er.some((c) => c.inkoopExclCents === null) ? null : som(er.map((c) => c.inkoopExclCents!));
    const onbekend = [...nodig.filter((m) => !maanden[m]?.cijfers).map((m) => `cijfers van ${m}`), ...(inkoop === null ? ['inkoop'] : []), ...(apart.investeringen === null ? ['investeringen'] : []), ...(apart.privegebruikCents === null ? ['privégebruik'] : []), ...(apart.openPosten === null ? ['open posten'] : []),
        ...apart.ritten.flatMap((r) => r.gaten.map((g) => `${g.soort}: ${g.id}`))];
    const rit = apart.ritten.filter((r) => r.maand.startsWith(String(jaar)));
    return {
        jaar, voorlopig: nodig.some((m) => !maanden[m]?.gesloten), nietDicht: nodig.filter((m) => !maanden[m]?.gesloten), omzetExclCents: omzet, inkoopExclCents: inkoop, kosten: [...kosten].map(([categorie, exclCents]) => ({ categorie, exclCents })),
        resultaatCents: inkoop === null ? null : omzet - inkoop - som([...kosten.values()]),
        apart: { investeringen: apart.investeringen, privegebruikCents: apart.privegebruikCents, km: som(rit.map((r) => r.km.bekend)), kmOnbekend: som(rit.map((r) => r.km.onbekend)), uren: som(rit.map((r) => r.uren.bekend)), urenOnbekend: som(rit.map((r) => r.uren.onbekend)), openPosten: apart.openPosten },
        onbekend, deskundige: DESKUNDIGE, indienen: 'doet Mathijs zelf',
    };
}
