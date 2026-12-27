import { describe, expect, it } from 'vitest';
import { kaartHash, leesKaart, leesMasterplan, maakSql, voegSamen, type Kaart } from './importeren';
import { zoekopdracht } from './zoek';

/* Fictief. */
const ruw = { code: 'x-1', soort: 'dossier', titel: 'Test', url: 'https://voorbeeld.test/a', geraadpleegd_op: '2027-01-01', passages: [{ nr: 1, vindplaats: 'rij 1', tekst: "Peper d'r op.", soort: 'B', sterkte: 'oranje' }] };
const lees = (r: unknown) => { const k = leesKaart(r); if ('fout' in k) throw new Error(k.fout); return k.kaart; };

describe('kaarten nakijken', () => {
    it('neemt een goede kaart over', () => expect(lees(ruw)).toMatchObject({ code: 'X-1', versie: 1, passages: [{ nr: 1, dier: null, trefwoorden: '' }] }));
    it.each([
        ['geen bron is nooit een feit', { ...ruw, passages: [{ ...ruw.passages[0], sterkte: 'geen' }] }],
        ['een verwachting is nooit groen', { ...ruw, passages: [{ ...ruw.passages[0], soort: 'H', sterkte: 'groen' }] }],
        ['dubbel nummer', { ...ruw, passages: [ruw.passages[0], ruw.passages[0]] }],
        ['geen vindplaats', { ...ruw, passages: [{ ...ruw.passages[0], vindplaats: ' ' }] }],
        ['rare link', { ...ruw, url: 'javascript:alert(1)' }],
        ['niets', null],
    ])('weigert: %s', (_, r) => expect(leesKaart(r)).toHaveProperty('fout'));
});

describe('samenvoegen', () => {
    it('dezelfde kaart twee keer is één kaart, ook op een andere dag bekeken', () => {
        const u = voegSamen([lees(ruw), lees({ ...ruw, geraadpleegd_op: '2027-02-02' })]);
        expect(u.kaarten).toHaveLength(1);
        expect(u.dubbel).toEqual(['X-1 v1']);
    });
    it('andere inhoud onder dezelfde code is een conflict en komt er niet in', () => {
        const u = voegSamen([lees(ruw), lees({ ...ruw, passages: [{ ...ruw.passages[0], tekst: 'Iets anders.' }] })]);
        expect(u.kaarten).toHaveLength(0);
        expect(u.conflicten).toEqual(['X-1 v1']);
    });
    it('elk veld telt mee in de vingerafdruk', () => {
        const basis = kaartHash(lees(ruw));
        for (const wijziging of [{ titel: 'A' }, { auteur: 'B' }, { familie: 'C' }, { passages: [{ ...ruw.passages[0], beperking: 'D' }] }, { passages: [ruw.passages[0], { ...ruw.passages[0], nr: 2, dier: 'kip' }] }]) expect(kaartHash(lees({ ...ruw, ...wijziging }))).not.toBe(basis);
    });
});

describe('het SQL-bestand', () => {
    const k: Kaart[] = [lees(ruw)];
    it('proef draait terug, echt niet', () => {
        expect(maakSql(k, 'o', false)).toMatch(/ROLLBACK;\n$/);
        expect(maakSql(k, 'o', false)).not.toContain('COMMIT;\n');
        expect(maakSql(k, 'o', true)).toMatch(/COMMIT;\n$/);
    });
    it('een aanhalingsteken breekt er niet uit', () => expect(maakSql(k, "o'; DROP TABLE x; --", false)).toContain("'o''; DROP TABLE x; --'"));
    it('wijzigt of wist niets wat er al staat', () => expect(maakSql(k, 'o', true)).not.toMatch(/DELETE|TRUNCATE|UPDATE public|DO UPDATE/));
});

it('leest een receptkaart uit het masterplan: bron is een feit, verwachting niet', () => {
    const [r] = leesMasterplan('<article id="R99" data-kind="Pulled pork" class="tile"><div class="eyebrow">R99 · Iemand</div><h3>Proef &amp; co</h3><p><b>Basis</b> Iets met rook.</p><p><b>Verwachting</b> Lekker.</p><div class="refs"><a href="https://voorbeeld.test/r">Iemand · recept</a></div></article>', '2027-01-01');
    const k = lees(r);
    expect(k).toMatchObject({ code: 'R99', titel: 'Proef & co (Pulled pork)', auteur: 'Iemand', url: 'https://voorbeeld.test/r' });
    expect(k.passages.map((p) => [p.soort, p.sterkte, p.dier])).toEqual([['B', 'oranje', 'varken'], ['H', 'geen', 'varken']]);
});

describe('zoekopdracht', () => {
    it('herkent een code, ook zonder nul', () => { expect(zoekopdracht('wat zegt r7?').code).toBe('R07'); expect(zoekopdracht('R13').code).toBe('R13'); });
    it('procureur, varkensnek en nek zijn hetzelfde', () => { for (const w of ['procureur', 'varkensnek', 'nek']) { const [t] = zoekopdracht(w).termen; expect(t.split('|')[0]).toBe(w); expect(t.split('|')).toEqual(expect.arrayContaining(['procureur', 'varkensnek', 'nek'])); } });
    it('elk woord is een eigen begrip, zijn synoniemen hangen eraan', () => expect(zoekopdracht('zout korst').termen.map((t) => t.split('|')[0])).toEqual(['zout', 'korst']));
    it('vulwoorden zoeken niet mee', () => expect(zoekopdracht('wat is de het een')).toEqual({ code: null, termen: [] }));
    it('een nek in een ander woord telt niet', () => expect(zoekopdracht('knekel').termen).toEqual(['knekel']));
});
