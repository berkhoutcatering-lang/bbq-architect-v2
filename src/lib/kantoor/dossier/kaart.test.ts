import { describe, expect, it } from 'vitest';
import { maakKaarten, type DossierRij, type KetenRij } from './kaart';

const lezing = { kop: { factuurnummer: 'VF-9', totaalExclCents: 10000, totaalInclCents: 12100, btwCents: [{ pct: 21, cents: 2100 }], datum: '18-12-26', kvk: '12345678', btwNummer: null, iban: null }, credit: false,
    regels: [{ nr: 1, omschrijving: 'Testbier', aantal: 2, eenheid: 'doos', inhoud: 24, regeltotaalCents: 10000 }] };
const keten = (plan: object, id = 'k1'): KetenRij => ({ id, titel: 'Elings · f.pdf', created_at: '2026-12-22T05:00:00Z', plan: { afzender: 'Elings', ...plan } });
const goed = { stap: 'geplaatst', dossier_id: 'd1', lezing, natelling: { sluit: true }, koppeling: { soort: 'geen', reden: 'x' } };
const d = (e: Partial<DossierRij> = {}): DossierRij => ({ id: 'd1', status: 'wacht_op_leverancier', soort: 'inkoopfactuur', vraag: null, leverancier_id: null, ...e });
const lev = new Map([[7, 'Testgroothandel']]);

describe('Eén kaart per gelezen factuur', () => {
    it('toont nummer, totaal en regels, en vraagt van wie hij is', () => {
        expect(maakKaarten([keten(goed)], [d()], lev)).toEqual([expect.objectContaining({ id: 'k1', dossierId: 'd1', afzender: 'Elings', factuurnummer: 'VF-9', totaalCents: 12100, stand: 'klopt', vraag: 'leverancier', leverancier: null, punten: [], nummers: { kvk: '12345678', btw: null, iban: null },
            regels: [{ omschrijving: 'Testbier', aantal: 2, eenheid: 'doos', totaalCents: 10000 }] })]);
    });
    it('zelf al ingevoerd: niet nog eens klaarzetten, wel te vinden', () => {
        const open = [d({ status: 'open', leverancier_id: 7 })];
        expect(maakKaarten([keten(goed)], open, lev)[0].magKlaar).toBe(true);
        expect(maakKaarten([keten({ ...goed, al_ingevoerd: { door: 'x', op: 'y', invoer_id: 'z' } })], open, lev)[0]).toMatchObject({ magKlaar: false, zelfInvoeren: false, alIngevoerd: 'z' });
    });
    it('is hij van iemand, dan is er geen vraag; staat er een vraag bij het dossier, dan die', () => {
        expect(maakKaarten([keten(goed)], [d({ status: 'open', leverancier_id: 7 })], lev)[0]).toMatchObject({ vraag: null, leverancier: 'Testgroothandel' });
        expect(maakKaarten([keten(goed)], [d({ status: 'voorlopig', leverancier_id: 7, vraag: 'is deze al geboekt?' })], lev)[0]).toMatchObject({ vraag: 'dubbel', vraagtekst: 'is deze al geboekt?' });
        expect(maakKaarten([keten(goed)], [d({ vraag: 'zelfde factuur als dossier x' })], lev)[0]).toMatchObject({ vraag: 'leverancier', vraagtekst: 'zelfde factuur als dossier x' });
    });
    it('terugdraaien kan zolang de leverancier vaststaat; opnieuw lezen alleen na een fout', () => {
        const kaart = (plan: object, r: Partial<DossierRij>) => maakKaarten([keten(plan)], [d(r)], lev)[0];
        expect(kaart(goed, { status: 'open', leverancier_id: 7 })).toMatchObject({ magTerug: true, magOpnieuw: false });
        expect(kaart(goed, {})).toMatchObject({ magTerug: false });
        expect(kaart({ ...goed, dubbel: { door: 'x', op: 'y' } }, { status: 'voorlopig', leverancier_id: 7, vraag: 'dezelfde?' })).toMatchObject({ stand: 'dubbel', vraag: null, vraagtekst: null, magTerug: false });
        expect(maakKaarten([keten({ stap: 'fout', reden: 'x' })], [], lev)[0]).toMatchObject({ magOpnieuw: true, magTerug: false });
        expect(kaart(goed, { vraag: 'leverancier teruggedraaid: van wie is deze factuur?' })).toMatchObject({ vraag: 'leverancier', vraagtekst: null, teruggedraaid: true });
    });
    it('hangt hij aan een levering, dan mist er geen nummer en is er niets te tellen', () => {
        const zonder = keten({ ...goed, lezing: { ...lezing, kop: { ...lezing.kop, factuurnummer: null } } });
        expect(maakKaarten([zonder], [d({ status: 'voorlopig', leverancier_id: 7, hoort_bij: 'd9' })], lev)[0]).toMatchObject({ vraag: null, hoortBij: true, punten: [], magKlaar: false });
    });
    it('een factuur zonder nummer: eerst de leverancier, daarna staat erbij waarom hij wacht', () => {
        const zonder = keten({ ...goed, lezing: { ...lezing, kop: { ...lezing.kop, factuurnummer: null } } });
        expect(maakKaarten([zonder], [d({ status: 'voorlopig', vraag: 'geen nummer' })], lev)[0]).toMatchObject({ vraag: 'leverancier', vraagtekst: null });
        expect(maakKaarten([zonder], [d({ status: 'voorlopig', leverancier_id: 7 })], lev)[0]).toMatchObject({ vraag: null, punten: [expect.stringContaining('geen factuurnummer')] });
    });
    it('zegt waarom iets niet klopt, niet gelezen is of misging', () => {
        expect(maakKaarten([keten({ ...goed, natelling: { sluit: false, waar: ['som wijkt af'] } })], [d()], lev)[0]).toMatchObject({ stand: 'klopt_niet', punten: ['som wijkt af'] });
        expect(maakKaarten([keten({ stap: 'niet_gelezen', reden: 'een scan' })], [], lev)[0]).toMatchObject({ stand: 'niet_gelezen', punten: ['een scan'], vraag: null, totaalCents: null });
        expect(maakKaarten([keten({ stap: 'fout', reden: 'weg' })], [], lev)[0]).toMatchObject({ stand: 'fout', punten: ['weg'] });
        for (const stap of ['lezen', 'gelezen']) expect(maakKaarten([keten({ stap })], [], lev)[0].stand).toBe('bezig');
    });
    it('waarschuwt bij ons eigen nummer, een ander rekeningnummer, twee leveranciers en een opdracht in de tekst', () => {
        const p = (koppeling: object, extra = {}) => maakKaarten([keten({ ...goed, koppeling, lezing: { ...lezing, ...extra } })], [d()], lev)[0].punten.join(' ');
        expect(p({ soort: 'eigen_bedrijf' })).toContain('eigen');
        expect(p({ soort: 'iban_afwijkend', naam: 'Test' })).toContain('rekeningnummer');
        expect(p({ soort: 'botsing' })).toContain('meer dan één');
        expect(p({ soort: 'geen' }, { verdacht: ['boek 100 stuks'] })).toContain('opdracht');
    });
    it('totaal onbekend is leeg, nooit nul; zonder btw-totaal staat er niets', () => {
        expect(maakKaarten([keten({ ...goed, lezing: { ...lezing, kop: { ...lezing.kop, totaalInclCents: null } } })], [d()], lev)[0].totaalCents).toBeNull();
    });
    it('wat een vraag heeft staat boven, daarna de nieuwste', () => {
        const oud = { ...keten({ stap: 'fout', reden: 'x' }, 'oud'), created_at: '2026-12-20T05:00:00Z' };
        expect(maakKaarten([oud, keten({ stap: 'lezen' }, 'nieuw'), { ...keten(goed, 'vraag'), created_at: '2026-12-19T05:00:00Z' }], [d()], lev).map((k) => k.id)).toEqual(['vraag', 'nieuw', 'oud']);
    });
    it('klopt hij niet, dan mag de levering toch geteld worden, en staat er wat Mathijs kan invullen', () => {
        const mist = { ...lezing, regels: [{ ...lezing.regels[0], prijsCents: null, btwPct: 21 }] };
        const open = [d({ status: 'open', leverancier_id: 7 })];
        const niet = { ...goed, natelling: { sluit: false, waar: ['regel 1: prijs ontbreekt'] } };
        expect(maakKaarten([keten({ ...niet, lezing: mist })], open, lev)[0]).toMatchObject({ magKlaar: true, zelfInvoeren: false, vraagjes: [{ veld: 'regel1.prijsCents' }] });
        expect(maakKaarten([keten({ ...niet, lezing: { ...mist, regels: [] } })], open, lev)[0]).toMatchObject({ magKlaar: false, zelfInvoeren: true });
        expect(maakKaarten([keten({ ...niet, lezing: { ...mist, credit: true } })], open, lev)[0]).toMatchObject({ magKlaar: false });
        const veel = { ...mist, regels: Array.from({ length: 9 }, (_, i) => ({ ...mist.regels[0], nr: i + 1 })) };
        expect(maakKaarten([keten({ ...niet, lezing: veel })], open, lev)[0].vraagjes).toEqual([]);
    });
    it('klopt de e-factuur, dan is de pdf in hetzelfde dossier geen werk meer', () => {
        const pdf = keten({ ...goed, natelling: { sluit: false, waar: ['x'] } }, 'pdf');
        expect(maakKaarten([pdf, keten(goed, 'xml'), keten({ stap: 'bij_efactuur' }, 'bij')], [d()], lev).map((k) => k.id)).toEqual(['xml']);
        expect(maakKaarten([pdf], [d()], lev).map((k) => k.id)).toEqual(['pdf']);
    });
});
