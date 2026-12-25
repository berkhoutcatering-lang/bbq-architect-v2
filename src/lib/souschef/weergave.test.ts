import { describe, expect, it } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { naarWeergave, openBestelKaartjes } from './weergave';

const kaartVoorstel = { soort: 'voorstel', voorstelId: 'v-1', type: 'notitie', titel: 'Notitie', regels: [{ label: 'Notitie', waarde: 'Snijden' }], waarschuwingen: [], kanBevestigen: true, velden: { tekst: 'Snijden', moment: 'geen' } };

const gesprek: Anthropic.MessageParam[] = [
    { role: 'user', content: [{ type: 'text', text: 'Nu: donderdag 3 december 2026, 10:42 (Amsterdam).' }, { type: 'text', text: 'Recept pulled pork' }] },
    { role: 'assistant', content: [{ type: 'thinking', thinking: '…', signature: 'x' }, { type: 'tool_use', id: 't1', name: 'zoek_recept', input: { tekst: 'pulled pork' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"treffers":[]}' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't2', name: 'recept', input: { id: '6', bron: 'recept' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: JSON.stringify({ getoond: true, naam: 'Classic Pulled Pork', ingredienten: ['1000 gram Pulled Pork'], stappen: [{ nr: 1, tekst: 'Roken' }] }) }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Hier is hij.' }] },
    { role: 'user', content: [{ type: 'text', text: 'Nu: …' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }, { type: 'text', text: 'Zet dit erin' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't3', name: 'stel_notitie_voor', input: { tekst: 'Snijden', moment: 'geen' } }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't3', content: JSON.stringify({ getoond: true, uitgevoerd: false, kaart: kaartVoorstel }) }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Kaartje staat klaar.' }] },
];

describe('naarWeergave', () => {
    it('maakt bubbels: jouw tekst zonder de tijdregel, souschef met kaarten', () => {
        const w = naarWeergave(gesprek, {});
        expect(w).toEqual([
            { rol: 'jij', tekst: 'Recept pulled pork', foto: false, kaarten: [] },
            { rol: 'souschef', tekst: 'Hier is hij.', foto: false, kaarten: [{ soort: 'recept', id: '6', bron: 'recept', naam: 'Classic Pulled Pork', ondertitel: null, ingredienten: ['1000 gram Pulled Pork'], stappen: [{ nr: 1, tekst: 'Roken' }] }], zoekt: 'recept' },
            { rol: 'jij', tekst: 'Zet dit erin', foto: true, kaarten: [] },
            { rol: 'souschef', tekst: 'Kaartje staat klaar.', foto: false, kaarten: [{ ...kaartVoorstel, status: 'open' }], zoekt: 'stel_notitie_voor' },
        ]);
    });
    it('status van een voorstel komt uit de database', () => {
        const w = naarWeergave(gesprek, { 'v-1': { status: 'uitgevoerd', tekst: 'Genoteerd.' } });
        expect(w[3].kaarten[0]).toMatchObject({ status: 'uitgevoerd', uitslag: 'Genoteerd.' });
    });
    it('foute tool_result-tekst breekt niets', () => {
        const kapot: Anthropic.MessageParam[] = [
            { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 'recept', input: { id: '1', bron: 'gerecht' } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'Kon het recept niet lezen.', is_error: true }] },
        ];
        expect(naarWeergave(kapot, {})).toEqual([]);
    });
    it('Gmail niet gekoppeld: het koppelkaartje komt terug na herladen', () => {
        const g: Anthropic.MessageParam[] = [
            { role: 'user', content: [{ type: 'text', text: 'Pak de factuur van Veerbeek uit de mail' }] },
            { role: 'assistant', content: [{ type: 'tool_use', id: 'g1', name: 'zoek_mail', input: { zoek: 'from:veerbeek' } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'g1', content: JSON.stringify({ gekoppeld: false, reden: 'niet_gekoppeld', uitleg: '…' }) }] },
            { role: 'assistant', content: [{ type: 'text', text: 'Koppel eerst Gmail.' }] },
        ];
        expect(naarWeergave(g, {})[1]).toEqual({ rol: 'souschef', tekst: 'Koppel eerst Gmail.', foto: false, kaarten: [{ soort: 'gmail', reden: 'niet_gekoppeld' }], zoekt: 'zoek_mail' });
    });
    it('niet ingesteld: geen koppelkaartje', () => {
        const g: Anthropic.MessageParam[] = [
            { role: 'assistant', content: [{ type: 'tool_use', id: 'g1', name: 'zoek_mail', input: { zoek: 'factuur' } }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'g1', content: JSON.stringify({ gekoppeld: false, reden: 'niet_ingesteld', uitleg: '…' }) }] },
        ];
        expect(naarWeergave(g, {})).toEqual([]);
    });
});

describe('openBestelKaartjes', () => {
    const kaart = (voorstelId: string, extra: Record<string, unknown> = {}) => ({
        soort: 'voorstel' as const, voorstelId, type: 'bestelling' as const, titel: '', regels: [], waarschuwingen: [], kanBevestigen: true, velden: {}, status: 'open' as const, ...extra,
    });
    it('alleen open bestelkaartjes waar Ja kan, in volgorde, elk één keer', () => {
        const berichten = [
            { kaarten: [kaart('a'), kaart('b', { status: 'uitgevoerd' }), kaart('c', { type: 'klus' })] },
            { kaarten: [kaart('d', { status: 'mislukt' }), kaart('e', { kanBevestigen: false }), kaart('a')] },
        ] as never;
        expect(openBestelKaartjes(berichten, {})).toEqual(['a', 'd']);
    });
    it('niet als het kaartje al gedaan is of wordt aangepast', () => {
        const berichten = [{ kaarten: [kaart('a'), kaart('b'), kaart('c')] }] as never;
        expect(openBestelKaartjes(berichten, { a: 'klaar', b: 'bewerken' })).toEqual(['c']);
    });
});

describe('naarWeergave: breder', () => {
    it('plakt tekstblokken uit één antwoord aan elkaar (zoeken op internet knipt zinnen op)', () => {
        const w = naarWeergave([
            { role: 'user', content: [{ type: 'text', text: 'Hoe laat gaat de zon onder?' }] },
            { role: 'assistant', content: [{ type: 'text', text: 'De zon gaat ' }, { type: 'text', text: 'om 16:16 onder.' }] },
        ], {});
        expect(w[1].tekst).toBe('De zon gaat om 16:16 onder.');
    });
    it('een bon die de souschef zelf doorstuurde geeft geen extra bubbel van jou, wel het kaartje', () => {
        const kaart = { soort: 'bon', bonId: 7, winkel: 'Sligro', datum: '2026-12-02', totaal: 84.2, staat: 'bewaard', nakijken: [] };
        const w = naarWeergave([
            { role: 'user', content: [{ type: 'text', text: 'Nu: …' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }, { type: 'text', text: 'Kijk' }] },
            { role: 'assistant', content: [{ type: 'text', text: 'Dat is een bon.' }] },
            { role: 'user', content: [{ type: 'text', text: 'Nu: …' }, { type: 'text', text: `Bon in het bonnenkistje gezet (bedragen in euro): ${JSON.stringify(kaart)}` }] },
            { role: 'assistant', content: [{ type: 'text', text: 'Bon van Sligro staat in het bonnenkistje.' }] },
        ], {});
        expect(w.map((b) => b.rol)).toEqual(['jij', 'souschef']);
        expect(w[1].kaarten).toEqual([kaart]);
        expect(w[1].tekst).toBe('Dat is een bon.\n\nBon van Sligro staat in het bonnenkistje.');
    });
});
