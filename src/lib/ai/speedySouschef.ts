/**
 * Souschef denkt mee in het Speedy System.
 *
 * De souschef krijgt de grondstoffen, bouwstenen en bestaande producten en
 * bedenkt nieuwe producten of beoordeelt een idee van Mathijs. Hij kiest
 * ALLEEN uit wat er al is (grondstoffen en bouwstenen op id); prijzen,
 * kostprijs en marge rekent de code (src/lib/speedy/rekenen.ts), niet hij.
 * Er wordt hier niets opgeslagen: Mathijs klikt "Toevoegen als idee".
 *
 * Patroon: winkelKoppelVoorsteller.ts. Zod op de uitvoer, kosten in ai_usage.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { checkAiCostCapServer, logAiUsageServer } from '@/lib/aiUsageServer';
import { estimateAiCostCents } from '@/lib/aiCost';
import type { Bouwsteen, Grondstof, Product, Tak } from '@/lib/speedy/rekenen';

const MODEL = 'claude-sonnet-5-5';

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

export interface SouschefAntwoord {
    advies: string;
    ideeen: SouschefIdee[];
    fout?: string;
}

const SYSTEEM = `Je bent de souschef van Hop & Bites, een ambachtswinkel in het dorp Schoonoord (Drenthe). Je denkt mee over het "Speedy System": een paar goedkope grondstoffen uit de vriezer, per stuk van ongeveer 100 g, snel opgewaardeerd met vaste bouwstenen tot producten voor de toonbank.

DE REGELS VAN HET SYSTEEM
- Eén grondstof per product, uit de lijst GRONDSTOFFEN (op id).
- Alleen bouwstenen uit de lijst BOUWSTENEN (op id). Mis je er echt één, noem hem dan in "nieuwe_bouwsteen" en laat hem weg uit "bouwstenen".
- Hooguit 60 seconden werk per stuk. Basis rond 10–20 seconden.
- Takken: "basis" (rauw met een smaak, € 1,50–1,95), "plus" (gevuld of gewikkeld, € 2,50–2,95), "smoker" (voorgegaard, alleen warm maken), "inkoop" (kant-en-klaar).
- Het dorp wil een relatief goede slager: goedkoop en goed, herkenbare smaken, kinderen moeten het lekker vinden. Geen pit in het vlees, geen ingewikkelde namen. Naam = wat het is.
- Thuis universeel te bereiden: pan, oven, BBQ, gourmet of airfryer.
- Een nieuw product moet onder een bestaande tak passen en niet hetzelfde zijn als een bestaand product.

WAT JE TERUGGEEFT
Eén JSON-object, geen markdown, geen tekst eromheen:
{"advies": "2 tot 4 korte zinnen in eenvoudig Nederlands, direct, met je oordeel",
 "ideeen": [{"naam","tak","grondstof_id","gram_rauw","bouwstenen":[{"bouwsteen_id","aantal"}],"seconden_per_stuk","prijs_incl_cents","thuis_bereiden","waarom","nieuwe_bouwsteen"}]}
- Hooguit 6 ideeën. Bij een vraag zonder ideeën: "ideeen": [].
- prijs_incl_cents is je voorstel voor de verkoopprijs per stuk incl. 9% btw, in centen. De code rekent zelf de marge na.
- "waarom" is één korte zin. "thuis_bereiden" bijvoorbeeld "Pan, oven".
- Verzin nooit id's, inkoopprijzen of percentages.`;

const ideeSchema = z.object({
    naam: z.string().min(1).max(80).transform((s) => s.trim()),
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
    advies: z.string().max(1200).default(''),
    ideeen: z.array(z.unknown()).max(10).default([]),
});

export async function souschefDenktMee(
    organizationId: string,
    userId: string,
    vraag: string,
    data: { grondstoffen: Grondstof[]; bouwstenen: Bouwsteen[]; producten: Product[] },
): Promise<SouschefAntwoord> {
    const leeg: SouschefAntwoord = { advies: '', ideeen: [] };
    const cap = await checkAiCostCapServer(organizationId);
    if (!cap.allowed && cap.reason === 'over_cap') {
        return { ...leeg, fout: `Het AI-budget voor deze maand is op (€${(cap.usedCents / 100).toFixed(2)} van €${(cap.capCents / 100).toFixed(2)}).` };
    }
    if (!process.env.ANTHROPIC_API_KEY) return { ...leeg, fout: 'Geen AI-sleutel ingesteld (ANTHROPIC_API_KEY).' };

    const grondstoffen = data.grondstoffen.filter((g) => g.actief);
    const bouwstenen = data.bouwstenen.filter((b) => b.actief);
    const invoer = {
        GRONDSTOFFEN: grondstoffen.map((g) => ({ id: g.id, naam: g.naam, leverancier: g.leverancier, prijs_per_kg_ex_btw: g.prijs_per_kg_cents / 100 })),
        BOUWSTENEN: bouwstenen.map((b) => ({ id: b.id, naam: b.naam, soort: b.soort, kosten_per_stuk_ex_btw: b.kosten_per_stuk_cents / 100 })),
        PRODUCTEN: data.producten.filter((p) => p.status !== 'gestopt').map((p) => ({
            naam: p.naam, tak: p.tak, status: p.status, prijs_incl: p.prijs_incl_cents / 100,
            grondstof: grondstoffen.find((g) => g.id === p.grondstof_id)?.naam ?? null,
        })),
    };

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2 });
    let antwoord: Anthropic.Messages.Message;
    try {
        antwoord = await client.messages.create({
            model: MODEL,
            max_tokens: 3000,
            system: [{ type: 'text', text: SYSTEEM, cache_control: { type: 'ephemeral' } }],
            messages: [{ role: 'user', content: `VRAAG VAN MATHIJS:\n${vraag}\n\nDATA:\n${JSON.stringify(invoer)}` }],
        });
    } catch (e) {
        console.warn('[speedySouschef] aanroep mislukt:', (e instanceof Error ? e.message : 'onbekend').slice(0, 200));
        return { ...leeg, fout: 'De souschef was even niet bereikbaar. Probeer het zo nog eens.' };
    }

    const u = antwoord.usage;
    void logAiUsageServer({
        organization_id: organizationId, user_id: userId, action_type: 'other', model: MODEL,
        tokens_input: u.input_tokens ?? 0, tokens_output: u.output_tokens ?? 0,
        tokens_cache_read: u.cache_read_input_tokens ?? 0, tokens_cache_creation: u.cache_creation_input_tokens ?? 0,
        cost_eur_cents: estimateAiCostCents({
            model: MODEL, tokens_input: u.input_tokens ?? 0, tokens_output: u.output_tokens ?? 0,
            tokens_cache_read: u.cache_read_input_tokens ?? 0, tokens_cache_creation: u.cache_creation_input_tokens ?? 0,
        }),
        metadata: { feature: 'speedy_souschef' },
    });

    const tekst = antwoord.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
    let ruw: unknown;
    try {
        const begin = tekst.indexOf('{');
        const einde = tekst.lastIndexOf('}');
        ruw = JSON.parse(begin >= 0 && einde > begin ? tekst.slice(begin, einde + 1) : tekst);
    } catch {
        console.warn('[speedySouschef] onleesbaar antwoord:', tekst.slice(0, 300));
        return { ...leeg, fout: 'Het antwoord van de souschef was niet leesbaar. Probeer het nog eens.' };
    }
    const top = antwoordSchema.safeParse(ruw);
    if (!top.success) return { ...leeg, fout: 'Het antwoord van de souschef had niet de verwachte vorm.' };

    const grondstofIds = new Set(grondstoffen.map((g) => g.id));
    const bouwsteenIds = new Set(bouwstenen.map((b) => b.id));
    const bestaand = new Set(data.producten.map((p) => p.naam.toLowerCase()));
    const ideeen: SouschefIdee[] = [];
    for (const r of top.data.ideeen) {
        const k = ideeSchema.safeParse(r);
        if (!k.success) continue;
        const i = k.data;
        const naam = (i.naam ?? '').trim();
        if (!naam || !grondstofIds.has(i.grondstof_id)) continue;
        if (bestaand.has(naam.toLowerCase())) continue;
        ideeen.push({
            naam,
            tak: i.tak,
            grondstof_id: i.grondstof_id,
            gram_rauw: i.gram_rauw,
            bouwstenen: i.bouwstenen.filter((b) => bouwsteenIds.has(b.bouwsteen_id)),
            seconden_per_stuk: i.seconden_per_stuk,
            prijs_incl_cents: i.prijs_incl_cents,
            thuis_bereiden: i.thuis_bereiden,
            waarom: i.waarom,
            nieuwe_bouwsteen: i.nieuwe_bouwsteen?.trim() || null,
        });
    }
    return { advies: top.data.advies.trim(), ideeen: ideeen.slice(0, 6) };
}
