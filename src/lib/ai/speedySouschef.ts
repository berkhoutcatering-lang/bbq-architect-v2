/**
 * Souschef denkt mee in het Speedy System.
 *
 * De souschef krijgt de grondstoffen, bouwstenen en bestaande producten en
 * bedenkt nieuwe producten of beoordeelt een idee van Mathijs. Hij kiest
 * ALLEEN uit wat er al is (grondstoffen en bouwstenen op id); prijzen,
 * kostprijs en marge rekent de code (src/lib/speedy/rekenen.ts), niet hij.
 * Er wordt hier niets opgeslagen: Mathijs klikt "Toevoegen als idee".
 *
 * Het antwoord komt als JSON in een opgelegde vorm (SOUSCHEF_SCHEMA) en wordt
 * daarna nagekeken in src/lib/speedy/souschefAntwoord.ts. Kosten in ai_usage.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { checkAiCostCapServer, logAiUsageServer } from '@/lib/aiUsageServer';
import { estimateAiCostCents } from '@/lib/aiCost';
import type { Bouwsteen, Grondstof, Product, Regels } from '@/lib/speedy/rekenen';
import { leesSouschefAntwoord, souschefInvoer, SOUSCHEF_SCHEMA, type SouschefIdee } from '@/lib/speedy/souschefAntwoord';

export type { SouschefIdee } from '@/lib/speedy/souschefAntwoord';

const MODEL = 'claude-sonnet-5-5';
/**
 * Ruim: het model denkt eerst na en dat telt mee in dit plafond. Met 3000
 * was het antwoord halverwege afgekapt en dus onleesbaar.
 */
const MAX_TOKENS = 16000;
/** Net onder de 60 seconden die de pagina krijgt (maxDuration). */
const WACHTTIJD_MS = 50_000;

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

DE GETALLEN
- Bij elk product in PRODUCTEN staan kostprijs_ex_btw, marge_pct, minimale_marge_pct en haalt_marge. Die heeft de code uitgerekend: neem ze over zoals ze er staan en reken ze niet zelf na.
- Staat haalt_marge op false, dan staat in prijs_incl_nodig vanaf welke prijs het wel klopt.
- Noem in je advies alleen getallen die in DATA staan.

WAT JE TERUGGEEFT
Eén JSON-object, geen markdown, geen tekst eromheen:
{"advies": "2 tot 4 korte zinnen in eenvoudig Nederlands, direct, met je oordeel",
 "ideeen": [{"naam","tak","grondstof_id","gram_rauw","bouwstenen":[{"bouwsteen_id","aantal"}],"seconden_per_stuk","prijs_incl_cents","thuis_bereiden","waarom","nieuwe_bouwsteen"}]}
- Hooguit 6 ideeën. Bij een vraag zonder ideeën: "ideeen": [].
- prijs_incl_cents is je voorstel voor de verkoopprijs per stuk incl. 9% btw, in centen. De code rekent zelf de marge na.
- "waarom" is één korte zin. "thuis_bereiden" bijvoorbeeld "Pan, oven".
- Verzin nooit id's, inkoopprijzen of percentages.`;

export async function souschefDenktMee(
    organizationId: string,
    userId: string,
    vraag: string,
    data: { grondstoffen: Grondstof[]; bouwstenen: Bouwsteen[]; producten: Product[]; regels?: Regels },
): Promise<SouschefAntwoord> {
    const leeg: SouschefAntwoord = { advies: '', ideeen: [] };
    const cap = await checkAiCostCapServer(organizationId);
    if (!cap.allowed && cap.reason === 'over_cap') {
        return { ...leeg, fout: `Het AI-budget voor deze maand is op (€${(cap.usedCents / 100).toFixed(2)} van €${(cap.capCents / 100).toFixed(2)}).` };
    }
    if (!process.env.ANTHROPIC_API_KEY) return { ...leeg, fout: 'Geen AI-sleutel ingesteld (ANTHROPIC_API_KEY).' };

    const grondstoffen = data.grondstoffen.filter((g) => g.actief);
    const bouwstenen = data.bouwstenen.filter((b) => b.actief);
    const invoer = souschefInvoer(data, data.regels);

    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: WACHTTIJD_MS });
    let antwoord: Anthropic.Messages.Message;
    try {
        antwoord = await client.messages.create({
            model: MODEL,
            max_tokens: MAX_TOKENS,
            system: [{ type: 'text', text: SYSTEEM, cache_control: { type: 'ephemeral' } }],
            output_config: { effort: 'low', format: { type: 'json_schema', schema: SOUSCHEF_SCHEMA } },
            messages: [{ role: 'user', content: `VRAAG VAN MATHIJS:\n${vraag}\n\nDATA:\n${JSON.stringify(invoer)}` }],
        });
    } catch (e) {
        console.warn('[speedySouschef] aanroep mislukt:', (e instanceof Error ? e.message : 'onbekend').slice(0, 200));
        return { ...leeg, fout: 'De souschef was even niet bereikbaar. Probeer het zo nog eens.' };
    }

    /* Eerst de kosten vastleggen en daarop wachten: op de server stopt het werk
       zodra het antwoord terug is, en een losgelaten schrijfactie haalt het dan niet. */
    const u = antwoord.usage;
    const tokens = {
        tokens_input: u.input_tokens ?? 0, tokens_output: u.output_tokens ?? 0,
        tokens_cache_read: u.cache_read_input_tokens ?? 0, tokens_cache_creation: u.cache_creation_input_tokens ?? 0,
    };
    await logAiUsageServer({
        organization_id: organizationId, user_id: userId, action_type: 'other', model: MODEL, ...tokens,
        cost_eur_cents: estimateAiCostCents({ model: MODEL, ...tokens }),
        metadata: { feature: 'speedy_souschef', stop_reason: antwoord.stop_reason },
    });

    if (antwoord.stop_reason === 'refusal') {
        return { ...leeg, fout: 'De souschef wilde deze vraag niet beantwoorden. Stel hem anders.' };
    }
    if (antwoord.stop_reason === 'max_tokens') {
        console.warn('[speedySouschef] antwoord afgekapt op', MAX_TOKENS, 'tokens');
        return { ...leeg, fout: 'Het antwoord van de souschef werd te lang en is afgebroken. Stel een kortere vraag.' };
    }

    const tekst = antwoord.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('');
    const gelezen = leesSouschefAntwoord(tekst, {
        grondstofIds: new Set(grondstoffen.map((g) => g.id)),
        bouwsteenIds: new Set(bouwstenen.map((b) => b.id)),
        bestaandeNamen: data.producten.map((p) => p.naam),
    });
    if (gelezen.ok === false) {
        console.warn('[speedySouschef] antwoord niet bruikbaar:', antwoord.stop_reason, tekst.length, 'tekens, blokken:', antwoord.content.map((b) => b.type).join(','));
        return { ...leeg, fout: gelezen.fout };
    }
    if (gelezen.weggelaten > 0) console.warn('[speedySouschef]', gelezen.weggelaten, 'idee(ën) weggelaten: klopten niet met de lijsten');
    return { advies: gelezen.advies, ideeen: gelezen.ideeen };
}
