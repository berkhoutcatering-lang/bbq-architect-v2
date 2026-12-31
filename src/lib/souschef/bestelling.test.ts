import { describe, expect, it } from 'vitest';
import { InvoerSchema } from '@/lib/winkel/handmatig';
import { BestelVoorstelSchema, DAG_ONTBREEKT, gewichtRegel, kaartVanBestelling, naarInvoer, waarschuwingen, type ArtikelInfo, type BestelVoorstel } from './bestelling';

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
    it('een regel zonder gekozen product wordt op maat, prijs volgt', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'stuk', slug: null, omschrijving: 'rollade', aantal: 1 }] });
        const uit = naarInvoer(v, [rollade, plank], uuid);
        expect(uit.invoer.regels).toEqual([{ soort: 'op-maat', naam: 'rollade', aantal: 1, toelichting: '', stukCenten: null, btwPct: 9 }]);
        expect(uit.meldingen).toEqual([]);
    });
    it('een onbekende slug wordt op maat', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2, 'bestaat-niet')] });
        expect(naarInvoer(v, [plank], uuid).invoer.regels).toEqual([{ soort: 'op-maat', naam: 'plank', aantal: 2, toelichting: '', stukCenten: null, btwPct: 9 }]);
    });
    it('gewicht zonder product: op maat, prijs na wegen', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 1500 }] });
        expect(naarInvoer(v, [], uuid).invoer.regels).toEqual([{ soort: 'op-maat', naam: 'rollade, ± 1,5 kg', aantal: 1, toelichting: 'Afrekenen na wegen.', stukCenten: null, btwPct: 9 }]);
    });
    it('een regel op maat houdt naam, toelichting, afgesproken prijs en btw', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'op-maat', naam: 'Wijn, zoet', aantal: 4, toelichting: 'wit of rosé', stukCenten: 895, btwPct: 21 }] });
        expect(naarInvoer(v, [], uuid).invoer.regels).toEqual([{ soort: 'op-maat', naam: 'Wijn, zoet', aantal: 4, toelichting: 'wit of rosé', stukCenten: 895, btwPct: 21 }]);
    });
    it('een stukartikel neemt nooit een prijs uit het voorstel over', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ ...stuk(2), prijs: 1, stukCenten: 1 }] });
        const uit = naarInvoer(v, [plank], uuid);
        expect(uit.invoer.regels[0]).toEqual({ soort: 'artikel', slug: 'charcuterie', aantal: 2, stukCenten: null, toelichting: '' });
    });
    it('kg-artikel als stuk besteld: op maat met uitleg, Ja blijft kunnen', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'stuk', slug: 'rollade', omschrijving: 'rollade', aantal: 2 }] });
        const uit = naarInvoer(v, [rollade], uuid);
        expect(uit.invoer.regels).toEqual([{ soort: 'op-maat', naam: 'Rollade', aantal: 2, toelichting: 'Gaat op gewicht: prijs na wegen.', stukCenten: null, btwPct: 9 }]);
        expect(uit.meldingen).toEqual(['Rollade gaat op gewicht; gaat erin op maat, prijs volgt.']);
        expect(kaartVanBestelling(v, [rollade], '2026-12-03', uuid).kanBevestigen).toBe(true);
    });
    it('aantal onzeker gaat mee en staat voorop in de opmerking', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, wens: 'Besteld via WhatsApp.', aantalOnzeker: true, regels: [stuk(2)] });
        expect(naarInvoer(v, [plank], uuid).invoer).toMatchObject({ aantalOnzeker: true, opmerking: 'Aantal nog niet zeker: navragen.\nBesteld via WhatsApp.' });
    });
    it('allergenen alleen als woord uit de lijst; hoofdletters maken niet uit', () => {
        expect(BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2)], wensen: { allergenen: ['Gluten'] } }).wensen.allergenen).toEqual(['gluten']);
        expect(BestelVoorstelSchema.safeParse({ ...basis, regels: [stuk(2)], wensen: { allergenen: ['coeliakie'] } }).success).toBe(false);
    });
    it('invoer: sleutel, bron, wens als opmerking, in de kassa', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, telefoon: '0612345678', wens: 'liever jong kaasje', regels: [stuk(2)] });
        const uit = naarInvoer(v, [plank], uuid);
        expect(InvoerSchema.parse(uit.invoer)).toMatchObject({ sleutel: uuid, bron: 'anders', klant: { naam: 'Jansen', telefoon: '0612345678', email: '' }, opmerking: 'liever jong kaasje', inDeKassa: true, datum: '2026-12-05' });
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
    it('een product dat uit staat gaat op maat, zonder te blokkeren', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2)] });
        expect(waarschuwingen(v, [{ ...plank, actief: false }], '2026-12-03')).toEqual([{ tekst: 'Borrelplank Charcuterie staat uit in de webshop; gaat erin op maat, prijs volgt.', blokkeert: false }]);
    });
    it('meer vegetariërs dan er besteld is blokkeert (net als Bestelling invoeren)', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [stuk(2)], wensen: { vegetarisch: 3 } });
        expect(waarschuwingen(v, [plank], '2026-12-03')).toContainEqual({ tekst: 'Meer vegetariërs dan er besteld is.', blokkeert: true });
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

describe('de dag ontbreekt', () => {
    const v = BestelVoorstelSchema.parse({ naam: 'Jansen', ophaaldag: null, regels: [stuk(2)] });
    it('null, leeg en weggelaten zijn alle drie "ontbreekt"; onzin blijft een fout', () => {
        for (const ophaaldag of [null, '', undefined]) expect(BestelVoorstelSchema.parse({ ...basis, ophaaldag, regels: [stuk(2)] }).ophaaldag).toBeNull();
        expect(BestelVoorstelSchema.safeParse({ ...basis, ophaaldag: '2026-02-31', regels: [stuk(2)] }).success).toBe(false);
    });
    it('het kaartje meldt het apart, en de server houdt hem tegen', () => {
        const k = kaartVanBestelling(v, [plank], '2026-12-03', uuid);
        expect(k).toMatchObject({ dagOntbreekt: true, kanBevestigen: true, waarschuwingen: [] });
        expect(k.regels.some((r) => r.label === 'Ophalen')).toBe(false);
        expect(waarschuwingen(v, [plank], '2026-12-03')).toContainEqual({ tekst: DAG_ONTBREEKT, blokkeert: true });
    });
    it('ook als iemand die controle overslaat komt hij er niet in', () => {
        expect(InvoerSchema.safeParse(naarInvoer(v, [plank], uuid).invoer).success).toBe(false);
    });
});

describe('herkomst en e-mail', () => {
    it('WhatsApp en het e-mailadres gaan mee naar de order', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, bron: 'whatsapp', email: 'test@voorbeeld.nl', regels: [stuk(2)] });
        expect(InvoerSchema.parse(naarInvoer(v, [plank], uuid).invoer)).toMatchObject({ bron: 'whatsapp', klant: { email: 'test@voorbeeld.nl' } });
        expect(kaartVanBestelling(v, [plank], '2026-12-03', uuid).regels).toContainEqual({ label: 'Binnen via', waarde: 'WhatsApp' });
    });
});

describe('kaartVanBestelling', () => {
    it('Ja kan ook bij een regel zonder product: die gaat op maat', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, regels: [{ soort: 'gewicht', slug: null, omschrijving: 'rollade', gram: 1500 }] });
        const k = kaartVanBestelling(v, [], '2026-12-03', uuid);
        expect(k.kanBevestigen).toBe(true);
        expect(k.regels).toContainEqual({ label: 'Product', waarde: '1 × rollade, ± 1,5 kg — Afrekenen na wegen. · prijs volgt' });
    });
    it('Ja kan bij een goede bestelling; regels in gewone taal', () => {
        const v = BestelVoorstelSchema.parse({ ...basis, tijd: '10:00', regels: [stuk(2), { soort: 'gewicht', slug: 'rollade', omschrijving: 'rollade', gram: 1500 }] });
        const k = kaartVanBestelling(v, [rollade, plank], '2026-12-03', uuid);
        expect(k).toMatchObject({ soort: 'voorstel', voorstelId: uuid, type: 'bestelling', titel: 'Bestelling Jansen', kanBevestigen: true });
        expect(k.regels).toEqual([
            { label: 'Naam', waarde: 'Jansen' },
            { label: 'Ophalen', waarde: 'zaterdag 5 december, 10:00' },
            { label: 'Binnen via', waarde: 'Anders' },
            { label: 'Product', waarde: '2 × Borrelplank Charcuterie · à € 12,50, samen € 25,00' },
            { label: 'Product', waarde: 'Rollade, ± 1,5 kg · € 18,95/kg · ± € 28,43, afrekenen na wegen' },
        ]);
    });
});
