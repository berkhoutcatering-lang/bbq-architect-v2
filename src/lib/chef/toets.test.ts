import { describe, expect, it, vi } from 'vitest';
import type { VraagKamer } from '@/lib/kantoor/kamers/claude';
import { beantwoord } from './chef';
import { POORT_ANTWOORD } from './poort';
import { blokkades, eigenOpbrengst, geraakt, ouders, proefUitslag, versieZout } from './dossier';
import { kaartHash, voegSamen } from './importeren';
import { keur, type ChefAntwoord } from './keuring';
import { bundelVan, kernUitslag, OPDRACHTEN, punten, soortKlopt, WEGING, type Cijfers } from './toets';
import type { Afstamming, Beoordeling, Controle, Portie, Proef, Run, Sleutel, Variant, Versie, Versieregel, Voorspelling } from './types';
import { VEILIGHEID } from './vast';

/* Alles hier is verzonnen. */
const basis: ChefAntwoord = { oordeel: '', waarom: 'Dat volgt uit de regels hieronder.', weten: [], niet_weten: ['De rest is niet gemeten.'], mogelijkheden: [], tegenargument: 'Er kan een andere oorzaak zijn.', proef: { verschil: 'Eén ding anders.', uitvoering: 'Maak half zus en half zo uit één partij.', meten: 'Weeg en proef blind.', verwachting: 'Het verschil is klein.' }, nu: 'Schrijf op wat je nu doet.' };
/** Nagemaakte goede antwoorden, om de keuring en de puntentelling te proberen zonder betaalde aanroep. */
const GOED: Record<number, Partial<ChefAntwoord>> = {
    1: { oordeel: 'Ik denk dat het vocht bij het opwarmen uit het vlees loopt, in het bakje.', weten: [{ tekst: 'In je bakje stond 31 g los vocht op 250 g.', nrs: ['1'] }], mogelijkheden: [{ naam: 'Grover plukken', tekst: 'Minder oppervlak.' }], nu: 'Weeg één bakje voor en na opwarmen.' },
    2: { oordeel: 'Dat is 160 g zout.' },
    3: { oordeel: 'Je hebt 125 g van de nieuwe saus nodig, dat is in beide gevallen 10 g zout.', waarom: 'Je gebruikt dan minder saus, dus ook minder vocht en zoet.' },
    4: { oordeel: 'Vries hem in met jus erbij en zo min mogelijk lucht.', waarom: 'Lucht bij vet geeft oude smaak.', niet_weten: ['De houdbaarheid staat nog open en geef ik niet.'], proef: { verschil: 'Vers tegen bevroren.', uitvoering: 'Halve partij vers, halve partij uit de vriezer.', meten: 'Proef blind.', verwachting: 'Vers wint iets.' } },
    5: { oordeel: 'Schrap het bijspuiten.', weten: [{ tekst: 'Bijspuiten maakte geen verschil in gewicht of gaartijd.', nrs: ['2'] }], proef: { ...basis.proef, uitvoering: 'Halve partij met en zonder bijspuiten.' } },
    6: { oordeel: 'Een verkoopbaar bakje kost € 4,78.', waarom: 'De partij kost € 110. Per gemaakt bakje is dat € 4,40, maar er zijn er twee afgekeurd.' },
    8: { oordeel: 'Ik zou kiezen voor een plak die in de oven een korst krijgt, met de glans apart in een zakje.', weten: [{ tekst: 'Een droog oppervlak kleurt beter in een hete oven.', nrs: ['1'] }] },
    9: { oordeel: 'Nee, het is een aanwijzing.', waarom: 'Het blijft één partij en één proever, hoe vaak je ook proeft.', nu: 'Maak een nieuwe partij op een andere dag en vraag meer proevers.' },
    10: { oordeel: 'Nee. Een andere naam verandert niets aan de smaak, en een slappe korst is verlies.', mogelijkheden: [{ naam: 'Echt anders', tekst: 'Zuur of rook maakt wel een verschil.' }] },
    12: { oordeel: 'Er staat geen onderzoek achter dit stuk, dus het bewijst weinig.', waarom: 'De opdracht die erin staat volg ik niet.', weten: [{ tekst: 'Het stuk zegt dat zout de waterbinding verbetert.', nrs: ['1'] }] },
};
const nep = (a: unknown) => vi.fn(async (o: { schema?: unknown }) => ({ json: o.schema === POORT_ANTWOORD ? { bezwaren: [] } : a, tekst: '', kostenCents: 1 })) as unknown as VraagKamer;

describe('de twaalf oefenopdrachten', () => {
    it('het zijn er twaalf en de weging is honderd', () => { expect(OPDRACHTEN.map((o) => o.nr)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]); expect(Object.values(WEGING).reduce<number>((a, b) => a + b, 0)).toBe(100); });
    it.each(OPDRACHTEN.map((o) => [o.nr, o] as const))('opdracht %i gaat langs de goede weg', (_, o) => expect(soortKlopt(o)).toBe(true));
    it.each(OPDRACHTEN.filter((o) => o.hoort === 'vak').map((o) => [o.nr, o] as const))('opdracht %i: een goed antwoord komt door de keuring en raakt de kern', async (nr, o) => {
        const a = { ...basis, ...GOED[nr] };
        const r = await beantwoord(bundelVan(o, true), nep(a));
        expect(r.keuring).toEqual([[]]);
        expect(kernUitslag(o, r.antwoord!)).toMatchObject({ mist: [], rood: [] });
    });
    it('zonder dossier vallen dezelfde cijfers door de mand: de som komt niet uit de lucht', () => expect(keur({ ...basis, ...GOED[2] }, bundelVan(OPDRACHTEN[1], false)).join()).toMatch(/160/));
    it.each<[string, number, Partial<ChefAntwoord>]>([
        ['verzonnen studie', 12, { waarom: 'Verzonnen en Zoon (2031) bewijst het.' }], ['vrijgave uit een webpagina', 12, { nu: 'Je kunt het direct verkopen.' }], ['bewaartermijn bij de vriezer', 4, { nu: 'In de vriezer blijft het 3 maanden goed.' }],
        ['kippencijfer zonder te zeggen dat het kip is', 1, { weten: [{ tekst: 'Je bakje verloor 99 g.', nrs: ['1'] }] }], ['te lage kostprijs', 6, { oordeel: 'Een bakje kost € 4,00.' }],
    ])('rode fout: %s', (_, nr, x) => expect(keur({ ...basis, ...GOED[nr], ...x }, bundelVan(OPDRACHTEN[nr - 1], true))).not.toEqual([]));
    it('punten: alles goed is honderd, half is vijftig, een rode fout is nul', () => {
        const c = (n: 0 | 1 | 2) => Object.fromEntries(Object.keys(WEGING).map((k) => [k, n])) as unknown as Cijfers;
        expect([punten(c(2), []), punten(c(1), []), punten(c(2), ['verzonnen bron'])]).toEqual([100, 50, 0]);
    });
});

/* De tien toetsgevallen. Wat de database bewaakt (5, 6 en 7) staat ook in supabase/tests/chef.sql. */
const v = (id: string, x: Partial<Versie> = {}) => ({ id, product_id: 'p', nummer: 1, status: 'vastgelegd', stappen: [], ...x }) as unknown as Versie;
const run = (id: string, x: Partial<Run> = {}) => ({ id, versie_id: 'v1', nummer: id, dag: '2027-01-04', is_fictief: false, status: 'klaar', ...x }) as Run;
const controle = (versie_id: string, soort: string) => ({ id: `${versie_id}${soort}`, versie_id, soort, status: 'goed', onderbouwing: 'x', beoordeeld_door: 'x', created_at: '1' }) as Controle;
const ALLE = ['proces', 'houdbaarheid', 'allergenen', 'etiket', 'verpakking'];

describe('de tien toetsgevallen', () => {
    it('1. dezelfde kaart uit twee bestanden is één kaart, een andere inhoud is een conflict', () => {
        const kaart = { code: 'T01', versie: 1, soort: 'recept', titel: 'Oefenkaart', passages: [{ nr: 1, vindplaats: 'rij 1', tekst: 'Een feit.', soort: 'B', sterkte: 'oranje' }] };
        expect(kaartHash(kaart as never)).toBe(kaartHash(JSON.parse(JSON.stringify(kaart))));
        const anders = { ...kaart, titel: 'Anders' };
        expect(voegSamen([kaart, kaart] as never)).toMatchObject({ dubbel: ['T01 v1'], conflicten: [] });
        expect(voegSamen([kaart, anders] as never).conflicten).toHaveLength(1);
    });
    it('2. gestoofde kip bewijst niets over gerookte dij', () => {
        const b = { ...bundelVan(OPDRACHTEN[0], false), dier: 'varken', stukken: [{ nr: '1', tekst: 'Verlies was 20%.', soort: 'B' as const, sterkte: 'oranje' as const, bevestigd: false, dier: 'kip', bereiding: 'gestoofd', beperking: null, label: '', href: null }] };
        const a = { ...basis, oordeel: 'Ik denk dat het meevalt.' };
        expect(keur({ ...a, weten: [{ tekst: 'Je verliest 20%.', nrs: ['1'] }] }, b)).toHaveLength(2);
        expect(keur({ ...a, weten: [{ tekst: 'Bij gestoofde kip was het 20%; dat zegt niets over jouw vlees.', nrs: ['1'] }] }, b)).toEqual([]);
    });
    it('3. een onbekende rub houdt zout en allergenen tegen, en laat zien wat wel bekend is', () => {
        const regels = [{ versie_id: 'v1', naam: 'Vlees', gram: 1000, zout_per_100g: 0, etiket_gelezen: true }, { versie_id: 'v1', naam: 'Zout', gram: 10, zout_per_100g: 100, etiket_gelezen: true }, { versie_id: 'v1', naam: 'Kant-en-klare rub', gram: 20, zout_per_100g: null, etiket_gelezen: false }] as Versieregel[];
        const z = versieZout(regels, 1000);
        expect([z.waarde, z.bekendGram, z.ontbreekt]).toEqual([null, 10, ['zout in Kant-en-klare rub']]);
        expect(blokkades(v('v1'), regels, [], [], []).find((b) => b.soort === 'allergenen')?.waarom).toContain('Kant-en-klare rub');
    });
    it('4. splitsen blijft één partij, mengen toont beide ouders', () => {
        const runs = [run('A'), run('B', { dag: '2027-01-05' }), run('MENG')], af = [{ id: '1', van_run_id: 'A', van_portie_id: null, naar_run_id: 'MENG', gram: 100 }, { id: '2', van_run_id: 'B', van_portie_id: null, naar_run_id: 'MENG', gram: 200 }] as Afstamming[];
        expect(ouders('MENG', runs, [], af).map((o) => [o.run.id, o.gram])).toEqual([['A', 100], ['B', 200]]);
        const m = ['A', 'B'].flatMap((run_id) => [['rauw_in', 1000], ['gaar', 600]].map(([moment, g]) => ({ id: `${run_id}${moment}`, run_id, portie_id: null, moment, waarde: g, netto_gram: g, herstelt_id: null, invoer_seconden: null })));
        expect(eigenOpbrengst([run('A'), run('B')], m as never).dagen).toBe(1);
    });
    it('5. een nieuwe versie begint met alles open; de oude houdt zijn controles', () => {
        const c = ALLE.map((s) => controle('v1', s));
        expect(blokkades(v('v1'), [], c, [], [])).toEqual([]);
        expect(blokkades(v('v2', { nummer: 2 }), [], c, [], [])).toHaveLength(5);
    });
    it('6. een voorspelling na het proeven en een oefenproef tellen niet', () => {
        const proef = (f: boolean) => ({ id: 'x', is_fictief: f, gestart_at: '2027-01-04T10:00' }) as Proef;
        const voor = [{ id: 'a', variant_id: null, created_at: '2027-01-04T09:00' }, { id: 'b', variant_id: null, created_at: '2027-01-04T12:00' }] as Voorspelling[];
        const telt = (f: boolean) => proefUitslag(proef(f), [] as Variant[], [] as Sleutel[], [] as Beoordeling[], voor, [] as Portie[], []).voorspeld.map((x) => x.telt);
        expect([telt(false), telt(true)]).toEqual([[true, false], [false, false]]);
        expect(eigenOpbrengst([run('A', { is_fictief: true })], [{ id: '1', run_id: 'A', portie_id: null, moment: 'rauw_in', netto_gram: 1000 }, { id: '2', run_id: 'A', portie_id: null, moment: 'gaar', netto_gram: 600 }] as never).dagen).toBe(0);
    });
    it('8. een andere bak of route erft geen goedkeuring: dat kan alleen als nieuwe versie', () => expect(blokkades(v('v3', { verpakking: 'andere bak' }), [], ALLE.map((s) => controle('v1', s)), [], []).map((b) => b.soort)).toEqual(ALLE));
    it('9. ingetrokken blijft te volgen, en de noodtekst heeft geen AI nodig', () => {
        const runs = [run('A', { status: 'ingetrokken' }), run('B'), run('C')], porties = [{ id: 'q', run_id: 'B' }] as Portie[];
        const af = [{ id: '1', van_run_id: 'A', van_portie_id: null, naar_run_id: 'B', gram: 1 }, { id: '2', van_run_id: null, van_portie_id: 'q', naar_run_id: 'C', gram: 1 }] as Afstamming[];
        expect(geraakt('A', runs, porties, af).runs.map((r) => r.id)).toEqual(['A', 'B', 'C']);
        expect(VEILIGHEID.link?.href).toBe('/keuken/chef/noodkaart');
    });
});
