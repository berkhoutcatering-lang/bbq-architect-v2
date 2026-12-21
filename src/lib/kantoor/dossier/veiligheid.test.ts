/**
 * Onderdeel 1, veiligheid: SYNC-02 en POST-05 in de software.
 * ONTV-07 en ONTV-08 zitten in de database en worden getest in
 * supabase/tests/lokaal/10_kantoor_dossiers.test.sql (eigen Postgres).
 * Alle gegevens verzonnen.
 */
import { describe, expect, it } from 'vitest';
import { Register, sleutel } from './register';
import { Postkamer, verdeel, normNummer, type Bericht } from './post';

const ORG = 'org-test';
const mail = (id: string, bijlagen: Bericht['bijlagen']): Bericht => ({
    berichtId: id, kanaal: 'mail', afzender: 'facturen@brouwerij-test.nl', onderwerp: 'Factuur F-TEST-001', aankomst: '2026-12-21T08:12:00Z', bijlagen,
});
const pdf = (hash: string) => ({ naam: 'F-TEST-001.pdf', mime: 'application/pdf', grootte: 80_000, hash });
const ubl = (hash: string) => ({ naam: 'F-TEST-001.xml', mime: 'application/xml', grootte: 9_000, hash });

describe('SYNC-02 Taakregisterbeheerder', () => {
    const basis = { orgId: ORG, dossierId: 'D-0001', object: 'factuur:F-TEST-001', taakId: 'LEES-05', versie: 1, team: 'T03', voorgangers: [] };

    it('SYNC-02 slaagt: een bestaande sleutel geeft het bestaande resultaat terug', () => {
        const reg = new Register();
        const a = reg.bied(basis);
        reg.rond(a.taak.sleutel, { regels: 1 });
        const b = reg.bied(basis);
        expect(b.nieuw).toBe(false);
        expect(b.taak.resultaat).toEqual({ regels: 1 });
        expect(reg.taken.size).toBe(1);
    });

    it('SYNC-02 faalt: een nieuwe bronversie is een nieuwe taak', () => {
        const reg = new Register();
        reg.bied(basis);
        const b = reg.bied({ ...basis, versie: 2 });
        expect(b.nieuw).toBe(true);
        expect(reg.taken.size).toBe(2);
        expect(sleutel(basis)).not.toBe(sleutel({ ...basis, versie: 2 }));
    });
});

describe('POST-05 Dubbelcontroleur', () => {
    it('POST-05 slaagt: pdf, UBL en later een foto van dezelfde factuur = 1 dossier, 3 bronnen, 1 set taken', () => {
        const pk = new Postkamer(ORG);
        const reg = new Register();
        const [b1, b2] = pk.ontvang(mail('m1', [pdf('h1'), ubl('h2')]));
        const [b3] = pk.ontvang({ ...mail('m2', [{ naam: 'foto.jpg', mime: 'image/jpeg', grootte: 900_000, hash: 'h3' }]), kanaal: 'upload' });
        const kop = { leverancierId: 'lev-901', factuurnummer: 'F-TEST-001' };
        const p1 = pk.plaats(b1, kop, 'inkoopfactuur');
        const p2 = pk.plaats(b2, { ...kop, factuurnummer: ' f-test-001 ' }, 'inkoopfactuur');
        const p3 = pk.plaats(b3, kop, 'inkoopfactuur');
        const taken = verdeel(reg, p1.dossier, p1.nieuw) + verdeel(reg, p2.dossier, p2.nieuw) + verdeel(reg, p3.dossier, p3.nieuw);
        expect(pk.dossiers).toHaveLength(1);
        expect(pk.dossiers[0].bronIds).toHaveLength(3);
        expect(taken).toBe(reg.taken.size);
        expect(verdeel(reg, p1.dossier, true)).toBe(0); // ook opnieuw aanbieden geeft geen tweede set
    });

    it('POST-05 faalt: zelfde bedrag en datum maar andere nummers = 2 dossiers', () => {
        const pk = new Postkamer(ORG);
        const [a] = pk.ontvang(mail('m1', [pdf('a')]));
        const [b] = pk.ontvang(mail('m2', [pdf('b')]));
        pk.plaats(a, { leverancierId: 'lev-901', factuurnummer: 'F-TEST-100', totaalCents: 12480, datum: '2026-12-21' }, 'inkoopfactuur');
        pk.plaats(b, { leverancierId: 'lev-901', factuurnummer: 'F-TEST-101', totaalCents: 12480, datum: '2026-12-21' }, 'inkoopfactuur');
        expect(pk.dossiers).toHaveLength(2);
    });

    it('POST-05: twee leveranciers met hetzelfde factuurnummer = twee dossiers', () => {
        const pk = new Postkamer(ORG);
        const [a] = pk.ontvang(mail('m1', [pdf('a')]));
        const [b] = pk.ontvang(mail('m2', [pdf('b')]));
        pk.plaats(a, { leverancierId: 'lev-901', factuurnummer: '2026-77' }, 'inkoopfactuur');
        pk.plaats(b, { leverancierId: 'lev-902', factuurnummer: '2026-77' }, 'inkoopfactuur');
        expect(pk.dossiers.map((d) => d.status)).toEqual(['open', 'open']);
    });

    it('POST-05: zonder nummer voorlopig, nooit samengevoegd, en geen taken', () => {
        const pk = new Postkamer(ORG);
        const reg = new Register();
        const [a] = pk.ontvang(mail('m1', [pdf('a')]));
        const [b] = pk.ontvang(mail('m2', [pdf('b')]));
        const p = pk.plaats(a, { leverancierId: 'lev-901', factuurnummer: null }, 'pakbon');
        pk.plaats(b, { leverancierId: 'lev-901', factuurnummer: null }, 'pakbon');
        expect(pk.dossiers.map((d) => d.status)).toEqual(['voorlopig', 'voorlopig']);
        expect(verdeel(reg, p.dossier, p.nieuw)).toBe(0);
    });

    it('POST-05: leverancier niet bevestigd = dossier wacht; meer verschil dan spaties = vraag', () => {
        const pk = new Postkamer(ORG);
        const [a, b, c] = pk.ontvang(mail('m1', [pdf('a'), pdf('b'), pdf('c')]));
        pk.plaats(a, { leverancierId: 'lev-901', factuurnummer: 'F-TEST-001' }, 'inkoopfactuur');
        expect(pk.plaats(b, { leverancierId: null, factuurnummer: 'F-TEST-001' }, 'inkoopfactuur').dossier.status).toBe('wacht_op_leverancier');
        const bijna = pk.plaats(c, { leverancierId: 'lev-901', factuurnummer: 'FTEST001' }, 'inkoopfactuur');
        expect(bijna.nieuw).toBe(true);
        expect(bijna.dossier.status).toBe('voorlopig');
        expect(bijna.dossier.vraag).toContain('lijkt op');
        expect(normNummer(' f-test 001 ')).toBe('F-TEST001');
    });

    it('POST-01: dezelfde mail opnieuw geeft geen nieuwe bron', () => {
        const pk = new Postkamer(ORG);
        pk.ontvang(mail('m1', [pdf('a'), ubl('b')]));
        pk.ontvang(mail('m1', [pdf('a'), ubl('b')]));
        expect(pk.bronnen).toHaveLength(2);
    });
});
