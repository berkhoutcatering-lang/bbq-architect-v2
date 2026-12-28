import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bewaarMailBestelling, naarBestelVoorstel, vanEigenFormulier, voorstelIdVan } from './bestelling';

const mail = { vanNaam: 'Test Klant', vanEmail: 'test@voorbeeld.nl' };
const gelezen = {
    naam: 'Testman', telefoon: '0612345678', ophaaldag: '2027-01-02', tijd: '10:00', opmerking: 'Oom haalt het op.', vegetarisch: 0, glutenvrij: 1, allergenen: ['noten'], onzeker: [],
    regels: [{ naam: 'charcuterie', aantal: 8, gram: null, toelichting: '2 plankjes' }, { naam: 'rollade', aantal: 2, gram: 3000, toelichting: '' }],
};

describe('naarBestelVoorstel', () => {
    it('een bestelling uit de mail: bron mail, met e-mailadres, regels zonder prijs', () => {
        expect(naarBestelVoorstel(gelezen, mail)).toMatchObject({
            naam: 'Testman', bron: 'mail', email: 'test@voorbeeld.nl', ophaaldag: '2027-01-02', tijd: '10:00', wens: 'Oom haalt het op.', aantalOnzeker: false,
            wensen: { glutenvrij: 1, allergenen: ['noten'] },
            regels: [
                { soort: 'op-maat', naam: 'charcuterie', aantal: 8, toelichting: '2 plankjes', stukCenten: null },
                { soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 3000, toelichting: '2 stuks' },
            ],
        });
    });
    it('geen bestelling, niets besteld of onleesbaar: null', () => {
        for (const x of [null, undefined, 'charcuterie', [], {}, { ...gelezen, regels: [] }, { ...gelezen, regels: [{ naam: '  ' }] }]) expect(naarBestelVoorstel(x, mail)).toBeNull();
    });
    it('geen of een onmogelijke dag wordt "ontbreekt", geen gok', () => {
        expect(naarBestelVoorstel({ ...gelezen, ophaaldag: null }, mail)?.ophaaldag).toBeNull();
        expect(naarBestelVoorstel({ ...gelezen, ophaaldag: 'zaterdag', tijd: 'ochtend' }, mail)).toMatchObject({ ophaaldag: null, tijd: null });
    });
    it('geen aantal: 1, met "aantal niet zeker"', () => {
        expect(naarBestelVoorstel({ ...gelezen, regels: [{ naam: 'hapjesplank', aantal: null, gram: null, toelichting: '' }] }, mail)).toMatchObject({ aantalOnzeker: true, regels: [{ aantal: 1 }] });
    });
    it('geen naam in de mail: de afzender; te veel regels wordt gemeld', () => {
        expect(naarBestelVoorstel({ ...gelezen, naam: '' }, mail)?.naam).toBe('Test Klant');
        const veel = naarBestelVoorstel({ ...gelezen, regels: Array.from({ length: 45 }, (_, i) => ({ naam: `product ${i}`, aantal: 1, gram: null, toelichting: '' })) }, mail)!;
        expect(veel.regels).toHaveLength(40);
        expect(veel.onzeker[0]).toContain('meer dan 40 regels');
    });
});

describe('vanEigenFormulier', () => {
    it('de melding van de site is al een aanvraag', () => {
        expect(vanEigenFormulier('Nieuwe aanvraag van Test Klant')).toBe(true);
        expect(vanEigenFormulier('Bestelling voor zaterdag')).toBe(false);
    });
});

/** Eén tabel in het geheugen, met alleen wat bewaarMailBestelling vraagt. */
function nepTabel(rijen: Record<string, unknown>[] = []) {
    const svc = { from: () => {
        let doe: 'lees' | 'wijzig' = 'lees', nieuw: Record<string, unknown> = {};
        const filters: ((r: Record<string, unknown>) => boolean)[] = [];
        const raak = () => rijen.filter((r) => filters.every((f) => f(r)));
        const k = {
            select: () => (doe === 'wijzig' ? Promise.resolve({ data: raak().map((r) => Object.assign(r, nieuw)), error: null }) : k),
            eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return k; },
            in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return k; },
            maybeSingle: async () => ({ data: raak()[0] ?? null, error: null }),
            insert: async (r: Record<string, unknown>) => { rijen.push({ status: 'open', resultaat: null, ...r }); return { error: null }; },
            update: (n: Record<string, unknown>) => { doe = 'wijzig'; nieuw = n; return k; },
        };
        return k;
    } };
    return { svc: svc as unknown as SupabaseClient, rijen };
}

describe('bewaarMailBestelling', () => {
    const voorstel = naarBestelVoorstel(gelezen, mail)!;
    const o = (ontvangen: number, naam = 'Testman') => ({ orgId: 'org', userId: 'u', threadId: 't1', voorstel: { ...voorstel, naam }, mail: { id: 'm1', van: 'Test Klant', onderwerp: 'Bestelling', ontvangen } });
    it('één voorstel per gesprek; een nieuwere mail werkt hem bij, een oudere niet', async () => {
        const { svc, rijen } = nepTabel();
        expect(await bewaarMailBestelling(svc, o(100))).toBe('nieuw');
        expect(await bewaarMailBestelling(svc, o(200, 'Testman, 10 personen'))).toBe('bijgewerkt');
        expect(await bewaarMailBestelling(svc, o(50, 'oud'))).toBe('ouder');
        expect(rijen).toHaveLength(1);
        expect(rijen[0]).toMatchObject({ id: voorstelIdVan('org', 't1'), organization_id: 'org', soort: 'bestelling', velden: { naam: 'Testman, 10 personen', mail: { ontvangen: 200 } } });
    });
    it('wat al in het systeem staat of is weggezet komt niet terug', async () => {
        const id = voorstelIdVan('org', 't1');
        const al = nepTabel([{ id, organization_id: 'org', status: 'uitgevoerd', resultaat: { tekst: 'Bestelling staat erin.' }, velden: {} }]);
        expect(await bewaarMailBestelling(al.svc, o(300))).toBe('al_verwerkt');
        const weg = nepTabel([{ id, organization_id: 'org', status: 'uitgevoerd', resultaat: { weggezet: true }, velden: {} }]);
        expect(await bewaarMailBestelling(weg.svc, o(300))).toBe('weggezet');
        expect([...al.rijen, ...weg.rijen].every((r) => r.status === 'uitgevoerd' && !(r.velden as { naam?: string }).naam)).toBe(true);
    });
    it('het id is een geldige uuid, per bedrijf en per gesprek anders', () => {
        const a = voorstelIdVan('org', 't1');
        expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(new Set([a, voorstelIdVan('org', 't2'), voorstelIdVan('org2', 't1')]).size).toBe(3);
    });
});
