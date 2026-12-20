/**
 * Kassamaker, Sitemaker en Bierkaartmaker (alle drie software).
 *
 * Elk maakt uit een klaar paspoort precies de velden die later in de echte
 * tabel komen, maar schrijft ze nergens heen: het concept gaat naar
 * kantoor_concepten. Pas na jouw akkoord zet een latere stap ze om.
 *
 * - Kassa: winkel_producten + winkel_artikelen. Kanalen leeg en niet actief:
 *   zelfs als iemand het concept per ongeluk wegschrijft, staat het niet op
 *   de Toonbank. De barcode blijft leeg tot jouw scan.
 * - Site: de paginavelden van winkel_producten met pagina_status 'concept'.
 *   De proefkaart van de site (palet met moutig en body) blijft leeg: die
 *   assen staan niet in het paspoort, en we gokken niet.
 * - Bierkaart: voor de bierbibliotheek van de Experience-app (vorm v0, tot
 *   we hun formaat zien). De proefopdracht komt uit vaste zinnen per smaak.
 */
import { klaar, maakSlug, ontbreekt, SMAAK_ASSEN, type ContentPaspoort, type SmaakAs } from './paspoort';

export class Overgeslagen extends Error {
    constructor(public maker: string, public vakjes: string[]) {
        super(`${maker}: vakjes niet klaar: ${vakjes.join(', ')}`);
    }
}

function eis(p: ContentPaspoort, maker: Parameters<typeof ontbreekt>[1]) {
    const mist = ontbreekt(p, maker);
    if (mist.length) throw new Overgeslagen(maker, mist);
}

/** Zo heten bieren in de winkel: "Brouwerij · Bier" (zie drankketen.zoekProduct). */
export const winkelNaam = (p: ContentPaspoort) => `${klaar(p.brouwerij)} · ${klaar(p.naam)}`;
export const bierSlug = (p: ContentPaspoort) => maakSlug(klaar(p.brouwerij)!, klaar(p.naam)!);

// ---------------------------------------------------------------- kassa

export interface KassaConcept {
    product: {
        naam: string;
        type: 'bier';
        eenheid: 'stuk';
        prijs_per: 1;
        winkelprijs_incl_cents: number;
        btw_pct: number;
        alcohol: boolean;
        alcohol_pct: number | null;
        statiegeld_cents: number;
        ean: null;
        slug: string;
        foto_pad: string;
    };
    artikel: {
        slug: string;
        naam: string;
        eenheid: 'per stuk';
        prijs_cents: number;
        btw_pct: number;
        /** Leeg tot jouw akkoord; daarna ['toonbank'] (en 'webshop' als de site live gaat). */
        kanalen: [];
        voorstel_kanalen: ['toonbank'];
        toonbank_groep: 'Bier';
        actief: false;
    };
}

export function maakKassa(p: ContentPaspoort): KassaConcept {
    eis(p, 'kassa');
    const prijs = klaar(p.prijsCents)!, btw = klaar(p.btwPct)!, alc = klaar(p.alcoholPct);
    const slug = bierSlug(p), naam = winkelNaam(p);
    return {
        product: {
            naam, type: 'bier', eenheid: 'stuk', prijs_per: 1,
            winkelprijs_incl_cents: prijs, btw_pct: btw,
            // Alcoholvrij tot en met 0,5 %; onbekend telt als alcohol (18+ aan de kassa).
            alcohol: alc === null ? true : alc > 0.5,
            alcohol_pct: alc,
            statiegeld_cents: klaar(p.statiegeldCents)!,
            ean: null, slug, foto_pad: klaar(p.foto)!.pad,
        },
        artikel: {
            slug, naam, eenheid: 'per stuk', prijs_cents: prijs, btw_pct: btw,
            kanalen: [], voorstel_kanalen: ['toonbank'], toonbank_groep: 'Bier', actief: false,
        },
    };
}

// ---------------------------------------------------------------- site

export interface SiteConcept {
    slug: string;
    naam: string;
    omschrijving: string;
    lekker_bij: string;
    alcohol_pct: number;
    kenmerken: {
        brouwerij: string;
        stijl: string;
        verpakking: { soort: 'fles' | 'blik'; cl: number } | null;
        proefkaart: null;
    };
    foto_pad: string;
    pagina_status: 'concept';
    bronnen: { veld: string; url: string }[];
}

export function maakSite(p: ContentPaspoort): SiteConcept {
    eis(p, 'site');
    const verpakking = klaar(p.verpakking);
    const bronnen = (['alcoholPct', 'stijl', 'smaaktekst', 'combinatie'] as const)
        .map((v) => ({ veld: v, url: p[v].bron ?? '' }))
        .filter((b) => /^https?:\/\//.test(b.url));
    return {
        slug: bierSlug(p),
        naam: winkelNaam(p),
        omschrijving: klaar(p.smaaktekst)!,
        lekker_bij: klaar(p.combinatie)!,
        alcohol_pct: klaar(p.alcoholPct)!,
        kenmerken: {
            brouwerij: klaar(p.brouwerij)!,
            stijl: klaar(p.stijl)!,
            verpakking: verpakking ? { soort: verpakking, cl: klaar(p.inhoudCl)! } : null,
            proefkaart: null,
        },
        foto_pad: klaar(p.foto)!.pad,
        pagina_status: 'concept',
        bronnen,
    };
}

// ---------------------------------------------------------------- bierkaart

/** Vaste proefopdracht per sterkste smaak. Code, geen AI: altijd hetzelfde. */
const OPDRACHT: Record<SmaakAs, string> = {
    bitter: 'Neem een slok en tel tot vijf: waar blijft de bitter hangen, voor of achter op je tong?',
    fruitig: 'Ruik eerst, dan pas proeven. Welk fruit herken je: tropisch, rood of citrus?',
    zuur: 'Let op je kaken na de eerste slok. Is het zuur fris als citroen of zacht als yoghurt?',
    geroosterd: 'Zoek de branding: proef je koffie, cacao of eerder geroosterd brood?',
    zoet: 'Proef het zoet: is het karamel, honing of gedroogd fruit zoals rozijn?',
    kruidig: 'Adem door je neus uit na een slok. Proef je peper, kruidnagel of iets anders?',
};

export interface Bierkaart {
    versie: 'v0';
    slug: string;
    naam: string;
    brouwerij: string;
    stijl: string;
    alcohol_pct: number | null;
    inhoud_cl: number | null;
    smaak: Record<SmaakAs, number>;
    smaaktekst: string;
    /** Het Hop & Bites-cijfer, zoals jij het vastzette. */
    cijfer: number;
    proefopdracht: string;
    lekker_bij: string | null;
    foto_pad: string | null;
}

export function sterksteSmaak(smaak: Record<SmaakAs, number>): SmaakAs {
    // Bij gelijke stand wint de eerste as in de vaste volgorde: altijd hetzelfde antwoord.
    return SMAAK_ASSEN.reduce((best, as) => (smaak[as] > smaak[best] ? as : best), SMAAK_ASSEN[0]);
}

export function maakBierkaart(p: ContentPaspoort): Bierkaart {
    eis(p, 'bierkaart');
    const smaak = klaar(p.smaak)!;
    return {
        versie: 'v0',
        slug: bierSlug(p),
        naam: klaar(p.naam)!,
        brouwerij: klaar(p.brouwerij)!,
        stijl: klaar(p.stijl)!,
        alcohol_pct: klaar(p.alcoholPct),
        inhoud_cl: klaar(p.inhoudCl),
        smaak,
        smaaktekst: klaar(p.smaaktekst)!,
        cijfer: klaar(p.cijfer)!,
        proefopdracht: OPDRACHT[sterksteSmaak(smaak)],
        lekker_bij: klaar(p.combinatie),
        foto_pad: klaar(p.foto)?.pad ?? null,
    };
}
