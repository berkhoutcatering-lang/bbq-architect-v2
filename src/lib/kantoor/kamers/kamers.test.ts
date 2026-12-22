import { describe, expect, it, vi } from 'vitest';
import { getallenIn, normaalGetal, type VraagKamer } from './claude';
import { btwConcept, cijferkeurder, omzetPerDag, schrijfWeekZinnen, weekCijfers, weekZinnenZonderAi, zinnenMetVreemdGetal } from './cijfers';
import { haccpTaken, keukenkeurder, labelZpl, maakLabel, ophaalbericht, snijlijst, speedyPlan } from './keuken';
import { assortimentslijst, bestelkeurder, bestelvoorstel, leesLeveranciersmails, voorraadwachter } from './bestellen';
import { beeldkeurder, bewerkopdracht, maakContentplan } from './beeld';
import { experiencepagina, haalbaarheid, keurAanvraag, klantkeurder, maakOfferte } from './klant';
import { cadeauStarten, ideeenkeurder, keurRecept, keurTrends, komendeMomenten, kostprijs, pasen } from './ideeen';
import type { BtwAangifteRubrieken } from '@/lib/financeAnalytics';
import type { BestelProduct } from '@/lib/winkel/bestellen';

const nepClaude = (json: unknown): VraagKamer => vi.fn(async () => ({ json, tekst: JSON.stringify(json), kostenCents: 1 }));

describe('getallen', () => {
    it('leest Nederlandse getallen', () => {
        expect(getallenIn('€2.140 en €3,10, 95 minuten')).toEqual(['2140', '3.1', '95']);
        expect(normaalGetal('1.234,50')).toBe('1234.5');
    });
});

describe('Cijfers', () => {
    const regels = [
        { datum: '2027-02-08', btw_pct: 21, omzet: 100, btw: 21, bron: 'toonbank' as const },
        { datum: '2027-02-08', btw_pct: 9, omzet: 50, btw: 4.5, bron: 'webshop' as const },
        { datum: '2027-02-09', btw_pct: 21, omzet: 200, btw: 42, bron: 'toonbank' as const },
    ];
    it('Omzetteller: kassa en online apart, incl. btw', () => {
        const d = omzetPerDag(regels);
        expect(d[0]).toMatchObject({ datum: '2027-02-08', kassaIncl: 121, onlineIncl: 54.5, totaalIncl: 175.5 });
        expect(d[1].totaalIncl).toBe(242);
    });
    it('Weekrapporteur: vaste zinnen noemen alleen bekende getallen; onbekend blijft onbekend', () => {
        const w = weekCijfers('2027-W06', omzetPerDag(regels), { aiKostenEur: 3.1, tijdwinstMin: null });
        const z = weekZinnenZonderAi(w);
        expect(z).toHaveLength(5);
        expect(z.join(' ')).toMatch(/onbekend/);
        expect(zinnenMetVreemdGetal(z, w)).toEqual([]);
        expect(cijferkeurder({ dagen: omzetPerDag(regels), week: w, zinnen: z }).goed).toBe(true);
    });
    it('Weekrapporteur met AI: een verzonnen getal → terug naar de vaste zinnen', async () => {
        const w = weekCijfers('2027-W06', omzetPerDag(regels), { aiKostenEur: 3.1 });
        const uit = await schrijfWeekZinnen(w, nepClaude({ zinnen: ['Omzet €999.', 'a', 'b', 'c', 'd'] }));
        expect(uit.ai).toBe(false);
        expect(uit.zinnen[0]).toMatch(/417,50/);
    });
    it('Btw-klaarzetter: concept, nooit ingediend, en de keurder telt na', () => {
        const r = { rubriek_1a: { omzet: 1000, btw: 210 }, rubriek_1b: { omzet: 500, btw: 45 }, rubriek_5a: 255, rubriek_5b: 100, saldo: 155, gaten_bedrag: 0, voorbelasting_onbevestigd_count: 2 } as unknown as BtwAangifteRubrieken;
        const c = btwConcept('2027-K1', r);
        expect(c).toMatchObject({ omzetHoog: 1000, teBetalen: 155, ingediend: false });
        expect(cijferkeurder({ btw: c }).goed).toBe(true);
        expect(cijferkeurder({ btw: { ...c, teBetalen: 150 } }).goed).toBe(false);
    });
});

describe('Keuken', () => {
    const bestellingen = [
        { id: 'b1', bron: 'webshop', klant: 'Sanne de Vries', ophaalmoment: '2027-02-13T10:00:00Z', regels: [{ artikelId: 'a1', naam: 'Plank klein', aantal: 2 }, { artikelId: null, naam: 'Maatwerk', aantal: 1, omschrijving: 'Maatwerkplank 8 personen' }] },
        { id: 'b2', bron: 'toonbank', regels: [{ artikelId: 'a1', naam: 'Plank klein', aantal: 1 }] },
    ];
    it('Snijlijstmaker: bundelt, maatwerk apart, niets valt weg', () => {
        const s = snijlijst(bestellingen);
        expect(s.lijst).toEqual([{ artikelId: 'a1', naam: 'Plank klein', aantal: 3, bestellingen: ['b1', 'b2'] }]);
        expect(s.zelfSnijden).toEqual([{ bestelling: 'b1', omschrijving: 'Maatwerkplank 8 personen' }]);
        expect(keukenkeurder({ bestellingen, snij: s }).goed).toBe(true);
    });
    it('Labelmaker: geen allergenen in het recept = geen label; anders ZPL uit het recept', () => {
        expect(maakLabel('b1', { id: 'r1', naam: 'Pulled pork', allergenen: null, houdbaarDagen: 3 }, '2027-02-12')).toHaveProperty('melding');
        const l = maakLabel('b1', { id: 'r1', naam: 'Pulled pork', allergenen: ['selderij', 'mosterd'], houdbaarDagen: 3 }, '2027-02-12');
        expect('label' in l && l.label.tht).toBe('2027-02-15');
        if ('label' in l) {
            expect(labelZpl(l.label)).toMatch(/\^XA[\s\S]*Allergenen: selderij, mosterd[\s\S]*\^XZ/);
            const recepten = new Map([['r1', { id: 'r1', naam: 'Pulled pork', allergenen: ['selderij', 'mosterd'], houdbaarDagen: 3 }]]);
            expect(keukenkeurder({ labels: [l.label], recepten }).goed).toBe(true);
        }
    });
    it('Ophaalherinnering: concept, nooit verstuurd; zonder contact niets', () => {
        const b = ophaalbericht(bestellingen[0] as never);
        expect(b).toMatchObject({ verstuurd: false });
        expect(b!.tekst).toMatch(/^Hoi Sanne, je bestelling staat zaterdag om 11:00 klaar/);
        expect(ophaalbericht(bestellingen[1] as never)).toBeNull();
    });
    it('Speedy-planner: halve week verkoop, niet dubbel met de werklijst, rood onder kostprijs', () => {
        const p = speedyPlan([
            { product: 'Bavette', stuks: 10, verkochtPerWeek: 8, prijsCents: 2500, kostprijsCents: 1200 },
            { product: 'Picanha', stuks: 5, verkochtPerWeek: 4, prijsCents: 1000, kostprijsCents: 1200 },
            { product: 'Brisket', stuks: 3, verkochtPerWeek: 6, prijsCents: null, kostprijsCents: null },
        ], new Set(['Brisket']));
        expect(p.uitVriezer).toEqual([{ product: 'Bavette', stuks: 4, margeKleur: 'groen' }, { product: 'Picanha', stuks: 2, margeKleur: 'rood' }]);
        expect(p.dubbelMetWerklijst).toEqual(['Brisket']);
    });
    it('HACCP-herinnering: taken van die dag, op volgorde', () => {
        expect(haccpTaken('2027-02-08').map((t) => t.taak)).toContain('Koelcel: THT nalopen'); // maandag
        expect(haccpTaken('2027-02-09').map((t) => t.taak)).not.toContain('Koelcel: THT nalopen');
    });
});

describe('Bestellen', () => {
    const p = (id: string, naam: string, voorraad: number, minimum: number, prijsKrat: number): BestelProduct =>
        ({ id, naam, eenheid: 'stuk', voorraad, minimum, par_niveau: minimum + 24, bestel_hoeveelheid: 24, bestel_eenheid_naam: 'krat', bestel_prijs_cents: prijsKrat } as BestelProduct);
    it('Bestelvoorsteller: onder het minimum van Elings → voorstel om te wachten; mail = precies de regels', () => {
        const b = bestelvoorstel({ leverancier: 'Elings', producten: [p('1', 'Tank 7', 2, 6, 6000), p('2', 'Kessemus', 20, 6, 5000)] });
        expect(b.regels).toHaveLength(1);
        expect(b.haaltMinimum).toBe(false);
        expect(b.reden).toMatch(/minimum/);
        expect(b.mail.verstuurd).toBe(false);
        expect(bestelkeurder({ bestelling: b }).goed).toBe(true);
    });
    it('Voorraadwachter: bijbestellen bij minder dan een week, actie bij korte houdbaarheid', () => {
        const s = voorraadwachter([
            { productId: 'a', naam: 'Bier B 33cl', voorraad: 4, verkochtPerWeek: 8, thtBinnen30d: 0 },
            { productId: 'b', naam: 'Kaas', voorraad: 20, verkochtPerWeek: 2, thtBinnen30d: 6 },
            { productId: 'c', naam: 'Niet geteld', voorraad: null, verkochtPerWeek: 5, thtBinnen30d: 0 },
        ]);
        expect(s.map((x) => `${x.naam}:${x.voorstel}`)).toEqual(['Bier B 33cl:bijbestellen', 'Kaas:actie']);
    });
    it('Assortimentschecker: alleen items met een echte mail; de keurder haalt Duvel en >15% weg; Tank 7 nooit eruit', async () => {
        const mails = [{ id: 'm1', van: 'elings', onderwerp: 'Nieuw', tekst: '…' }];
        const { items } = await leesLeveranciersmails(mails, nepClaude({ items: [
            { soort: 'release', naam: 'Nieuwe IPA', leverancier: 'Elings', mail_id: 'm1', alcohol: 6.5, tekst: 'x' },
            { soort: 'aanbieding', naam: 'Duvel', leverancier: 'Elings', mail_id: 'm1', alcohol: 8.5, tekst: '10% korting' },
            { soort: 'release', naam: 'Spookbier', leverancier: 'X', mail_id: 'm9', alcohol: null, tekst: '' },
        ] }));
        expect(items.map((i) => i.naam)).toEqual(['Nieuwe IPA', 'Duvel']);
        const k = bestelkeurder({ lijst: assortimentslijst([], items), eruit: ['Tank 7'] });
        expect(k.weg[0]).toMatch(/Duvel/);
        expect(k.punten.join(' ')).toMatch(/Tank 7/);
    });
});

describe('Beeld', () => {
    it('Contentplanner + Beeldkeurder: precies twee shoots onder 2 uur, niemand in beeld', async () => {
        const { plan } = await maakContentplan({ periode: '2027-03/04', nieuweProducten: [], kalender: ['Pasen'] }, nepClaude({ shoots: [
            { titel: 'Pasen', plek: 'winkel', minuten: 90, shots: [{ wat: 'Lamsrack op plank', hoek: '45 graden', licht: 'zijlicht' }] },
            { titel: 'Koningsdag', plek: 'keuken', minuten: 150, shots: [{ wat: 'Klant met bier', hoek: 'recht', licht: 'daglicht' }] },
        ] }));
        const o = beeldkeurder({ plan });
        expect(o.goed).toBe(false);
        expect(o.punten.join(' ')).toMatch(/150 minuten/);
        expect(o.punten.join(' ')).toMatch(/iemand in beeld/);
    });
    it('Beeldbewerker: header en logo boven in het midden, nooit ingepland', () => {
        expect(beeldkeurder({ bewerk: [bewerkopdracht('up1', 'foto', 'Vers binnen')] }).goed).toBe(true);
        expect(beeldkeurder({ bewerk: [bewerkopdracht('up1', 'foto', '  ')] }).goed).toBe(false);
    });
});

describe('Klant', () => {
    it('Aanvraaglezer (testgeval kaart): ±40 in Emmen, tijd en budget onbekend met een vraag', () => {
        const a = keurAanvraag({ datum: '2027-06-14', personen: 40, personen_ongeveer: true, plaats: 'Emmen', dieetwensen: '1 vegetariër', tijd: null, budget: null, vragen: [] });
        expect(a).toMatchObject({ datum: '2027-06-14', personen: 40, personenOngeveer: true, plaats: 'Emmen' });
        expect(a.vragen.join(' ')).toMatch(/laat/);
        expect(a.vragen.join(' ')).toMatch(/budget/);
    });
    it('Haalbaarheid, offerte en mail: alleen bedragen uit de offerte', () => {
        const a = keurAanvraag({ datum: '2027-06-14', personen: 40, plaats: 'Emmen', vragen: [] });
        const h = haalbaarheid(a, [{ datum: '2027-06-14', titel: 'Bruiloft', personen: 60 }], { maxPersonenPerDag: 80, vandaag: '2027-02-01' });
        expect(h.haalbaar).toBe(false);
        const o = maakOfferte(a, { id: 'p', naam: 'BBQ-buffet', prijsPpIncl: 27.5, kostprijsPp: 11 });
        expect(o.totaalIncl).toBe(1100);
        const goed = klantkeurder({ aanvraag: a, offerte: o, mail: { onderwerp: 'Offerte BBQ 14 juni', tekst: '40 personen à €27,50, totaal €1.100. Vragen:\n1. Hoe laat?', verstuurd: false } });
        expect(goed.goed).toBe(true);
        const fout = klantkeurder({ aanvraag: a, offerte: o, mail: { onderwerp: 'Offerte', tekst: 'Totaal €1.050 met 10% korting', verstuurd: false } });
        expect(fout.goed).toBe(false);
    });
    it('Experiencemaker: alleen gerechten met recept, allergenen uit het recept, niet publiek', () => {
        const recepten = [{ naam: 'Pulled pork', zin: 'Twaalf uur gerookt.', allergenen: ['mosterd'] }, { naam: 'Salade', zin: null, allergenen: null }];
        const pg = experiencepagina('Familie Jansen', recepten);
        expect(pg.gerechten.map((g) => g.naam)).toEqual(['Pulled pork']);
        expect(klantkeurder({ pagina: pg, recepten }).goed).toBe(true);
    });
});

describe('Ideeën', () => {
    it('Trendscout: alleen links die in de resultaten staan, hooguit vijf', () => {
        expect(keurTrends({ trends: [{ wat: 'a', link: 'https://x/1' }, { wat: 'b', link: 'https://verzonnen' }] }, ['https://x/1'])).toHaveLength(1);
    });
    it('Receptbedenker (testgeval kaart): rub uit het Rubboek, geen prijs of allergenen', () => {
        const goed = keurRecept({ naam: 'Buikspek burnt ends', rub: 'Hop & Bites Pork Rub', ingredienten: [{ naam: 'Buikspek', hoeveelheid: 4, eenheid: 'kg' }], stappen: ['Snij in blokjes.'] }, ['Hop & Bites Pork Rub']);
        expect(goed.punten).toEqual([]);
        const fout = keurRecept({ naam: 'X', rub: 'Verzonnen rub', ingredienten: [{ naam: 'Buikspek', hoeveelheid: 4, eenheid: 'kg' }], stappen: [], allergenen: 'gluten' }, ['Hop & Bites Pork Rub']);
        expect(fout.punten.join(' ')).toMatch(/Rubboek/);
        expect(fout.punten.join(' ')).toMatch(/allergenen/);
    });
    it('Kostprijs door software; ontbrekende inkoopprijs = onvolledig', () => {
        const k = kostprijs([{ naam: 'Buikspek', hoeveelheid: 4, eenheid: 'kg' }, { naam: 'Honing', hoeveelheid: 100, eenheid: 'g' }], new Map([['buikspek', { perKgOfStCents: 900 }]]));
        expect(k).toEqual({ cents: 3600, onvolledig: ['Honing'] });
    });
    it('Cadeaumomenten: Pasen, Vaderdag en de start zes weken vooraf', () => {
        expect(pasen(2027).toISOString().slice(0, 10)).toBe('2027-03-28');
        expect(cadeauStarten('2027-05-09')).toEqual([{ moment: 'Vaderdag', datum: '2027-06-20', startKettingOp: '2027-05-09' }]);
        expect(komendeMomenten('2026-12-21')[0].moment).toBe('Kerst');
    });
    it('Ideeënkeurder: verzonnen getal in de pitch wordt afgekeurd', () => {
        expect(ideeenkeurder({ pitch: { soort: 'verkoop', idee: 'Stout bij brisket voor €12', waarom: 'koud' }, pitchInvoer: { voorraad: 30 } }).goed).toBe(false);
        expect(ideeenkeurder({ pitch: { soort: 'verkoop', idee: 'Zet stout naast de brisket', waarom: '30 blikken liggen er' }, pitchInvoer: { voorraad: 30 } }).goed).toBe(true);
    });
});

describe('Server-hulpjes', async () => {
    const { isoWeek, vorigeWeek } = await import('./server');
    it('weeknummer en vorige week (maandag–zondag)', () => {
        expect(isoWeek(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53');
        expect(vorigeWeek(new Date('2027-02-15T06:00:00Z'))).toEqual({ start: '2027-02-08', eind: '2027-02-14', week: '2027-W06' });
    });
});
