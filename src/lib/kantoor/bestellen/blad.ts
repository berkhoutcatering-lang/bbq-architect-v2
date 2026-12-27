/**
 * Het bestelblad van de kamer Bestellen: per leverancier wat het kantoor
 * voorstelt, waar elk aantal vandaan komt, wat er nog mist en wanneer het weg
 * moet. Daarnaast wat klaarstaat om te versturen en wat onderweg is. Puur. Het
 * voorstel komt uit dezelfde rekenregels als /inkoop en de bestellijst van de
 * winkel. Hier wordt niets verstuurd.
 */
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import { leesBesteltijd, volgendeSluiting, type Besteltijd, type Sluiting } from './besteltijd';
import type { MailStand } from './klaarzetten';
import type { Herkomst, Mist } from './voorstel';

export type Plek = 'keuken' | 'winkel';

/* Wat met een vraagteken staat, geeft het voorstel zelf altijd mee; een proefscherm hoeft het niet te verzinnen. */
interface VoorstelItem {
    naam: string; qty_ordered: number; unit: string; pack_label: string | null; est_total_eur: number; price_unknown: boolean;
    uitleg?: string | null; herkomst?: Herkomst; verkocht_per_week?: number | null; mist?: readonly Mist[];
    reserved_buffered_qty?: number; par_level?: number | null; current_stock?: number; in_flight_qty?: number;
}
export interface VoorstelRij { leverancier_id: number | null; leverancier_naam: string; items: VoorstelItem[] }
export interface LeverancierRij { id: number; naam: string; type: string | null; email: string | null; tel: string | null; lead_time_days: number | null; order_cutoff: string | null; voorkeur_rang: number | null }
export interface VerstuurdRij { id: string; leverancier_id: number | null; sent_at: string | null; regels: number; plek?: Plek; /** Zoveel regels zijn al (deels) binnen geboekt. */ binnen?: number; notitie?: string | null }
export interface KlaarRij { id: string; leverancier_id: number | null; plek: Plek; /** De dag van klaarzetten. */ op: string; /** Welke versie je zag; zo gaat er geen andere lijst op "besteld" dan je nakeek. */ versie?: string; /** Er is een mail gestart die niet afgerond is. */ mail?: MailStand; regels: BladRegelKort[] }
/** Een levering die het kantoor geteld en geboekt heeft. */
export interface LeveringRij { id: string; leverancier_id: number | null; geboekt_at: string | null }
export interface ZonderRij { plek?: Plek; naam: string; leverancier_id: number | null; mist: readonly Mist[]; uitleg: string }

export interface BladBron {
    keuken: VoorstelRij[]; winkel: VoorstelRij[]; leveranciers: LeverancierRij[]; verstuurd: VerstuurdRij[];
    /** Hoe vaak er de laatste maanden iets gekocht is, per leverancier. */
    vaak: ReadonlyMap<number, number>;
    winkelproducten: number; metMinimum: number;
    /** Ingrediënten uit de recepten die nog aan geen product gekoppeld zijn. */
    ongekoppeld: number;
    vandaag: string; klok: string;
    klaar?: KlaarRij[]; leveringen?: LeveringRij[]; zonderAantal?: ZonderRij[];
    /** Leveringen die al bij een andere bestelling horen. */
    gekoppeld?: ReadonlySet<string>;
}

export interface BladRegelKort { naam: string; hoeveel: string }
export interface BladRegel extends BladRegelKort { /** Waar het aantal vandaan komt. */ waarom: string | null; mist: Mist[] }
export interface BladLijst {
    plek: Plek; href: string; regels: BladRegel[]; totaalCents: number; zonderPrijs: number;
    /** De bestelling die al klaarstaat voor deze leverancier en plek. `anders` = het voorstel is sindsdien veranderd. */
    klaar: { id: string; anders: boolean } | null;
}
export interface BladVoorstel { id: number | null; naam: string; email: string | null; telefoon: string | null; tijd: Besteltijd | null; sluiting: Sluiting | null; lijsten: BladLijst[]; /** Wat er over de leverancier nog niet ingevuld is. */ ontbreekt: string[]; /** Een geboekte levering telt misschien ook nog als onderweg: dan is dit voorstel te laag. */ teLaag?: boolean }
export interface BladLeverancier { id: number; naam: string; soort: string; email: string | null; telefoon: string | null; tijd: Besteltijd | null; levertijd: number | null; /** Hier koop je echt, of je vulde al een besteltijd in. */ vast: boolean; ontbreekt: string[] }
export interface BladKlaar extends Omit<KlaarRij, 'regels'> {
    naam: string; email: string | null; telefoon: string | null;
    /** `nu` = wat er vandaag van dit product nodig is, als dat anders is dan wat er klaarstaat. */
    regels: (BladRegelKort & { nu: string | null })[];
    /** Klopt hij nog met het voorstel van nu? 'niets' = er is bij deze leverancier niets meer nodig. */
    stand: 'klopt' | 'anders' | 'niets';
    /** Wat er sinds het klaarzetten bij is gekomen. */
    erbij: BladRegelKort[];
}
export interface BladOnderweg {
    id: string; naam: string; verstuurd: string; /** null = de levertijd is niet bekend. */ verwacht: string | null; regels: number; plek: Plek;
    /** Had er al moeten zijn: "Is deze al binnen?" */
    oud: boolean;
    /** Er is al iets binnen geboekt; dan kan "toch niet besteld" niet meer. */
    deels: boolean;
    /** Het kantoor boekte sindsdien een levering van deze leverancier: "Is dat deze bestelling?" */
    levering: { id: string; dag: string } | null;
}
export interface Bestelblad {
    voorstellen: BladVoorstel[];
    klaar: BladKlaar[];
    onderweg: BladOnderweg[];
    leveranciers: BladLeverancier[];
    /** Producten waar geen aantal voor te berekenen is, per leverancier. */
    zonderAantal: { id: number | null; naam: string; producten: { naam: string; plek: Plek; uitleg: string; mist: Mist[] }[] }[];
    winkelproducten: number; metMinimum: number;
    /** Zoveel ingrediënten zijn niet gekoppeld; wat daarvoor nodig is, staat niet in de voorstellen. */
    ongekoppeld: number;
    /** Er staan aantallen bij uit een verkoop waar december in zit: dan verkoop je meer dan normaal. */
    decemberTelt: boolean;
}

const PLEKKEN = [{ plek: 'keuken', href: '/inkoop' }, { plek: 'winkel', href: '/winkel/bestellijst' }] as const;
export const LIJST_HREF: Record<Plek, string> = { keuken: '/inkoop', winkel: '/winkel/bestellijst' };
/** Zonder levertijd is een bestelling na twee weken oud genoeg om naar te vragen. */
const OUD_NA_DAGEN = 14;
const getal = (n: number) => n.toLocaleString('nl-NL', { maximumFractionDigits: 2 });

const maat = (n: number, unit: string) => `${getal(n)} ${unit === 'stuk' && n !== 1 ? 'stuks' : unit}`.trim();

/** "1 krat (24)" of "3 kg". Zo staat het op het blad, in de klaargezette bestelling en in de mail. */
export const hoeveelVan = (i: Pick<VoorstelItem, 'pack_label' | 'qty_ordered' | 'unit'>) => i.pack_label ?? maat(i.qty_ordered, i.unit);

function waarom(i: VoorstelItem): string | null {
    const week = i.verkocht_per_week ? `Verkocht: ${maat(i.verkocht_per_week, i.unit)} per week` : null;
    /* Komt het aantal uit de verkoop, dan staat de verkoop al in de uitleg. */
    if (i.uitleg) return [i.uitleg, i.herkomst === 'verkoop' ? null : week].filter(Boolean).join('. ');
    if (i.herkomst !== 'recepten') return null;
    const deel = (woord: string, n: number | null | undefined) => (n ? `${woord} ${maat(n, i.unit)}` : null);
    return [
        deel('nodig voor het werk', i.reserved_buffered_qty), deel('altijd in huis', i.par_level),
        i.mist?.includes('voorraad') ? `nog nooit geteld, gerekend met ${maat(i.current_stock ?? 0, i.unit)}` : `er ligt ${maat(i.current_stock ?? 0, i.unit)}`,
        deel('onderweg', i.in_flight_qty),
    ].filter(Boolean).join(' · ');
}

const zelfde = (a: readonly BladRegelKort[], b: readonly BladRegelKort[]) => {
    const plat = (r: readonly BladRegelKort[]) => r.map((x) => `${x.naam}|${x.hoeveel}`).sort().join('\n');
    return plat(a) === plat(b);
};

function naarLijst({ plek, href }: (typeof PLEKKEN)[number], items: VoorstelItem[], klaar: KlaarRij | undefined): BladLijst {
    const regels = items.map((i): BladRegel => ({ naam: i.naam, hoeveel: hoeveelVan(i), waarom: waarom(i), mist: [...(i.mist ?? [])] }));
    return {
        plek, href, regels,
        totaalCents: items.reduce((s, i) => s + (i.price_unknown ? 0 : Math.round(i.est_total_eur * 100)), 0),
        zonderPrijs: items.filter((i) => i.price_unknown).length,
        klaar: klaar ? { id: klaar.id, anders: !zelfde(klaar.regels, regels) } : null,
    };
}

/** Wanneer een verstuurde bestelling binnenkomt; zonder levertijd weten we het niet. */
export const verwachteDag = (sentAt: string, levertijd: number | null) => (levertijd === null ? null : plusDagen(amsterdamDag(new Date(sentAt)), levertijd));

const watOntbreekt = (l: LeverancierRij) => [
    ...(l.email?.trim() ? [] : ['e-mailadres']), ...(leesBesteltijd(l.order_cutoff) ? [] : ['besteldag']), ...(l.lead_time_days === null ? ['levertijd'] : []),
];

/* ── Welke levering hoort bij welke bestelling ─────────────────────────── */

/* Er is geen eigen kolom voor; het antwoord staat in de notitie van de bestelling. */
export const leveringTeken = (id: string, ja: boolean) => `${ja ? 'kantoorlevering' : 'niet-levering'}:${id}`;
export const gekoppeldeLeveringen = (notities: readonly (string | null | undefined)[]) =>
    new Set(notities.flatMap((n) => [...(n ?? '').matchAll(/kantoorlevering:([0-9a-f-]{36})/g)].map((m) => m[1])));

/** De eerste levering van deze leverancier die na het bestellen geboekt is en nog nergens bij hoort. */
export function leveringBij(o: Pick<VerstuurdRij, 'leverancier_id' | 'sent_at' | 'notitie'>, leveringen: readonly LeveringRij[], gekoppeld: ReadonlySet<string> = new Set()): LeveringRij | null {
    if (o.leverancier_id === null || !o.sent_at) return null;
    const na = Date.parse(o.sent_at);
    return leveringen
        .filter((l) => l.leverancier_id === o.leverancier_id && l.geboekt_at && Date.parse(l.geboekt_at) > na && !gekoppeld.has(l.id) && !(o.notitie ?? '').includes(leveringTeken(l.id, false)))
        .sort((a, b) => Date.parse(a.geboekt_at!) - Date.parse(b.geboekt_at!))[0] ?? null;
}

/* ── Het blad ──────────────────────────────────────────────────────────── */

export function bouwBestelblad(b: BladBron): Bestelblad {
    const opId = new Map(b.leveranciers.map((l) => [l.id, l]));
    const van = (id: number | null) => (id === null ? undefined : opId.get(id));
    const contact = (l: LeverancierRij | undefined) => ({ email: l?.email?.trim() || null, telefoon: l?.tel?.trim() || null });
    const klaar = b.klaar ?? [];
    const perLev = new Map<number | null, BladVoorstel>();
    const vraagBij = (v: VerstuurdRij) => leveringBij(v, b.leveringen ?? [], b.gekoppeld);
    /* Tot hij zegt of die levering deze bestelling is, telt hij mee in de voorraad én als onderweg. */
    const teLaag = new Set(b.verstuurd.filter(vraagBij).map((v) => v.leverancier_id));
    for (const p of PLEKKEN) {
        for (const r of b[p.plek]) {
            if (!r.items.length) continue;
            const l = van(r.leverancier_id);
            const tijd = leesBesteltijd(l?.order_cutoff);
            const v = perLev.get(r.leverancier_id) ?? {
                id: r.leverancier_id, naam: r.leverancier_id === null ? 'Nog geen leverancier gekozen' : l?.naam ?? r.leverancier_naam,
                ...contact(l), tijd, sluiting: tijd && volgendeSluiting(tijd, b.vandaag, b.klok), lijsten: [], ontbreekt: l ? watOntbreekt(l) : [],
                ...(teLaag.has(r.leverancier_id) ? { teLaag: true } : {}),
            };
            v.lijsten.push(naarLijst(p, r.items, klaar.find((k) => k.leverancier_id !== null && k.leverancier_id === r.leverancier_id && k.plek === p.plek)));
            perLev.set(r.leverancier_id, v);
        }
    }
    const wanneer = (v: BladVoorstel) => (v.sluiting ? `${v.sluiting.dag} ${v.sluiting.tijd ?? '24:00'}` : '9999');
    const vast = (l: LeverancierRij) => Boolean(l.order_cutoff || l.voorkeur_rang || b.vaak.get(l.id));
    const zonder = new Map<number | null, Bestelblad['zonderAantal'][number]>();
    for (const z of b.zonderAantal ?? []) {
        const g = zonder.get(z.leverancier_id) ?? { id: z.leverancier_id, naam: van(z.leverancier_id)?.naam ?? 'Nog geen leverancier gekozen', producten: [] };
        g.producten.push({ naam: z.naam, plek: z.plek ?? 'winkel', uitleg: z.uitleg, mist: [...z.mist] });
        zonder.set(z.leverancier_id, g);
    }
    const opNaam = (x: { id: number | null; naam: string }, y: { id: number | null; naam: string }) => Number(x.id === null) - Number(y.id === null) || x.naam.localeCompare(y.naam, 'nl');
    return {
        voorstellen: [...perLev.values()].sort((x, y) => wanneer(x).localeCompare(wanneer(y)) || opNaam(x, y)),
        klaar: klaar.map((k): BladKlaar => {
            const nu = perLev.get(k.leverancier_id)?.lijsten.find((l) => l.plek === k.plek)?.regels ?? [];
            const stand = !nu.length ? 'niets' : zelfde(k.regels, nu) ? 'klopt' : 'anders';
            const vers = (naam: string) => nu.find((r) => r.naam === naam);
            return {
                ...k, naam: van(k.leverancier_id)?.naam ?? 'Onbekende leverancier', ...contact(van(k.leverancier_id)), stand,
                regels: k.regels.map((r) => ({ ...r, nu: stand !== 'anders' || vers(r.naam)?.hoeveel === r.hoeveel ? null : vers(r.naam)?.hoeveel ?? 'niets' })),
                erbij: stand === 'anders' ? nu.filter((r) => !k.regels.some((x) => x.naam === r.naam)).map(({ naam, hoeveel }) => ({ naam, hoeveel })) : [],
            };
        }),
        onderweg: b.verstuurd.filter((v) => v.sent_at).map((v): BladOnderweg => {
            const l = van(v.leverancier_id), verstuurd = amsterdamDag(new Date(v.sent_at!)), verwacht = verwachteDag(v.sent_at!, l?.lead_time_days ?? null);
            const levering = vraagBij(v);
            return {
                id: v.id, naam: l?.naam ?? 'Onbekende leverancier', verstuurd, verwacht, regels: v.regels, plek: v.plek ?? 'keuken',
                oud: (verwacht ?? plusDagen(verstuurd, OUD_NA_DAGEN)) < b.vandaag, deels: (v.binnen ?? 0) > 0,
                levering: levering && { id: levering.id, dag: amsterdamDag(new Date(levering.geboekt_at!)) },
            };
        }),
        leveranciers: b.leveranciers.map((l) => ({ rij: l, n: b.vaak.get(l.id) ?? 0 }))
            .sort((x, y) => Number(vast(y.rij)) - Number(vast(x.rij)) || Number(Boolean(y.rij.order_cutoff)) - Number(Boolean(x.rij.order_cutoff)) || y.n - x.n || (x.rij.voorkeur_rang ?? 99) - (y.rij.voorkeur_rang ?? 99) || x.rij.naam.localeCompare(y.rij.naam, 'nl'))
            .map(({ rij: l }) => ({ id: l.id, naam: l.naam, soort: l.type ?? '', ...contact(l), tijd: leesBesteltijd(l.order_cutoff), levertijd: l.lead_time_days, vast: vast(l), ontbreekt: watOntbreekt(l) })),
        zonderAantal: [...zonder.values()].map((g) => ({ ...g, producten: g.producten.sort((x, y) => x.naam.localeCompare(y.naam, 'nl')) })).sort(opNaam),
        winkelproducten: b.winkelproducten, metMinimum: b.metMinimum, ongekoppeld: b.ongekoppeld,
        decemberTelt: (b.vandaag.slice(5) >= '12-01' || b.vandaag.slice(5) <= '01-28') && b.winkel.some((r) => r.items.some((i) => i.herkomst === 'verkoop')),
    };
}
