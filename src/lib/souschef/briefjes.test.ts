// De briefjes en WhatsApp-gesprekken van 10 december 2026 (HB-2026-0015 t/m 0032),
// zoals de souschef ze hoort te lezen. Lijkt een regel op een product, dan vraagt het kaartje
// "Is het deze?" met de prijs erbij. Kiest Mathijs niets, dan gaat de regel op maat, prijs volgt.
// De leesregels zelf staan in prompt.ts; hier staat wat er daarna van komt.
import { describe, expect, it } from 'vitest';
import { bouwHandmatig, InvoerSchema, letOpPunten, OP_MAAT_SLUG, type HandmatigeBronnen } from '@/lib/winkel/handmatig';
import type { Artikel } from '@/lib/winkel/rekenen';
import { BestelVoorstelSchema, kaartVanBestelling, naarInvoer, type ArtikelInfo } from './bestelling';

const VANDAAG = '2026-12-10'; // donderdag
const ID = '11111111-2222-4333-8444-555555555555';

/* Wat er in het systeem staat. */
const CATALOGUS: ArtikelInfo[] = [
    { slug: 'charcuterie', naam: 'Borrelplank Charcuterie', actief: true, prijs_cents: 1250, verkoop_per: 'stuk', kiloprijs_cents: null, btw_pct: 9, minimum: 2 },
    { slug: 'kerst-box', naam: 'Kerst-Box', actief: true, prijs_cents: 2350, verkoop_per: 'stuk', kiloprijs_cents: null, btw_pct: 9, minimum: 2 },
];
const OP_MAAT: Artikel = {
    id: 'a-maat', slug: OP_MAAT_SLUG, naam: 'Op maat', eenheid: 'per stuk', telt: 'stuks', prijs_cents: null, btw_pct: 9, minimum: 1, maximum: null,
    verzendbaar: false, gekoeld: false, moment_soort: 'geen', moment_groep: null, afhaalmoment_tekst: null, capaciteit_soort: 'regel',
    doos_klein_max: null, doos_groot: null, voorraad: null, actief: true, publiek: false,
};
const BRON: HandmatigeBronnen = { artikelen: [OP_MAAT], producten: [], slots: [] };

const opMaat = (naam: string, aantal: number, toelichting = '', stukCenten: number | null = null, btwPct: 9 | 21 = 9) =>
    ({ soort: 'op-maat' as const, naam, aantal, toelichting, stukCenten, btwPct });

interface Geval {
    bron: string;
    voorstel: Record<string, unknown>;
    /** De productregels op het kaartje. */
    producten: string[];
    ophalen: string;
    letOp?: string[];
    prijsVolgt: number;
    subtotaal?: number;
}

const GEVALLEN: Geval[] = [
    {
        bron: 'Briefje "Bacon weinig vet / 5x35 plakken / 18 dec" (naast een ander briefje)',
        voorstel: { naam: 'Onbekend (bacon)', ophaaldag: '2026-12-18', wens: 'Naam en telefoon vragen bij het ophalen.', regels: [opMaat('Bacon, weinig vet', 5, '5 zakjes van 35 plakken, snijmachine stand 2 (voor spekdikken)')] },
        producten: ['5 × Bacon, weinig vet — 5 zakjes van 35 plakken, snijmachine stand 2 (voor spekdikken) · prijs volgt'],
        ophalen: 'vrijdag 18 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "Jan de Vries / 750 : 5 zakjes / gerookt / 06 11 22 33 44" (aparte bon, geen datum)',
        voorstel: { naam: 'Jan de Vries', telefoon: '0611223344', ophaaldag: '2026-12-18', wens: 'Ophaaldag nog navragen.', onzeker: ['ophaaldag stond niet op het briefje'], regels: [opMaat('Spekblokjes, gerookt', 1, '750 g, verdeeld over 5 zakjes')] },
        producten: ['1 × Spekblokjes, gerookt — 750 g, verdeeld over 5 zakjes · prijs volgt'],
        ophalen: 'vrijdag 18 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "gourmet schaal 8 pers basis / 19 december / onderhouds ploeg Henk Bakker"',
        voorstel: { naam: 'Onderhoudsploeg Henk Bakker', ophaaldag: '2026-12-19', regels: [opMaat('Gourmetschaal basis', 8)] },
        producten: ['8 × Gourmetschaal basis · prijs volgt'],
        ophalen: 'zaterdag 19 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje buffet Berkhof Mirjam, 1e kerstdag 18:00, leveren, 12 man (18 man), pulled pork doorgestreept',
        voorstel: {
            naam: 'Mirjam Berkhof', ophaaldag: '2026-12-25', tijd: '18:00',
            wens: 'Leveren om 18:00. Servies voor 18 (kleine eters), 1x chafing, 6x bak 1/3. Pulled pork vervalt.',
            onzeker: ['12 man (18 man): eten voor 12, servies voor 18?', 'naam gelezen als "Bericht", lijkt op Berkhof'],
            regels: [opMaat('Buffet', 12, '12 personen: spareribs, buikspek, pulled chicken, rendang, aardappelsalade')],
        },
        producten: ['12 × Buffet — 12 personen: spareribs, buikspek, pulled chicken, rendang, aardappelsalade · prijs volgt'],
        ophalen: 'vrijdag 25 december, 18:00',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "gourmet / 2x BBQ / Jan Meijer / 23e ophalen"',
        voorstel: { naam: 'Jan Meijer', ophaaldag: '2026-12-23', aantalOnzeker: true, wens: 'Aantal personen navragen.', regels: [opMaat('Gourmet, 2x BBQ', 1)] },
        producten: ['1 × Gourmet, 2x BBQ · prijs volgt'],
        ophalen: 'woensdag 23 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "Mariëlle Bakker / gourmet basis / 1⊗ personen / 2de kerstdag" (cijfer doorgekrast)',
        voorstel: { naam: 'Mariëlle Bakker', ophaaldag: '2026-12-26', onzeker: ['aantal doorgekrast: 10 personen?'], regels: [opMaat('Gourmet basis', 10)] },
        producten: ['10 × Gourmet basis · prijs volgt'],
        ophalen: 'zaterdag 26 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "Mariëlle Bakker / 15 pers borrelplank charcuterie / 3 plankjes / 1ste kerstdag"',
        voorstel: { naam: 'Mariëlle Bakker', ophaaldag: '2026-12-25', regels: [opMaat('Borrelplank charcuterie', 15, '3 plankjes')] },
        producten: ['15 × Borrelplank charcuterie — 3 plankjes · prijs volgt'],
        ophalen: 'vrijdag 25 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "Hoekstra / De luxe borrel / 10 personen / 2 plankjes / 1ste kerstdag"',
        voorstel: { naam: 'Hoekstra', ophaaldag: '2026-12-25', regels: [opMaat('De luxe borrel', 10, '2 plankjes')] },
        producten: ['10 × De luxe borrel — 2 plankjes · prijs volgt'],
        ophalen: 'vrijdag 25 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "Corine / gourmet simpel / 6 pax / 1e kerstdag"',
        voorstel: { naam: 'Corine', ophaaldag: '2026-12-25', regels: [opMaat('Gourmet simpel', 6)] },
        producten: ['6 × Gourmet simpel · prijs volgt'],
        ophalen: 'vrijdag 25 december',
        prijsVolgt: 1,
    },
    {
        bron: 'Briefje "donderdag 17e / charcuterie 2 pax / Van der Molen / 1x droge worst niet te hard"',
        voorstel: { naam: 'Van der Molen', ophaaldag: '2026-12-17', regels: [opMaat('Charcuterie', 2), opMaat('Droge worst', 1, 'niet te hard')] },
        producten: ['2 × Charcuterie · prijs volgt', '1 × Droge worst — niet te hard · prijs volgt'],
        ophalen: 'donderdag 17 december',
        prijsVolgt: 2,
    },
    {
        bron: 'Menukaart Slipjacht + "9 januarie 60 man, slipjacht"',
        voorstel: { naam: 'An Jansen (Bedrijf X)', ophaaldag: '2027-01-09', wens: 'Slipjacht.', regels: [opMaat('Menu Slipjacht', 60, 'Gerechten volgens de menukaart Slipjacht.')] },
        producten: ['60 × Menu Slipjacht — Gerechten volgens de menukaart Slipjacht. · prijs volgt'],
        ophalen: 'zaterdag 9 januari 2027',
        prijsVolgt: 1,
    },
    {
        bron: 'WhatsApp 06-55556666, kerst vriendengroep, 23,50 pp afgesproken',
        voorstel: {
            naam: '06-55556666 (kerst vriendengroep)', telefoon: '0655556666', ophaaldag: '2026-12-19', tijd: '12:00', wens: 'Besteld via WhatsApp.',
            wensen: { overig: ['1 persoon geen gamba, buikspek of steak: spareribje en salade', 'zwanger: gamba goed gaar'] },
            regels: [opMaat('Kerst-Box in ovenbakjes', 12, '', 2350)],
        },
        producten: ['12 × Kerst-Box in ovenbakjes · à € 23,50'],
        ophalen: 'zaterdag 19 december, 12:00',
        letOp: ['! 1 persoon geen gamba, buikspek of steak: spareribje en salade', '! zwanger: gamba goed gaar'],
        prijsVolgt: 0,
        subtotaal: 28_200,
    },
    {
        bron: 'WhatsApp Bedrijf X: 17 april, 62 jaar getrouwd, 8 gangen, tussen de 12 en 16 mensen, Jachtkamer',
        voorstel: { naam: 'Bedrijf X', ophaaldag: '2027-04-17', aantalOnzeker: true, wens: 'Besteld via WhatsApp.', regels: [opMaat('8-gangendiner', 16, '62 jaar getrouwd, Jachtkamer. Tussen de 12 en 16 mensen.')] },
        producten: ['16 × 8-gangendiner — 62 jaar getrouwd, Jachtkamer. Tussen de 12 en 16 mensen. · prijs volgt'],
        ophalen: 'zaterdag 17 april 2027',
        prijsVolgt: 1,
    },
    {
        bron: 'WhatsApp Anja de Boer: voor de 19de 4 wijntjes (zoeter) en een hapjesschaal voor 5 man',
        voorstel: { naam: 'Anja de Boer', ophaaldag: '2026-12-19', wens: 'Besteld via WhatsApp.', regels: [opMaat('Wijn, zoet (wit of rosé)', 4, '', null, 21), opMaat('Hapjesschaal', 5)] },
        producten: ['4 × Wijn, zoet (wit of rosé) · prijs volgt', '5 × Hapjesschaal · prijs volgt'],
        ophalen: 'zaterdag 19 december',
        prijsVolgt: 2,
    },
    {
        bron: 'WhatsApp Eva de Wit, bon 1: kalkoen 3 à 4 kilo',
        voorstel: { naam: 'Eva de Wit', ophaaldag: '2026-12-25', wens: 'Besteld via WhatsApp.', regels: [opMaat('Kerstkalkoen', 1, '3 à 4 kilo')] },
        producten: ['1 × Kerstkalkoen — 3 à 4 kilo · prijs volgt'],
        ophalen: 'vrijdag 25 december',
        prijsVolgt: 1,
    },
    {
        bron: 'WhatsApp Eva de Wit, bon 2: 2e kerstdag 5 gourmetpakketten, 2 helemaal glutenvrij ivm coeliakie',
        voorstel: {
            naam: 'Eva de Wit', ophaaldag: '2026-12-26', wens: 'Besteld via WhatsApp.',
            wensen: { glutenvrij: 2, allergenen: ['gluten'] },
            regels: [opMaat('BBQ-gourmetpakket', 5, '2 helemaal glutenvrij (coeliakie)', 2350)],
        },
        producten: ['5 × BBQ-gourmetpakket — 2 helemaal glutenvrij (coeliakie) · à € 23,50'],
        ophalen: 'zaterdag 26 december',
        letOp: ['! allergie: gluten', '! 2 glutenvrij'],
        prijsVolgt: 0,
        subtotaal: 11_750,
    },
    {
        bron: 'WhatsApp Anne (praktijk): 10 kerstpakketten zonder alcohol, 40-50 euro, ma 21 dec, Tom haalt',
        voorstel: { naam: 'Anne (praktijk)', ophaaldag: '2026-12-21', wens: 'Besteld via WhatsApp. Tom haalt ze op.', regels: [opMaat('Kerstpakket zonder alcohol', 10, 'Budget 40-50 euro per pakket.')] },
        producten: ['10 × Kerstpakket zonder alcohol — Budget 40-50 euro per pakket. · prijs volgt'],
        ophalen: 'maandag 21 december',
        prijsVolgt: 1,
    },
];

describe('briefjes en WhatsApp van 10 december', () => {
    for (const g of GEVALLEN) {
        it(g.bron, () => {
            const v = BestelVoorstelSchema.parse(g.voorstel);
            const k = kaartVanBestelling(v, CATALOGUS, VANDAAG, ID);

            /* Ja kan zodra er gekozen is; niets blokkeert. */
            expect(k.kanBevestigen).toBe(true);
            expect(k.waarschuwingen.join(' ')).not.toMatch(/Kies het product/);
            expect(k.regels.filter((r) => r.label === 'Product').map((r) => r.waarde)).toEqual(g.producten.map((p, i) => (k.keuzes!.some((x) => x.regel === i) ? p.replace(/ · prijs volgt$/, '') : p)));
            expect(k.regels.find((r) => r.label === 'Ophalen')?.waarde).toBe(g.ophalen);
            expect(k.regels.filter((r) => r.label === 'Let op').map((r) => r.waarde)).toEqual(g.letOp ?? []);

            /* Niets gekozen: het komt door Bestelling invoeren heen, alles op maat, nooit een mail (geen e-mailadres). */
            const invoer = InvoerSchema.parse(naarInvoer(v, CATALOGUS, ID).invoer);
            expect(invoer.klant.email).toBe('');
            expect(invoer.regels.every((r) => r.soort === 'op-maat')).toBe(true);
            const plan = bouwHandmatig(invoer, BRON);
            expect(plan.ok).toBe(true);
            if (!plan.ok) return;
            expect(plan.plan.prijsVolgt).toBe(g.prijsVolgt);
            expect(plan.plan.subtotaalCenten).toBe(g.subtotaal ?? 0);
            expect(letOpPunten(invoer.wensen)).toEqual(g.letOp ?? []);
        });
    }

    it('"15 pers borrelplank charcuterie" krijgt de keuze met de prijs erbij; een kerstkalkoen niet', () => {
        const kaart = (naam: string) => kaartVanBestelling(BestelVoorstelSchema.parse(GEVALLEN.find((g) => g.bron.includes(naam))!.voorstel), CATALOGUS, VANDAAG, ID);
        expect(kaart('15 pers borrelplank charcuterie').keuzes).toEqual([{ regel: 0, tekst: 'Borrelplank charcuterie', opties: [{ slug: 'charcuterie', naam: 'Borrelplank Charcuterie', prijs: '€ 12,50 per stuk', centen: 1250, perKg: false, minimum: 2 }] }]);
        expect(kaart('kalkoen').keuzes).toEqual([]);
    });

    it('aantal onzeker gaat mee naar de order', () => {
        const medex = GEVALLEN.find((g) => g.voorstel.naam === 'Bedrijf X')!;
        const invoer = naarInvoer(BestelVoorstelSchema.parse(medex.voorstel), CATALOGUS, ID).invoer;
        expect(invoer.aantalOnzeker).toBe(true);
        expect(invoer.opmerking).toBe('Aantal nog niet zeker: navragen.\nBesteld via WhatsApp.');
    });

    it('wijn krijgt 21% btw, eten 9%', () => {
        const annet = GEVALLEN.find((g) => g.voorstel.naam === 'Anja de Boer')!;
        const regels = naarInvoer(BestelVoorstelSchema.parse(annet.voorstel), CATALOGUS, ID).invoer.regels;
        expect(regels.map((r) => r.soort === 'op-maat' && r.btwPct)).toEqual([21, 9]);
    });

    it('een ophaaldag op maandag waarschuwt, maar Ja blijft kunnen', () => {
        const anne = GEVALLEN.find((g) => g.voorstel.naam === 'Anne (praktijk)')!;
        const k = kaartVanBestelling(BestelVoorstelSchema.parse(anne.voorstel), CATALOGUS, VANDAAG, ID);
        expect(k.waarschuwingen).toContain('Ophalen kan wo t/m za.');
        expect(k.kanBevestigen).toBe(true);
    });
});
