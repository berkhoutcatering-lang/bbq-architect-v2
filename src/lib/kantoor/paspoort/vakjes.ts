/**
 * Het productpaspoort (chat 4, 20 dec 2026): alle vakjes van één product,
 * elk met de status leeg, concept of klaar. Zuiver: geen database.
 *
 * Regels:
 *  - Niet gevonden = leeg, met een melding. Nooit gokken.
 *  - Een concept blijft in het paspoort. Alleen "klaar" (jouw klik) mag later
 *    naar winkel_producten, en dan nog pas als jij "naar de winkel" kiest.
 *  - Allergenen, barcode, het Hop & Bites-cijfer en je proefnotitie vul jij.
 *    AI kan daar niets zetten (hier, en in de database: PP001).
 *  - Geen Untappd: geen vakje, en een Untappd-link telt nooit als bron (PP002).
 */

export type VakjeStatus = 'leeg' | 'concept' | 'klaar';
export type Door = 'code' | 'claude' | 'jij';

export interface Bron { url: string; titel: string }

export interface Vakje<T = unknown> {
    status: VakjeStatus;
    waarde?: T | null;
    door?: Door;
    op?: string;
    bron?: Bron | null;
    /** Waarom het leeg is, of waar je op moet letten. */
    melding?: string | null;
    /** Wat een agent meegeeft voor de volgende (bv. de tekst van de brouwer). Nooit een feit op zich. */
    extra?: Record<string, unknown> | null;
    /** Jij keurde het concept goed (de waarde zelf kwam van code of Claude). */
    goedgekeurdDoor?: 'jij';
}

export type Groep = 'Inkoop' | 'Product' | 'Studio' | 'Content' | 'Jij';

export interface VakjeDef {
    key: string;
    label: string;
    groep: Groep;
    /** Welke klus het vult. */
    wie: string;
    /** Alleen Mathijs mag het vullen (geen AI, geen code). */
    alleenJij?: boolean;
    /** Telt mee voor "paspoort van Product volledig" (het doel van chat 4). */
    product?: boolean;
}

export const VAKJES: readonly VakjeDef[] = [
    { key: 'naam', label: 'Naam', groep: 'Inkoop', wie: 'Artikelmatcher' },
    { key: 'brouwerij', label: 'Brouwerij', groep: 'Inkoop', wie: 'Artikelmatcher' },
    { key: 'verpakking', label: 'Verpakking', groep: 'Inkoop', wie: 'Artikelmatcher' },
    { key: 'inkoopprijs', label: 'Inkoopprijs', groep: 'Inkoop', wie: 'Factuurlezer' },
    { key: 'statiegeld', label: 'Statiegeld', groep: 'Inkoop', wie: 'Factuurlezer' },
    { key: 'verkoopprijs', label: 'Verkoopprijs', groep: 'Inkoop', wie: 'Prijsrekenaar' },

    { key: 'alcohol', label: 'Alcohol (%)', groep: 'Product', wie: 'Feitenzoeker', product: true },
    { key: 'stijl', label: 'Stijl', groep: 'Product', wie: 'Feitenzoeker', product: true },
    { key: 'inhoud_cl', label: 'Inhoud (cl)', groep: 'Product', wie: 'Feitenzoeker', product: true },
    { key: 'smaakprofiel', label: 'Smaakprofiel (stippen)', groep: 'Product', wie: 'Smaakschrijver', product: true },
    { key: 'smaaktekst', label: 'Smaaktekst', groep: 'Product', wie: 'Smaakschrijver', product: true },
    { key: 'combinatie', label: 'Combinatie met eigen vlees', groep: 'Product', wie: 'Combinatiemaker', product: true },
    { key: 'cijfervoorstel', label: 'Voorstel cijfer', groep: 'Product', wie: 'Cijfervoorsteller', product: true },

    { key: 'proefnotitie', label: 'Jouw proefnotitie', groep: 'Jij', wie: 'Jij', alleenJij: true, product: true },
    { key: 'hb_cijfer', label: 'Hop & Bites-cijfer', groep: 'Jij', wie: 'Jij', alleenJij: true, product: true },
    { key: 'allergenen', label: 'Allergenen', groep: 'Jij', wie: 'Jij', alleenJij: true, product: true },
    { key: 'barcode', label: 'Barcode', groep: 'Jij', wie: 'Jij (scan bij uitpakken)', alleenJij: true },

    { key: 'bronfoto', label: 'Bronfoto', groep: 'Studio', wie: 'Bronvastlegger' },
    { key: 'foto', label: 'Productfoto', groep: 'Studio', wie: 'Studio' },

    { key: 'kassa_artikel', label: 'Kassa-artikel', groep: 'Content', wie: 'Kassamaker' },
    { key: 'sitepagina', label: 'Sitepagina', groep: 'Content', wie: 'Sitemaker' },
    { key: 'schapkaartje', label: 'Schapkaartje', groep: 'Content', wie: 'Kaartjesmaker' },
    { key: 'bierkaart', label: 'Bierkaart (Experience-app)', groep: 'Content', wie: 'Bierkaartmaker' },
    { key: 'quizvragen', label: 'Quizvragen', groep: 'Content', wie: 'Quizmaker' },
    { key: 'socialconcept', label: 'Socialconcept', groep: 'Content', wie: 'Postschrijver' },
] as const;

export const VAKJE_KEYS = VAKJES.map((v) => v.key);
export const ALLEEN_JIJ = VAKJES.filter((v) => v.alleenJij).map((v) => v.key);
export const PRODUCT_VAKJES = VAKJES.filter((v) => v.product).map((v) => v.key);

export type Vakjes = Record<string, Vakje>;

/** Een nieuw paspoort: elk vakje leeg. */
export function leegPaspoort(): Vakjes {
    return Object.fromEntries(VAKJE_KEYS.map((k) => [k, { status: 'leeg' } as Vakje]));
}

/** Een Untappd-link of een link die geen http(s) is, telt niet als bron. */
export function geldigeBron(b: Bron | null | undefined): b is Bron {
    if (!b || typeof b.url !== 'string') return false;
    try {
        const u = new URL(b.url);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
        return !/(^|\.)untappd\./i.test(u.hostname);
    } catch {
        return false;
    }
}

export class PaspoortFout extends Error {}

/**
 * Zet één vakje. Hier zitten de regels:
 *  - alleen bekende vakjes;
 *  - een vakje van jou vult alleen jij (ook geen concept van AI);
 *  - op klaar zetten mag alleen jij;
 *  - AI of code zet een waarde alleen als concept;
 *  - geen waarde = leeg.
 */
export function zetVakje(vakjes: Vakjes, key: string, nieuw: Omit<Vakje, 'op'>, nu: Date = new Date()): Vakjes {
    const def = VAKJES.find((v) => v.key === key);
    if (!def) throw new PaspoortFout(`onbekend vakje: ${key}`);
    const door = nieuw.door ?? 'code';
    if (def.alleenJij && door !== 'jij' && nieuw.status !== 'leeg') throw new PaspoortFout(`${def.label} vul je alleen zelf`);
    if (nieuw.status === 'klaar' && door !== 'jij') throw new PaspoortFout('alleen jij zet een vakje op klaar');
    const heeftWaarde = nieuw.waarde !== undefined && nieuw.waarde !== null && nieuw.waarde !== '';
    if (nieuw.status !== 'leeg' && !heeftWaarde) throw new PaspoortFout(`${def.label}: zonder waarde blijft het leeg`);
    if (nieuw.bron && !geldigeBron(nieuw.bron)) throw new PaspoortFout(`${def.label}: deze bron telt niet`);
    const vakje: Vakje = {
        status: nieuw.status,
        waarde: nieuw.status === 'leeg' ? null : nieuw.waarde,
        door,
        op: nu.toISOString(),
        bron: nieuw.bron ?? null,
        melding: nieuw.melding ?? null,
        extra: nieuw.extra ?? null,
    };
    return { ...vakjes, [key]: vakje };
}

/**
 * Jij keurt een concept goed: zelfde waarde en bron, status klaar.
 * Een leeg vakje kun je niet goedkeuren; vul het dan zelf.
 */
export function keurGoed(vakjes: Vakjes, key: string, nu: Date = new Date()): Vakjes {
    const oud = vakjes[key];
    if (!oud || oud.status === 'leeg') throw new PaspoortFout('een leeg vakje kun je niet goedkeuren');
    return { ...vakjes, [key]: { ...oud, status: 'klaar', op: nu.toISOString(), melding: null, goedgekeurdDoor: 'jij' } };
}

/** Een AI-agent mag een vakje dat jij al op klaar zette nooit overschrijven. */
export function magAgentSchrijven(vakjes: Vakjes, key: string): boolean {
    return vakjes[key]?.status !== 'klaar' && !ALLEEN_JIJ.includes(key);
}

export interface Telling { leeg: number; concept: number; klaar: number }

export function tel(vakjes: Vakjes, keys: readonly string[] = VAKJE_KEYS): Telling {
    const t: Telling = { leeg: 0, concept: 0, klaar: 0 };
    for (const k of keys) t[(vakjes[k]?.status ?? 'leeg') as VakjeStatus]++;
    return t;
}

/** Het doel van chat 4: alle vakjes van Product plus jouw vakjes klaar. */
export function productVolledig(vakjes: Vakjes): boolean {
    return PRODUCT_VAKJES.every((k) => vakjes[k]?.status === 'klaar');
}

/** Het hele paspoort klaar: dan pas komt het als keuze op je ochtendlijst. */
export function paspoortVolledig(vakjes: Vakjes): boolean {
    return VAKJE_KEYS.every((k) => vakjes[k]?.status === 'klaar');
}

/* ── Naar de winkel ────────────────────────────────────────────────────────── */

export interface WinkelRij {
    alcohol_pct: number | string | null;
    lekker_bij: string | null;
    kenmerken: Record<string, unknown>;
    allergenen: string[] | null;
}

export interface WinkelWijziging {
    veld: string;
    oud: unknown;
    nieuw: unknown;
}

/**
 * Wat er in winkel_producten verandert als je "naar de winkel" kiest.
 * Alleen vakjes die klaar zijn. Alleen wat echt anders is.
 * Smaak en cijfer blijven in het paspoort: Content (chat 6) leest ze daar.
 */
export function naarWinkel(vakjes: Vakjes, rij: WinkelRij): { update: Record<string, unknown>; wijzigingen: WinkelWijziging[] } {
    const klaar = (k: string) => (vakjes[k]?.status === 'klaar' ? vakjes[k].waarde : undefined);
    const update: Record<string, unknown> = {};
    const wijzigingen: WinkelWijziging[] = [];
    const kenmerken = { ...(rij.kenmerken ?? {}) } as Record<string, unknown>;
    let kenmerkenAnders = false;

    const alcohol = klaar('alcohol');
    if (typeof alcohol === 'number' && Number(rij.alcohol_pct) !== alcohol) {
        update.alcohol_pct = alcohol;
        wijzigingen.push({ veld: 'alcohol_pct', oud: rij.alcohol_pct, nieuw: alcohol });
    }
    const stijl = klaar('stijl');
    if (typeof stijl === 'string' && kenmerken.stijl !== stijl) {
        wijzigingen.push({ veld: 'kenmerken.stijl', oud: kenmerken.stijl ?? null, nieuw: stijl });
        kenmerken.stijl = stijl;
        kenmerkenAnders = true;
    }
    const cl = klaar('inhoud_cl');
    const verpakking = kenmerken.verpakking as { soort?: string; cl?: number } | null | undefined;
    if (typeof cl === 'number' && verpakking?.soort && verpakking.cl !== cl) {
        wijzigingen.push({ veld: 'kenmerken.verpakking.cl', oud: verpakking.cl ?? null, nieuw: cl });
        kenmerken.verpakking = { ...verpakking, cl };
        kenmerkenAnders = true;
    }
    const combinatie = klaar('combinatie') as { tekst?: string } | undefined;
    if (combinatie?.tekst && rij.lekker_bij !== combinatie.tekst) {
        update.lekker_bij = combinatie.tekst;
        wijzigingen.push({ veld: 'lekker_bij', oud: rij.lekker_bij, nieuw: combinatie.tekst });
    }
    const allergenen = klaar('allergenen');
    if (Array.isArray(allergenen) && JSON.stringify(rij.allergenen ?? null) !== JSON.stringify(allergenen)) {
        update.allergenen = allergenen;
        wijzigingen.push({ veld: 'allergenen', oud: rij.allergenen, nieuw: allergenen });
    }
    if (kenmerkenAnders) update.kenmerken = kenmerken;
    return { update, wijzigingen };
}
