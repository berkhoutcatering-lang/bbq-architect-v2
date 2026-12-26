import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { draaiBeurt } from './lus';
import type { Kist } from './gereedschap';
import type { SouschefGebeurtenis } from './kaarten';

type Bericht = { content: Anthropic.ContentBlock[]; stop_reason: Anthropic.StopReason; usage?: Partial<Anthropic.Usage> };

function nepClient(antwoorden: Bericht[]) {
    const params: Anthropic.MessageCreateParams[] = [];
    let i = 0;
    const client = {
        messages: {
            stream(p: Anthropic.MessageCreateParams) {
                params.push(structuredClone(p));
                const a = antwoorden[i++];
                const luisteraars: ((t: string) => void)[] = [];
                const s = {
                    on(ev: string, cb: (t: string) => void) { if (ev === 'text') luisteraars.push(cb); return s; },
                    async finalMessage() {
                        for (const b of a.content) if (b.type === 'text') luisteraars.forEach((cb) => cb(b.text));
                        return { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: a.content, stop_reason: a.stop_reason, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...a.usage } };
                    },
                };
                return s;
            },
        },
    };
    return { client: client as unknown as Pick<Anthropic, 'messages'>, params };
}

const tekst = (t: string) => ({ type: 'text', text: t, citations: null }) as Anthropic.ContentBlock;
const gebruik = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input }) as Anthropic.ContentBlock;

function nepKist(): Kist & { log: string[] } {
    const log: string[] = [];
    return {
        log,
        jaaromzet: async () => [], omzet: async () => { log.push('omzet'); return { totaal: '€ 312,40' }; },
        bestellingen: async () => [], werklijst: async () => [], zoekRecept: async () => [], klanten: async () => ({ namen: [] }),
        recept: async () => ({ soort: 'recept', id: '6', bron: 'recept', naam: 'Classic Pulled Pork', ondertitel: null, ingredienten: [], stappen: [{ nr: 1, tekst: 'Roken' }] }),
        kostprijs: async () => [], voorraad: async () => [], agenda: async () => [], notities: async () => [], artikelen: async () => [], schermStand: async () => [],
        nu: () => new Date('2026-12-03T09:42:00Z'),
        heeftBijlage: () => false,
        producten: async () => [], product: async () => null, laatsteFoto: () => null,
        eigenaar: () => true, facturen: async () => [], prijzen: async () => [], btw: async () => [], kantoor: async () => [],
        bewaarVoorstel: async () => 'v-1',
        zetOpScherm: async () => ({ ok: true as const, scherm: 'Keuken' }),
        zoekMail: async () => ({ gekoppeld: false as const, reden: 'niet_gekoppeld' as const }),
        mailBijlage: async () => ({ gekoppeld: false as const, reden: 'niet_gekoppeld' as const }),
    } as Kist & { log: string[] };
}

const vraag: Anthropic.MessageParam = { role: 'user', content: [{ type: 'text', text: 'Wat is de omzet vandaag?' }] };

describe('draaiBeurt', () => {
    it('voert lees-gereedschap uit en gaat door tot end_turn', async () => {
        const { client } = nepClient([
            { content: [gebruik('t1', 'omzet', { van: '2026-12-03', tot: '2026-12-03' })], stop_reason: 'tool_use' },
            { content: [tekst('Vandaag € 312,40.')], stop_reason: 'end_turn' },
        ]);
        const kist = nepKist();
        const uit: SouschefGebeurtenis[] = [];
        const b = await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist, stuur: (g) => uit.push(g) });
        expect(kist.log).toEqual(['omzet']);
        expect(uit).toEqual([{ type: 'zoekt', naam: 'omzet' }, { type: 'tekst', tekst: 'Vandaag € 312,40.' }]);
        expect(b.toegevoegd.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
        const resultaat = (b.toegevoegd[2].content as Anthropic.ToolResultBlockParam[])[0];
        expect(resultaat).toMatchObject({ type: 'tool_result', tool_use_id: 't1' });
        expect(b.gebruik.input).toBe(20);
        expect(b.rondes).toBe(2);
    });
    it('zet een witregel tussen tekst uit verschillende rondes', async () => {
        const { client } = nepClient([
            { content: [tekst('Even kijken.'), gebruik('t1', 'omzet', { van: '2026-12-03', tot: '2026-12-03' })], stop_reason: 'tool_use' },
            { content: [tekst('Vandaag € 312,40.')], stop_reason: 'end_turn' },
        ]);
        const uit: SouschefGebeurtenis[] = [];
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: (g) => uit.push(g) });
        expect(uit).toEqual([{ type: 'tekst', tekst: 'Even kijken.' }, { type: 'zoekt', naam: 'omzet' }, { type: 'tekst', tekst: '\n\nVandaag € 312,40.' }]);
    });
    it('stuurt kaartjes door', async () => {
        const { client } = nepClient([
            { content: [gebruik('t1', 'recept', { id: '6', bron: 'recept' })], stop_reason: 'tool_use' },
            { content: [tekst('Hier is hij.')], stop_reason: 'end_turn' },
        ]);
        const uit: SouschefGebeurtenis[] = [];
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: (g) => uit.push(g) });
        expect(uit[1]).toMatchObject({ type: 'kaart', kaart: { soort: 'recept', naam: 'Classic Pulled Pork' } });
    });
    it('alle tool_results van één ronde in één bericht, fouten als is_error', async () => {
        const { client } = nepClient([
            { content: [gebruik('a', 'omzet', { van: 'gisteren', tot: '2026-12-03' }), gebruik('b', 'notities', {})], stop_reason: 'tool_use' },
            { content: [tekst('ok')], stop_reason: 'end_turn' },
        ]);
        const b = await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: () => {} });
        const res = b.toegevoegd[2].content as Anthropic.ToolResultBlockParam[];
        expect(res.map((r) => [r.tool_use_id, r.is_error ?? false])).toEqual([['a', true], ['b', false]]);
    });
    it('voegt alleen toe: geschiedenis blijft gelijk', async () => {
        const geschiedenis: Anthropic.MessageParam[] = [{ role: 'user', content: 'hoi' }, { role: 'assistant', content: [{ type: 'text', text: 'Hoi Mathijs.' }] }];
        const voor = JSON.stringify(geschiedenis);
        const { client, params } = nepClient([{ content: [tekst('ok')], stop_reason: 'end_turn' }]);
        await draaiBeurt({ client, geschiedenis, nieuw: vraag, kist: nepKist(), stuur: () => {} });
        expect(JSON.stringify(geschiedenis)).toBe(voor);
        expect(JSON.stringify(params[0].messages.slice(0, 2))).toBe(voor);
    });
    it('een weigering wordt niet bewaard: het volgende bericht blijft geldig', async () => {
        const { client } = nepClient([{ content: [], stop_reason: 'refusal' }]);
        const uit: SouschefGebeurtenis[] = [];
        const b = await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: (g) => uit.push(g) });
        expect(b.toegevoegd).toEqual([]);
        expect(uit).toEqual([{ type: 'fout', bericht: 'Claude wilde hier niet op antwoorden.' }]);
    });
    it('stopt bij refusal zonder gereedschap te draaien', async () => {
        const { client } = nepClient([{ content: [gebruik('t1', 'omzet', { van: '2026-12-03', tot: '2026-12-03' })], stop_reason: 'refusal' }]);
        const kist = nepKist();
        const uit: SouschefGebeurtenis[] = [];
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist, stuur: (g) => uit.push(g) });
        expect(kist.log).toEqual([]);
        expect(uit).toContainEqual({ type: 'fout', bericht: 'Claude wilde hier niet op antwoorden.' });
    });
    it('stopt bij max_tokens met tool_use zonder te draaien en meldt een fout', async () => {
        const { client } = nepClient([{ content: [gebruik('t1', 'omzet', { van: '2026-12-03' })], stop_reason: 'max_tokens' }]);
        const kist = nepKist();
        const uit: SouschefGebeurtenis[] = [];
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist, stuur: (g) => uit.push(g) });
        expect(kist.log).toEqual([]);
        expect(uit.at(-1)).toMatchObject({ type: 'fout' });
    });
    it('stopt na maxRondes met een fout-gebeurtenis', async () => {
        const rondje = { content: [gebruik('t', 'notities', {})], stop_reason: 'tool_use' as const };
        const { client } = nepClient([rondje, rondje, rondje]);
        const uit: SouschefGebeurtenis[] = [];
        const b = await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: (g) => uit.push(g), maxRondes: 2 });
        expect(uit.at(-1)).toEqual({ type: 'fout', bericht: 'Dit werd te lang zoeken. Stel de vraag iets preciezer.' });
        expect(b.toegevoegd.at(-1)?.role).toBe('user');
    });
    it('stuurt params: model, effort low, geen tool_choice, systeem met cache_control', async () => {
        const { client, params } = nepClient([{ content: [tekst('ok')], stop_reason: 'end_turn' }]);
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: () => {} });
        const p = params[0];
        expect(p).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 16000, output_config: { effort: 'low' }, thinking: { type: 'adaptive' }, cache_control: { type: 'ephemeral' } });
        expect(p.tool_choice).toBeUndefined();
        expect((p.system as Anthropic.TextBlockParam[])[0].cache_control).toEqual({ type: 'ephemeral' });
        expect(p.tools?.length).toBe(28); // 27 eigen gereedschappen + zoeken op internet
    });
});

describe('draaiBeurt: breder', () => {
    it('geeft het bon-seintje door aan de telefoon', async () => {
        const { client } = nepClient([
            { content: [gebruik('t1', 'bon_naar_kistje', {})], stop_reason: 'tool_use' },
            { content: [tekst('Dat is een bon.')], stop_reason: 'end_turn' },
        ]);
        const uit: SouschefGebeurtenis[] = [];
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: { ...nepKist(), heeftBijlage: () => true } as Kist, stuur: (g) => uit.push(g) });
        expect(uit).toEqual([{ type: 'zoekt', naam: 'bon_naar_kistje' }, { type: 'bon' }, { type: 'tekst', tekst: 'Dat is een bon.' }]);
    });
    it('gaat door na een pauze van het zoeken op internet, zonder een bericht van Mathijs te verzinnen', async () => {
        const { client, params } = nepClient([
            { content: [tekst('Ik zoek het op.')], stop_reason: 'pause_turn' },
            { content: [tekst('Om 16:16.')], stop_reason: 'end_turn' },
        ]);
        const b = await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: () => {} });
        expect(params).toHaveLength(2);
        expect(b.toegevoegd.map((m) => m.role)).toEqual(['user', 'assistant', 'assistant']);
        expect(b.rondes).toBe(2);
    });
    it('geeft Claude ook het zoeken op internet mee', async () => {
        const { client, params } = nepClient([{ content: [tekst('Hoi')], stop_reason: 'end_turn' }]);
        await draaiBeurt({ client, geschiedenis: [], nieuw: vraag, kist: nepKist(), stuur: () => {} });
        expect((params[0].tools ?? []).some((t) => 'type' in t && t.type === 'web_search_20250305')).toBe(true);
    });
});
