/**
 * Elings (elingscraftbeer.shop, een Shopify-winkel): de bestelbevestiging lezen
 * en per bier de productgegevens ophalen — titel, foto (op wit),
 * Elings-artikelnummer, brouwerij en stijl. Openbaar, zonder inlog.
 *
 * De barcode (EAN) halen we bewust NIET op (besluit 20 dec 2026): Mathijs
 * koppelt barcodes zelf door te scannen bij het uitpakken. Het barcodevak
 * blijft leeg tot zijn scan.
 *
 * Gekozen 20 dec 2026 (Mathijs): niet zelf fotograferen, de agent haalt het
 * product bij de leverancier op. De bestelbevestiging is het startsein, want de
 * namen daarin zijn precies de titels in de Elings-winkel.
 *
 * Rustig met hun winkel: alleen opzoeken wat besteld is, één verzoek tegelijk.
 */

export const ELINGS_WINKEL = 'https://elingscraftbeer.shop';

export interface Bestelregel {
    naam: string;
    dozen: number;
    stuksPerDoos: number;
    inhoudCl: number;
    /** Prijs van de hele regel zoals in de mail (alle dozen). */
    totaalCents: number;
}

/** Herkent de bestelbevestiging van de Elings-webshop (niet de factuur of de "onderweg"-mail). */
export function isElingsBestelbevestiging(vanEmail: string | null, onderwerp: string | null): boolean {
    return /@elingscraftbeerdrinks\.nl$/i.test(vanEmail ?? '') && /^Bestelbevestiging\b/i.test(onderwerp ?? '');
}

/**
 * Leest het besteloverzicht uit de platte tekst:
 *   "In The Steep - DDH Strata × 1" / "12×44CL" / "€49,35"
 */
export function leesBestelbevestiging(tekst: string): Bestelregel[] {
    const start = tekst.search(/Besteloverzicht/i);
    const eind = tekst.search(/\n\s*Subtotaal/i);
    const deel = tekst.slice(start < 0 ? 0 : start, eind < 0 ? undefined : eind);
    const regels = deel.split('\n').map((r) => r.trim()).filter((r) => r && !/^-+$/.test(r) && !/^Besteloverzicht$/i.test(r));
    const uit: Bestelregel[] = [];
    for (let i = 0; i < regels.length; i++) {
        const kop = regels[i].match(/^(.+?)\s*[×x]\s*(\d+)$/);
        if (!kop) continue;
        const pak = (regels[i + 1] ?? '').match(/^(\d+)\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*CL$/i);
        const prijs = (regels[i + 2] ?? '').match(/^€\s*([\d.]+,\d{2})$/);
        if (!pak || !prijs) continue;
        uit.push({
            naam: kop[1].trim(),
            dozen: Number(kop[2]),
            stuksPerDoos: Number(pak[1]),
            inhoudCl: Number(pak[2].replace(',', '.')),
            totaalCents: Math.round(Number(prijs[1].replace(/\./g, '').replace(',', '.')) * 100),
        });
        i += 2;
    }
    return uit;
}

/** Inkoopprijs per stuk, excl. btw (de webshop toont prijzen excl. btw). */
export function stukprijsCents(r: Bestelregel): number {
    return Math.round(r.totaalCents / (r.dozen * r.stuksPerDoos));
}

export interface ElingsProduct {
    titel: string;
    brouwerij: string;
    stijl: string | null;
    artikelnr: string | null;
    fotoUrl: string | null;
    verpakking: 'blik' | 'fles' | 'fust' | null;
    handle: string;
}

type Haal = (url: string) => Promise<unknown>;

const sleutel = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Zoekt een bier op bij Elings. Alleen een titel die precies past telt
 * ("In the Steep" is een ander bier dan "In The Steep - DDH Strata").
 * Bij twijfel null: dan vraagt de agent het aan Mathijs.
 */
export async function zoekBijElings(naam: string, haal: Haal, opties: { inhoudCl?: number } = {}): Promise<ElingsProduct | null> {
    const q = encodeURIComponent(naam);
    const zoek = (await haal(`${ELINGS_WINKEL}/search/suggest.json?q=${q}&resources[type]=product&resources[limit]=10`)) as {
        resources?: { results?: { products?: { title: string; handle: string }[] } };
    };
    const kandidaten = (zoek?.resources?.results?.products ?? []).filter((p) => sleutel(p.title) === sleutel(naam));
    // zelfde naam in meer maten (33 en 44 cl): kies op inhoud uit de bestelling
    const opMaat = opties.inhoudCl
        ? kandidaten.filter((p) => new RegExp(`x${opties.inhoudCl}cl`, 'i').test(p.handle))
        : kandidaten;
    const keuze = opMaat.length === 1 ? opMaat[0] : kandidaten.length === 1 ? kandidaten[0] : null;
    if (!keuze) return null;

    const p = (await haal(`${ELINGS_WINKEL}/products/${keuze.handle}.js`)) as {
        title: string; vendor: string; tags?: string[]; images?: string[]; handle: string;
        variants?: { sku?: string | null }[];
    };
    if (!p?.title) return null;
    const v = p.variants?.[0];
    const foto = p.images?.[0] ?? null;
    return {
        titel: p.title,
        brouwerij: p.vendor,
        stijl: p.tags?.[0] ?? null,
        artikelnr: v?.sku ?? null,
        fotoUrl: foto ? (foto.startsWith('//') ? `https:${foto}` : foto) : null,
        verpakking: /-blik-/i.test(p.handle) ? 'blik' : /-fles-/i.test(p.handle) ? 'fles' : /-fust-/i.test(p.handle) ? 'fust' : null,
        handle: p.handle,
    };
}

/** Echte fetch voor de server: JSON, met een korte pauze tussen verzoeken. */
export function elingsFetch(pauzeMs = 400): Haal {
    let laatst = 0;
    return async (url: string) => {
        const wacht = laatst + pauzeMs - Date.now();
        if (wacht > 0) await new Promise((r) => setTimeout(r, wacht));
        laatst = Date.now();
        const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'HopBites-BBQArchitect/1.0 (inkoop; info@hop-bites.nl)' } });
        if (!res.ok) throw new Error(`Elings ${res.status} op ${new URL(url).pathname}`);
        return res.json();
    };
}
