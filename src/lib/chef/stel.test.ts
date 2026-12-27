import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VraagKamer } from '@/lib/kantoor/kamers/claude';
import { dossierStukken } from './bewijs';
import type { ChefData } from './laden';
import { stelVraag, type Wat } from './stel';
import type { PassageMetBron, Product } from './types';

vi.mock('@/lib/aiCostCap', () => ({ checkAiCap: vi.fn(async () => ({ status: 'ok' })) }));

/* Fictief. */
const leeg = { ontbreekt: false, producten: [], versies: [], regels: [], runs: [], porties: [], metingen: [], afstamming: [], proeven: [], varianten: [], voorspellingen: [], beoordelingen: [], besluiten: [], standen: [], controles: [], afwijkingen: [], geproefd: {}, verborgen: {}, lopend: {} } as ChefData;
const product = { id: 'p1', naam: 'Pulled pork', status: 'actief', volgorde: 0 } as Product;
const passage = { id: 'x', bron_id: 'b', nr: 1, vindplaats: 'rij 1', tekst: 'Azijn na het opwarmen ruikt frisser.', soort: 'B', sterkte: 'oranje', bevestigd: false, dier: null, bereiding: null, beperking: null, bron: { code: 'T-1', titel: 'Test', url: 'https://voorbeeld.test' } } as PassageMetBron;
const rijen: Record<string, unknown>[] = [];
const sb = { from: () => ({ insert: (r: Record<string, unknown>) => { rijen.push(r); return { select: () => ({ maybeSingle: async () => ({ data: { id: 'v1' }, error: null }) }) }; } }) } as unknown as SupabaseClient;
const antwoord = { oordeel: 'Doe de azijn er na het opwarmen bij.', waarom: 'De geur vervliegt bij warmte.', weten: [{ tekst: 'Na het opwarmen ruikt azijn frisser.', nrs: ['1'] }], niet_weten: [], mogelijkheden: [], tegenargument: 'Vooraf trekt hij dieper in.', proef: { verschil: 'Moment', uitvoering: 'Half vooraf, half achteraf.', meten: 'Geur.', verwachting: 'Achteraf wint.' }, nu: 'Zet de azijn apart.' };
const wat = (x: Partial<Wat> = {}): Wat => ({ vraag: 'Wanneer moet de azijn erbij?', claude: vi.fn(async () => ({ json: antwoord, tekst: '', kostenCents: 2 })) as unknown as VraagKamer, rem: async () => null, bronnen: { data: async () => ({ ...leeg, producten: [product] }), passages: async () => [passage] }, ...x });
beforeEach(() => { rijen.length = 0; });

describe('één vraag van begin tot eind', () => {
    it('geeft een gekeurd antwoord en bewaart bewijs, model en kosten', async () => {
        const u = await stelVraag(sb, 'o', wat());
        expect(u).toMatchObject({ status: 'goed', id: 'v1' });
        expect(rijen[0]).toMatchObject({ status: 'goed', kosten_cent: 2, model: 'claude-sonnet-5-6', bewijs: { stukken: [{ nr: '1', href: 'https://voorbeeld.test' }] } });
    });
    it.each([['De zak staat bol, wat nu?', 'veiligheid'], ['Hoe lang houdbaar in de koeling?', 'grens'], ['Maak een glutenvrij etiket', 'grens']])('%s: vast antwoord, geen AI en geen database nodig', async (vraag, status) => {
        const w = wat({ vraag, bronnen: { data: async () => { throw new Error('stuk'); }, passages: async () => { throw new Error('stuk'); } } });
        expect((await stelVraag(sb, 'o', w)).status).toBe(status);
        expect(w.claude).not.toHaveBeenCalled();
    });
    it('AI uit: laat zien wat er vaststaat', async () => expect(await stelVraag(sb, 'o', wat({ claude: null }))).toMatchObject({ status: 'uit', antwoord: null, bundel: { stukken: [{ nr: '1' }] } }));
    it('rem dicht: geen aanroep', async () => { const w = wat({ rem: async () => 'Op.' }); expect(await stelVraag(sb, 'o', w)).toMatchObject({ status: 'uit', reden: 'Op.' }); expect(w.claude).not.toHaveBeenCalled(); });
    it('AI kapot: geen fout op het scherm, wel wat er vaststaat', async () => { vi.spyOn(console, 'error').mockImplementation(() => {}); expect((await stelVraag(sb, 'o', wat({ claude: async () => { throw new Error('weg'); } }))).status).toBe('uit'); });
    it('afgekeurd: het slechte antwoord komt nergens terecht', async () => {
        const u = await stelVraag(sb, 'o', wat({ claude: async () => ({ json: { ...antwoord, nu: 'Dit is 5 dagen houdbaar.' }, tekst: '', kostenCents: 2 }) }));
        expect(u).toMatchObject({ status: 'afgekeurd', antwoord: null });
        expect(JSON.stringify([u, rijen])).not.toContain('5 dagen');
    });
});

describe('een open melding gaat voor', () => {
    const versies = [{ id: 'v', product_id: 'p1', nummer: 1, status: 'vastgelegd', stappen: [] }];
    const runs = [{ id: 'r', versie_id: 'v', is_fictief: false, status: 'klaar', nummer: 'A', dag: '2027-01-04' }];
    const melding = { id: 'm', run_id: 'r', veiligheid: true, blokkeert: true, wat: 'zak staat bol', afgesloten_at: null };
    const met = (o: object) => wat({ productId: 'p1', bronnen: { data: async () => ({ ...leeg, producten: [product], versies, runs, afwijkingen: [melding], ...o }) as unknown as ChefData, passages: async () => [passage] } });
    it('geen proefadvies en geen AI zolang de melding open staat', async () => {
        const w = met({});
        const u = await stelVraag(sb, 'o', w);
        expect(u.status).toBe('veiligheid');
        expect(JSON.stringify(u)).toContain('zak staat bol');
        expect(w.claude).not.toHaveBeenCalled();
    });
    it('afgesloten of ingetrokken: dan mag het weer', async () => {
        expect((await stelVraag(sb, 'o', met({ afwijkingen: [{ ...melding, afgesloten_at: '2027-01-05' }] }))).status).toBe('goed');
        expect((await stelVraag(sb, 'o', met({ afwijkingen: [], runs: [{ ...runs[0], status: 'ingetrokken', ingetrokken_reden: 'x' }] }))).status).toBe('goed');
    });
});

describe('wat de chef uit het dossier krijgt', () => {
    const data = {
        ...leeg, producten: [product], versies: [{ id: 'v', product_id: 'p1', nummer: 1, status: 'vastgelegd', stappen: [], basis_gram: 1000 }],
        runs: [{ id: 'echt', versie_id: 'v', is_fictief: false, status: 'klaar', nummer: 'A', dag: '2027-01-04' }, { id: 'oefen', versie_id: 'v', is_fictief: true, status: 'klaar', nummer: 'OEFEN', dag: '2027-01-05' }],
        metingen: ['echt', 'oefen'].flatMap((run_id, i) => [['rauw_in', 1000], ['gaar', i ? 333 : 600]].map(([moment, g]) => ({ id: `${run_id}${moment}`, run_id, portie_id: null, moment, grootheid: 'gewicht', waarde: g, netto_gram: g, herstelt_id: null, created_at: '2027-01-04' }))),
        proeven: [{ id: 'loopt', product_id: 'p1', titel: 'GEHEIM', vraag: 'x', status: 'bezig', is_fictief: false }], porties: [{ id: 'q', run_id: 'echt', proef_id: 'loopt', code: '417' }],
    } as unknown as ChefData;
    it('echte partijen wel, oefenpartijen en lopende proeven niet', () => {
        const tekst = JSON.stringify(dossierStukken(data, product));
        expect(tekst).toContain('60');
        for (const verboden of ['OEFEN', '33,3', 'GEHEIM', '417']) expect(tekst).not.toContain(verboden);
    });
});
