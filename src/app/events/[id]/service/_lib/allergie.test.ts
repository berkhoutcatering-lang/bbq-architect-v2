import { describe, expect, it } from 'vitest';
import { berekenNu } from '../_components/v2/helpers';
import { allergieRegels } from '@/app/api/chef-coach/allergieRegels';
import { allergieOpErnst, allergieStand, allergieVoorRook, allergieWaar, allergieWat } from './allergie';
import type { AllergyEntry } from '../_types/service';

const gast = (o: Partial<AllergyEntry>): AllergyEntry => ({ table: 1, seat: 0, name: 'Proefgast', allergens: ['G'], note: '', severity: 'normal', ...o });

describe('allergieën op het servicescherm', () => {
    it('een notitie verdringt het allergeen niet', () => {
        expect(allergieWat(gast({ note: 'ook geen sporen' }))).toBe('Gluten, ook geen sporen');
        expect(allergieWat(gast({ note: 'gluten' }))).toBe('Gluten');
    });
    it('zegt eerlijk dat de tafel of de allergie niet is ingevuld', () => {
        expect(allergieWaar(gast({ table: 0 }))).toBe('Tafel onbekend');
        expect(allergieWat(gast({ allergens: [] }))).toBe('allergie, niet ingevuld welke');
    });
    it('laat niemand weg en zet de ernstigste bovenaan', () => {
        const lijst = [gast({ table: 1 }), gast({ table: 9, severity: 'critical' }), gast({ table: 0 }), gast({ table: 5, severity: 'high' })];
        expect(allergieOpErnst(lijst).map((a) => a.table)).toEqual([9, 5, 0, 1]);
    });
    it('een strenge allergie zonder tafel valt niet weg', () => {
        expect(allergieStand({ allergyTable: [gast({ table: 0, severity: 'critical' })] })).toMatchObject({ toon: 'crit', kop: 'Tafel onbekend: gluten' });
    });
    it('niets ingevuld is geen geruststelling', () => {
        expect(allergieStand({ allergyTable: [], allergieGelezen: true })).toEqual({ toon: 'warn', kop: 'Allergieën niet ingevuld', sub: 'vraag het na' });
        expect(allergieStand({ allergyTable: [], allergieGelezen: false }).kop).toBe('Allergieën niet gelezen');
    });
    it('gewone allergieën worden genoemd, niet weggezet als "geen strenge"', () => {
        expect(allergieStand({ allergyTable: [gast({}), gast({ table: 2 })] })).toEqual({ toon: 'info', kop: '2 gasten met een allergie', sub: 'staat in de lijst' });
    });
    it('Rook krijgt iedereen mee en hoort het als er niets is ingevuld', () => {
        const rook = allergieRegels(allergieVoorRook({ allergyTable: [gast({ table: 0, name: 'Proefgast A' }), gast({ table: 3, name: 'Proefgast B', allergens: ['N'] })], allergieGelezen: true })).join('\n');
        expect(rook).toContain('(tafel onbekend) Proefgast A');
        expect(rook).toContain('T3 Proefgast B:  [N] (critical)');
        expect(rook).not.toContain('NIETS INGEVULD');
        expect(allergieRegels(allergieVoorRook({ allergyTable: [], allergieGelezen: true })).join()).toContain('NIETS INGEVULD');
        expect(allergieRegels({}).join()).toContain('NIETS INGEVULD');
        expect(allergieRegels({ allergieGelezen: false, allergies: [] }).join()).toContain('NIET GELEZEN');
    });
});

describe('mise op het servicescherm', () => {
    const stand = (mise: { item: string; qty: string }[], af: Record<string, boolean> = {}) =>
        berekenNu({ mise, steps: [] } as never, { mise: af, stappen: {}, kwaliteit: {} }).mise;
    it('zonder lijst staat er niet dat alles klaar is', () => {
        expect(stand([])).toEqual({ toon: 'info', kop: 'Geen mise-lijst', sub: 'niets om af te vinken' });
    });
    it('is pas compleet als alles is afgevinkt', () => {
        const lijst = [{ item: 'Boter', qty: '1 kg' }, { item: 'Zout', qty: '50 g' }];
        expect(stand(lijst)).toMatchObject({ toon: 'warn', kop: 'Boter +1' });
        expect(stand(lijst, { 0: true })).toMatchObject({ toon: 'warn', kop: 'Zout' });
        expect(stand(lijst, { 0: true, 1: true }).kop).toBe('Mise compleet');
    });
});
