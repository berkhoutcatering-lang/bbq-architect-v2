/**
 * Inkoopcijfers: wat je per leverancier en maand uitgeeft, welke prijzen veranderden en wat je per product
 * overhoudt. Alles komt uit bonnen en productprijzen die er al zijn. Wat onbekend is telt nooit als nul mee.
 */
import { margeVan } from '@/lib/kantoor/ontvangst/prijsrekenaar';
import { leverancierSleutel, type Artikel, type Bon, type InkoopProduct } from './bonregels';

/* ── Per leverancier en maand ── */

export interface LeverancierRij { sleutel: string; naam: string; maanden: number[]; cents: number; bonnen: number; zonderBedrag: number }

/** Een bon waarvan de bedragen niet kunnen kloppen. Alleen melden: het kantoor past nooit zelf een bon aan. */
export interface BonNakijken { bonId: number; datum: string; naam: string; netto: number | null; btw: number | null; totaal: number | null; wat: 'geen-netto' | 'telt-niet-op' }
export interface Uitgaven { rijen: LeverancierRij[]; maandtotaal: number[]; zonderBedrag: number; zonderDatum: number; /** Nieuwste eerst. */ nakijken: BonNakijken[] }
/** Afronden per btw-soort scheelt hooguit een paar cent. */
const SPELING = 0.055;

function watKloptNiet(b: Bon): BonNakijken['wat'] | null {
    /* Nul zonder btw terwijl er wel iets betaald is: dan is het bedrag niet gelezen. */
    if (b.netto === null || (b.netto === 0 && (b.totaal ?? 0) !== 0)) return 'geen-netto';
    if (b.totaal === null || b.btw === null || b.btw === undefined) return null;
    return Math.abs(b.netto + b.btw - b.totaal) > SPELING ? 'telt-niet-op' : null;
}

/** De laatste `aantal` maanden tot en met die van vandaag, oudste eerst: "2026-12". */
export function maandenTot(vandaag: string, aantal: number): string[] {
    const j = Number(vandaag.slice(0, 4)), m = Number(vandaag.slice(5, 7)) - 1;
    return Array.from({ length: aantal }, (_, i) => new Date(Date.UTC(j, m - (aantal - 1 - i), 1)).toISOString().slice(0, 7));
}

export function perLeverancier(bonnen: Bon[], leveranciers: Map<number, string>, maanden: string[]): Uitgaven {
    const plek = new Map(maanden.map((m, i) => [m, i]));
    const uit = new Map<string, LeverancierRij>();
    const maandtotaal = maanden.map(() => 0);
    const nakijken: BonNakijken[] = [];
    let zonderBedrag = 0, zonderDatum = 0;
    for (const b of bonnen) {
        if (!b.datum) { zonderDatum++; continue; }
        const i = plek.get(b.datum.slice(0, 7));
        if (i === undefined) continue;
        const sleutel = leverancierSleutel(b.leverancier_id, b.winkel);
        const rij = uit.get(sleutel) ?? { sleutel, naam: (b.leverancier_id !== null ? leveranciers.get(b.leverancier_id) : null) ?? b.winkel ?? 'Leverancier onbekend', maanden: maanden.map(() => 0), cents: 0, bonnen: 0, zonderBedrag: 0 };
        rij.bonnen++;
        const wat = watKloptNiet(b);
        if (wat) nakijken.push({ bonId: b.id, datum: b.datum, naam: rij.naam, netto: b.netto, btw: b.btw ?? null, totaal: b.totaal, wat });
        if (wat === 'geen-netto') { rij.zonderBedrag++; zonderBedrag++; } else {
            const c = Math.round(b.netto! * 100);
            rij.maanden[i] += c; rij.cents += c; maandtotaal[i] += c;
        }
        uit.set(sleutel, rij);
    }
    return { rijen: [...uit.values()].sort((a, b) => b.cents - a.cents || a.naam.localeCompare(b.naam, 'nl')), maandtotaal, zonderBedrag, zonderDatum, nakijken: nakijken.sort((a, b) => b.datum.localeCompare(a.datum) || b.bonId - a.bonId) };
}

/* ── Prijzen die veranderden ── */

export interface Prijswijziging { sleutel: string; naam: string; leverancier: string | null; per: 'stuk' | 'kg'; van: number; naar: number; pct: number; vanDatum: string; naarDatum: string; bonId: number; /** Zo groot dat het waarschijnlijk een andere verpakking of soort is. */ vreemd: boolean }

/** De nieuwste prijs naast de laatste die anders was. Alleen als beide op dezelfde manier geteld zijn. */
export function prijswijzigingen(artikelen: Artikel[], sinds: string): Prijswijziging[] {
    const uit: Prijswijziging[] = [];
    for (const a of artikelen) {
        /* Twee onbekende leveranciers zijn niet per se dezelfde. */
        if (a.leverancier === null) continue;
        const goed = a.momenten.flatMap((m) => ('reden' in m.prijs ? [] : [{ ...m, prijs: m.prijs }]));
        const nu = goed[0];
        if (!nu || nu.datum < sinds) continue;
        const toen = goed.find((m) => m.datum < nu.datum && m.prijs.per === nu.prijs.per && Math.round(m.prijs.cents) !== Math.round(nu.prijs.cents));
        if (!toen) continue;
        const pct = ((nu.prijs.cents - toen.prijs.cents) / toen.prijs.cents) * 100;
        if (Math.abs(pct) < 1) continue;
        uit.push({ sleutel: a.sleutel, naam: a.naam, leverancier: a.leverancier, per: nu.prijs.per, van: Math.round(toen.prijs.cents), naar: Math.round(nu.prijs.cents), pct: Math.round(pct * 10) / 10, vanDatum: toen.datum, naarDatum: nu.datum, bonId: nu.bonId, vreemd: pct > 100 || pct < -50 });
    }
    return uit.sort((a, b) => b.pct - a.pct);
}

/* ── Wat je overhoudt per product ── */

export interface Margerij { id: string; naam: string; type: string; inkoop: number; verkoop: number; prijsPer: number; eenheid: string; /** 0–1, zonder btw. */ marge: number }
export interface Marges { rijen: Margerij[]; zonderInkoop: number; zonderVerkoop: number; zonderBtw: number }

/** Laagste marge eerst. Ontbreekt er iets, dan staat het product alleen in de telling. */
export function marges(producten: InkoopProduct[]): Marges {
    const uit: Marges = { rijen: [], zonderInkoop: 0, zonderVerkoop: 0, zonderBtw: 0 };
    for (const p of producten) {
        if (p.inkoop_excl_cents === null) { uit.zonderInkoop++; continue; }
        if (!p.winkelprijs_incl_cents) { uit.zonderVerkoop++; continue; }
        if (p.btw_pct === null) { uit.zonderBtw++; continue; }
        uit.rijen.push({ id: p.id, naam: p.naam, type: p.type, inkoop: p.inkoop_excl_cents, verkoop: p.winkelprijs_incl_cents, prijsPer: p.prijs_per, eenheid: p.eenheid, marge: margeVan(p.inkoop_excl_cents, p.winkelprijs_incl_cents, p.btw_pct) });
    }
    uit.rijen.sort((a, b) => a.marge - b.marge || a.naam.localeCompare(b.naam, 'nl'));
    return uit;
}
