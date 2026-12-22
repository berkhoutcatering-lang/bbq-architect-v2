/**
 * De 18 testgaten uit de keuring van 22-12-2026, code van onderdeel 1.
 * De keurmeester maakte deze controles kapot en alle tests bleven groen.
 * Elke test hieronder wordt rood zodra zijn controle verdwijnt. Alles verzonnen.
 */
import { describe, expect, it } from 'vitest';
import { zoekOpCode, type Variant } from './artikel';
import { allesZoalsVoorgesteld, stelLijstSamen, voerBesluitUit, wijzigVoorstel, type Besluit, type Uitvoerder } from './besluit';
import { Bonnenkistje } from './bon';
import { balie, keurLezing, natel, type Factuurkop, type Factuurregel } from './lees';
import { koppelBarcode, verdeelPlek, vergelijkOntvangst } from './ontvangst';
import { keurPlek } from './plek';
import { F_TEST_001_AI, F_TEST_001_PDF_TEKST } from './proef';
import { verdeelVracht } from './regel';
import { magOvergang, OngeldigeOvergang, Register, STATUSSEN, type LogInvoer, type Status, type Wie } from './register';

const eur = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;
describe('Taakregister: wie mag wat', () => {
    /* Als tabel, zodat een nieuwe rol in register.ts hier een typefout geeft tot hij is toegevoegd. */
    const ROLLEN: Record<Wie, true> = { manager: true, rol: true, mens: true, reviewer: true, mathijs: true, regel: true, uitvoerder: true, herstelbewaker: true, standlezer: true, registerbeheerder: true };
    const IEDEREEN = Object.keys(ROLLEN) as Wie[];
    const nieuweTaak = (reg: Register) => reg.bied({ orgId: 'o', dossierId: 'D-0001', object: 'x', taakId: 'ONTV-06', versie: 1, team: 'T04', voorgangers: [] }).taak;
    /** Elke weg naar deze status: "van door wie". */
    const wegenNaar = (naar: Status) => (['nieuw', ...STATUSSEN] as const)
        .flatMap((van) => IEDEREEN.filter((wie) => magOvergang(van, naar, wie)).map((wie) => `${van} door ${wie}`)).sort();

    it('goedkeuren kan alleen Mathijs of een vaste regel, nooit een manager; de herstelbewaker mag alleen een eerdere goedkeuring terugzetten', () => {
        expect(wegenNaar('goedgekeurd')).toEqual(['akkoord_nodig door mathijs', 'akkoord_nodig door regel', 'uitvoering_onzeker door herstelbewaker']);
    });
    it('afwijzen kan alleen Mathijs', () => {
        expect(wegenNaar('afgewezen')).toEqual(['akkoord_nodig door mathijs']);
    });
    it('uitgevoerd komt alleen na goedkeuring, van de uitvoerder of de herstelbewaker', () => {
        expect(wegenNaar('uitgevoerd')).toEqual(['goedgekeurd door uitvoerder', 'uitvoering_onzeker door herstelbewaker', 'uitvoering_onzeker door uitvoerder']);
    });
    it('bevestigen en om akkoord vragen doet nooit degene die het werk deed', () => {
        expect(wegenNaar('bevestigd')).toEqual(['controle_nodig door reviewer', 'uitgevoerd door reviewer', 'uitgevoerd door standlezer']);
        expect(wegenNaar('akkoord_nodig')).toEqual(['controle_nodig door reviewer']);
    });
    it('verouderd maken kan alleen de registerbeheerder, en nooit wat al klaar, uitgevoerd of onzeker is', () => {
        const wegen = wegenNaar('verouderd');
        expect(wegen.every((w) => w.endsWith(' door registerbeheerder'))).toBe(true);
        for (const klaar of ['bevestigd', 'afgewezen', 'overgeslagen', 'uitgevoerd', 'uitvoering_onzeker']) expect(wegen).not.toContain(`${klaar} door registerbeheerder`);
    });
    it('het register houdt zich bij elke stap aan de tabel: van elke status, naar elke status, door iedereen', () => {
        for (const van of STATUSSEN) for (const naar of STATUSSEN) for (const wie of IEDEREEN) {
            const reg = new Register();
            const taak = nieuweTaak(reg);
            taak.status = van;
            let gelukt = true;
            try { reg.zet(taak.sleutel, naar, wie); } catch { gelukt = false; }
            expect({ van, naar, wie, gelukt, status: taak.status }).toEqual({ van, naar, wie, gelukt: magOvergang(van, naar, wie), status: gelukt ? naar : van });
        }
    });
    it('een verboden stap wordt geweigerd: de taak en het logboek blijven zoals ze waren', () => {
        const log: LogInvoer[] = [];
        const reg = new Register((r) => log.push(r));
        const taak = nieuweTaak(reg);
        expect(() => reg.zet(taak.sleutel, 'goedgekeurd', 'manager', { resultaat: 'stiekem' })).toThrow(OngeldigeOvergang);
        expect(taak).toMatchObject({ status: 'gereed', resultaat: null });
        expect(log).toHaveLength(1);
    });
});

describe('Lezen: wat onzeker is telt niet', () => {
    it('een regel die de lezer zelf onzeker noemt, telt niet mee en de som sluit niet', () => {
        const metZeker = (zeker: boolean) => keurLezing({ ...F_TEST_001_AI, regels: [{ ...F_TEST_001_AI.regels[0], zeker }] }, F_TEST_001_PDF_TEKST);
        expect(metZeker(true).regels[0]).toMatchObject({ aantal: 2, regeltotaalCents: 12480 });
        const l = metZeker(false);
        expect(l.regels[0]).toMatchObject({ aantal: null, prijsCents: null, regeltotaalCents: null, btwPct: null, leverancierscode: null, eenheid: null });
        expect(l.nietGevonden).toEqual(expect.arrayContaining(['regel1.aantal', 'regel1.regeltotaalCents']));
        expect(natel(l).sluit).toBe(false);
    });
    it('een veld zonder antwoord houdt de factuur stil, ook als de rest beantwoord is', () => {
        const open = [{ veld: 'regel1.inhoud', oud: null }, { veld: 'kop.datum', oud: null }];
        const r = balie(open, [{ veld: 'regel1.inhoud', nieuw: 24, wie: 'Mathijs', reden: 'staat op de doos' }]);
        expect(r).toMatchObject({ doorgaan: false, nogOpen: ['kop.datum'] });
    });
    it('twee antwoorden op hetzelfde veld maken een ander open veld niet goed', () => {
        const antwoord = { veld: 'regel1.inhoud', nieuw: 24, wie: 'Mathijs', reden: 'staat op de doos' };
        expect(balie([{ veld: 'regel1.inhoud', oud: null }, { veld: 'kop.datum', oud: null }], [antwoord, antwoord]).doorgaan).toBe(false);
    });
});

describe('Natellen: elke fout stopt de keten', () => {
    const regel = (nr: number, p: Partial<Factuurregel> = {}): Factuurregel => ({
        nr, omschrijving: 'Testbier', leverancierscode: null, aantal: 2, eenheid: 'doos', inhoud: 24, prijsCents: 5000, regeltotaalCents: 10000, btwPct: 21,
        vindplaats: { pagina: 1, regel: nr }, ...p,
    });
    const kop = (p: Partial<Factuurkop> = {}): Factuurkop => ({
        factuurnummer: 'F-TEST-9', datum: null, valuta: 'EUR', leverancierNaam: null, btwNummer: null, kvk: null, iban: null, orderref: null,
        totaalExclCents: 10000, btwCents: [{ pct: 21, cents: 2100 }], ...p,
    });
    it('uitgangspunt: deze factuur sluit, ook met twee btw-tarieven', () => {
        expect(natel({ kop: kop(), regels: [regel(1)] })).toEqual({ sluit: true, totaalCents: 10000 });
        expect(natel({ kop: kop({ totaalExclCents: 15000, btwCents: [{ pct: 21, cents: 2100 }, { pct: 9, cents: 450 }] }),
            regels: [regel(1), regel(2, { aantal: 1, regeltotaalCents: 5000, btwPct: 9 })] })).toEqual({ sluit: true, totaalCents: 15000 });
    });
    it('een regel zonder totaal: gemeld en niet sluitend, ook als de rest precies op het totaal uitkomt', () => {
        expect(natel({ kop: kop(), regels: [regel(1), regel(2, { regeltotaalCents: null, btwPct: null })] }))
            .toEqual({ sluit: false, verschilCents: 0, waar: ['regel 2: geen regeltotaal'] });
    });
    it('aantal maal prijs is niet het regeltotaal: gemeld en niet sluitend, ook als de som wel klopt', () => {
        // Te laag, te hoog, en één cent naar beide kanten.
        for (const [aantal, prijsCents] of [[3, 5000], [1, 5000], [1, 10001], [1, 9999]]) {
            expect(natel({ kop: kop(), regels: [regel(1, { aantal, prijsCents })] }))
                .toEqual({ sluit: false, verschilCents: 0, waar: [`regel 1: ${aantal} × ${eur(prijsCents)} is niet € 100,00`] });
        }
    });
    it('de btw klopt niet: gemeld en niet sluitend, ook als het bedrag zonder btw wel klopt', () => {
        for (const cents of [2101, 2099, 0]) {
            expect(natel({ kop: kop({ btwCents: [{ pct: 21, cents }] }), regels: [regel(1)] }))
                .toEqual({ sluit: false, verschilCents: 0, waar: [`btw 21%: verwacht € 21,00, staat ${eur(cents)}`] });
        }
    });
    it('ook het tweede btw-tarief wordt nagerekend', () => {
        expect(natel({ kop: kop({ totaalExclCents: 15000, btwCents: [{ pct: 21, cents: 2100 }, { pct: 9, cents: 449 }] }),
            regels: [regel(1), regel(2, { aantal: 1, regeltotaalCents: 5000, btwPct: 9 })] })).toMatchObject({ sluit: false, waar: ['btw 9%: verwacht € 4,50, staat € 4,49'] });
    });
    it('btw rondt af op de dichtstbijzijnde cent, naar beneden en naar boven', () => {
        // 21% van 100,01 = 21,0021 en van 100,03 = 21,0063.
        for (const [bedrag, cents] of [[10001, 2100], [10003, 2101]]) {
            expect(natel({ kop: kop({ totaalExclCents: bedrag, btwCents: [{ pct: 21, cents }] }), regels: [regel(1, { aantal: 1, prijsCents: bedrag, regeltotaalCents: bedrag })] }).sluit).toBe(true);
        }
    });
    it('geen totaal op de factuur: niet sluitend, niet zelf uitrekenen', () => {
        expect(natel({ kop: kop({ totaalExclCents: null }), regels: [regel(1)] })).toMatchObject({ sluit: false, waar: ['geen totaal zonder btw gevonden'] });
    });
});

describe('Lezen op plek: geen regel dubbel', () => {
    it('dezelfde factuurregel twee keer in het antwoord telt één keer, en wordt gemeld', () => {
        const doc = '000111 Testbier pils Tray 1 € 40,00 21% € 40,00\nTotaal excl. BTW € 40,00';
        const rij = '{"p":1,"r":1,"soort":"artikel","code":"000111","aantal":1,"totaal":4000,"btw":21}';
        const k = keurPlek(doc, `{"blok":1,"kop":{"totaalExcl":{"w":4000,"p":1,"r":2}},"regels":[${rij},${rij}]}`);
        expect(k.regels).toHaveLength(1);
        expect(k.som).toEqual({ regels: 4000, totaalExcl: 4000, sluit: true, verschil: 0 });
        expect(k.afgekeurd).toEqual([expect.objectContaining({ plek: 'p1 r1', reden: 'dubbel: deze regel is al gelezen' })]);
    });
    it('ook in een volgend blok en met een ander bedrag telt dezelfde factuurregel niet nog eens', () => {
        const rij = (totaal: number) => `{"p":1,"r":1,"soort":"artikel","code":"000111","totaal":${totaal}}`;
        const k = keurPlek('000111 Testbier pils € 40,00 € 60,00', `{"blok":1,"regels":[${rij(4000)}]}\n{"blok":2,"regels":[${rij(6000)}]}`);
        expect(k.regels.map((x) => x.totaal)).toEqual([4000]);
        expect(k.afgekeurd).toHaveLength(1);
    });
    it('hetzelfde regelnummer op een andere pagina is een andere regel', () => {
        const rij = (p: number) => `{"p":${p},"r":1,"soort":"artikel","code":"000111","totaal":4000}`;
        const k = keurPlek('000111 Testbier pils € 40,00\f000111 Testbier pils € 40,00', `{"blok":1,"regels":[${rij(1)},${rij(2)}]}`);
        expect(k.regels).toHaveLength(2);
        expect(k.afgekeurd).toEqual([]);
    });
});

describe('Vracht verdelen: geen cent kwijt', () => {
    it('de overgebleven centen gaan naar de grootste rest en het totaal klopt', () => {
        const verdeel = (vracht: number, bedragen: number[]) => verdeelVracht(vracht, bedragen.map((cents, i) => ({ nr: i + 1, cents }))).verdeling.map((v) => v.cents);
        // 10 over 3, 3 en 1 = 4,29 / 4,29 / 1,43: de cent gaat naar de kleinste regel, want die heeft de grootste rest.
        expect(verdeel(10, [3, 3, 1])).toEqual([4, 4, 2]);
        // 10 over 2, 2 en 3 = 2,86 / 2,86 / 4,29: twee centen over, voor elk van de eerste twee één.
        expect(verdeel(10, [2, 2, 3])).toEqual([3, 3, 4]);
        // Eén cent over twee gelijke regels blijft samen één cent, nooit twee.
        expect(verdeel(1, [5, 5]).reduce((s, c) => s + c, 0)).toBe(1);
    });
});

describe('Artikelcode: alleen van de eigen leverancier', () => {
    const v = (id: string): Variant => ({ id, artikelId: id, naam: id, verpakking: 'fles', inhoudCl: 33, barcode: null });
    const vanAnder = { leverancierId: '902', code: '4711', variantId: 'ander', factor: 6, actief: true };
    it('dezelfde code bij een andere leverancier geeft geen treffer', () => {
        expect(zoekOpCode('901', '4711', [vanAnder], [v('ander')])).toBeNull();
    });
    it('hebben twee leveranciers dezelfde code, dan telt de koppeling van de eigen leverancier', () => {
        const eigen = { leverancierId: '901', code: '4711', variantId: 'eigen', factor: 24, actief: true };
        expect(zoekOpCode('901', '4711', [vanAnder, eigen], [v('ander'), v('eigen')])).toEqual({ variant: v('eigen'), factor: 24 });
    });
});

describe('Ontvangst: nooit meer dan verwacht', () => {
    it('een verdeling die niet optelt wordt een vraag; klopt hij wel, dan geldt hij', () => {
        expect(verdeelPlek(46, null, { winkel: 40, makerij: 5 })).toEqual({ vraag: 'verdeling telt op tot 45, verwacht 46' });
        expect(verdeelPlek(46, null, { winkel: 40, makerij: 7 })).toHaveProperty('vraag');
        expect(verdeelPlek(46, null, { winkel: 40, makerij: 6 })).toEqual({ per: { winkel: 40, makerij: 6 } });
    });
    it('50 geteld van 48: voorstel 48, 2 apart als overschot, en Mathijs krijgt de vraag', () => {
        expect(vergelijkOntvangst({ tellingId: 'T-1', verwacht: 48, heel: 50 }, new Set())).toMatchObject({ boek: 48, open: 0, overschot: 2, naarMathijs: true, extra: 48 });
    });
    it('eerder al 46 ontvangen: van de volgende telling mag er nog 2 bij', () => {
        expect(vergelijkOntvangst({ tellingId: 'T-2', verwacht: 48, heel: 48, eerderGeaccepteerd: 46 }, new Set())).toMatchObject({ boek: 2, open: 0, overschot: 46, naarMathijs: true });
        expect(vergelijkOntvangst({ tellingId: 'T-3', verwacht: 48, heel: 2, eerderGeaccepteerd: 46 }, new Set())).toMatchObject({ boek: 2, open: 0, overschot: 0, naarMathijs: false });
    });
    it('eerder al meer ontvangen dan verwacht: er komt niets bij en er gaat niets af', () => {
        expect(vergelijkOntvangst({ tellingId: 'T-4', verwacht: 48, heel: 3, eerderGeaccepteerd: 50 }, new Set())).toMatchObject({ boek: 0, open: 0, overschot: 3, naarMathijs: true });
    });
});

describe('Barcode: nooit van een ander product', () => {
    const bekend = new Map([['8719999990001', 'v1']]);
    it('een code die al bij een ander product hoort wordt niet gekoppeld, ook niet met een tik', () => {
        const vraag = { code: '8719999990001', bron: 'scan' as const, variantId: 'v2', bekend };
        const nee = { soort: 'leeg', reden: 'deze barcode hoort al bij een ander product' };
        expect(koppelBarcode(vraag)).toEqual(nee);
        expect(koppelBarcode({ ...vraag, tikMathijs: true })).toEqual(nee);
    });
    it('een code die al bij dit product hoort is klaar, zonder nieuwe vraag', () => {
        expect(koppelBarcode({ code: '8719999990001', bron: 'scan', variantId: 'v1', bekend })).toEqual({ soort: 'klaar', variantId: 'v1' });
    });
});

describe('Besluiten: alleen wat Mathijs zag en goedkeurde', () => {
    const besluit = (p: Partial<Besluit> = {}): Besluit => ({
        id: 'B1', dossierId: 'D-0001', actie: 'boek', bestemming: 'voorraad:Testbier', versie: 1, gemaaktDoor: { team: 'T04', taakId: 'ONTV-06' },
        voorstel: 'boek 46', waarschuwing: null, status: 'open', soort: 'vandaag', akkoordVersie: null, reden: null, bewijs: null, uiterlijk: null, ...p,
    });
    const teller = (terug: 'gebeurd' | 'niet_gebeurd' = 'gebeurd') => {
        const gedaan: string[] = [];
        const u: Uitvoerder = { voerUit: (b) => { gedaan.push(b.id); return 'gelukt'; }, leesTerug: () => terug };
        return { u, gedaan };
    };
    it('komt er na het tonen een waarschuwing bij, dan houdt "alles zoals voorgesteld" dat besluit tegen', () => {
        const goed = besluit({ id: 'B2' });
        const getoond = stelLijstSamen({ dossierId: 'D-0001', besluiten: [besluit(), goed] });
        const r = allesZoalsVoorgesteld(getoond, [besluit({ waarschuwing: 'boven € 5' }), goed]);
        expect(r.akkoord.map((b) => b.id)).toEqual(['B2']);
        expect(r.tegengehouden).toEqual([{ besluit: expect.objectContaining({ id: 'B1', status: 'open' }), reden: 'heeft een waarschuwing' }]);
    });
    it('een akkoord op een oude versie wordt niet uitgevoerd', () => {
        const { u, gedaan } = teller();
        const b = besluit({ status: 'akkoord', akkoordVersie: 1, versie: 2 });
        expect(voerBesluitUit(b, u)).toEqual(b);
        expect(gedaan).toEqual([]);
    });
    it('ook na een onzekere uitvoering geldt een akkoord op een oude versie niet', () => {
        const { u, gedaan } = teller('niet_gebeurd');
        expect(voerBesluitUit(besluit({ status: 'onzeker', akkoordVersie: 1, versie: 2 }), u).status).not.toBe('uitgevoerd');
        expect(gedaan).toEqual([]);
    });
    it('zonder akkoord wordt er niets uitgevoerd, ook niet als er ooit een akkoord was', () => {
        const { u, gedaan } = teller();
        for (const status of ['open', 'afgewezen'] as const) expect(voerBesluitUit(besluit({ status, akkoordVersie: 1 }), u).status).toBe(status);
        expect(gedaan).toEqual([]);
    });
    it('onzeker en bij teruglezen niet gebeurd: precies één nieuwe poging', () => {
        const { u, gedaan } = teller('niet_gebeurd');
        expect(voerBesluitUit(besluit({ status: 'onzeker', akkoordVersie: 1 }), u).status).toBe('uitgevoerd');
        expect(gedaan).toEqual(['B1']);
    });
    it('een gewijzigd voorstel verliest het oude akkoord', () => {
        const { u, gedaan } = teller();
        voerBesluitUit(wijzigVoorstel(besluit({ status: 'akkoord', akkoordVersie: 1 }), 'boek 47'), u);
        expect(gedaan).toEqual([]);
    });
});

describe('Bonnenkistje: één bon per bestand, en alleen het origineel', () => {
    const bron = { dossierId: 'D-0001', bronId: 'B-0001', hash: 'h1', leverancierId: null, datum: null };
    it('hetzelfde bestand via een andere bron en een ander dossier geeft geen tweede bon', () => {
        const k = new Bonnenkistje();
        const eerste = k.leg(bron);
        expect(k.leg({ ...bron, bronId: 'B-0002', dossierId: 'D-0002' })).toBe(eerste);
        expect(k.bonnen).toHaveLength(1);
    });
    it('dezelfde bron met een ander bestand geeft geen tweede bon, en het origineel blijft onveranderd', () => {
        const k = new Bonnenkistje();
        k.leg(bron);
        k.leg({ ...bron, hash: 'h2' });
        expect(k.bonnen.map((b) => b.hash)).toEqual(['h1']);
    });
    it('een ander bestand van een andere bron is wel een nieuwe bon', () => {
        const k = new Bonnenkistje();
        k.leg(bron);
        k.leg({ ...bron, bronId: 'B-0002', hash: 'h2' });
        expect(k.bonnen).toHaveLength(2);
    });
    it('een gewijzigd bestand wordt afgekeurd en gemeld', () => {
        const k = new Bonnenkistje();
        const b = k.leg(bron);
        // Ook de tweede keer: het origineel blijft de maat.
        for (const keer of [1, 2]) {
            expect(k.controleer(b.id, { hash: 'h2' })).toEqual({ ok: false, herstel: 'bon BON-0001 wijkt af van het origineel' });
            expect(k.meldingen).toHaveLength(keer);
        }
        expect(k.controleer(b.id, { hash: 'h1' }).ok).toBe(true);
    });
});
