/**
 * Voorraad aan, V2 — de afhaaltas van de website wordt ook een winkelorder.
 * Opdracht: docs/OPDRACHT-BBQ-ARCHITECT-VOORRAAD-AAN.md §3 V2 · Plan: docs/voorraad-bouwplan.md §6.2.
 *
 * De site stuurt de afhaaltas als lead (`event_type` "Afhaaltas · betalen bij
 * afhalen") naar /api/public-lead-form/{slug}. Daar komt nu een gestructureerd
 * veld `afhaaltas` bij:
 *
 *   { regels: [{ slug, aantal, datum }], ophaler, opmerking, totaalCenten }
 *
 * Staat de voorraad aan (er is in de winkel iets geboekt: een scan, sticker of telling), dan wordt het ook een
 * winkelorder zoals Bestelling invoeren: betalen bij afhalen, en dus een
 * reservering tot het klaarzetten. Hier het rekenwerk, zuiver:
 *
 *   - de prijzen komen uit BBQ Architect, nooit uit het verzoek (de route is
 *     openbaar); rekent de site iets anders, dan zegt de opmerking dat;
 *   - de slug van de site wijst naar een artikel via website_slug (of de slug
 *     zelf); kent BBQ Architect het artikel niet, staat het uit, staat het niet
 *     open voor de website of heeft het geen prijs, dan komt het als regel zonder prijs in de order en krijgt
 *     Mathijs een melding; de Kerst-Box en de geschenkpakketten doen niet mee
 *     (die hebben hun eigen weg);
 *   - een regel zonder dag krijgt de eerste dag van de aanvraag;
 *   - wat er niet vrij is, wordt geweigerd met de naam en zonder aantal.
 */
import { z } from 'zod';
import { BTW_TARIEVEN, bouwHandmatig, OP_MAAT_SLUG, PRIJS_VOLGT_NAAM, type HandmatigeBronnen, type HandmatigeRegel, type InvoerRegel } from './handmatig';
import { dagInWoorden, type Artikel } from './rekenen';
import type { PakjesProduct, VrijProduct } from './vrij';

/** De lead is een afhaaltas als het type zo begint ("Afhaaltas · betalen bij afhalen"). */
export const AFHAALTAS_TYPE = /^afhaaltas\b/i;

/** Momentgroepen die niet via de afhaaltas gaan: die hebben hun eigen weg (Kerst-route, geschenkpakketten). */
export const NIET_IN_AFHAALTAS: readonly string[] = ['kerst-box', 'geschenkpakket'];

const Datum = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const AfhaaltasSchema = z.object({
    regels: z.array(z.object({
        slug: z.string().trim().min(1).max(80),
        aantal: z.number().int().min(1).max(500),
        /** De afhaaldag die de klant koos; null = geen dag nodig (krijgt de eerste dag van de aanvraag). */
        datum: Datum.nullable().default(null),
    })).min(1).max(40),
    ophaler: z.string().trim().max(80).default(''),
    opmerking: z.string().trim().max(2000).default(''),
    /** Wat de site de klant liet zien; alleen om een verschil te melden, nooit om mee te rekenen. */
    totaalCenten: z.number().int().min(0).max(10_000_000).nullable().default(null),
});
export type Afhaaltas = z.infer<typeof AfhaaltasSchema>;

/** De afhaaltas uit een lead, of null (geen afhaaltas, of een vorm die niet klopt: dan alleen de lead, zoals altijd). */
export function leesAfhaaltas(l: { event_type?: string | null; afhaaltas?: unknown }): Afhaaltas | null {
    if (l.afhaaltas == null || !AFHAALTAS_TYPE.test((l.event_type ?? '').trim())) return null;
    const p = AfhaaltasSchema.safeParse(l.afhaaltas);
    return p.success ? p.data : null;
}

export interface AfhaaltasRegel extends HandmatigeRegel {
    /** De afhaaldag van deze regel (JJJJ-MM-DD). */
    datum: string;
}

export interface AfhaaltasPlan {
    regels: AfhaaltasRegel[];
    subtotaalCenten: number;
    btwCenten: Record<string, number>;
    /** De vroegste afhaaldag: het moment van de order als geheel. */
    eersteDag: string;
    /** Wat Mathijs nog moet nakijken (geen prijs, uit, niet gekoppeld of niet open voor de website). Leeg = alles klopt. */
    nakijken: string[];
}

export type AfhaaltasUitkomst = { ok: true; plan: AfhaaltasPlan } | { ok: false; reden: string };

/**
 * Het artikel achter een slug van de website: eerst website_slug (de kassa-
 * import gaf slugs met een achtervoegsel), dan de slug zelf — behalve als een
 * ander artikel die slug als website_slug heeft.
 */
export function artikelVoorSiteSlug<T extends Pick<Artikel, 'slug' | 'website_slug'>>(artikelen: readonly T[], siteSlug: string): T | undefined {
    return artikelen.find((x) => x.website_slug === siteSlug)
        ?? artikelen.find((x) => x.slug === siteSlug && !artikelen.some((y) => y !== x && y.website_slug === siteSlug));
}

/** Hoeveel van het kassa-artikel één eenheid op de site is; 1 als er niets (geldigs) staat. */
export function siteFactor(a: Pick<Artikel, 'website_factor'>): number {
    const f = Number(a.website_factor ?? 1);
    return Number.isFinite(f) && f > 0 ? f : 1;
}

/** Hoeveel onderdeel er bij één eenheid op de site hoort. Een kiloartikel telt zijn onderdeel per gram: 0,1 kilo = 100 gram. */
export function voorraadFactor(a: Pick<Artikel, 'website_factor' | 'verkoop_per'>): number {
    return siteFactor(a) * (a.verkoop_per === 'kg' ? 1000 : 1);
}

const euro = (c: number) => (c / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
const getal = (n: number) => n.toLocaleString('nl-NL', { maximumFractionDigits: 3 });
const rond = (n: number) => Math.round(n * 1000) / 1000;

/** De eenheid op de orderregel, zoals de site hem verkocht. */
function siteEenheid(art: Artikel): string {
    const f = siteFactor(art);
    if (f === 1) return art.eenheid;
    if (art.verkoop_per === 'kg') return `per ${getal(f * 1000)} gram`;
    return `per ${getal(f)} × ${art.eenheid.replace(/^per\s+/i, '')}`;
}

/** "marmelade-abrikoos" → "Marmelade abrikoos": het enige wat we van een onbekend artikel weten. */
function naamUitSlug(slug: string): string {
    const t = slug.replace(/-+/g, ' ').trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
}

const SITE_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Van de afhaaltas naar orderregels in centen, met de prijzen van BBQ
 * Architect. Een artikel dat hier niet (goed) staat houdt de bestelling niet
 * tegen: het wordt een regel op maat zonder prijs en komt op `nakijken`. De
 * prijs van de site nemen we niet over, want de route is openbaar. Een reden
 * als het echt niet kan; dan blijft het bij de lead.
 */
export function planAfhaaltas(a: Afhaaltas, bron: HandmatigeBronnen): AfhaaltasUitkomst {
    const redenen: string[] = [];
    const nakijken: string[] = [];
    const heeftOpMaat = bron.artikelen.some((x) => x.slug === OP_MAAT_SLUG && x.actief);
    /* Per regel het kassa-artikel, en of hij als regel op maat gaat (met de toelichting). */
    const gevonden: { art: Artikel | undefined; opMaat: { naam: string; toelichting: string } | null }[] = [];
    for (const r of a.regels) {
        const art = artikelVoorSiteSlug(bron.artikelen, r.slug);
        if (art?.moment_groep && NIET_IN_AFHAALTAS.includes(art.moment_groep)) {
            redenen.push(`${art.naam} gaat niet via de afhaaltas, maar via zijn eigen bestelweg.`);
            continue;
        }
        let opMaat: { naam: string; toelichting: string } | null = null;
        if (!art) {
            if (!heeftOpMaat || !SITE_SLUG.test(r.slug)) { redenen.push(`Het artikel "${r.slug}" bestaat niet in BBQ Architect.`); continue; }
            opMaat = { naam: naamUitSlug(r.slug), toelichting: `Besteld op de website als "${r.slug}", maar nog niet gekoppeld in BBQ Architect. Kijk prijs, btw en 18+ na; tot dan vraagt de kassa om de leeftijd.` };
            nakijken.push(`${opMaat.naam} is nog niet gekoppeld: vul de prijs in en kijk btw en 18+ na.`);
        } else if (art.slug === OP_MAAT_SLUG) {
            redenen.push(`Het artikel "${r.slug}" is niet te bestellen.`);
            continue;
        } else if (!art.actief || art.prijs_cents == null || (!art.publiek && !art.website_slug)) {
            /* Niet open voor de website: geen reservering en geen "is op" naar buiten, want de route is openbaar. */
            const waarom = !art.actief ? 'staat uit' : art.prijs_cents == null ? 'heeft geen prijs' : 'staat niet open voor de website';
            const kassa = art.prijs_cents == null ? '' : ` Aan de kassa: ${euro(Math.round(art.prijs_cents * siteFactor(art)))} ${siteEenheid(art)}.`;
            if (!heeftOpMaat) { redenen.push(`${art.naam} ${waarom} (Webshop → Artikelen).`); continue; }
            /* Bij een factor ook de eenheid in de naam: het prijsveld vraagt de prijs per site-eenheid. */
            opMaat = { naam: siteFactor(art) === 1 ? art.naam : `${art.naam} (${siteEenheid(art)})`, toelichting: `Besteld op de website, maar het artikel ${waarom} in BBQ Architect.${kassa} Kijk de prijs na.` };
            nakijken.push(`${art.naam} ${waarom}: vul de prijs in.${kassa}`);
        }
        gevonden.push({ art, opMaat });
    }
    if (redenen.length) return { ok: false, reden: [...new Set(redenen)].join(' ') };

    const dagen = a.regels.map((r) => r.datum).filter((d): d is string => !!d).sort();
    const eersteDag = dagen[0];
    if (!eersteDag) return { ok: false, reden: 'De aanvraag heeft geen afhaaldag.' };

    /* Eén eenheid op de site is `factor` keer het kassa-artikel (per 4, een bakje
       van ± 500 g = 5 × per 100 gram, 100 gram = 0,1 kilo). De prijs per
       site-eenheid is de kassaprijs maal de factor; de onderdelen gaan mee. */
    const invoer = a.regels.map((r, i): InvoerRegel => {
        const { art, opMaat } = gevonden[i]!;
        if (opMaat) {
            const btwPct = BTW_TARIEVEN.find((t) => t === art?.btw_pct) ?? 9;
            return { soort: 'op-maat', naam: opMaat.naam + PRIJS_VOLGT_NAAM, toelichting: opMaat.toelichting, aantal: r.aantal, stukCenten: null, btwPct };
        }
        const f = siteFactor(art!);
        return { soort: 'artikel', slug: art!.slug, aantal: r.aantal, stukCenten: f === 1 ? null : Math.round(art!.prijs_cents! * f), toelichting: '' };
    });
    const uit = bouwHandmatig({ regels: invoer }, bron);
    if (uit.ok === false) return { ok: false, reden: uit.fouten.join(' ') };
    const regels = uit.plan.regels.map((r, i) => {
        const { art, opMaat } = gevonden[i]!;
        const datum = a.regels[i]!.datum ?? eersteDag;
        /* Van een onbekend artikel weten we niet of het 18+ is: dan wel, tot Mathijs het nakijkt. */
        if (opMaat) return { ...r, datum, alcohol: art ? Boolean(art.alcohol) : true };
        const f = voorraadFactor(art!);
        const eenheid = siteEenheid(art!);
        /* De schermen en de kassa tonen alleen naam en aantal: "3× Oude kaas" zegt dan niet dat het 300 gram is. */
        const naam = art!.verkoop_per === 'kg' ? `${r.naam} (${eenheid})` : r.naam;
        return { ...r, naam, datum, eenheid, componenten: r.componenten.map((c) => ({ ...c, hoeveelheid: rond(c.hoeveelheid * f) })) };
    });
    return { ok: true, plan: { regels, subtotaalCenten: uit.plan.subtotaalCenten, btwCenten: uit.plan.btwCenten, eersteDag, nakijken: [...new Set(nakijken)] } };
}

/**
 * Wat er niet vrij is (V3: de order weigert wat op is). Per product telt alles
 * uit de tas samen; een product dat niet wordt bijgehouden doet niet mee. Een
 * product dat per pakje wordt geteld (Veerbeek) is op als er geen pakje meer
 * ligt; meer kan er niet van gezegd worden (een pakje heeft geen gram).
 * Eén zin per artikel, met de naam en zonder aantal: het aantal is voor
 * Mathijs, niet voor de klant. Leeg = alles kan.
 */
export function afhaaltasTekort(
    regels: readonly Pick<HandmatigeRegel, 'naam' | 'componenten'>[],
    vrij: readonly VrijProduct[],
    pakjes: readonly PakjesProduct[] = [],
): string[] {
    const stand = new Map(vrij.filter((v) => v.bijgehouden && v.vrij != null).map((v) => [v.product_id, v.vrij as number]));
    const perPakje = new Map(pakjes.map((p) => [p.product_id, p.op_voorraad]));
    const nodig = new Map<string, number>();
    for (const r of regels) {
        for (const c of r.componenten) {
            if (!c.product_id || !stand.has(c.product_id)) continue;
            nodig.set(c.product_id, (nodig.get(c.product_id) ?? 0) + Number(c.hoeveelheid));
        }
    }
    const zinnen: string[] = [];
    for (const r of regels) {
        let op = false;
        let teWeinig = false;
        for (const c of r.componenten) {
            if (!c.product_id) continue;
            if (stand.has(c.product_id)) {
                const v = stand.get(c.product_id)!;
                if (v < (nodig.get(c.product_id) ?? 0) - 1e-9) {
                    if (v <= 0) op = true;
                    else teWeinig = true;
                }
            } else if (perPakje.has(c.product_id) && perPakje.get(c.product_id)! <= 0) {
                op = true;
            }
        }
        if (op) zinnen.push(`${r.naam} is even op. Haal het uit je afhaaltas.`);
        else if (teWeinig) zinnen.push(`Zoveel ${r.naam} hebben we nu niet. Neem er minder, of bel ons.`);
    }
    return [...new Set(zinnen)];
}

/** De opmerking op de order: waar hij vandaan kwam, wie ophaalt, wat de klant schreef, en een prijsverschil als dat er is. */
export function afhaaltasOpmerking(a: Afhaaltas, plan: Pick<AfhaaltasPlan, 'regels' | 'subtotaalCenten'>): string {
    const dagen = [...new Set(plan.regels.map((r) => r.datum))].sort();
    /* De opmerking blijft staan als de prijs er is: hier alleen wat dan nog waar is. Wat nog open staat, staat bij de regel. */
    const zonderPrijs = plan.regels.some((r) => r.prijs_volgt);
    const regels = [
        'Afhaaltas via de website, betalen bij afhalen.',
        dagen.length > 1 ? `Afhaaldagen: ${dagen.map(dagInWoorden).join(', ')}.` : null,
        a.ophaler ? `Haalt op: ${a.ophaler}.` : null,
        a.opmerking ? `Opmerking van de klant: ${a.opmerking}` : null,
        zonderPrijs
            ? `Bij het bestellen was niet elke prijs bekend.${a.totaalCenten != null ? ` De site rekende voor alles samen ${euro(a.totaalCenten)}.` : ''}`
            : null,
        !zonderPrijs && a.totaalCenten != null && a.totaalCenten !== plan.subtotaalCenten
            ? `Let op: de site rekende ${euro(a.totaalCenten)}, BBQ Architect ${euro(plan.subtotaalCenten)}. De kassa vraagt ${euro(plan.subtotaalCenten)}; kijk de prijs na.`
            : null,
    ];
    return regels.filter(Boolean).join('\n');
}
