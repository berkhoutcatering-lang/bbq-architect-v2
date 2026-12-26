/**
 * Het bestelblad van de kamer Bestellen: per leverancier wat het kantoor
 * voorstelt en wanneer het weg moet. Puur. Het voorstel zelf komt uit dezelfde
 * rekenregels als /inkoop en de bestellijst van de winkel; nakijken en
 * versturen gebeurt daar. Hier wordt niets verstuurd.
 */
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import { leesBesteltijd, volgendeSluiting, type Besteltijd, type Sluiting } from './besteltijd';

interface VoorstelItem { naam: string; qty_ordered: number; unit: string; pack_label: string | null; est_total_eur: number; price_unknown: boolean }
export interface VoorstelRij { leverancier_id: number | null; leverancier_naam: string; items: VoorstelItem[] }
export interface LeverancierRij { id: number; naam: string; type: string | null; email: string | null; tel: string | null; lead_time_days: number | null; order_cutoff: string | null; voorkeur_rang: number | null }
export interface VerstuurdRij { id: string; leverancier_id: number | null; sent_at: string | null; regels: number }

export interface BladBron {
    keuken: VoorstelRij[]; winkel: VoorstelRij[]; leveranciers: LeverancierRij[]; verstuurd: VerstuurdRij[];
    /** Hoe vaak er de laatste maanden iets gekocht is, per leverancier. */
    vaak: ReadonlyMap<number, number>;
    winkelproducten: number; metMinimum: number;
    /** Ingrediënten uit de recepten die nog aan geen product gekoppeld zijn. */
    ongekoppeld: number;
    vandaag: string; klok: string;
}

export interface BladLijst { plek: 'keuken' | 'winkel'; href: string; regels: { naam: string; hoeveel: string }[]; totaalCents: number; zonderPrijs: number }
export interface BladVoorstel { id: number | null; naam: string; email: string | null; telefoon: string | null; tijd: Besteltijd | null; sluiting: Sluiting | null; lijsten: BladLijst[] }
export interface BladLeverancier { id: number; naam: string; soort: string; email: string | null; telefoon: string | null; tijd: Besteltijd | null; levertijd: number | null; /** Hier koop je echt, of je vulde al een besteltijd in. */ vast: boolean }
export interface Bestelblad {
    voorstellen: BladVoorstel[];
    onderweg: { id: string; naam: string; verstuurd: string; /** null = de levertijd is niet bekend. */ verwacht: string | null; regels: number }[];
    leveranciers: BladLeverancier[];
    winkelproducten: number; metMinimum: number;
    /** Zoveel ingrediënten zijn niet gekoppeld; wat daarvoor nodig is, staat niet in de voorstellen. */
    ongekoppeld: number;
}

const PLEKKEN = [{ plek: 'keuken', href: '/inkoop' }, { plek: 'winkel', href: '/winkel/bestellijst' }] as const;
const getal = (n: number) => n.toLocaleString('nl-NL', { maximumFractionDigits: 2 });

function naarLijst({ plek, href }: (typeof PLEKKEN)[number], items: VoorstelItem[]): BladLijst {
    return {
        plek, href,
        regels: items.map((i) => ({ naam: i.naam, hoeveel: i.pack_label ?? `${getal(i.qty_ordered)} ${i.unit}`.trim() })),
        totaalCents: items.reduce((s, i) => s + (i.price_unknown ? 0 : Math.round(i.est_total_eur * 100)), 0),
        zonderPrijs: items.filter((i) => i.price_unknown).length,
    };
}

/** Wanneer een verstuurde bestelling binnenkomt; zonder levertijd weten we het niet. */
export const verwachteDag = (sentAt: string, levertijd: number | null) => (levertijd === null ? null : plusDagen(amsterdamDag(new Date(sentAt)), levertijd));

export function bouwBestelblad(b: BladBron): Bestelblad {
    const opId = new Map(b.leveranciers.map((l) => [l.id, l]));
    const perLev = new Map<number | null, BladVoorstel>();
    for (const p of PLEKKEN) {
        for (const r of b[p.plek]) {
            if (!r.items.length) continue;
            const l = r.leverancier_id === null ? undefined : opId.get(r.leverancier_id);
            const tijd = leesBesteltijd(l?.order_cutoff);
            const v = perLev.get(r.leverancier_id) ?? {
                id: r.leverancier_id, naam: r.leverancier_id === null ? 'Nog geen leverancier gekozen' : l?.naam ?? r.leverancier_naam,
                email: l?.email?.trim() || null, telefoon: l?.tel?.trim() || null, tijd, sluiting: tijd && volgendeSluiting(tijd, b.vandaag, b.klok), lijsten: [],
            };
            v.lijsten.push(naarLijst(p, r.items));
            perLev.set(r.leverancier_id, v);
        }
    }
    const wanneer = (v: BladVoorstel) => (v.sluiting ? `${v.sluiting.dag} ${v.sluiting.tijd ?? '24:00'}` : '9999');
    const vast = (l: LeverancierRij) => Boolean(l.order_cutoff || l.voorkeur_rang || b.vaak.get(l.id));
    return {
        voorstellen: [...perLev.values()].sort((x, y) => wanneer(x).localeCompare(wanneer(y)) || Number(x.id === null) - Number(y.id === null) || x.naam.localeCompare(y.naam, 'nl')),
        onderweg: b.verstuurd.filter((v) => v.sent_at).map((v) => {
            const l = v.leverancier_id === null ? undefined : opId.get(v.leverancier_id);
            return { id: v.id, naam: l?.naam ?? 'Onbekende leverancier', verstuurd: amsterdamDag(new Date(v.sent_at!)), verwacht: verwachteDag(v.sent_at!, l?.lead_time_days ?? null), regels: v.regels };
        }),
        leveranciers: b.leveranciers.map((l) => ({ rij: l, n: b.vaak.get(l.id) ?? 0 }))
            .sort((x, y) => Number(Boolean(y.rij.order_cutoff)) - Number(Boolean(x.rij.order_cutoff)) || y.n - x.n || (x.rij.voorkeur_rang ?? 99) - (y.rij.voorkeur_rang ?? 99) || x.rij.naam.localeCompare(y.rij.naam, 'nl'))
            .map(({ rij: l }) => ({ id: l.id, naam: l.naam, soort: l.type ?? '', email: l.email?.trim() || null, telefoon: l.tel?.trim() || null, tijd: leesBesteltijd(l.order_cutoff), levertijd: l.lead_time_days, vast: vast(l) })),
        winkelproducten: b.winkelproducten, metMinimum: b.metMinimum, ongekoppeld: b.ongekoppeld,
    };
}
