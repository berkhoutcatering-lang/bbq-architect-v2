/**
 * Blok 3, fundament: SYNC-01, 03, 04, 06, 08, 09 (en SYNC-05, 07 erbij).
 * Per kaart slaagt + faalt. Alles verzonnen.
 */
import { describe, expect, it } from 'vitest';
import { bewaakKosten, bundel, geefToegang, Logboek, verzendbakStand } from './onderhoud';
import { herstel, Register, uitvoerbaar, verouder, type Status } from './register';

describe('SYNC-01 Toegangscontroleur', () => {
    const regel = { orgId: 'org-a', product: 'Schoonoorder Blond', verwacht_aantal: 48, inkoopprijs_cents: 260, factuurnummer: 'F-TEST-001' };
    it('SYNC-01 slaagt: de rol teller ziet geen inkoopprijzen', () => {
        const t = geefToegang({ orgId: 'org-a', rol: 'teller' }, regel);
        expect(t.ok && 'inkoopprijs_cents' in t.data).toBe(false);
        expect(t.ok && t.geweigerd).toEqual(['inkoopprijs_cents', 'factuurnummer']);
    });
    it('SYNC-01 faalt: een verzoek uit een andere organisatie wordt geweigerd (N02)', () => {
        expect(geefToegang({ orgId: 'org-b', rol: 'eigenaar' }, regel)).toEqual({ ok: false, reden: 'andere organisatie' });
    });
});

describe('SYNC-03 Wachtrijbeheerder', () => {
    const t = { status: 'gereed' as Status, voorgangers: ['LEES-05'] };
    it('SYNC-03 slaagt: een voorganger die klaar is maakt de taak uitvoerbaar', () => {
        expect(uitvoerbaar(t, () => 'bevestigd')).toBe(true);
    });
    it('SYNC-03 faalt: een voorganger met status mens nodig houdt de taak tegen', () => {
        expect(uitvoerbaar(t, () => 'mens_nodig')).toBe(false);
    });
});

describe('SYNC-04 Versiebewaker', () => {
    const maak = () => {
        const reg = new Register();
        const prijs = reg.bied({ orgId: 'o', dossierId: 'D-0001', object: 'prijs:Blond', taakId: 'PRIJS-06', versie: 1, team: 'T03', voorgangers: [] });
        const telling = reg.bied({ orgId: 'o', dossierId: 'D-0001', object: 'telling:Blond', taakId: 'ONTV-03', versie: 1, team: 'T04', voorgangers: [] });
        return { reg, prijs: prijs.taak, telling: telling.taak };
    };
    it('SYNC-04 slaagt: een gewijzigde prijs op de factuur maakt het prijsvoorstel verouderd en de telling niet (T14)', () => {
        const { reg, prijs, telling } = maak();
        const r = verouder(reg, 'D-0001', (t) => t.object.startsWith('prijs:'));
        expect(r.verouderd).toEqual([prijs.sleutel]);
        expect(reg.taken.get(telling.sleutel)!.status).toBe('gereed');
    });
    it('SYNC-04 faalt: een wijziging zonder afgeleiden markeert niets', () => {
        const { reg } = maak();
        expect(verouder(reg, 'D-0001', () => false)).toEqual({ verouderd: [], correctie: [] });
    });
    it('SYNC-04: wat al bevestigd is blijft staan en krijgt een correctietaak', () => {
        const { reg, prijs } = maak();
        reg.rond(prijs.sleutel, { prijs: 525 });
        expect(verouder(reg, 'D-0001', (t) => t.object.startsWith('prijs:')).correctie).toEqual([prijs.sleutel]);
    });
});

describe('SYNC-06 Herstelmedewerker', () => {
    it('SYNC-06 slaagt: een time-out bij een leestaak = opnieuw met dezelfde sleutel', () => {
        expect(herstel({ sleutel: 'k1', poging: 1 }, 'technisch', true)).toEqual({ doe: 'opnieuw', sleutel: 'k1' });
    });
    it('SYNC-06 faalt: een onzekere boeking wordt eerst teruggelezen, niet blind herhaald', () => {
        expect(herstel({ sleutel: 'k2', poging: 1 }, 'onzeker_uitgevoerd', false)).toEqual({ doe: 'teruglezen' });
    });
    it('SYNC-06: na het maximum aantal pogingen gaat het naar een mens', () => {
        expect(herstel({ sleutel: 'k1', poging: 3 }, 'technisch', true)).toMatchObject({ doe: 'mens' });
    });
});

describe('SYNC-07 Kostenbewaker AI', () => {
    it('SYNC-07 slaagt: gebruik onder de grens geeft geen melding', () => {
        expect(bewaakKosten([{ taak: 'LEES-05', vraagHash: 'a', cents: 5, dag: '2026-12-21' }])).toEqual({ stop: false, meldingen: [] });
    });
    it('SYNC-07 faalt: een taak die drie keer hetzelfde vraagt geeft een melding onnodige herhaling', () => {
        const a = { taak: 'LEES-05', vraagHash: 'zelfde', cents: 5, dag: '2026-12-21' };
        expect(bewaakKosten([a, a, a]).meldingen).toEqual([{ soort: 'herhaling', taak: 'LEES-05', keer: 3 }]);
    });
    it('N05: AI-kosten van € 10 op een dag = het kantoor stopt met AI', () => {
        expect(bewaakKosten([{ taak: 'X', vraagHash: 'a', cents: 600, dag: '2026-12-21' }, { taak: 'Y', vraagHash: 'b', cents: 400, dag: '2026-12-21' }]).stop).toBe(true);
    });
});

describe('SYNC-05 Offlinebeheerder (leest de Toonbank)', () => {
    it('SYNC-05 slaagt: na herstel is de verzendbak leeg zonder gaten', () => {
        expect(verzendbakStand({ wachtend: 0, bonnummers: [101, 102, 103] })).toEqual({ wachtend: 0, ontbrekend: [], alarm: false });
    });
    it('SYNC-05 faalt: een lege verzendbak terwijl er bonnen missen geeft een alarm', () => {
        expect(verzendbakStand({ wachtend: 0, bonnummers: [101, 103] })).toEqual({ wachtend: 0, ontbrekend: [102], alarm: true });
    });
});

describe('SYNC-08 Logboekbeheerder', () => {
    it('SYNC-08 slaagt: een uitgevoerde stap geeft één logregel, zonder documentinhoud', () => {
        const l = new Logboek();
        l.schrijf({ wie: 'Lezer', wat: 'LEES-05 gelezen', taak: 'k1', versie: 1, wanneer: '2026-12-21T08:13:00Z', uitkomst: '1 regel' });
        expect(l.regels).toHaveLength(1);
        expect(() => l.schrijf({ wie: 'Lezer', wat: 'x'.repeat(500), taak: null, versie: null, wanneer: '', uitkomst: '' })).toThrow();
    });
    it('SYNC-08 faalt: een poging een logregel te wijzigen wordt geweigerd', () => {
        const l = new Logboek();
        const r = l.schrijf({ wie: 'Lezer', wat: 'LEES-05 gelezen', taak: 'k1', versie: 1, wanneer: '2026-12-21T08:13:00Z', uitkomst: '1 regel' });
        expect(() => { (r as { uitkomst: string }).uitkomst = 'anders'; }).toThrow();
        expect(() => l.wijzig()).toThrow();
    });
});

describe('SYNC-09 Storingsmelder', () => {
    it('SYNC-09 slaagt: 12 fouten met dezelfde oorzaak = 1 incident', () => {
        const f = Array.from({ length: 12 }, (_, i) => ({ oorzaak: 'Gmail-koppeling verlopen', taak: `POST-01#${i}`, wanneer: '2026-12-21' }));
        const r = bundel(f);
        expect(r).toHaveLength(1);
        expect(r[0].aantal).toBe(12);
    });
    it('SYNC-09 faalt: twee verschillende oorzaken = 2 incidenten', () => {
        expect(bundel([{ oorzaak: 'Gmail', taak: 'a', wanneer: '' }, { oorzaak: 'AI ligt eruit', taak: 'b', wanneer: '' }])).toHaveLength(2);
    });
});
