import { describe, expect, it } from 'vitest';
import { computeBtwAangifte, type KassaRegel } from '@/lib/financeAnalytics';
import { pdfTekst } from '@/test/pdfTekst';
import { maakPakket, pakketMail, pakketPeriode, type PakketBon, type PakketBronnen, type PakketFactuur } from './boekhouderPakket';
import { generateBoekhouderPdf } from './boekhouderPdf';

const periode = pakketPeriode({ month: '2031-05' })!;

const factuur = (over: Partial<PakketFactuur> = {}): PakketFactuur => ({
    id: 1, nummer: 'F2031-001', client_naam: 'Voorbeeldklant', datum: '2031-05-06', status: 'betaald',
    items: [{ qty: 10, prijs: 20, btw: 9 }, { qty: 1, prijs: 100, btw: 21 }], ...over,
});
const bon = (over: Partial<PakketBon> = {}): PakketBon => ({
    id: 1, datum: '2031-05-02', totaal_bedrag: 109, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0,
    rgs_code: 'WKprVleVis', rgs_category_label: null, notities: null, voorbelasting_bevestigd: true, leverancier: { naam: 'Voorbeeldgroothandel' }, event: null, ...over,
});
const kassa: KassaRegel[] = [
    { datum: '2031-05-07', btw_pct: 9, omzet: 50, btw: 4.5, bron: 'toonbank' },
    { datum: '2031-05-07', btw_pct: 21, omzet: 10, btw: 2.1, bron: 'toonbank' },
    { datum: '2031-05-07', btw_pct: 9, omzet: 30, btw: 2.7, bron: 'webshop' },
    { datum: '2031-05-03', btw_pct: 9, omzet: 20, btw: 1.8, bron: 'toonbank' },
];

function bronnen(over: Partial<PakketBronnen> = {}): PakketBronnen {
    const b = { periode, bonnen: [bon()], facturen: [factuur()], kassa, ...over };
    return {
        org: { naam: 'Voorbeeldzaak', btw_nummer: 'NL000000000B00', boekhouder_naam: 'Jan Voorbeeld', retentie_jaar: 7 },
        ritten: [], voorraadwaarde: 250, gemaakt_op: '2031-06-01T08:00:00.000Z',
        rubrieken: computeBtwAangifte([...b.facturen], b.bonnen as never, {
            year: 2031, quarter: 2, start_date: b.periode.start, end_date: b.periode.eind, deadline: b.periode.eind, days_until_deadline: 0, is_open: false,
        }, [...b.kassa]),
        ...b,
    };
}
const maak = (over?: Partial<PakketBronnen>) => maakPakket(bronnen(over));
const regel = (csv: string, begin: string) => csv.split('\n').filter((r) => r.startsWith(begin));

describe('pakketPeriode', () => {
    it('kent maand, kwartaal en jaar, tot en met de laatste dag', () => {
        expect(pakketPeriode({ month: '2032-02' })).toMatchObject({ type: 'maand', jaar: 2032, maand: 2, start: '2032-02-01', eind: '2032-02-29', label: 'februari 2032', bestand: '2032-02' });
        expect(pakketPeriode({ quarter: '2031-Q4' })).toMatchObject({ type: 'kwartaal', kwartaal: 4, start: '2031-10-01', eind: '2031-12-31', label: 'Kwartaal 4 2031', bestand: '2031-Q4' });
        expect(pakketPeriode({ year: 2031 })).toMatchObject({ type: 'jaar', start: '2031-01-01', eind: '2031-12-31', label: 'Jaar 2031', bestand: '2031' });
    });
    it('geeft niets bij een periode die niet bestaat', () => {
        for (const fout of [{}, { month: '2031-13' }, { month: '2031-00' }, { quarter: '2031-Q5' }, { year: 1999 }, { month: 5 as never }, null as never]) expect(pakketPeriode(fout)).toBeNull();
    });
});

describe('maakPakket: verkoop', () => {
    it('zet een factuur erin met de bedragen van de factuur zelf', () => {
        const p = maak({ kassa: [] });
        expect(p.pdf.facturen).toHaveLength(1);
        expect(p.pdf.facturen[0]).toMatchObject({ nummer: 'F2031-001', client_naam: 'Voorbeeldklant' });
        expect(p.pdf.facturen[0].netto).toBeCloseTo(300, 6);
        expect(p.pdf.facturen[0].btw_9).toBeCloseTo(18, 6);
        expect(p.pdf.facturen[0].btw_21).toBeCloseTo(21, 6);
        expect(p.pdf.facturen[0].totaal).toBeCloseTo(339, 6);
        expect(p.totalen.verkoop).toBe(339);
    });
    it('laat een concept en een geannuleerde factuur weg', () => {
        const p = maak({ facturen: [factuur(), factuur({ id: 2, nummer: 'F2031-002', status: 'concept' }), factuur({ id: 3, nummer: 'F2031-003', status: 'geannuleerd' })] });
        expect(p.pdf.facturen.map((f) => f.nummer)).toEqual(['F2031-001']);
        expect(p.csv).not.toContain('F2031-002');
        expect(p.csv).not.toContain('F2031-003');
    });
    it('telt kassa en webshop per dag mee', () => {
        const p = maak();
        expect(p.pdf.kassa.map((d) => d.datum)).toEqual(['2031-05-03', '2031-05-07']);
        expect(p.pdf.kassa[1].netto).toBeCloseTo(90, 6);
        expect(p.pdf.kassa[1].btw_9).toBeCloseTo(7.2, 6);
        expect(p.pdf.kassa[1].btw_21).toBeCloseTo(2.1, 6);
        expect(p.totalen).toMatchObject({ facturen: 339, kassa: 121.1, al_in_kassa: 0, verkoop: 460.1 });
        expect(regel(p.csv, 'kassa,')).toEqual(['kassa,2031-05-03,Kassaverkoop,Kassa en webshop (dagtotaal),WOpbCat,Omzet catering — food,,20.00,1.80,0.00,21.80', 'kassa,2031-05-07,Kassaverkoop,Kassa en webshop (dagtotaal),WOpbCat,Omzet catering — food,,90.00,7.20,2.10,99.30']);
    });
    it('telt een factuur bij een kassabon één keer', () => {
        const p = maak({ facturen: [factuur({ items: [{ qty: 1, prijs: 50, btw: 9 }], kassabon: { nummers: ['T1-000001'], dag: '2031-05-07', delen: [{ btw_pct: 9, omzet: 50, btw: 4.5 }], vraag: null } })] });
        expect(p.pdf.al_in_kassa).toHaveLength(1);
        expect(p.totalen).toMatchObject({ facturen: 54.5, al_in_kassa: -54.5, kassa: 121.1, verkoop: 121.1 });
        expect(regel(p.csv, 'dubbel_eraf,')).toHaveLength(1);
    });
    it('komt op dezelfde omzet en btw uit als de aangifte, ook met een regel zonder bruikbaar tarief', () => {
        const b = bronnen({
            facturen: [
                factuur({ items: [{ qty: 3, prijs: 33.33, btw: 9 }, { qty: 7, prijs: 1.13, btw: 21 }, { qty: 1, prijs: 40, btw: 0 }, { qty: 1, prijs: 15 }] }),
                factuur({ id: 2, nummer: 'F2031-002', items: [{ qty: 1, prijs: 50, btw: 9 }], kassabon: { nummers: ['T1-000001'], dag: '2031-05-07', delen: [{ btw_pct: 9, omzet: 50, btw: 4.5 }], vraag: null } }),
            ],
            kassa: [...kassa, { datum: '2031-05-09', btw_pct: 0, omzet: 25, btw: 0, bron: 'toonbank' }, { datum: '2031-05-09', btw_pct: null, omzet: 5, btw: 0, bron: 'kassa_oud' }],
        });
        const p = maakPakket(b), r = b.rubrieken;
        const som = (k: 'netto' | 'btw_9' | 'btw_21') => [...p.pdf.facturen, ...p.pdf.kassa, ...p.pdf.al_in_kassa].reduce((s, x) => s + x[k], 0);
        expect(som('netto')).toBeCloseTo(r.rubriek_1a.omzet + r.rubriek_1b.omzet + r.gaten_bedrag, 2);
        expect(som('btw_9')).toBeCloseTo(r.rubriek_1b.btw, 2);
        expect(som('btw_21')).toBeCloseTo(r.rubriek_1a.btw, 2);
        expect(p.let_op.join(' ')).toContain('4 verkoopregels zonder bruikbaar btw-tarief, samen € 85,00');
    });
    it('zet een vraag bij een factuur waarvan de kassabon niet past', () => {
        const kassabon = { nummers: ['T1-000001'], dag: null, delen: [], vraag: 'de factuur is € 339,00 en kassabon T1-000001 is € 25,00, dus nu telt die verkoop misschien dubbel' };
        const p = maak({ facturen: [factuur({ kassabon }), factuur({ id: 2, nummer: 'F2031-002', status: 'concept', kassabon })] });
        expect(p.let_op).toEqual([`Factuur F2031-001: ${kassabon.vraag}.`]);
        expect(p.csv).toContain('LET OP: Factuur F2031-001');
    });
});

describe('maakPakket: inkoop en btw', () => {
    it('neemt de btw over van de aangifte en telt alleen bevestigde bonnen als voorbelasting', () => {
        const p = maak({ bonnen: [bon(), bon({ id: 2, voorbelasting_bevestigd: false, btw_laag_bedrag: 0, btw_hoog_bedrag: 21, totaal_bedrag: 121 })] });
        expect(p.totalen.inkoop).toBe(230);
        expect(p.pdf.rubrieken.rubriek_5b).toBe(9);
        expect(p.pdf.rubrieken.voorbelasting_onbevestigd).toBe(21);
        expect(p.csv).toContain('Af te dragen (verschuldigd − voorbelasting),,,,,,,,,,41.10');
    });
    it('noemt de winkel van de bon als er geen leverancierskaart aan hangt', () => {
        const p = maak({ bonnen: [bon({ leverancier: null, winkel: 'Bouwmarkt Voorbeeld' }), bon({ id: 2, leverancier: null, winkel: null })] });
        expect(p.pdf.bonnen.map((b) => b.leverancier_naam)).toEqual(['Bouwmarkt Voorbeeld', '(onbekend)']);
        expect(regel(p.csv, 'inkoop,')[0]).toContain(',Bouwmarkt Voorbeeld,');
    });
    it('zet een puntkomma, komma of aanhalingsteken in een naam niet in een ander vakje', () => {
        const p = maak({ bonnen: [bon({ leverancier: [{ naam: 'Jansen, "de slager"' }] })] });
        expect(regel(p.csv, 'inkoop,')[0]).toContain('"Jansen, ""de slager"""');
    });
    it('noemt bonnen waarvan netto en btw samen niet het totaal zijn', () => {
        const p = maak({ bonnen: [
            bon(), bon({ id: 2, totaal_bedrag: 109.04 }), /* een paar cent afronding is geen vraag */
            bon({ id: 3, datum: '2031-05-09', leverancier: { naam: 'Netto-op-totaal' }, totaal_bedrag: 100, netto_bedrag: 100, btw_laag_bedrag: 0, btw_hoog_bedrag: 21 }),
            bon({ id: 4, datum: null, leverancier: { naam: 'Alleen-totaal' }, totaal_bedrag: 60, netto_bedrag: null, btw_laag_bedrag: null }),
        ] });
        expect(p.let_op).toEqual([
            'Bon van Netto-op-totaal (09-05-2031): netto en btw zijn samen € 121,00, maar het totaal is € 100,00.',
            'Bon van Alleen-totaal (zonder datum): netto en btw zijn samen € 0,00, maar het totaal is € 60,00.',
        ]);
    });
    it('noemt bonnen zonder datum, want die vallen buiten elk pakket', () => {
        expect(maak({ zonder_datum: { aantal: 2, bedrag: 683.02 } }).let_op).toContain('2 bonnen hebben geen datum en staan daarom in geen enkel pakket: € 683,02.');
        expect(maak({ zonder_datum: { aantal: 1, bedrag: 10 } }).let_op).toContain('1 bon heeft geen datum en staat daarom in geen enkel pakket: € 10,00.');
        expect(maak({ zonder_datum: { aantal: 0, bedrag: 0 } }).let_op.join()).not.toContain('geen datum');
    });
    it('laat een naam of notitie nooit als formule in een rekenblad starten', () => {
        const csv = maak({ bonnen: [bon({ notities: null, leverancier: { naam: '=HYPERLINK("http://voorbeeld.test")' } })], facturen: [factuur({ client_naam: '@SUM(A1)' })] }).csv;
        expect(csv).toContain(`"'=HYPERLINK(""http://voorbeeld.test"")"`);
        expect(csv).toContain(`,'@SUM(A1),`);
    });
    it('verdeelt de kilometers over ritten en totaal', () => {
        const p = maak({ ritten: [{ datum: '2031-05-04', vertrek: 'A', aankomst: 'B', doel: 'Ophalen', zakelijke_km: 10, bedrag_eur: 2.3, event_naam: null }] });
        expect(p.pdf.kilometers).toMatchObject({ totaal_km: 10, totaal_aftrekbaar_eur: 2.3 });
        expect(regel(p.csv, 'kilometers,')).toHaveLength(1);
    });
});

describe('de PDF zoals de boekhouder hem leest', () => {
    const lees = (over?: Partial<PakketBronnen>) => pdfTekst(generateBoekhouderPdf(maak(over).pdf).base64);
    const tekst = async (over?: Partial<PakketBronnen>) => (await lees(over)).join(' ');

    it('toont de echte bedragen van facturen, kassa en totaal', async () => {
        const t = await tekst();
        expect(t).toContain('F2031-001 Voorbeeldklant WOpbCat 300,00 18,00 21,00 339,00');
        expect(t).toContain('07 mei 2031 90,00 7,20 2,10 99,30');
        expect(t).toMatch(/Totaal verkoop 410,00 27,00 23,10 460,10/);
        expect(t).toContain('Totaal verkoop (incl. btw) € 460,10');
    });
    it('toont bij elke rubriek de omzet en de btw', async () => {
        const t = await tekst();
        expect(t).toMatch(/Rubriek 1a[^€]*€ 110,00 € 23,10/);
        expect(t).toMatch(/Rubriek 1b[^€]*€ 300,00 € 27,00/);
        expect(t).toMatch(/Rubriek 5a[^€]*€ 50,10/);
        expect(t).toMatch(/Rubriek 5b[^€]*€ 9,00/);
        expect(t).toContain('Te betalen aan de Belastingdienst € 41,10');
    });
    it('zegt het als je btw terugkrijgt', async () => {
        expect(await tekst({ facturen: [], kassa: [] })).toContain('Terug te krijgen van de Belastingdienst € 9,00');
    });
    it('laat zien wat al in de kassa stond en wat nagekeken moet worden', async () => {
        const t = await tekst({
            facturen: [
                factuur({ items: [{ qty: 1, prijs: 50, btw: 9 }], kassabon: { nummers: ['T1-000001'], dag: '2031-05-07', delen: [{ btw_pct: 9, omzet: 50, btw: 4.5 }], vraag: null } }),
                factuur({ id: 2, nummer: 'F2031-002', kassabon: { nummers: ['T1-000002'], dag: null, delen: [], vraag: 'de kassabon past niet' } }),
            ],
        });
        expect(t).toContain('F2031-001 T1-000001 -50,00 -4,50 0,00 -54,50');
        expect(t).toContain('Nog nakijken');
        expect(t).toContain('Factuur F2031-002: de kassabon past niet.');
    });
    it('heeft geen lege pagina en telt een lange lijst één keer op', async () => {
        for (const n of [30, 34, 38, 90]) {
            const paginas = await lees({ bonnen: Array.from({ length: n }, (_, i) => bon({ id: i + 1 })) });
            for (const p of paginas) expect(p.replace(/Voorbeeldzaak · mei 2031 · pagina[^]*$/, '').trim(), `${n} bonnen`).not.toBe('');
            expect(paginas.join(' ').match(/Subtotaal/g), `${n} bonnen`).toHaveLength(1);
        }
    });
    it('houdt een naam met vreemde letters leesbaar', async () => {
        const t = await tekst({ facturen: [factuur({ client_naam: 'Łukasz Żak 🎉' }), factuur({ id: 2, nummer: 'T-002', client_naam: 'Rene\u0301 “Café” – x' })] });
        expect(t).toContain('Lukasz Zak');
        expect(t).toContain('René “Café” – x');
    });
    it('komt onder "Alles samen" op dezelfde cent uit als de samenvatting', async () => {
        const facturen = [factuur({ items: [{ qty: 1, prijs: 0.04, btw: 9 }] })], kassa: KassaRegel[] = [{ datum: '2031-05-09', btw_pct: 9, omzet: 0.03, btw: 0.0027 }];
        expect(maak({ facturen, kassa }).totalen.verkoop).toBe(0.07);
        expect(await tekst({ facturen, kassa })).toContain('Totaal verkoop 0,07 0,00 0,00 0,07');
    });
    it('werkt ook zonder facturen, zonder kassa en zonder bonnen', async () => {
        expect(await tekst({ facturen: [] })).toContain('Geen facturen in deze periode');
        expect(await tekst({ kassa: [] })).toContain('339,00');
        expect(await tekst({ bonnen: [] })).toContain('Geen inkoopbonnen in deze periode');
    });
});

describe('pakketMail', () => {
    it('noemt dezelfde bedragen als de PDF, met de kassa erbij', () => {
        const p = maak(), m = pakketMail(p, {});
        expect(m.onderwerp).toBe('Boekhouder-pakket Voorbeeldzaak, mei 2031');
        for (const t of [m.tekst, m.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')]) {
            expect(t).toContain('Beste Jan Voorbeeld');
            expect(t).toMatch(/Facturen \(1\):?\s+€ 339,00/);
            expect(t).toMatch(/Kassa en webshop:?\s+€ 121,10/);
            expect(t).toMatch(/Totaal verkoop:?\s+€ 460,10/);
            expect(t).toMatch(/Btw te betalen:?\s+€ 41,10/);
        }
    });
    it('zet wat nog nagekeken moet worden in de mail zelf', () => {
        const p = maak({ bonnen: [bon({ voorbelasting_bevestigd: false })] }), m = pakketMail(p, {});
        expect(m.tekst).toContain('Btw op 1 bon is nog niet bevestigd en telt niet mee: € 9,00.');
        /* In de mail plakt het euroteken vast aan het bedrag, anders breekt de regel ertussen af. */
        expect(m.html).toContain('Btw op 1 bon is nog niet bevestigd en telt niet mee: €\u00a09,00.');
    });
    it('laat geen code uit een naam of bericht in de mail toe', () => {
        const p = maak();
        p.pdf.org_name = '<b>Zaak</b>';
        const m = pakketMail(p, { bericht: 'Kijk <img src=x onerror=alert(1)> & "zo"\nTot dan' });
        expect(m.html).not.toContain('<img');
        expect(m.html).not.toContain('<b>Zaak');
        expect(m.html).toContain('&amp;');
        expect(m.tekst).toContain('Kijk <img src=x');
    });
});
