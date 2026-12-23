/**
 * Ingetikte bedragen aan de kassa ("open ingave"): hoeveel van de winkelomzet
 * heeft geen artikel, en welke bedragen komen steeds terug. Zuiver: krijgt
 * rijen, geeft getallen. Laden doet ./ingetiktLaden.ts.
 *
 * Regels
 *  - Omzet = alleen verkoopregels van afgeronde winkelbonnen. Betalingen,
 *    statiegeld en het restbedrag van een webshoporder zijn geen omzet, ook
 *    niet als ze op dezelfde bon staan.
 *  - Een verkochte cadeaubon is geld dat verplaatst, geen omzet. Staat zo'n bon
 *    als verkoopregel op de kassabon, dan telt hij hier nergens mee en staat
 *    hij apart, zodat iemand hem kan nakijken.
 *  - Een retour (tegenbon) gaat van de bedragen af, maar telt niet als keer.
 *  - Onbekend is nooit nul: zonder omzet geen percentage, en zonder geladen
 *    artikelen geen uitspraak over "geen artikel met deze prijs".
 *  - Een artikel met dezelfde prijs is een mogelijkheid, nooit een bewijs.
 */

export interface KassaRegelRij {
    bon_id: string;
    /** JJJJ-MM-DD, de dag waarop de kassa open was. */
    bedrijfsdag: string;
    bonsoort: string;
    status: string;
    kanaal: string;
    soort: string;
    naam: string | null;
    prijs_bron: string | null;
    artikel_id: string | null;
    aantal: number | null;
    stuk_cents: number | null;
    bedrag_cents: number;
    /** De btw-tarieven op de regel. */
    btw_pct: number[];
}

export interface KassaArtikelRij {
    naam: string;
    prijs_cents: number | null;
    actief: boolean;
    kanalen: string[];
    verkoop_per: string | null;
}

export interface IngetiktBedrag {
    stuk_cents: number;
    /** Hoe vaak ingetikt (regels, zonder retouren). */
    keer: number;
    stuks: number;
    /** Op hoeveel verschillende dagen. */
    dagen: number;
    laatst: string;
    /** Netto, na retouren. */
    cents: number;
    /** Kassa-artikelen die nu deze prijs hebben; null als ze niet geladen zijn. */
    artikelen: string[] | null;
}

export interface IngetiktWeek {
    /** De maandag van de week. */
    maandag: string;
    omzet_cents: number;
    ingetikt_cents: number;
    /** 0–100 (niet afgerond), of null als het niet te berekenen is. */
    aandeel: number | null;
    /** Is er in deze week iets verkocht of teruggenomen dat meetelt? */
    verkocht: boolean;
    loopt: boolean;
}

export interface Ingetikt {
    /** Alle verkoopregels in de periode, ook wat hieronder apart staat. Nul = er is echt niets binnen. */
    gezien: number;
    omzet_cents: number;
    ingetikt_cents: number;
    aandeel: number | null;
    regels: number;
    regels_ingetikt: number;
    bonnen: number;
    bonnen_ingetikt: number;
    /** Ingetikte regels per btw-tarief, meeste eerst. */
    btw: { pct: number; keer: number }[];
    bedragen: IngetiktBedrag[];
    weken: IngetiktWeek[];
    /** Verkocht als cadeaubon: geen omzet, telt nergens mee. */
    cadeaubonnen: { keer: number; cents: number; dagen: string[] };
    /** Verkoopregels waarvan niet te zien is hoe de prijs er kwam. Wel omzet. */
    herkomst_onbekend: { keer: number; cents: number };
    /** Ingetikt, maar zonder prijs per stuk: niet bij een bedrag in te delen. */
    zonder_stukprijs: { keer: number; cents: number };
    /** Verkoop op een evenement: hoort niet bij de winkel. */
    evenement: { keer: number; cents: number };
}

export const PERIODES = [
    { id: '1', weken: 1, label: 'Deze week' },
    { id: '4', weken: 4, label: '4 weken' },
    { id: '13', weken: 13, label: '13 weken' },
] as const;
export type PeriodeId = (typeof PERIODES)[number]['id'];

export function geldigePeriode(ruw: string | string[] | undefined): (typeof PERIODES)[number] {
    return PERIODES.find((p) => p.id === ruw) ?? PERIODES[1];
}

function dagErbij(datum: string, n: number): string {
    const d = new Date(`${datum}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/** De maandag van de week waar deze dag in valt. */
export function maandagVan(datum: string): string {
    const dag = new Date(`${datum}T12:00:00Z`).getUTCDay();
    return dagErbij(datum, -((dag + 6) % 7));
}

/** De maandagen van de laatste n weken, oudste eerst; de lopende week telt mee. */
export function wekenTot(vandaag: string, n: number): string[] {
    const nu = maandagVan(vandaag);
    return Array.from({ length: n }, (_, i) => dagErbij(nu, -7 * (n - 1 - i)));
}

/**
 * Aan de naam te zien een cadeaubon: "Kadobon 25 euro", "25 euro cadeaubon",
 * "Cadeaukaart". Niet: een pakket mét een cadeaubon, of een doosje ervoor.
 * Een cadeaubon die als kaal bedrag is ingetikt, is niet te herkennen.
 */
export function isCadeaubon(naam: string | null): boolean {
    const n = naam ?? '';
    if (/\b(met|voor)\b|doos|papier|envelop|pakket/i.test(n)) return false;
    return /((cadeau|kadeau|kado|cado)[\s-]*(bon(nen|netjes?)?|kaart(en)?)|gift[\s-]*cards?|(tegoed|waarde|diner)[\s-]*bon(nen)?)\b/i.test(n);
}

/** Het aandeel (0–100, niet afgerond). Null als retouren het onzinnig maken: dan zegt het niets. */
function procent(deel: number, geheel: number): number | null {
    if (geheel <= 0 || deel < 0 || deel > geheel) return null;
    return (deel / geheel) * 100;
}

/** "59%". Bijna niets of bijna alles wordt nooit 0% of 100%; onbekend is een streepje. */
export function aandeelTekst(aandeel: number | null): string {
    if (aandeel === null) return '—';
    if (aandeel > 0 && aandeel < 1) return '< 1%';
    if (aandeel > 99 && aandeel < 100) return '> 99%';
    return `${Math.round(aandeel)}%`;
}

export function telIngetikt(
    rijen: readonly KassaRegelRij[],
    artikelen: readonly KassaArtikelRij[] | null,
    weken: readonly string[],
    vandaag: string,
): Ingetikt {
    const uit: Ingetikt = {
        gezien: 0, omzet_cents: 0, ingetikt_cents: 0, aandeel: null, regels: 0, regels_ingetikt: 0, bonnen: 0, bonnen_ingetikt: 0,
        btw: [], bedragen: [], weken: [],
        cadeaubonnen: { keer: 0, cents: 0, dagen: [] },
        herkomst_onbekend: { keer: 0, cents: 0 },
        zonder_stukprijs: { keer: 0, cents: 0 },
        evenement: { keer: 0, cents: 0 },
    };

    const opPrijs = new Map<number, string[]>();
    for (const a of artikelen ?? []) {
        if (!a.actief || a.prijs_cents == null || a.verkoop_per === 'kg' || !a.kanalen.includes('toonbank')) continue;
        opPrijs.set(a.prijs_cents, [...(opPrijs.get(a.prijs_cents) ?? []), a.naam]);
    }

    const perWeek = new Map(weken.map((m) => [m, { omzet: 0, ingetikt: 0, verkocht: false }]));
    const perBedrag = new Map<number, { keer: number; stuks: number; dagen: Set<string>; cents: number }>();
    const btw = new Map<number, number>();
    const bonnen = new Set<string>();
    const bonnenIngetikt = new Set<string>();
    const cadeauDagen = new Set<string>();

    for (const r of rijen) {
        if (r.soort !== 'verkoop' || r.status !== 'afgerond') continue;
        const week = perWeek.get(maandagVan(r.bedrijfsdag));
        if (!week) continue;
        uit.gezien += 1;
        /* Een retour is een regel van een tegenbon: hij gaat van het geld af, maar is geen verkoop erbij. */
        const keer = r.bonsoort === 'tegenbon' ? 0 : 1;

        if (r.kanaal !== 'winkel') { uit.evenement.keer += keer; uit.evenement.cents += r.bedrag_cents; continue; }
        if (isCadeaubon(r.naam)) {
            uit.cadeaubonnen.keer += keer;
            uit.cadeaubonnen.cents += r.bedrag_cents;
            cadeauDagen.add(r.bedrijfsdag);
            continue;
        }

        uit.omzet_cents += r.bedrag_cents;
        uit.regels += keer;
        week.omzet += r.bedrag_cents;
        week.verkocht = true;
        if (keer) bonnen.add(r.bon_id);

        if (r.prijs_bron !== 'open_prijs') {
            if (!r.prijs_bron && !r.artikel_id) { uit.herkomst_onbekend.keer += keer; uit.herkomst_onbekend.cents += r.bedrag_cents; }
            continue;
        }

        uit.ingetikt_cents += r.bedrag_cents;
        uit.regels_ingetikt += keer;
        week.ingetikt += r.bedrag_cents;
        if (keer) {
            bonnenIngetikt.add(r.bon_id);
            for (const pct of new Set(r.btw_pct)) btw.set(pct, (btw.get(pct) ?? 0) + 1);
        }

        if (r.stuk_cents == null) { uit.zonder_stukprijs.keer += keer; uit.zonder_stukprijs.cents += r.bedrag_cents; continue; }
        const b = perBedrag.get(r.stuk_cents) ?? { keer: 0, stuks: 0, dagen: new Set<string>(), cents: 0 };
        b.keer += keer;
        b.cents += r.bedrag_cents;
        if (keer) { b.stuks += r.aantal ?? 1; b.dagen.add(r.bedrijfsdag); }
        perBedrag.set(r.stuk_cents, b);
    }

    uit.aandeel = procent(uit.ingetikt_cents, uit.omzet_cents);
    uit.bonnen = bonnen.size;
    uit.bonnen_ingetikt = bonnenIngetikt.size;
    uit.cadeaubonnen.dagen = [...cadeauDagen].sort();
    uit.btw = [...btw].map(([pct, keer]) => ({ pct, keer })).sort((a, b) => b.keer - a.keer || b.pct - a.pct);

    uit.bedragen = [...perBedrag]
        /* Alleen een retour en geen verkoop in deze periode: geen terugkerend bedrag. */
        .filter(([, b]) => b.keer > 0)
        .map(([stuk_cents, b]) => ({
            stuk_cents, keer: b.keer, stuks: b.stuks, dagen: b.dagen.size, laatst: [...b.dagen].sort().at(-1)!, cents: b.cents,
            artikelen: artikelen === null ? null : [...(opPrijs.get(stuk_cents) ?? [])].sort((x, y) => x.localeCompare(y, 'nl')),
        }))
        .sort((a, b) => b.keer - a.keer || b.cents - a.cents || a.stuk_cents - b.stuk_cents);

    /* Weken van vóór de eerste verkoop zeggen niets: die vallen weg. Een lege week ertussen blijft staan. */
    const nu = maandagVan(vandaag);
    const eerste = weken.findIndex((m) => perWeek.get(m)!.verkocht);
    uit.weken = (eerste < 0 ? [] : weken.slice(eerste)).map((maandag) => {
        const w = perWeek.get(maandag)!;
        return { maandag, omzet_cents: w.omzet, ingetikt_cents: w.ingetikt, aandeel: procent(w.ingetikt, w.omzet), verkocht: w.verkocht, loopt: maandag === nu };
    });
    return uit;
}
