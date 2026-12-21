import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOEK_STATUSSEN, DEELBESLUITEN, LAMPJE } from './typen';
import { Taakregister, taakSleutel } from './sleutel';
import { DEELVELDEN, voorBestemming } from './deelvelden';
import { geraakt } from './versiebewaker';

const boek = JSON.parse(readFileSync(join(process.cwd(), 'docs/kantoor/agentenboek.json'), 'utf8'));

describe('agentenboek: code volgt het boek', () => {
    it('heeft dezelfde 14 statussen als het boek', () => {
        expect([...BOEK_STATUSSEN]).toEqual(boek.overdracht.statussen);
    });
    it('vertaalt elke status naar een lampje', () => {
        for (const s of BOEK_STATUSSEN) expect(LAMPJE[s]).toBeTruthy();
    });
    it('heeft zeven deelbesluiten, net als het boek', () => {
        expect(DEELBESLUITEN.length).toBe(boek.deelbesluiten.length);
    });
    it('heeft dezelfde deelvelden als het boek', () => {
        expect(JSON.parse(JSON.stringify(DEELVELDEN))).toEqual(boek.overdracht.deelvelden);
    });
    it('telt 264 taken met geldige codes', () => {
        const taken = boek.kettingen.flatMap((k: { taken: { id: string }[] }) => k.taken);
        expect(taken.length).toBe(boek.telling.taken);
    });
});

describe('eenmaligheid', () => {
    const delen = { orgId: 'org', gebeurtenisId: 'lev-1', objectId: 'art-1', taakCode: 'ONTV-07', versie: 1 };

    it('nieuwe poging houdt dezelfde sleutel', () => {
        expect(taakSleutel(delen)).toBe(taakSleutel({ ...delen }));
    });
    it('nieuwe deelontvangst krijgt een eigen sleutel', () => {
        expect(taakSleutel({ ...delen, gebeurtenisId: 'lev-1-deel-2' })).not.toBe(taakSleutel(delen));
    });
    it('weigert een onbekende taakcode', () => {
        expect(() => taakSleutel({ ...delen, taakCode: 'boeken' })).toThrow();
    });
    it('offline verkoop: drie keer dezelfde bon geeft één verwerking', async () => {
        const reg = new Taakregister<number>();
        let geboekt = 0;
        const sleutel = taakSleutel({ ...delen, taakCode: 'VERKOOP-06', objectId: 'bon-77' });
        for (let i = 0; i < 3; i++) await reg.eenmaal(sleutel, async () => ++geboekt);
        expect(geboekt).toBe(1);
        expect(reg.aantal).toBe(1);
    });
    it('latere aanvulling: tweede mutatie is 2, herhaald bericht voegt niets toe', async () => {
        const reg = new Taakregister<number>();
        let voorraad = 0;
        const boekIn = (n: number) => async () => (voorraad += n);
        await reg.eenmaal(taakSleutel({ ...delen, gebeurtenisId: 'ontv-1' }), boekIn(46));
        await reg.eenmaal(taakSleutel({ ...delen, gebeurtenisId: 'ontv-2' }), boekIn(2));
        await reg.eenmaal(taakSleutel({ ...delen, gebeurtenisId: 'ontv-2' }), boekIn(2));
        expect(voorraad).toBe(48);
    });
});

describe('deelvelden', () => {
    const dossier = { artikel_id: 'a1', variant: 'fles 33cl', netto_prijs: 260, verwacht: 48, ean: '871' };
    it('studio krijgt geen prijs', () => {
        const uit = voorBestemming('fotostudio', dossier);
        expect(uit).toEqual({ artikel_id: 'a1', variant: 'fles 33cl' });
        expect(uit).not.toHaveProperty('netto_prijs');
    });
    it('ontvangst ziet geen prijs', () => {
        expect(voorBestemming('ontvangst', dossier)).toEqual({ artikel_id: 'a1', verwacht: 48 });
    });
});

describe('versiebewaker', () => {
    it('prijs gewijzigd na akkoord: alleen de prijsbeoordeling vervalt', () => {
        const b = [
            { id: 'prijs', leuntOp: [{ objectId: 'inkoopprijs:sb', versie: 1 }, { objectId: 'variant:sb', versie: 1 }] },
            { id: 'foto', leuntOp: [{ objectId: 'variant:sb', versie: 1 }] },
        ];
        expect(geraakt(b, { objectId: 'inkoopprijs:sb', versie: 2 })).toEqual(['prijs']);
    });
    it('andere verpakking: foto en prijs vervallen allebei', () => {
        const b = [
            { id: 'prijs', leuntOp: [{ objectId: 'variant:sb', versie: 1 }] },
            { id: 'foto', leuntOp: [{ objectId: 'variant:sb', versie: 1 }] },
        ];
        expect(geraakt(b, { objectId: 'variant:sb', versie: 2 }).sort()).toEqual(['foto', 'prijs']);
    });
});
