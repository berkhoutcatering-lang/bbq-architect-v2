import { describe, expect, it } from 'vitest';
import { dossierLeesbaar, leesDossier, maakDossier, metingenCsv } from './export';
import type { ChefData } from './laden';
import type { Bewering, PassageMetBron, Product, Sleutel } from './types';

/* Fictief. */
const t = '2027-01-04T10:00:00Z';
const product = { id: 'p1', naam: 'Testproduct' } as Product;
const data = {
    ontbreekt: false, producten: [product, { id: 'p2', naam: 'Ander' }], geproefd: { loopt: ['Proever 1'] }, verborgen: {}, lopend: {},
    versies: [{ id: 'v1', product_id: 'p1', nummer: 1, status: 'vastgelegd', stappen: [{ tekst: 'Stap een' }], vastgelegd_at: t, created_at: t }, { id: 'v2', product_id: 'p2', nummer: 1, status: 'vastgelegd', stappen: [], created_at: t }],
    regels: [{ id: 'r1', versie_id: 'v1', volgorde: 1, naam: 'Stof A', gram: null, ontbreekt: 'nog_te_meten', etiket_gelezen: false }, { id: 'r2', versie_id: 'v2', volgorde: 1, naam: 'GEHEIM ANDER', gram: 5 }],
    runs: [{ id: 'a', versie_id: 'v1', nummer: 'T-1', dag: '2027-01-04', status: 'klaar', is_fictief: false }, { id: 'b', versie_id: 'v2', nummer: 'T-2', dag: '2027-01-05', status: 'bezig', is_fictief: false }],
    porties: [{ id: 'q', run_id: 'a', proef_id: 'klaar', code: '417', volgnummer: 1 }],
    metingen: [{ id: 'm1', run_id: 'a', portie_id: null, moment: 'gaar', ruw: '1,5', eenheid: 'kg', waarde: 1500, netto_gram: 1500, notitie: '=HYPERLINK("x")', herstelt_id: null, gemeten_at: t }, { id: 'm2', run_id: 'a', portie_id: 'q', moment: 'gaar', ruw: '1,6', eenheid: 'kg', waarde: 1600, netto_gram: 1600.5, reden: 'fout; afgelezen', herstelt_id: 'm1', gemeten_at: t }],
    afstamming: [{ id: 's', van_run_id: null, van_portie_id: 'q', naar_run_id: 'b', gram: 100 }],
    proeven: [{ id: 'klaar', product_id: 'p1', titel: 'Proef klaar', vraag: 'x', status: 'besloten' }, { id: 'loopt', product_id: 'p1', titel: 'Proef loopt', vraag: 'y', status: 'bezig' }],
    varianten: [], voorspellingen: [], beoordelingen: [{ id: 'o', proef_id: 'klaar', portie_id: 'q', proever: 'Proever 1', score: 4 }], besluiten: [{ id: 'z', product_id: 'p1', uitkomst: 'door', reden: 'Beste', created_at: t }],
    standen: [], controles: [{ id: 'c', versie_id: 'v1', soort: 'etiket', status: 'ingetrokken', onderbouwing: 'Etiket wijzigde', beoordeeld_door: 'M', created_at: t }], afwijkingen: [],
} as unknown as ChefData;
const passages = [{ id: 'pas', soort: 'B', sterkte: 'oranje', vindplaats: 'rij 1', tekst: 'Feit.', bron: { id: 'br', code: 'T-9', titel: 'Bron negen', url: 'https://voorbeeld.test', geraadpleegd_op: '2027-01-01' } }] as unknown as PassageMetBron[];
const beweringen = [{ id: 'w', product_id: 'p1', passage_id: 'pas', tekst: 'Steunt dit.' }] as unknown as Bewering[];
const d = maakDossier(data, product, beweringen, passages, { klaar: [{ portie_id: 'q', code: '417', variant_id: 'x', letter: 'A' } as Sleutel] }, t);

describe('een dossier meenemen', () => {
    it('is precies terug te lezen', () => expect(leesDossier(JSON.stringify(d))).toEqual(d));
    it('neemt niets van een ander product mee, wel dat er een band is', () => { expect(JSON.stringify(d)).not.toContain('GEHEIM ANDER'); expect(d.verwant).toEqual([{ id: 'b', nummer: 'T-2', dag: '2027-01-05', status: 'bezig' }]); });
    it('zegt wat er niet in zit', () => expect(dossierLeesbaar(d)).toContain('De scores, de codes en de bakjes van "Proef loopt"'));
    it('houdt historie en bronnen leesbaar', () => { const m = dossierLeesbaar(d); for (const s of ['Stof A: nog te meten (etiket nog niet gelezen)', 'ingetrokken: Etiket wijzigde', 'Proever 1: 4', 'T-9: Bron negen, https://voorbeeld.test']) expect(m).toContain(s); });
    it('metingen: verbeterde weging blijft staan, komma als decimaal, geen formules', () => {
        const c = metingenCsv(d).split('\r\n');
        expect(c[1]).toContain('later verbeterd'); expect(c[1]).toContain(`"'=HYPERLINK(""x"")"`);
        expect(c[2]).toContain('1600,5'); expect(c[2]).toContain('"fout; afgelezen"'); expect(c[2]).toContain('geldig');
    });
    it.each([['geen json', 'x{'], ['ander bestand', '{"schema":"iets"}'], ['een lijst weg', JSON.stringify({ ...d, metingen: undefined })], ['meting zonder partij', JSON.stringify({ ...d, runs: [] })]])('weigert: %s', (_n, tekst) => expect(() => leesDossier(tekst)).toThrow());
});
