/** Onderdeel 2, blok 6: F-TEST-001 van telling tot prijs, kassakaart, schapkaartje en sitepagina, in schaduw. */
import { describe, expect, it } from 'vitest';
import type { Modus } from '../poortwachterServer';
import { Proef1 } from './proef1';
import { Proef2, RECEPT_NA_PRIJS, RECEPT_NA_TELLING, type Proefinvoer } from './proef2';

const foto = { beeldId: 'B-17', versie: 1, goedgekeurd: true, formaten: { web: 'proef/b17-web.jpg' } };
const inv: Proefinvoer = { modi: new Map(), statiegeldCents: 10, foto, barcode: '8719999990001', vorigePrijs: null, vandaag: '2026-12-21' };
function geteld() {
    const p = new Proef1();
    p.biedAan();
    p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' }); p.telIn({ dozen: 1, los: 22, inhoud: 24, door: 'Jan' });
    p.scan('8719999990001');
    p.allesZoalsVoorgesteld();
    return p;
}
const stand = (p: Proef2) => Object.fromEntries(p.lijst().map((v) => [v.soort, v.stand]));
const open = (p: Proef2, soort: string) => p.lijst().find((v) => v.soort === soort)!.openPunten;

describe('Proef 2: van telling tot schap (schaduw)', () => {
    it('geeft een prijsvoorstel van € 5,25 met waarschuwing; de rest wacht op de prijs', () => {
        const p = new Proef2(geteld(), inv);
        expect(p.start()).toEqual({ nieuweTaken: RECEPT_NA_TELLING.length + RECEPT_NA_PRIJS.length, voorstellen: 4 });
        expect(p.kost).toMatchObject({ cents: 260 });
        expect(p.advies).toMatchObject({ prijsCents: 525, margePct: 40, waarschuwingen: ['boven jouw grens van € 5'] });
        expect(stand(p)).toEqual({ prijs: 'voorstel', kassa: 'wacht', schapkaart: 'wacht', site: 'wacht' });
        expect(open(p, 'schapkaart')).toEqual(['de prijs is nog niet goedgekeurd']);
        expect(open(p, 'site')).toEqual(['prijs ontbreekt']);
        for (const r of RECEPT_NA_TELLING) expect(p.statussen()[r.taakId], r.taakId).toBe('bevestigd');
        for (const r of RECEPT_NA_PRIJS) expect(p.statussen()[r.taakId], r.taakId).toBe('wacht_op_bron');
    });

    it('"alles zoals voorgesteld" slaat de prijs met waarschuwing over; de losse tik op € 4,95 maakt alles klaar', () => {
        const p = new Proef2(geteld(), inv);
        p.start();
        expect(p.allesZoalsVoorgesteld()).toBe(0);
        expect(p.gekozen).toBeNull();
        expect(p.kiesPrijs(495, 1)).toBe(true);
        expect(p.marge()).toBe(36);
        expect(stand(p)).toEqual({ prijs: 'voorstel', kassa: 'voorstel', schapkaart: 'voorstel', site: 'voorstel' });
        // In schaduw blijft alleen het activeren van de prijs (PRIJS-07) wachten.
        expect(RECEPT_NA_PRIJS.map((r) => p.statussen()[r.taakId])).toEqual(['wacht_op_bron', 'bevestigd', 'bevestigd', 'bevestigd', 'bevestigd']);
        expect(p.schapkaart).toMatchObject({ prijsTekst: '€ 4,95', eenheid: 'fles 33 cl' });
        expect(p.lijst().find((v) => v.soort === 'kassa')!.tekst).toBe('Schoonoorder Blond · € 4,95, bon € 5,05');
    });

    it('dezelfde invoer twee keer = één set voorstellen, ook na de tik', () => {
        const een = geteld(), p = new Proef2(een, inv);
        p.start();
        const taken = een.reg.taken.size, eerste = JSON.stringify(p.lijst());
        een.biedAan();
        expect(p.start()).toEqual({ nieuweTaken: 0, voorstellen: 4 });
        expect(een.reg.taken.size).toBe(taken);
        expect(JSON.stringify(p.lijst())).toBe(eerste);
        expect(p.kiesPrijs(495, 1)).toBe(true);
        expect(p.kiesPrijs(525, 1)).toBe(false);
        const naTik = JSON.stringify([p.besluiten, p.lijst()]);
        expect(p.start()).toEqual({ nieuweTaken: 0, voorstellen: 4 });
        // Het besluit gaat niet weer open: opnieuw starten geeft geen tweede tik.
        expect(JSON.stringify([p.besluiten, p.lijst()])).toBe(naTik);
        expect(p.kiesPrijs(525, 1)).toBe(false);
        expect(p.gekozen!.prijsCents).toBe(495);
        const twee = new Proef2(geteld(), inv); twee.start();
        expect(JSON.stringify(twee.lijst())).toBe(eerste);
    });

    it('schaduw: er gaat niets naar prijsboek, catalogus of site', () => {
        const p = new Proef2(geteld(), inv);
        p.start(); p.kiesPrijs(495, 1);
        expect(p.buitenKantoor).toBe(0);
        expect(p.zou).toEqual(['prijs op prijsboek:blond, versie 1']);
        const echt = new Proef2(geteld(), { ...inv, modi: new Map<string, Modus>([['drank', 'echt']]) });
        echt.start(); echt.kiesPrijs(495, 1);
        expect(echt.prijsboek.versies).toHaveLength(1);
    });

    it('zonder telling geen voorstellen; een tik op een oude versie telt niet', () => {
        const p1 = new Proef1(); p1.biedAan();
        const p = new Proef2(p1, inv);
        expect(p.start()).toEqual({ nieuweTaken: 0, voorstellen: 0 });
        expect(p.kiesPrijs(495, 1)).toBe(false);
        const q = new Proef2(geteld(), inv); q.start();
        expect(q.kiesPrijs(495, 2)).toBe(false);
    });

    it('zonder foto wacht alleen de site; zonder statiegeld wacht alleen de kassa', () => {
        const a = new Proef2(geteld(), { ...inv, foto: null }); a.start(); a.kiesPrijs(495, 1);
        expect(stand(a)).toMatchObject({ kassa: 'voorstel', schapkaart: 'voorstel', site: 'wacht' });
        expect(open(a, 'site')).toEqual(['foto ontbreekt']);
        const b = new Proef2(geteld(), { ...inv, statiegeldCents: null }); b.start(); b.kiesPrijs(495, 1);
        expect(stand(b)).toMatchObject({ kassa: 'wacht', schapkaart: 'voorstel', site: 'voorstel' });
        expect(open(b, 'kassa')).toEqual(['statiegeld onbekend']);
        expect(b.statussen()).toMatchObject({ 'KASSA-04': 'wacht_op_bron', 'KASSA-06': 'wacht_op_bron', 'ETIKET-04': 'bevestigd' });
    });
});
