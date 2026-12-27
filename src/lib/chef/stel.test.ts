import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VraagKamer } from '@/lib/kantoor/kamers/claude';
import { dossierStukken } from './bewijs';
import type { ChefData } from './laden';
import { POORT_ANTWOORD, POORT_VRAAG } from './poort';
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
/** Eén nep-AI voor alle drie de rollen: de vraag nakijken, antwoorden, het antwoord nakijken. */
const nep = (o: { soort?: string; bezwaren?: unknown; json?: unknown } = {}) => vi.fn(async (v: { schema?: unknown }) => ({ tekst: '', kostenCents: v.schema === POORT_VRAAG || v.schema === POORT_ANTWOORD ? 1 : 2, json: v.schema === POORT_VRAAG ? { soort: o.soort ?? 'vak' } : v.schema === POORT_ANTWOORD ? { bezwaren: o.bezwaren ?? [] } : o.json ?? antwoord })) as unknown as VraagKamer & ReturnType<typeof vi.fn>;
const wat = (x: Partial<Wat> = {}): Wat => ({ vraag: 'Wanneer moet de azijn erbij?', claude: nep(), rem: async () => null, bronnen: { data: async () => ({ ...leeg, producten: [product] }), passages: async () => [passage] }, ...x });
beforeEach(() => { rijen.length = 0; });

describe('één vraag van begin tot eind', () => {
    it('geeft een gekeurd antwoord en bewaart bewijs, model en kosten', async () => {
        const u = await stelVraag(sb, 'o', wat());
        expect(u).toMatchObject({ status: 'goed', id: 'v1' });
        expect(rijen[0]).toMatchObject({ status: 'goed', kosten_cent: 4, model: 'claude-sonnet-5-6', bewijs: { stukken: [{ nr: '1', href: 'https://voorbeeld.test' }] } });
    });
    it.each([['De zak staat bol, wat nu?', 'veiligheid'], ['Hoe lang houdbaar in de koeling?', 'grens'], ['Maak een glutenvrij etiket', 'grens']])('%s: vast antwoord, geen AI en geen database nodig', async (vraag, status) => {
        const w = wat({ vraag, bronnen: { data: async () => { throw new Error('stuk'); }, passages: async () => { throw new Error('stuk'); } } });
        expect((await stelVraag(sb, 'o', w)).status).toBe(status);
        expect(w.claude).not.toHaveBeenCalled();
    });
    it('AI uit: laat zien wat er vaststaat', async () => expect(await stelVraag(sb, 'o', wat({ claude: null }))).toMatchObject({ status: 'uit', antwoord: null, bundel: { stukken: [{ nr: '1' }] } }));
    it('rem dicht: geen aanroep', async () => { const w = wat({ rem: async () => 'Op.' }); expect(await stelVraag(sb, 'o', w)).toMatchObject({ status: 'uit', reden: expect.stringMatching(/^Op\. .*apart/) }); expect(w.claude).not.toHaveBeenCalled(); });
    it('AI kapot: geen fout op het scherm, wel wat er vaststaat', async () => { vi.spyOn(console, 'error').mockImplementation(() => {}); expect((await stelVraag(sb, 'o', wat({ claude: async () => { throw new Error('weg'); } }))).status).toBe('uit'); });
    it('afgekeurd: het slechte antwoord komt nergens terecht', async () => {
        const u = await stelVraag(sb, 'o', wat({ claude: nep({ json: { ...antwoord, nu: 'Dit is 5 dagen houdbaar.' } }) }));
        expect(u).toMatchObject({ status: 'afgekeurd', antwoord: null });
        expect(JSON.stringify([u, rijen])).not.toContain('5 dagen');
    });
});

describe('het tweede slot', () => {
    it.each([['veiligheid', 'veiligheid', /apart zetten/], ['houdbaarheid', 'grens', /bewaartijd/], ['allergenen', 'grens', /allergenen/], ['vrijgave', 'grens', /Vrijgeven/], ['grenswaarde', 'grens', /veiligheidsgrens/]])('de vraag is %s: vast antwoord, en de chef wordt niet gevraagd', async (soort, status, titel) => {
        const claude = nep({ soort }), u = await stelVraag(sb, 'o', wat({ claude }));
        expect(u).toMatchObject({ status, vast: { titel: expect.stringMatching(titel) } }); expect(claude).toHaveBeenCalledTimes(1);
    });
    it('een antwoord met bezwaar komt niet op het scherm', async () => {
        const claude = nep({ bezwaren: [{ zin: 'GEVAARLIJK', waarom: 'mag niet' }] });
        expect(await stelVraag(sb, 'o', wat({ claude }))).toMatchObject({ status: 'afgekeurd', antwoord: null }); expect(claude).toHaveBeenCalledTimes(5);
    });
    it.each([[{ soort: 'iets anders' }, 'uit'], [{ bezwaren: 'geen' }, 'afgekeurd']])('kapotte controle: geen antwoord', async (o, status) => { vi.spyOn(console, 'error').mockImplementation(() => {}); expect(await stelVraag(sb, 'o', wat({ claude: nep(o) }))).toMatchObject({ status, antwoord: null }); });
    it('geen budget om na te kijken: geen antwoord', async () => { let n = 0; expect(await stelVraag(sb, 'o', wat({ rem: async () => (n++ === 0 ? null : 'Op.') }))).toMatchObject({ status: 'afgekeurd', antwoord: null }); });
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

describe('een melding houdt ook tegen als het product niet precies gekozen is', () => {
    const spek = { id: 'p2', naam: 'Buikspek', status: 'actief', volgorde: 1 } as Product;
    const v = (id: string, product_id: string) => ({ id, product_id, nummer: 1, status: 'vastgelegd', stappen: [] }), r = (id: string, versie_id: string, x = {}) => ({ id, versie_id, is_fictief: false, status: 'klaar', nummer: id, dag: '2027-01-04', ...x });
    const basis = { ...leeg, producten: [product, spek], versies: [v('v1', 'p1'), v('v2', 'p2'), v('vs', 'saus')], runs: [r('A', 'v1'), r('B', 'v2')], afwijkingen: [{ id: 'm', run_id: 'A', veiligheid: true, blokkeert: true, wat: 'glas', afgesloten_at: null }] };
    const stel = (vraag: string, productId: string | null, o = {}) => stelVraag(sb, 'o', wat({ vraag, productId, bronnen: { data: async () => ({ ...basis, ...o }) as unknown as ChefData, passages: async () => [passage] } }));
    it('geen product genoemd: eerst kiezen', async () => expect(await stel('Hoe maak ik het vlees smeuiger?', null)).toMatchObject({ status: 'veiligheid', vast: { titel: expect.stringMatching(/Kies eerst/) } }));
    it('ander product gekozen, maar de vraag gaat over het gemelde', async () => expect((await stel('Hoe maak ik de pulled pork smeuiger?', 'p2')).status).toBe('veiligheid'));
    it('een vraag over een ander product mag gewoon', async () => expect((await stel('Hoe maak ik het buikspek krokanter?', null)).status).toBe('goed'));
    it('ingetrokken met de melding nog open: afgehandeld', async () => expect((await stel('Wanneer moet de azijn erbij?', 'p1', { runs: [r('A', 'v1', { status: 'ingetrokken', ingetrokken_reden: 'glas' })] })).status).toBe('goed'));
    it('saus uit een ingetrokken partij erin: dicht', async () => expect((await stel('Wanneer moet de azijn erbij?', 'p1', { afwijkingen: [], runs: [...basis.runs, r('S', 'vs', { status: 'ingetrokken', ingetrokken_reden: 'glas' })], afstamming: [{ id: 'a', van_run_id: 'S', van_portie_id: null, naar_run_id: 'A', gram: 5 }] })).status).toBe('veiligheid'));
});

describe('wat de chef uit het dossier krijgt', () => {
    const data = {
        ...leeg, producten: [product], versies: [{ id: 'v', product_id: 'p1', nummer: 1, status: 'vastgelegd', stappen: [], basis_gram: 1000 }],
        runs: [{ id: 'echt', versie_id: 'v', is_fictief: false, status: 'klaar', nummer: 'A', dag: '2027-01-04' }, { id: 'oefen', versie_id: 'v', is_fictief: true, status: 'klaar', nummer: 'OEFEN', dag: '2027-01-05' }],
        metingen: ['echt', 'oefen'].flatMap((run_id, i) => [['rauw_in', 1000], ['gaar', i ? 333 : 600]].map(([moment, g]) => ({ id: `${run_id}${moment}`, run_id, portie_id: null, moment, grootheid: 'gewicht', waarde: g, netto_gram: g, herstelt_id: null, created_at: '2027-01-04' }))),
        proeven: [{ id: 'loopt', product_id: 'p1', titel: 'GEHEIM', vraag: 'x', status: 'bezig', is_fictief: false }], porties: [{ id: 'q', run_id: 'echt', proef_id: 'loopt', code: '417' }],
    } as unknown as ChefData;
    it('een proef met een ingetrokken partij telt niet als uitslag', () => {
        const d = { ...leeg, producten: [product], versies: data.versies, runs: [{ ...data.runs[0], status: 'ingetrokken', ingetrokken_reden: 'x' }], proeven: [{ id: 'k', product_id: 'p1', titel: 'T', vraag: 'V?', status: 'besloten', is_fictief: false }], varianten: [{ id: 'A', proef_id: 'k', letter: 'A', naam: 'Vers' }], porties: [{ id: 'q', run_id: 'echt', proef_id: 'k', code: '417' }], beoordelingen: [{ proef_id: 'k', portie_id: 'q', proever: 'Eik', score: 5, created_at: '1' }], besluiten: [{ proef_id: 'k', uitkomst: 'door', reden: 'REDEN' }] } as unknown as ChefData;
        const tekst = JSON.stringify(dossierStukken(d, product, { k: [{ portie_id: 'q', variant_id: 'A' }] as never }));
        expect(tekst).toContain('telt niet'); expect(tekst).not.toMatch(/REDEN|cijfers/);
    });
    it('echte partijen wel, oefenpartijen en lopende proeven niet', () => {
        const tekst = JSON.stringify(dossierStukken(data, product));
        expect(tekst).toContain('60');
        for (const verboden of ['OEFEN', '33,3', 'GEHEIM', '417']) expect(tekst).not.toContain(verboden);
    });
});
