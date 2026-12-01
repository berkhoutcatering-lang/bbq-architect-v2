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
 *     zelf); alleen actieve artikelen die publiek of zo gekoppeld zijn; de Kerst-Box en de
 *     geschenkpakketten doen niet mee (die hebben hun eigen weg);
 *   - een regel zonder dag krijgt de eerste dag van de aanvraag;
 *   - wat er niet vrij is, wordt geweigerd met de naam en zonder aantal.
 */
import { z } from 'zod';
import { bouwHandmatig, type HandmatigeBronnen, type HandmatigeRegel } from './handmatig';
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
}

export type AfhaaltasUitkomst = { ok: true; plan: AfhaaltasPlan } | { ok: false; reden: string };

/**
 * Van de afhaaltas naar orderregels in centen, met de prijzen van BBQ
 * Architect. Een reden als het niet kan; dan blijft het bij de lead.
 */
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

const getal = (n: number) => n.toLocaleString('nl-NL', { maximumFractionDigits: 3 });

export function planAfhaaltas(a: Afhaaltas, bron: HandmatigeBronnen): AfhaaltasUitkomst {
    const redenen: string[] = [];
    const kassa: (Artikel | undefined)[] = [];
    for (const r of a.regels) {
        const art = artikelVoorSiteSlug(bron.artikelen, r.slug);
        kassa.push(art);
        if (!art) { redenen.push(`Het artikel "${r.slug}" bestaat niet in BBQ Architect.`); continue; }
        if (art.moment_groep && NIET_IN_AFHAALTAS.includes(art.moment_groep)) {
            redenen.push(`${art.naam} gaat niet via de afhaaltas, maar via zijn eigen bestelweg.`);
            continue;
        }
        /* Publiek, of uitdrukkelijk gekoppeld aan een slug van de website. */
        if (!art.publiek && !art.website_slug) redenen.push(`${art.naam} staat niet open voor de website (Webshop → Artikelen).`);
    }
    if (redenen.length) return { ok: false, reden: [...new Set(redenen)].join(' ') };

    const dagen = a.regels.map((r) => r.datum).filter((d): d is string => !!d).sort();
    const eersteDag = dagen[0];
    if (!eersteDag) return { ok: false, reden: 'De aanvraag heeft geen afhaaldag.' };

    /* Eén eenheid op de site is `factor` keer het kassa-artikel (per 4, een bakje
       van ± 500 g = 5 × per 100 gram). De prijs per site-eenheid is de kassaprijs
       maal de factor; de onderdelen gaan maal de factor mee. */
    const fouten: string[] = [];
    const invoer = a.regels.map((r, i) => {
        const art = kassa[i]!;
        const f = siteFactor(art);
        if (f !== 1 && art.prijs_cents == null) fouten.push(`${art.naam} heeft nog geen prijs.`);
        return { soort: 'artikel' as const, slug: art.slug, aantal: r.aantal, stukCenten: f === 1 || art.prijs_cents == null ? null : Math.round(art.prijs_cents * f), toelichting: '' };
    });
    if (fouten.length) return { ok: false, reden: [...new Set(fouten)].join(' ') };
    const uit = bouwHandmatig({ regels: invoer }, bron);
    if (uit.ok === false) return { ok: false, reden: uit.fouten.join(' ') };
    const regels = uit.plan.regels.map((r, i) => {
        const art = kassa[i]!;
        const f = siteFactor(art);
        const datum = a.regels[i]!.datum ?? eersteDag;
        if (f === 1) return { ...r, datum };
        return {
            ...r,
            datum,
            eenheid: `per ${getal(f)} × ${art.eenheid.replace(/^per\s+/i, '')}`,
            componenten: r.componenten.map((c) => ({ ...c, hoeveelheid: Math.round(c.hoeveelheid * f * 1000) / 1000 })),
        };
    });
    return { ok: true, plan: { regels, subtotaalCenten: uit.plan.subtotaalCenten, btwCenten: uit.plan.btwCenten, eersteDag } };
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

const euro = (c: number) => (c / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });

/** De opmerking op de order: waar hij vandaan kwam, wie ophaalt, wat de klant schreef, en een prijsverschil als dat er is. */
export function afhaaltasOpmerking(a: Afhaaltas, plan: Pick<AfhaaltasPlan, 'regels' | 'subtotaalCenten'>): string {
    const dagen = [...new Set(plan.regels.map((r) => r.datum))].sort();
    const regels = [
        'Afhaaltas via de website, betalen bij afhalen.',
        dagen.length > 1 ? `Afhaaldagen: ${dagen.map(dagInWoorden).join(', ')}.` : null,
        a.ophaler ? `Haalt op: ${a.ophaler}.` : null,
        a.opmerking ? `Opmerking van de klant: ${a.opmerking}` : null,
        a.totaalCenten != null && a.totaalCenten !== plan.subtotaalCenten
            ? `Let op: de site rekende ${euro(a.totaalCenten)}, BBQ Architect ${euro(plan.subtotaalCenten)}. De kassa vraagt ${euro(plan.subtotaalCenten)}; kijk de prijs na.`
            : null,
    ];
    return regels.filter(Boolean).join('\n');
}
