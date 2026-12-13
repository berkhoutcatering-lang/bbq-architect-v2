/**
 * Speedy System — het antwoord van de souschef lezen en nakijken.
 *
 * Los van de AI-aanroep, zodat het te testen is: wat de souschef teruggeeft
 * is tekst van buiten en wordt hier streng nagekeken. Een idee blijft alleen
 * staan als de grondstof echt bestaat; bouwstenen die niet bestaan vallen
 * eruit. Zo komt er nooit een verzonnen id in de app.
 *
 * Ook hier: wat de souschef te zien krijgt (souschefInvoer). Kostprijs en
 * marge per product rekent de code uit (rekenen.ts) en gaan als feit mee,
 * zodat hij ze niet hoeft te schatten.
 */
import { z } from 'zod';
import { kostprijs, prijsVoorMarge, STANDAARD_REGELS, type Bouwsteen, type Grondstof, type Product, type Regels, type Tak } from './rekenen';

export interface SouschefIdee {
    naam: string;
    tak: Tak;
    grondstof_id: string;
    gram_rauw: number;
    bouwstenen: { bouwsteen_id: string; aantal: number }[];
    seconden_per_stuk: number;
    prijs_incl_cents: number;
    thuis_bereiden: string;
    waarom: string;
    /** Bouwstenen die de souschef mist; die bestaan nog niet en tellen niet mee. */
    nieuwe_bouwsteen: string | null;
}

export interface SouschefBekend {
    /** Id's van de actieve grondstoffen. */
    grondstofIds: ReadonlySet<string>;
    /** Id's van de actieve bouwstenen. */
    bouwsteenIds: ReadonlySet<string>;
    /** Namen van producten die er al zijn (hoofdletters maken niet uit). */
    bestaandeNamen: Iterable<string>;
}

export type SouschefGelezen =
    | { ok: true; advies: string; ideeen: SouschefIdee[]; weggelaten: number }
    | { ok: false; fout: string };

export const MAX_IDEEEN = 6;

export const FOUT_ONLEESBAAR = 'Het antwoord van de souschef was niet leesbaar. Probeer het nog eens.';
export const FOUT_VORM = 'Het antwoord van de souschef had niet de verwachte vorm. Probeer het nog eens.';

/** De vorm die we de souschef opleggen (JSON-schema voor de AI-aanroep). */
export const SOUSCHEF_SCHEMA = {
    type: 'object',
    properties: {
        advies: { type: 'string' },
        ideeen: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    naam: { type: 'string' },
                    tak: { type: 'string', enum: ['basis', 'plus', 'smoker', 'inkoop'] },
                    grondstof_id: { type: 'string' },
                    gram_rauw: { type: 'integer' },
                    bouwstenen: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: { bouwsteen_id: { type: 'string' }, aantal: { type: 'number' } },
                            required: ['bouwsteen_id', 'aantal'],
                            additionalProperties: false,
                        },
                    },
                    seconden_per_stuk: { type: 'integer' },
                    prijs_incl_cents: { type: 'integer' },
                    thuis_bereiden: { type: 'string' },
                    waarom: { type: 'string' },
                    nieuwe_bouwsteen: { type: ['string', 'null'] },
                },
                required: ['naam', 'tak', 'grondstof_id', 'gram_rauw', 'bouwstenen', 'seconden_per_stuk', 'prijs_incl_cents', 'thuis_bereiden', 'waarom', 'nieuwe_bouwsteen'],
                additionalProperties: false,
            },
        },
    },
    required: ['advies', 'ideeen'],
    additionalProperties: false,
} as const;

const ideeSchema = z.object({
    naam: z.string().trim().min(1).max(80),
    tak: z.enum(['basis', 'plus', 'smoker', 'inkoop']),
    grondstof_id: z.string().min(1),
    gram_rauw: z.coerce.number().int().min(10).max(1000),
    bouwstenen: z.array(z.object({ bouwsteen_id: z.string().min(1), aantal: z.coerce.number().min(0.25).max(10).default(1) })).max(8).default([]),
    seconden_per_stuk: z.coerce.number().int().min(0).max(600),
    prijs_incl_cents: z.coerce.number().int().min(10).max(5000),
    thuis_bereiden: z.string().max(120).default(''),
    waarom: z.string().max(300).default(''),
    nieuwe_bouwsteen: z.string().max(80).nullable().optional().default(null),
});

const antwoordSchema = z.object({
    advies: z.string().max(2000).default(''),
    ideeen: z.array(z.unknown()).max(20).default([]),
});

/** Het JSON-object uit de tekst halen; verdraagt een markdown-hek of een zin eromheen. */
function haalJson(tekst: string): unknown {
    const begin = tekst.indexOf('{');
    const einde = tekst.lastIndexOf('}');
    if (begin < 0 || einde <= begin) throw new Error('geen JSON-object');
    return JSON.parse(tekst.slice(begin, einde + 1));
}

/**
 * Leest de tekst van de souschef en houdt alleen over wat klopt met de lijsten.
 * `weggelaten` telt de ideeën die niet door de controle kwamen.
 */
export function leesSouschefAntwoord(tekst: string, bekend: SouschefBekend): SouschefGelezen {
    let ruw: unknown;
    try {
        ruw = haalJson(tekst);
    } catch {
        return { ok: false, fout: FOUT_ONLEESBAAR };
    }
    const top = antwoordSchema.safeParse(ruw);
    if (!top.success) return { ok: false, fout: FOUT_VORM };

    const gezien = new Set([...bekend.bestaandeNamen].map((n) => n.trim().toLowerCase()));
    const ideeen: SouschefIdee[] = [];
    let weggelaten = 0;
    for (const r of top.data.ideeen) {
        const k = ideeSchema.safeParse(r);
        if (!k.success) { weggelaten++; continue; }
        const i = k.data;
        const sleutel = i.naam.toLowerCase();
        if (!bekend.grondstofIds.has(i.grondstof_id) || gezien.has(sleutel) || ideeen.length >= MAX_IDEEEN) { weggelaten++; continue; }
        gezien.add(sleutel);
        /* Eén regel per bouwsteen: dezelfde twee keer telt samen. */
        const perBouwsteen = new Map<string, number>();
        for (const b of i.bouwstenen) {
            if (bekend.bouwsteenIds.has(b.bouwsteen_id)) perBouwsteen.set(b.bouwsteen_id, Math.min(10, (perBouwsteen.get(b.bouwsteen_id) ?? 0) + b.aantal));
        }
        ideeen.push({
            naam: i.naam,
            tak: i.tak,
            grondstof_id: i.grondstof_id,
            gram_rauw: i.gram_rauw,
            bouwstenen: [...perBouwsteen].map(([bouwsteen_id, aantal]) => ({ bouwsteen_id, aantal })),
            seconden_per_stuk: i.seconden_per_stuk,
            prijs_incl_cents: i.prijs_incl_cents,
            thuis_bereiden: i.thuis_bereiden.trim(),
            waarom: i.waarom.trim(),
            nieuwe_bouwsteen: i.nieuwe_bouwsteen?.trim() || null,
        });
    }
    return { ok: true, advies: top.data.advies.trim(), ideeen, weggelaten };
}

const eenDecimaal = (v: number) => Math.round(v * 10) / 10;
const euroGetal = (cents: number) => Math.round(cents) / 100;

/**
 * Wat de souschef te zien krijgt: de actieve grondstoffen en bouwstenen (met
 * id, want daaruit kiest hij) en de producten met hun uitgerekende kostprijs
 * en marge. Gestopte producten gaan niet mee.
 */
export function souschefInvoer(
    data: { grondstoffen: Grondstof[]; bouwstenen: Bouwsteen[]; producten: Product[] },
    regels: Regels = STANDAARD_REGELS,
) {
    const grondstoffen = data.grondstoffen.filter((g) => g.actief);
    const bouwstenen = data.bouwstenen.filter((b) => b.actief);
    const G = new Map(data.grondstoffen.map((g) => [g.id, g]));
    const B = new Map(data.bouwstenen.map((b) => [b.id, b]));
    return {
        GRONDSTOFFEN: grondstoffen.map((g) => ({ id: g.id, naam: g.naam, leverancier: g.leverancier, prijs_per_kg_ex_btw: euroGetal(g.prijs_per_kg_cents) })),
        BOUWSTENEN: bouwstenen.map((b) => ({ id: b.id, naam: b.naam, soort: b.soort, kosten_per_stuk_ex_btw: euroGetal(b.kosten_per_stuk_cents) })),
        PRODUCTEN: data.producten.filter((p) => p.status !== 'gestopt').map((p) => {
            const k = kostprijs(p, G, B);
            const min = regels.minMarge[p.tak];
            const haalt = k.marge != null && k.marge >= min;
            return {
                naam: p.naam, tak: p.tak, status: p.status,
                grondstof: (p.grondstof_id ? G.get(p.grondstof_id)?.naam : null) ?? null,
                gram_rauw: p.gram_rauw,
                bouwstenen: p.bouwstenen.map((b) => B.get(b.bouwsteen_id)?.naam).filter((n): n is string => !!n),
                seconden_per_stuk: p.seconden_per_stuk,
                prijs_incl: euroGetal(p.prijs_incl_cents),
                kostprijs_ex_btw: euroGetal(k.totaal_cents),
                marge_pct: k.marge == null ? null : eenDecimaal(k.marge * 100),
                minimale_marge_pct: eenDecimaal(min * 100),
                haalt_marge: haalt,
                /** Alleen als de marge niet gehaald wordt: vanaf deze prijs klopt het. */
                prijs_incl_nodig: haalt ? null : euroGetal(prijsVoorMarge(k.totaal_cents, min, p.btw_pct)),
            };
        }),
    };
}
