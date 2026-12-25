// De gesprekslus: Claude antwoordt, roept gereedschap aan, krijgt de uitkomst terug,
// tot hij klaar is. De geschiedenis wordt alleen aangevuld, nooit herschreven.
import type Anthropic from '@anthropic-ai/sdk';
import { GEREEDSCHAP, voerGereedschapUit, type Kist, type Uitkomst } from './gereedschap';
import type { SouschefGebeurtenis } from './kaarten';
import { SYSTEEMPROMPT } from './prompt';

export const MODEL = 'claude-opus-5-5';

/** Zoeken op internet, voor vragen van buiten de zaak (weer, openingstijden, regels). Draait bij Anthropic zelf. */
const WEB_ZOEKEN: Anthropic.WebSearchTool20250305 = { type: 'web_search_20250305', name: 'web_search', max_uses: 3 };

export interface Gebruik { input: number; output: number; cacheLezen: number; cacheSchrijven: number }
export interface Beurt { toegevoegd: Anthropic.MessageParam[]; gebruik: Gebruik; model: string; rondes: number }

export async function draaiBeurt(o: {
    client: Pick<Anthropic, 'messages'>;
    geschiedenis: Anthropic.MessageParam[];
    nieuw: Anthropic.MessageParam;
    kist: Kist;
    stuur: (g: SouschefGebeurtenis) => void;
    maxRondes?: number;
}): Promise<Beurt> {
    const maxRondes = o.maxRondes ?? 8;
    const toegevoegd: Anthropic.MessageParam[] = [o.nieuw];
    const gebruik: Gebruik = { input: 0, output: 0, cacheLezen: 0, cacheSchrijven: 0 };
    let model = MODEL;

    let alGezegd = false;
    for (let ronde = 1; ronde <= maxRondes; ronde++) {
        const stream = o.client.messages.stream({
            model: MODEL,
            max_tokens: 16000,
            thinking: { type: 'adaptive' },
            output_config: { effort: 'low' },
            cache_control: { type: 'ephemeral' },
            system: [{ type: 'text', text: SYSTEEMPROMPT, cache_control: { type: 'ephemeral' } }],
            tools: [...GEREEDSCHAP, WEB_ZOEKEN],
            messages: [...o.geschiedenis, ...toegevoegd],
        });
        let eerste = true;
        stream.on('text', (t: string) => {
            /* Nieuwe ronde na eerdere tekst: witregel ertussen, anders plakken de zinnen aan elkaar. */
            o.stuur({ type: 'tekst', tekst: eerste && alGezegd ? `\n\n${t}` : t });
            eerste = false;
            alGezegd = true;
        });
        const bericht = await stream.finalMessage();
        model = bericht.model ?? model;
        gebruik.input += bericht.usage.input_tokens ?? 0;
        gebruik.output += bericht.usage.output_tokens ?? 0;
        gebruik.cacheLezen += bericht.usage.cache_read_input_tokens ?? 0;
        gebruik.cacheSchrijven += bericht.usage.cache_creation_input_tokens ?? 0;
        toegevoegd.push({ role: 'assistant', content: bericht.content });

        if (bericht.stop_reason === 'refusal') {
            o.stuur({ type: 'fout', bericht: 'Claude wilde hier niet op antwoorden.' });
            /* Deze beurt niet bewaren: een (lege) weigering in de geschiedenis laat elk volgend bericht vandaag mislukken. */
            return { toegevoegd: [], gebruik, model, rondes: ronde };
        }
        const gebruikt = bericht.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
        if (bericht.stop_reason === 'max_tokens') {
            if (gebruikt.length) {
                /* Halve invoer: niet uitvoeren. Wel netjes afsluiten, anders weigert Claude het volgende bericht. */
                toegevoegd.push({ role: 'user', content: gebruikt.map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, content: 'Afgebroken: het antwoord was te lang.', is_error: true })) });
                o.stuur({ type: 'fout', bericht: 'Het antwoord werd te lang. Probeer het korter te vragen.' });
            }
            return { toegevoegd, gebruik, model, rondes: ronde };
        }
        if (gebruikt.length === 0) {
            /* Zoeken op internet duurde lang: Claude gaat verder waar hij was, zonder nieuw bericht. */
            if (bericht.stop_reason === 'pause_turn') continue;
            return { toegevoegd, gebruik, model, rondes: ronde };
        }

        gebruikt.forEach((b) => o.stuur({ type: 'zoekt', naam: b.name }));
        const uitkomsten = await Promise.all(gebruikt.map(async (b): Promise<Uitkomst> => {
            try { return await voerGereedschapUit(b.name, b.input, o.kist); } catch { return { resultaat: 'Er ging iets mis bij dit gereedschap.', isFout: true, kaart: null }; }
        }));
        uitkomsten.forEach((u) => {
            if (u.kaart) o.stuur({ type: 'kaart', kaart: u.kaart });
            if (u.seintje === 'bon') o.stuur({ type: 'bon' });
        });
        toegevoegd.push({
            role: 'user',
            content: gebruikt.map((b, i) => ({
                type: 'tool_result' as const,
                tool_use_id: b.id,
                content: typeof uitkomsten[i].resultaat === 'string' ? (uitkomsten[i].resultaat as string) : JSON.stringify(uitkomsten[i].resultaat),
                ...(uitkomsten[i].isFout ? { is_error: true } : {}),
            })),
        });
    }
    o.stuur({ type: 'fout', bericht: 'Dit werd te lang zoeken. Stel de vraag iets preciezer.' });
    return { toegevoegd, gebruik, model, rondes: maxRondes };
}
