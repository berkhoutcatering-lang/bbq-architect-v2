import { describe, expect, it } from 'vitest';
import { bestelMail } from './mail';
import { bruikbaarAdres, vindAdressen, zoekwoorden, type MailRij } from './gegevens';

const m = (over: Partial<MailRij> = {}): MailRij => ({ van_naam: 'Noorderwijn', van_email: 'info@noorderwijn.example', aan: 'ik@bedrijf.example', onderwerp: 'Levering', ontvangen_at: '2026-12-01T09:00:00Z', van_mij: false, ...over });

describe('een e-mailadres uit je eigen mail', () => {
    it('met de vindplaats erbij: welke mail, welke dag', () => {
        expect(vindAdressen('Noorderwijn B.V.', [m()])).toEqual([{ email: 'info@noorderwijn.example', vindplaats: 'Mail van dinsdag 1 december, "Levering"' }]);
    });
    it('ook waar je zelf naartoe mailde; een bestel-adres gaat voor', () => {
        const uit = vindAdressen('Noorderwijn', [m(), m(), m({ van_mij: true, van_email: 'ik@bedrijf.example', van_naam: 'Ik', aan: 'Bestellen <Bestellen@noorderwijn.example>, ander@elders.example', onderwerp: 'Bestelling' })]);
        expect(uit.map((x) => x.email)).toEqual(['bestellen@noorderwijn.example', 'info@noorderwijn.example']);
        expect(uit[0].vindplaats).toMatch(/^Je mail van dinsdag 1 december/);
    });
    it('geen no-reply, facturen, administratie of nieuwsbrief', () => {
        for (const a of ['no-reply', 'noreply', 'facturen', 'factuur', 'invoice', 'administratie', 'adm', 'debiteuren', 'boekhouding', 'nieuwsbrief', 'klant.facturatie', 'financien', 'notifications'])
            expect(bruikbaarAdres(`${a}@noorderwijn.example`), a).toBe(false);
        for (const a of ['info', 'verkoop', 'jan', 'bestellen', 'admiraal']) expect(bruikbaarAdres(`${a}@noorderwijn.example`), a).toBe(true);
        /* Ook met een punt of streepje ertussen, of vastgeplakt aan een ander woord. */
        for (const a of ['no.reply', 'no_reply', 'do.not.reply', 'donotreply', 'ordernoreply', 'niet-beantwoorden', 'verkoopfacturen', 'salesinvoices', 'e-factuur', 'e.factuur', 'efactuur', 'mijnfacturen', 'verkoopadministratie', 'orderadministratie', 'orderadmin', 'betalingen', 'creditmanagement', 'accounts', 'accountmanager'])
            expect(bruikbaarAdres(`${a}@noorderwijn.example`), a).toBe(false);
        for (const a of ['order', 'orders', 'sales', 'binnendienst', 'manufacturing', 'badminton', 'contact', 'n.replinga', 'nieuwstad', 'facilitair']) expect(bruikbaarAdres(`${a}@noorderwijn.example`), a).toBe(true);
        expect(vindAdressen('Noorderwijn', ['verkoopfacturen', 'info', 'no.reply'].map((x) => m({ van_email: `${x}@noorderwijn.example` }))).map((x) => x.email)).toEqual(['info@noorderwijn.example']);
        expect(vindAdressen('Noorderwijn', [m({ van_email: 'facturen@noorderwijn.example' })])).toEqual([]);
    });
    it('de naam in het onderwerp zegt niets over de afzender', () => {
        expect(vindAdressen('Noorderwijn', [m({ van_naam: 'Iemand', van_email: 'iemand@elders.example', onderwerp: 'Noorderwijn' })])).toEqual([]);
    });
    it('een te algemene naam: niets voorstellen', () => {
        expect(zoekwoorden('De Slagerij B.V.')).toEqual([]);
        expect(vindAdressen('De Slagerij B.V.', [m({ van_naam: 'Slagerij Elders' })])).toEqual([]);
    });
    it('hooguit drie', () => {
        expect(vindAdressen('Noorderwijn', ['a', 'b', 'c', 'd'].map((x) => m({ van_email: `${x}@noorderwijn.example` })))).toHaveLength(3);
    });
});

describe('de bestelmail', () => {
    it('precies de regels, en jouw naam eronder', () => {
        const x = bestelMail([{ hoeveel: '1 krat (24)', naam: 'Blond' }, { hoeveel: '3 kg', naam: 'Zout' }], { naam: 'Test Persoon', bedrijf: 'Testbedrijf' });
        expect(x.onderwerp).toBe('Bestelling Testbedrijf');
        expect(x.tekst).toContain('- 1 krat (24) Blond\n- 3 kg Zout\n');
        expect(x.tekst.endsWith('Met vriendelijke groet,\nTest Persoon\nTestbedrijf')).toBe(true);
    });
    it('zonder naam geen lege regel of verzonnen naam', () => {
        expect(bestelMail([{ hoeveel: '1 st.', naam: 'X' }], { naam: null, bedrijf: null })).toMatchObject({ onderwerp: 'Bestelling', tekst: expect.stringMatching(/groet,$/) });
    });
});
