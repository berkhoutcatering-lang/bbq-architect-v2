/**
 * Vier fouten uit het nakijken van 22-12-2026. Elke test was rood vóór de reparatie. Alles verzonnen.
 */
import { describe, expect, it } from 'vitest';
import { bewaak, registreer, stelLijstSamen, voerBesluitUit, wijzigVoorstel, type Besluit, type Besluitstatus, type Uitvoerder } from './besluit';
import { balie, keurLezing, natel, ublNaarLezing, type Factuurkop, type Factuurregel } from './lees';
import { hertelling, kiesPlafond, schade, tel, verdeelPlek, vergelijkOntvangst, verschil, verwacht } from './ontvangst';
import { F_TEST_001_AI, F_TEST_001_PDF_TEKST } from './proef';
import { Proef1 } from './proef1';

describe('Fout 1: ontbrekende btw is geen kloppende factuur', () => {
    const regel = (nr: number, p: Partial<Factuurregel> = {}): Factuurregel => ({
        nr, omschrijving: 'Testbier', leverancierscode: null, aantal: 1, eenheid: 'doos', inhoud: 24, prijsCents: 10000, regeltotaalCents: 10000, btwPct: 21,
        vindplaats: { pagina: 1, regel: nr }, ...p,
    });
    const kop = (totaalExclCents: number, btwCents: Factuurkop['btwCents']): Factuurkop => ({
        factuurnummer: 'F-TEST-9', datum: null, valuta: 'EUR', leverancierNaam: null, btwNummer: null, kvk: null, iban: null, orderref: null, totaalExclCents, btwCents,
    });
    it('de btw op de factuur is niet te vinden: gemeld en niet sluitend', () => {
        for (const btwCents of [undefined, { waarde: null }, { waarde: [], bron: 'Btw 21% 26,21' }, { waarde: [{ pct: 21, cents: 2621 }], bron: 'staat er niet' }]) {
            const l = keurLezing({ ...F_TEST_001_AI, kop: { ...F_TEST_001_AI.kop, btwCents } }, F_TEST_001_PDF_TEKST);
            expect(l.nietGevonden).toContain('kop.btwCents');
            expect(natel(l)).toMatchObject({ sluit: false, waar: expect.arrayContaining(['btw 21%: staat op een regel, niet in het btw-overzicht']) });
        }
    });
    it('is de btw wel gevonden, dan staat hij niet bij "niet gevonden"', () => {
        expect(keurLezing(F_TEST_001_AI, F_TEST_001_PDF_TEKST).nietGevonden).not.toContain('kop.btwCents');
    });
    it('btw telt alleen als het tarief en het bedrag zelf in de bron staan', () => {
        const lees = (tekst: string, bron: string, waarde: unknown = [{ pct: 21, cents: 2621 }]) =>
            keurLezing({ ...F_TEST_001_AI, kop: { ...F_TEST_001_AI.kop, btwCents: { waarde, bron } } }, tekst).kop.btwCents;
        const zonder = F_TEST_001_PDF_TEKST.replace('Btw 21% 26,21\n', '');
        expect(lees(zonder, '21%')).toEqual([]);
        expect(lees(zonder, 'Btw 21% 26,21')).toEqual([]);
        expect(lees(F_TEST_001_PDF_TEKST.replace('Btw 21% 26,21', 'Btw 21% 99,99'), 'Btw 21%')).toEqual([]);
        expect(lees(F_TEST_001_PDF_TEKST, 'Btw 21% 26,21', [{ pct: 9, cents: 2621 }])).toEqual([]);
        expect(lees(F_TEST_001_PDF_TEKST, 'Btw 21% 26,21', [null, { pct: 21 }, { pct: 21, cents: null }])).toEqual([]);
        expect(lees(F_TEST_001_PDF_TEKST, 'Btw 21% 26,21')).toEqual([{ pct: 21, cents: 2621 }]);
        expect(lees('Btw 21,00% € 1.026,21', 'Btw 21,00% € 1.026,21', [{ pct: 21, cents: 102621 }])).toEqual([{ pct: 21, cents: 102621 }]);
    });
    it('is één tarief niet bewezen, dan telt het hele overzicht niet: gemeld, en de factuur sluit niet', () => {
        const papier = `${F_TEST_001_PDF_TEKST} Btw 9% 4,50`;
        const alles = 'Btw 21% 26,21';
        for (const tweede of [{ pct: 9, cents: 540 }, { pct: 9, cents: null }, { pct: 9, cents: 450 }, null]) {
            const l = keurLezing({ ...F_TEST_001_AI, kop: { ...F_TEST_001_AI.kop, btwCents: { waarde: [{ pct: 21, cents: 2621 }, tweede], bron: alles } } }, papier);
            expect(l.kop.btwCents).toEqual([]);
            expect(l.nietGevonden).toContain('kop.btwCents');
            expect(natel(l)).toMatchObject({ sluit: false, waar: expect.arrayContaining(['btw op de factuur niet bewezen']) });
        }
    });
    it('ook als alle regels 0% zijn houdt een onbewezen btw-bedrag de factuur tegen', () => {
        const l = keurLezing({ ...F_TEST_001_AI, kop: { ...F_TEST_001_AI.kop, btwCents: { waarde: [{ pct: 21, cents: 999 }], bron: 'Btw 21% 26,21' } } }, F_TEST_001_PDF_TEKST);
        expect(natel({ ...l, regels: l.regels.map((r) => ({ ...r, btwPct: 0 })) })).toMatchObject({ sluit: false, waar: expect.arrayContaining(['btw op de factuur niet bewezen']) });
    });
    it('een 0%-regel zonder btw-bedrag keurt een goed overzicht niet af, maar 0% met een bedrag wel', () => {
        const bron = 'Btw 21% € 26,21 Btw 0% over 3,60';
        const lees = (tekst: string, rij: unknown) => keurLezing({ kop: { btwCents: { waarde: [{ pct: 21, cents: 2621 }, rij], bron: tekst } }, regels: [] }, tekst).kop.btwCents;
        for (const cents of [0, null]) expect(lees(bron, { pct: 0, cents })).toEqual([{ pct: 21, cents: 2621 }, { pct: 0, cents: 0 }]);
        expect(lees('Btw 21% € 26,21 Btw 10%', { pct: 0, cents: 0 })).toEqual([]);
        expect(lees(bron, { pct: 0, cents: 361 })).toEqual([]);
        expect(lees(bron, { pct: 9, cents: null })).toEqual([]);
    });
    it('elk percentage in de bron moet terugkomen, en 0 telt alleen als er 0% staat', () => {
        const lees = (bron: string, waarde: unknown) => keurLezing({ kop: { btwCents: { waarde, bron } }, regels: [] }, bron);
        for (const cents of [0, null]) {
            const l = lees('Btw 21% 2,62 Btw 0% over 3,60', [{ pct: 0, cents }]);
            expect(l.kop.btwCents).toEqual([]);
            expect(l.btwOnbewezen).toBe(true);
        }
        expect(lees('Btw 2,62 korting 0', [{ pct: 0, cents: 0 }]).btwOnbewezen).toBe(true);
        expect(lees('Btw 0% 3,61', [{ pct: 0, cents: '361' }]).btwOnbewezen).toBe(true);
        for (const nul of ['Btw 0%', 'Btw 0,00 %']) expect(lees(nul, [{ pct: 0, cents: null }]).kop.btwCents).toEqual([{ pct: 0, cents: 0 }]);
        expect(lees('Btw 21,00% 26,21 en 9.0 % 4,50', [{ pct: 21, cents: 2621 }, { pct: 9, cents: 450 }]).kop.btwCents).toHaveLength(2);
    });
    it('een harde spatie uit een pdf maakt niet uit', () => {
        const tekst = 'Btw 21% -€\u00a026,21';
        expect(keurLezing({ kop: { btwCents: { waarde: [{ pct: 21, cents: -2621 }], bron: tekst } }, regels: [] }, tekst).kop.btwCents).toEqual([{ pct: 21, cents: -2621 }]);
    });
    it('een percentage is geen bedrag', () => {
        for (const [bron, cents] of [['Btw 21,00%', 2100], ['Btw 21 %', 21]] as const) {
            expect(keurLezing({ kop: { btwCents: { waarde: [{ pct: 21, cents }], bron } }, regels: [] }, bron).kop.btwCents).toEqual([]);
        }
    });
    it('een min mag op elke gewone manier geschreven zijn, maar hij moet er staan', () => {
        const lees = (bedrag: string) => keurLezing({ kop: { btwCents: { waarde: [{ pct: 21, cents: -2621 }], bron: `Btw 21% ${bedrag}` } }, regels: [] }, `Btw 21% ${bedrag}`).kop.btwCents;
        for (const goed of ['-26,21', '- 26,21', '-€ 26,21', '- € 26,21', '€ -26,21', '26,21-', '−26,21', '−€ 26,21']) expect(lees(goed), goed).toEqual([{ pct: 21, cents: -2621 }]);
        expect(lees('26,21')).toEqual([]);
    });
    it('ook bij een creditregel, een ander tarief, of een klein bedrag', () => {
        const credit = { prijsCents: -10000, regeltotaalCents: -10000 };
        expect(natel({ kop: kop(-10000, [{ pct: 21, cents: -2100 }]), regels: [regel(1, credit)] }).sluit).toBe(true);
        expect(natel({ kop: kop(0, [{ pct: 21, cents: 2100 }]), regels: [regel(1), regel(2, { ...credit, btwPct: null })] })).toMatchObject({ waar: ['regel 2: btw-tarief onbekend'] });
        expect(natel({ kop: kop(0, [{ pct: 21, cents: 2100 }]), regels: [regel(1), regel(2, { ...credit, btwPct: 9 })] })).toMatchObject({ waar: ['btw 9%: staat op een regel, niet in het btw-overzicht'] });
        expect(natel({ kop: kop(10010, [{ pct: 21, cents: 2100 }]), regels: [regel(1), regel(2, { btwPct: 6, prijsCents: 10, regeltotaalCents: 10 })] })).toMatchObject({ waar: ['btw 6%: staat op een regel, niet in het btw-overzicht'] });
    });
    it('btw in het overzicht zonder regel met dat tarief: niet sluitend', () => {
        expect(natel({ kop: kop(10000, [{ pct: 21, cents: 2100 }, { pct: 9, cents: 90 }]), regels: [regel(1)] })).toMatchObject({ waar: ['btw 9%: verwacht € 0,00, staat € 0,90'] });
    });
    it('e-factuur: twee tarieven sluiten; een regel zonder tarief blijft onbekend', () => {
        const u = { is_ubl: true, invoice_id: 'F-1', datum: null, valuta: 'EUR', leverancier_naam: null, leverancier_btw_nr: null, leverancier_kvk: null,
            items: [{ naam: 'a', aantal: 1, prijs: 100, btw_pct: 21 }, { naam: 'b', aantal: 1, prijs: 50, btw_pct: 9 }], netto_bedrag: 150, btw_hoog_bedrag: 21, btw_laag_bedrag: 4.5 };
        expect(natel(ublNaarLezing(u)!)).toEqual({ sluit: true, totaalCents: 15000 });
        expect(natel(ublNaarLezing({ ...u, items: [u.items[0], { naam: 'b', aantal: 1, prijs: 50 }] })!)).toMatchObject({ sluit: false, waar: expect.arrayContaining(['regel 2: btw-tarief onbekend']) });
    });
    it('één tarief ontbreekt in het btw-overzicht: niet sluitend', () => {
        expect(natel({ kop: kop(20000, [{ pct: 21, cents: 2100 }]), regels: [regel(1), regel(2, { btwPct: 9 })] }))
            .toEqual({ sluit: false, verschilCents: 0, waar: ['btw 9%: staat op een regel, niet in het btw-overzicht'] });
    });
    it('een regel met een bedrag maar zonder tarief: onbekend is niet nul, dus niet sluitend', () => {
        for (const btw of [[], [{ pct: 21, cents: 2100 }]]) {
            expect(natel({ kop: kop(20000, btw), regels: [regel(1), regel(2, { btwPct: null })] })).toMatchObject({ sluit: false, waar: expect.arrayContaining(['regel 2: btw-tarief onbekend']) });
        }
    });
    it('0% btw hoeft niet in het overzicht, en een gratis regel hoeft geen tarief', () => {
        expect(natel({ kop: kop(10000, []), regels: [regel(1, { btwPct: 0 })] })).toEqual({ sluit: true, totaalCents: 10000 });
        expect(natel({ kop: kop(10000, [{ pct: 21, cents: 2100 }]), regels: [regel(1), regel(2, { btwPct: null, prijsCents: 0, regeltotaalCents: 0 })] })).toEqual({ sluit: true, totaalCents: 10000 });
    });
});

describe('Fout 2: een onzekere uitvoering eerst teruglezen, dan pas wijzigen', () => {
    const besluit = (p: Partial<Besluit> = {}): Besluit => ({
        id: 'B1', dossierId: 'D-0001', actie: 'boek', bestemming: 'voorraad:Testbier', versie: 1, gemaaktDoor: { team: 'T04', taakId: 'ONTV-06' },
        voorstel: 'boek 46', waarschuwing: null, status: 'open', soort: 'vandaag', akkoordVersie: null, reden: null, bewijs: null, uiterlijk: null, ...p,
    });
    const uitvoerder = (terug: 'gebeurd' | 'niet_gebeurd') => {
        const gedaan: string[] = [];
        const u: Uitvoerder = { voerUit: (b) => { gedaan.push(b.voorstel); return 'gelukt'; }, leesTerug: () => terug };
        return { u, gedaan };
    };
    it('een voorstel dat onzeker, uitgevoerd of dicht is kan niet gewijzigd worden', () => {
        for (const status of ['onzeker', 'uitgevoerd', 'dicht'] as Besluitstatus[]) {
            expect(() => wijzigVoorstel(besluit({ status, akkoordVersie: 1 }), 'boek 47')).toThrow(status === 'onzeker' ? 'eerst teruglezen' : 'maak een nieuw besluit');
        }
    });
    it('een open of goedgekeurd voorstel wijzigen kan wel: nieuwe versie, opnieuw op de lijst, en een tik telt', () => {
        for (const status of ['open', 'akkoord'] as Besluitstatus[]) {
            const b = wijzigVoorstel(besluit({ status, akkoordVersie: status === 'akkoord' ? 1 : null }), 'boek 47');
            expect(b).toMatchObject({ versie: 2, voorstel: 'boek 47', status: 'open', akkoordVersie: null });
            expect(stelLijstSamen({ dossierId: 'D-0001', besluiten: [b] })).toEqual([{ besluitId: 'B1', versie: 2 }]);
            expect(registreer(b, { besluitId: 'B1', versie: 2, keuze: 'goedkeuren', door: 'mathijs' }).telt).toBe(true);
        }
    });
    it('een gewijzigd voorstel neemt geen oud bewijs mee en gaat dus niet ongedaan dicht', () => {
        const b = wijzigVoorstel(besluit({ status: 'akkoord', akkoordVersie: 1, bewijs: { oud: true }, waarschuwing: 'boven € 5' }), 'boek 47');
        expect(b).toMatchObject({ bewijs: null, waarschuwing: 'boven € 5' });
        expect(bewaak({ ...b, status: 'akkoord', akkoordVersie: 2 }, new Date()).besluit.status).toBe('akkoord');
    });
    it('hoort het akkoord bij een andere versie, dan blijft het onzeker: niets uitvoeren en niets als bewezen opschrijven', () => {
        for (const terug of ['gebeurd', 'niet_gebeurd'] as const) {
            const { u, gedaan } = uitvoerder(terug);
            for (const akkoordVersie of [1, null]) {
                const b = besluit({ status: 'onzeker', versie: 2, akkoordVersie, voorstel: 'boek 47' });
                expect(voerBesluitUit(b, u)).toEqual(b);
            }
            expect(gedaan).toEqual([]);
        }
    });
});

describe('Fout 3: een aantal onder nul bestaat niet', () => {
    it('verdelen: een vraag, ook als het samen wel optelt', () => {
        expect(verdeelPlek(46, null, { winkel: 50, makerij: -4 })).toEqual({ vraag: 'een aantal is een getal en kan niet onder nul zijn' });
        expect(verdeelPlek(-4, 'winkel')).toHaveProperty('vraag');
        for (const raar of [NaN, Infinity]) expect(verdeelPlek(raar, 'winkel')).toHaveProperty('vraag');
        expect(verdeelPlek(46, null, { winkel: 46, makerij: 0 })).toEqual({ per: { winkel: 46, makerij: 0 } });
    });
    it('tellen: een fout, geen totaal', () => {
        expect(tel({ dozen: 1, los: -2, inhoud: 24 }, 48)).toHaveProperty('fout');
        expect(tel({ dozen: -1, los: 72, inhoud: 24 }, 48)).toHaveProperty('fout');
        expect(tel({ dozen: 0, los: 48, inhoud: -24 }, 48)).toHaveProperty('fout');
        expect(tel({ dozen: 2, los: 0, inhoud: 24 }, 48)).toEqual({ totaal: 48, hertellen: false });
    });
    it('schade: meer kapot en geweigerd dan aanwezig kan niet, en onder nul ook niet', () => {
        const basis = { aanwezig: 2, kapot: 0, geweigerd: 0, foto: true, verwacht: 48 };
        expect(schade({ ...basis, kapot: 3 })).toHaveProperty('fout');
        expect(schade({ ...basis, kapot: 1, geweigerd: 2 })).toHaveProperty('fout');
        const onderNul = { fout: 'een aantal is een getal en kan niet onder nul zijn' };
        for (const veld of ['aanwezig', 'kapot', 'geweigerd', 'verwacht']) for (const n of [-1, NaN]) expect(schade({ ...basis, [veld]: n })).toEqual(onderNul);
        expect(schade({ ...basis, kapot: 1, geweigerd: 1 })).toEqual({ heel: 0, kapot: 1, geweigerd: 1, nietGeleverd: 46 });
    });
    it('vergelijken en rekenen: geweigerd, en de telling is dan niet verbruikt', () => {
        const gedaan = new Set<string>();
        for (const fout of [{ heel: -1 }, { verwacht: -1 }, { eerderGeaccepteerd: -4 }, { heel: NaN }]) {
            expect(() => vergelijkOntvangst({ tellingId: 'T-1', verwacht: 48, heel: 46, ...fout }, gedaan)).toThrow('onder nul');
        }
        expect(vergelijkOntvangst({ tellingId: 'T-1', verwacht: 48, heel: 46 }, gedaan).extra).toBe(46);
        expect(() => verwacht({ gefactureerd: 48, eerderOntvangen: -4 })).toThrow('onder nul');
        expect(() => verwacht({ gefactureerd: -2, eerderOntvangen: 0 })).toThrow('onder nul');
        for (const fout of [{ verwacht: -1 }, { aanwezig: -1 }, { kapot: -1 }]) expect(() => verschil({ verwacht: 48, aanwezig: 46, kapot: 0, ...fout })).toThrow('onder nul');
        expect(() => hertelling([{ aantal: 46, door: 'Jan' }, { aantal: 46, door: 'Jan' }], -48)).toThrow('onder nul');
        expect(() => hertelling([{ aantal: -4, door: 'Jan' }, { aantal: -4, door: 'Jan' }], 48)).toThrow('onder nul');
    });
    it('plafond: een onmogelijk aantal wordt een vraag, ook als er een andere bron is', () => {
        for (const bron of ['factuur', 'pakbon', 'bestelling', 'tikMathijs']) for (const n of [-5, NaN]) expect(kiesPlafond({ [bron]: n })).toHaveProperty('vraag');
        expect(kiesPlafond({ factuur: -5, pakbon: 48 })).toHaveProperty('vraag');
        expect(kiesPlafond({ factuur: 0 })).toEqual({ aantal: 0, bron: 'factuur' });
    });
    it('in de proefketen: niets genoteerd, geen voorstel, opnieuw tellen', () => {
        for (const t of [{ dozen: 1, los: -2 }, { dozen: 2, los: 0, kapot: -1 }, { dozen: 2, los: 0, kapot: NaN }]) {
            const p = new Proef1();
            p.biedAan();
            expect(p.telIn({ inhoud: 24, door: 'Jan', ...t })).toEqual({ totaal: null, hertellen: true, weetIkNiet: false });
            expect(p.tellingen).toEqual([]);
            expect(p.besluiten).toEqual([]);
        }
    });
});

describe('Fout 4: een leeg antwoord is geen antwoord', () => {
    it('leeg houdt de factuur stil en het veld blijft open', () => {
        for (const nieuw of [null, undefined, '', '   ', NaN, Infinity, [], {}, [{ pct: 21, cents: null }]]) {
            expect(balie([{ veld: 'regel1.inhoud', oud: null }], [{ veld: 'regel1.inhoud', nieuw, wie: 'Jan', reden: 'x' }]))
                .toEqual({ correcties: [], doorgaan: false, nogOpen: ['regel1.inhoud'] });
        }
    });
    it('een leeg antwoord houdt een goed antwoord op een ander veld niet tegen', () => {
        const r = balie([{ veld: 'a', oud: null }, { veld: 'b', oud: null }], [{ veld: 'a', nieuw: null, wie: 'Jan', reden: 'x' }, { veld: 'b', nieuw: 24, wie: 'Jan', reden: 'geteld' }]);
        expect(r.nogOpen).toEqual(['a']);
        expect(balie([{ veld: 'kop.btwCents', oud: [] }], [{ veld: 'kop.btwCents', nieuw: [{ pct: 21, cents: 0 }], wie: 'Mathijs', reden: 'x' }]).doorgaan).toBe(true);
    });
    it('nul is wel een antwoord', () => {
        expect(balie([{ veld: 'regel1.btwPct', oud: null }], [{ veld: 'regel1.btwPct', nieuw: 0, wie: 'Mathijs', reden: 'staat erop' }]).doorgaan).toBe(true);
    });
});
