import { describe, expect, it } from 'vitest';
import { InvoerSchema } from '@/lib/winkel/handmatig';
import { BestelVoorstelSchema, gewichtRegel, kaartVanBestelling, naarInvoer, waarschuwingen, type ArtikelInfo, type BestelVoorstel } from './bestelling';

const uuid = '11111111-2222-4333-8444-555555555555';
const rollade: ArtikelInfo = { slug: 'rollade', naam: 'Rollade', actief: true, prijs_cents: null, verkoop_per: 'kg', kiloprijs_cents: 1895, btw_pct: 9, minimum: 1 };
const plank: ArtikelInfo = { slug: 'charcuterie', naam: 'Borrelplank Charcuterie', actief: true, prijs_cents: 1250, verkoop_per: 'stuk', kiloprijs_cents: null, btw_pct: 9, minimum: 2 };
// 2026-12-05 is een zaterdag; vandaag in de tests is donderdag 2026-12-03.
const basis = { naam: 'Jansen', ophaaldag: '2026-12-05', regels: [] as BestelVoorstel['regels'] };
const stuk = (aantal: number, slug: string | null = 'charcuterie') => ({ soort: 'stuk' as const, slug, omschrijving: 'plank', aantal });

describe('gewichtRegel', () => {
    it('gewicht wordt een regel op maat met prijs volgt en een ongeveer-bedrag', () => {
        expect(gewichtRegel(rollade, 1500)).toEqual({
            soort: 'op-maat', naam: 'Rollade, ± 1,5 kg', aantal: 1, stukCenten: null, btwPct: 9,
            toelichting: 'Kiloprijs € 18,95. Ongeveer € 28,43 voor 1,5 kg; afrekenen na wegen.',
        });
    });
    it('750 gram heet 0,75 kg', () => {
        expect(gewichtRegel(rollade, 750)).toMatchObject({ naam: 'Rollade, ± 0,75 kg' });
    });
    it('zonder kiloprijs: prijs volgt, nooit € 0', () => {
        expect(gewichtRegel({ ...rollade, kiloprijs_cents: null }, 1500).toelichting).toBe('Kiloprijs onbekend: prijs volgt na wegen.');
    });
});

describe('naarInvoer', () => {
    it('een regel zonder gekozen product gaat er niet in', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'stuk', slug: null, omschrijving: 'rollade', aantal: 1 }] });
        expect(naarInvoer(v, [rollade, plank], uuid)).toEqual({ ok: false, fouten: ['Kies het product voor "rollade".'] });
    });
    it('een onbekende slug gaat er niet in', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2, 'bestaat-niet')] });
        expect(naarInvoer(v, [plank], uuid)).toEqual({ ok: false, fouten: ['Kies het product voor "plank".'] });
    });
    it('een stukartikel neemt nooit een prijs uit het voorstel over', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ ...stuk(2), prijs: 1, stukCenten: 1 }] });
        const uit = naarInvoer(v, [plank], uuid);
        expect(uit.ok && uit.invoer.regels[0]).toEqual({ soort: 'artikel', slug: 'charcuterie', aantal: 2, stukCenten: null, toelichting: '' });
    });
    it('kg-artikel als stuk besteld: fout met uitleg', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'stuk', slug: 'rollade', omschrijving: 'rollade', aantal: 2 }] });
        expect(naarInvoer(v, [rollade], uuid)).toEqual({ ok: false, fouten: ['Rollade gaat op gewicht. Zeg hoeveel gram of kilo.'] });
    });
    it('invoer: sleutel, bron, wens als opmerking, in de kassa', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, telefoon: '0612345678', wens: 'liever jong kaasje', regels: [stuk(2)] });
        const uit = naarInvoer(v, [plank], uuid);
        expect(uit.ok && InvoerSchema.parse(uit.invoer)).toMatchObject({ sleutel: uuid, bron: 'anders', klant: { naam: 'Jansen', telefoon: '0612345678', email: '' }, opmerking: 'liever jong kaasje', inDeKassa: true, datum: '2026-12-05' });
    });
});

describe('waarschuwingen', () => {
    it('ophaaldag in het verleden blokkeert Ja', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, ophaaldag: '2026-12-02', regels: [stuk(2)] });
        expect(waarschuwingen(v, [plank], '2026-12-03')).toContainEqual({ tekst: 'Die ophaaldag is al geweest.', blokkeert: true });
    });
    it('onder het minimum waarschuwt maar blokkeert niet', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(1)] });
        expect(waarschuwingen(v, [plank], '2026-12-03')).toContainEqual({ tekst: 'Borrelplank Charcuterie: minimaal 2.', blokkeert: false });
    });
    it('een product dat uit staat blokkeert', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2)] });
        expect(waarschuwingen(v, [{ ...plank, actief: false }], '2026-12-03')).toContainEqual({ tekst: 'Borrelplank Charcuterie staat uit.', blokkeert: true });
    });
    it('ophalen op maandag en vandaag: waarschuwen, niet blokkeren', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, ophaaldag: '2026-12-07', regels: [stuk(2)] });
        expect(waarschuwingen(v, [plank], '2026-12-07')).toEqual([
            { tekst: 'Ophalen kan wo t/m za.', blokkeert: false },
            { tekst: 'In de winkel minstens 1 dag van tevoren bestellen.', blokkeert: false },
        ]);
    });
    it('wat Claude niet zeker wist komt erbij', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2)], onzeker: ['telefoonnummer slecht leesbaar'] });
        expect(waarschuwingen(v, [plank], '2026-12-03')).toEqual([{ tekst: 'Niet zeker: telefoonnummer slecht leesbaar', blokkeert: false }]);
    });
});

describe('kaartVanBestelling', () => {
    it('Ja kan niet bij een regel zonder product', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 1500 }] });
        const k = kaartVanBestelling(v, [rollade], '2026-12-03', uuid);
        expect(k.kanBevestigen).toBe(false);
        expect(k.waarschuwingen).toContain('Kies het product voor "rollade".');
    });
    it('Ja kan bij een goede bestelling; regels in gewone taal', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, tijd: '10:00', regels: [stuk(2), { soort: 'gewicht', slug: 'rollade', omschrijving: 'rollade', gram: 1500 }] });
        const k = kaartVanBestelling(v, [rollade, plank], '2026-12-03', uuid);
        expect(k).toMatchObject({ soort: 'voorstel', voorstelId: uuid, type: 'bestelling', titel: 'Bestelling Jansen', kanBevestigen: true });
        expect(k.regels).toEqual([
            { label: 'Naam', waarde: 'Jansen' },
            { label: 'Ophalen', waarde: 'zaterdag 5 december, 10:00' },
            { label: 'Product', waarde: '2 × Borrelplank Charcuterie' },
            { label: 'Product', waarde: 'Rollade, ± 1,5 kg · € 18,95/kg · ± € 28,43, afrekenen na wegen' },
        ]);
    });
});
