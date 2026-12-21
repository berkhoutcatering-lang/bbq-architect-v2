/** Onderdeel 3, blok B: keuken. Per kaart: slaagt en faalt. Alles is verzonnen; grenzen en datums zijn testwaarden, geen advies. */
import { describe, expect, it } from 'vitest';
import type { Modus } from '../poortwachterServer';
import type { Product } from '../../speedy/rekenen';
import { MATHIJS, type Persoon } from './basis';
import { Batchboek, legVerbruikVast, legVerloopVast, maakVerpakkingsstaat, magStarten, productieGeboekt, productieopdracht, teHerleiden, telOpbrengst, Uitvoeringslog, volgendeStap, type Batch, type Verbruik } from './batch';
import { controleerDatum, herprintopdracht, keurProef, kiesSjabloon, leesStuk, maakProefetiket, oplageopdracht, Printlog, stukTeVerkopen, telStukken, type Etiketbron, type Goedkeuring, type Proefetiket, type Sjabloon, type Stuk } from './etiket';
import { beslisPartij, bewaakAfwijking, blokkeer, isVerkoopbaar, keurAanwijzing, legMetingVast, nieuwePartij, opdrachtFiche, planMetingen, vergelijkAllergenen, zetLijstKlaar, zoekFiche, type Controleplan } from './kwaliteit';
import { bundelStappen, bundelVraag, geefDagVrij, maakRooster, pakOfMaak, planLadingen, planSpeedy, planTerug, vulWachttijd, type Dagplan } from './maak';
import { beginInpakken, Doosregister, keurVervanging, ontleedPakket, planCapaciteit, rekenPakket, vinkAf } from './pakket';
import { koppelGrondstoffen, maakKostprijskaart, onderzoekGevolgen, perPortie, planPorties, Receptboek, rekenRendement, type Gebruiker } from './recept';
import { hefOp, isGeblokkeerd, kanaalOnline, legStapVast, maakBericht, opdrachtBericht, openIncident, sluitIncident, zetApart, zoekBestemming, zoekHerkomst } from './trace';
import { voerUit, type Akkoord } from './uitvoer';
import { Voorraadlogboek, type Boekopdracht } from './voorraad';

const JAN: Persoon = { naam: 'Jan', rol: 'medewerker', ingewerkt: true }, DAG = '2027-01-12';
const echt = { modi: new Map<string, Modus>([['keuken', 'echt']]), soort: 'keuken' }, schaduw = { modi: new Map<string, Modus>(), soort: 'keuken' };
const ok = (actie: string, bestemming: string): Akkoord => ({ besluitId: 'b', actie, bestemming, versie: 1, door: 'mathijs' });

describe('RECEPT-01 Receptbeheerder', () => {
    const boek = () => { const b = new Receptboek(); b.begin('pp', [{ id: 's', naam: 'schouder', gram: 20000 }, { id: 'r', naam: 'rub', gram: 500 }]); return b; };
    it('slaagt: één wijziging geeft precies die regel; de oude versie is terug te halen', () => {
        const b = boek(), w = b.werkversie('pp');
        expect(b.verschillen('pp')).toEqual([]);
        b.wijzig('pp', w.versie, [{ id: 's', naam: 'schouder', gram: 20000 }, { id: 'r', naam: 'rub', gram: 600 }]);
        expect(b.verschillen('pp')).toEqual([{ ingredient: 'rub', veld: 'gram', oud: 500, nieuw: 600 }]);
        b.maakGeldig('pp', 2, MATHIJS);
        expect(b.geldig('pp')).toMatchObject({ versie: 2, stand: 'vast' });
        expect(b.maakGeldig('pp', 1, MATHIJS).ingredienten[1].gram).toBe(500);
        expect(() => b.maakGeldig('pp', 2, JAN)).toThrow('Mathijs');
    });
    it('faalt: een vastgezette versie wijzigen kan niet', () => { const b = boek(); expect(() => b.wijzig('pp', 1, [])).toThrow('werkversie'); expect(b.geldig('pp')!.ingredienten).toHaveLength(2); });
});
describe('RECEPT-02 Grondstoffenkoppelaar', () => {
    const i = [{ id: 's', naam: 'schouder', gram: 20000 }];
    it('slaagt: bevestigde variant geeft herkomst en prijs', () => expect(koppelGrondstoffen(i, { s: { variantId: 'v1', bevestigd: true, centsPerKilo: 600 } })).toEqual([{ ingredientId: 's', naam: 'schouder', herkomst: 'v1', centsPerKilo: 600 }]));
    it('faalt: zonder (bevestigde) variant leeg en onbekend', () => { for (const k of [{}, { s: { variantId: 'v1', bevestigd: false, centsPerKilo: 600 } }]) expect(koppelGrondstoffen(i, k)[0]).toMatchObject({ herkomst: null, centsPerKilo: null }); });
});
describe('RECEPT-03 Rendementsrekenaar', () => {
    it('slaagt: 20 kg rauw, 13 kg bruikbaar, 120 euro = 65% en 9,23 per kilo', () => expect(rekenRendement({ rauwGram: 20000, bruikbaarGram: 13000, inkoopCents: 12000 })).toMatchObject({ pct: 65, centsPerKilo: 923, nakijken: null }));
    it('faalt: geen meting geeft geen rendement; onbekende inkoop geen prijs', () => { expect(rekenRendement({ rauwGram: 20000, bruikbaarGram: null, inkoopCents: 12000 })).toHaveProperty('geenRendement'); expect(rekenRendement({ rauwGram: 20000, bruikbaarGram: 13000, inkoopCents: null })).toMatchObject({ centsPerKilo: null }); expect(rekenRendement({ rauwGram: 10, bruikbaarGram: 13, inkoopCents: 1 })).toMatchObject({ nakijken: expect.any(String) }); });
});
describe('RECEPT-04 Portieplanner', () => {
    it('slaagt: 13 kg in 500 g = 26, rest 0', () => expect(planPorties(13000, 500)).toEqual({ porties: 26, restGram: 0 }));
    it('faalt: 13,2 kg = 26 met rest 200; zonder portie geen aantal', () => { expect(planPorties(13200, 500)).toEqual({ porties: 26, restGram: 200 }); expect(planPorties(13400, 500)).toEqual({ porties: 26, restGram: 400 }); expect(planPorties(13000, null)).toHaveProperty('geenPorties'); });
});
describe('RECEPT-05 Receptcalculator', () => {
    const vlees = { naam: 'vlees', soort: 'ingredient' as const, cents: perPortie(12000 / 13, 500) };
    it('slaagt: vlees per bakje 4,62, met deelrecept en bakje erbij', () => {
        const rub = maakKostprijskaart([{ naam: 'kruiden', soort: 'ingredient', cents: 10 }]);
        expect(maakKostprijskaart([vlees, { naam: 'rub', soort: 'deelrecept', kaart: rub, aantal: 2 }, { naam: 'bakje', soort: 'verpakking', cents: 18 }])).toMatchObject({ regels: [{ cents: 462 }, { cents: 20 }, { cents: 18 }], totaalCents: 500, onbekend: [] });
    });
    it('faalt: een onbekende post, ook diep in een deelrecept, maakt de kaart onvolledig', () => {
        const rub = maakKostprijskaart([{ naam: 'kruiden', soort: 'ingredient', cents: null }]);
        expect(maakKostprijskaart([vlees, { naam: 'rub', soort: 'deelrecept', kaart: rub, aantal: 1 }, { naam: 'bakje', soort: 'verpakking', cents: null }])).toMatchObject({ totaalCents: null, bekendCents: 462, onbekend: ['rub: kruiden', 'bakje'] });
        expect(maakKostprijskaart([]).totaalCents).toBeNull();
    });
});
describe('RECEPT-06 Gevolgenonderzoeker', () => {
    const g: Gebruiker[] = [{ soort: 'offerte', id: 'o1', naam: 'Offerte 1', gebruikt: ['box'], open: true }, { soort: 'offerte', id: 'o2', naam: 'Offerte 2', gebruikt: ['broodje'], open: false }, { soort: 'gerecht', id: 'broodje', naam: 'Broodje', gebruikt: ['pp'] }, { soort: 'pakket', id: 'box', naam: 'Box', gebruikt: ['pp'] }];
    it('slaagt: broodje, box en 1 open offerte, ook via de box', () => expect(onderzoekGevolgen('pp', g).map((x) => x.id).sort()).toEqual(['box', 'broodje', 'o1']));
    it('faalt: nergens gebruikt is een lege lijst', () => expect(onderzoekGevolgen('niets', g)).toEqual([]));
});

describe('MAAK-01 Vraagbundelaar', () => {
    const b = (id: string, aantal: number, o = {}) => ({ id, bron: 'order' as const, product: 'bakje', dag: DAG, aantal, ...o });
    it('slaagt: 10 voor orders en 13 voor de winkel = 23, elke order één keer', () => expect(bundelVraag([b('o1', 6), b('o1', 6), b('o2', 4), b('w', 13, { bron: 'winkel' })])).toMatchObject([{ aantal: 23, uit: ['o1', 'o2', 'w'] }]));
    it('faalt: al geleverd of geannuleerd telt niet', () => expect(bundelVraag([b('o1', 6, { status: 'geleverd' }), b('o2', 4, { status: 'geannuleerd' })])).toEqual([]));
});
describe('MAAK-02 Diepvriesplanner', () => {
    const p = (id: string, aantal: number, o = {}) => ({ id, aantal, vrijgegeven: true, datum: '2027-06-01' as string | null, bevestigdDoor: 'Jan', ...o });
    it('slaagt: 23 gevraagd, 10 vrijgegeven = 10 pakken en 13 maken; vroegste datum eerst', () => {
        expect(pakOfMaak(23, [p('a', 10)], DAG)).toMatchObject({ pakAantal: 10, maken: 13 });
        expect(pakOfMaak(5, [p('laat', 10), p('vroeg', 3, { datum: '2027-02-01' })], DAG).pakken).toEqual([{ partij: 'vroeg', aantal: 3 }, { partij: 'laat', aantal: 2 }]);
    });
    it('faalt: geblokkeerd, zonder datum of over de datum telt niet', () => expect(pakOfMaak(23, [p('a', 10, { vrijgegeven: false }), p('b', 5, { datum: null }), p('c', 5, { datum: '2027-01-01' })], DAG)).toMatchObject({ pakAantal: 0, maken: 23, telNiet: [{ partij: 'a' }, { partij: 'b' }, { partij: 'c', reden: 'over de datum' }] }));
});
describe('MAAK-03 Mise-en-placeplanner', () => {
    const s = (perStuk: number | null) => [{ bewerking: 'snijden', grondstof: 'kool', perStuk, eenheid: 'kg' }];
    it('slaagt: gelijke stap staat één keer met de som', () => expect(bundelStappen([{ product: 'broodje', aantal: 20, stappen: s(0.1) }, { product: 'box', aantal: 10, stappen: s(0.2) }]).lijst).toEqual([{ bewerking: 'snijden', grondstof: 'kool', hoeveelheid: 4, eenheid: 'kg', voor: ['broodje', 'box'] }]));
    it('faalt: zonder stappen apart; onbekende hoeveelheid blijft onbekend', () => { expect(bundelStappen([{ product: 'x', aantal: 1, stappen: null }])).toEqual({ lijst: [], apart: [{ product: 'x', melding: 'stappen ontbreken' }] }); expect(bundelStappen([{ product: 'a', aantal: 1, stappen: s(1) }, { product: 'b', aantal: 1, stappen: s(null) }, { product: 'c', aantal: 1, stappen: s(1) }]).lijst[0].hoeveelheid).toBeNull(); });
});
describe('MAAK-04 Batchplanner', () => {
    it('slaagt: 20 kg bij 8 kg per lading = 3 ladingen', () => { expect(planLadingen(20, 8)).toEqual({ ladingen: [8, 8, 4] }); expect(planLadingen(0.3, 0.1)).toEqual({ ladingen: [0.1, 0.1, 0.1] }); });
    it('faalt: zonder vastgelegde capaciteit een vraag', () => expect(planLadingen(20, null)).toHaveProperty('vraag'));
});
describe('MAAK-05 Apparatuurplanner', () => {
    const l = (id: string, van: string, tot: string, product = 'schouder', apparaat = 'Yoder') => ({ id, apparaat, product, van: `${DAG}T${van}`, tot: `${DAG}T${tot}` });
    it('slaagt: na elkaar of op een ander apparaat is geen conflict', () => expect(maakRooster([l('a', '06:00', '16:00'), l('b', '16:00', '20:00'), l('c', '08:00', '10:00', 'x', 'Rational')]).conflicten).toEqual([]));
    it('faalt: hetzelfde uur is een conflict, tenzij Mathijs het toestond', () => {
        const x = [l('a', '06:00', '16:00'), l('b', '15:00', '20:00', 'worst')];
        expect(maakRooster(x)).toMatchObject({ rooster: [{ id: 'a' }, { id: 'b' }], conflicten: [{ apparaat: 'Yoder', ladingen: ['a', 'b'] }] });
        expect(maakRooster(x, [['worst', 'schouder']]).conflicten).toEqual([]);
    });
});
describe('MAAK-06 Terugplanner', () => {
    it('slaagt: uitleveren 17:00 en 11 uur werk = start 06:00', () => expect(planTerug(`${DAG}T17:00`, [{ id: 'roken', minuten: 600 }, { id: 'pluizen', minuten: 60 }])).toEqual({ start: `${DAG}T06:00`, stappen: [{ id: 'roken', uiterlijk: `${DAG}T06:00` }, { id: 'pluizen', uiterlijk: `${DAG}T16:00` }], onbekend: [] }));
    it('faalt: een stap zonder duur geeft geen starttijd', () => expect(planTerug(`${DAG}T17:00`, [{ id: 'a', minuten: 10 }, { id: 'b', minuten: null }, { id: 'c', minuten: 60 }])).toMatchObject({ start: null, stappen: [{ uiterlijk: null }, { uiterlijk: null }, { uiterlijk: `${DAG}T16:00` }], onbekend: ['b'] }));
});
describe('MAAK-07 Aandachtsplanner', () => {
    const k = [{ id: 'stickers', minuten: 40 }, { id: 'vegen', minuten: 25 }, { id: 'tellen', minuten: 20 }, { id: 'vaag', minuten: null }];
    it('slaagt: in een uur wachten past hooguit een uur werk', () => { const [r] = vulWachttijd([{ id: 'rusten', medewerker: 'Jan', minuten: 60, aandacht: 'passief_vrij' }], k); expect(r).toMatchObject({ klusjes: ['stickers', 'tellen'], minuten: 60 }); });
    it('faalt: bij toezicht of een onbekende duur wordt niets gepland', () => expect(vulWachttijd([{ id: 'a', medewerker: 'Jan', minuten: 60, aandacht: 'passief_bewaakt' }, { id: 'b', medewerker: 'Jan', minuten: 60, aandacht: 'passief_gebonden' }, { id: 'c', medewerker: 'Jan', minuten: null, aandacht: 'passief_vrij' }], k)).toEqual([]));
});
describe('MAAK-08 Chef van de dag', () => {
    const p: Dagplan = { dag: DAG, versie: 1, conflicten: [], openVragen: [], status: 'concept', vrij: null };
    it('slaagt: akkoord geeft de dag vrij', () => expect(geefDagVrij(p, { door: MATHIJS, op: '08:00', versie: 1 })).toMatchObject({ status: 'vrijgegeven', vrij: { door: 'Mathijs' } }));
    it('faalt: een open conflict kan niet met één tik; oude versie of ander persoon ook niet', () => {
        const c = { ...p, conflicten: ['Yoder dubbel'] };
        expect(geefDagVrij(c, { door: MATHIJS, op: '08:00', versie: 1 })).toEqual({ nietVrij: 'eerst los beslissen: Yoder dubbel' });
        expect(geefDagVrij(c, { door: MATHIJS, op: '08:00', versie: 1, redenen: { 'Yoder dubbel': 'past samen' } })).toMatchObject({ status: 'vrijgegeven' });
        expect(geefDagVrij(p, { door: JAN, op: '08:00', versie: 1 })).toHaveProperty('nietVrij');
        expect(geefDagVrij({ ...p, versie: 2 }, { door: MATHIJS, op: '08:00', versie: 1 })).toHaveProperty('nietVrij');
    });
});
describe('MAAK-51 Speedy-planner', () => {
    const prod: Product = { id: 'rol', naam: 'Gevulde nekrollade', tak: 'plus', status: 'actief', grondstof_id: 'nek', gram_rauw: 200, verpakking_cents: 10, prijs_incl_cents: 545, btw_pct: 9, seconden_per_stuk: 60, thuis_bereiden: null, notitie: null, bron: 'zelf', artikel_id: null, bouwstenen: [{ bouwsteen_id: 'rub', aantal: 1 }] };
    const g = (prijs: number) => new Map([['nek', { id: 'nek', naam: 'Nek', leverancier: null, prijs_per_kg_cents: prijs, prijs_datum: null, notitie: null, actief: true, supplier_product_id: null }]]), b = new Map([['rub', { id: 'rub', naam: 'Rub', soort: 'rub' as const, kosten_per_stuk_cents: 20, herkomst: 'zelf' as const, notitie: null, actief: true }]]);
    const banden = [{ vanafPct: 0, kleur: 'rood' }, { vanafPct: 60, kleur: 'goud' }], plan = [{ product_id: 'rol', stuks: 10 }];
    it('slaagt: 10 stuks = 2 kg uit de vriezer, met kostprijs en kleur', () => expect(planSpeedy(plan, new Map([['rol', prod]]), g(700), b, banden)).toEqual({ uitVriezer: [{ grondstof_id: 'nek', naam: 'Nek', kg: 2 }], regels: [{ productId: 'rol', stuks: 10, kostCents: 170, margePct: 66, kleur: 'goud', mist: [] }] }));
    it('faalt: zonder grondstofprijs geen kostprijs en geen kleur', () => { expect(planSpeedy(plan, new Map([['rol', prod]]), g(0), b, banden).regels[0]).toMatchObject({ kostCents: null, kleur: null, mist: ['grondstofprijs'] }); expect(planSpeedy(plan, new Map([['rol', prod]]), g(700), new Map(), banden).regels[0].mist).toEqual(['bouwsteen rub']); });
});

const batch: Batch = { nummer: 'PP-20270112-01', product: 'bakje', dag: DAG, receptId: 'pp', receptversie: 2 };
describe('BATCH-01 Partijmaker', () => {
    const o = { product: 'bakje', dag: DAG, receptId: 'pp', receptversie: 2, dagVrijgegeven: true };
    it('slaagt: één batch met nummer en receptversie', () => expect(new Batchboek().start(o)).toEqual({ batch, nieuw: true }));
    it('faalt: opnieuw geeft geen tweede; zonder vrijgave geen batch', () => { const b = new Batchboek(); b.start(o); expect(b.start(o)).toMatchObject({ nieuw: false }); expect(b.start({ ...o, product: 'worst' })).toMatchObject({ batch: { nummer: 'PP-20270112-02' } }); expect(b.batches).toHaveLength(2); expect(b.start({ ...o, dag: '2027-01-13', dagVrijgegeven: false })).toEqual({ wacht: 'vrijgegeven productiedag' }); });
});
const schouder: Verbruik = { batch: batch.nummer, grondstof: 'schouder', gram: 20000, partij: 'L-MA', door: 'Jan' };
describe('BATCH-02 Grondstoffenuitgever', () => {
    it('slaagt: 20 kg uit één partij staat bij de batch', () => expect(legVerbruikVast(schouder)).toEqual({ verbruik: schouder, melding: null }));
    it('faalt: partij niet bekend = niet te herleiden, met een melding', () => { const u = legVerbruikVast({ ...schouder, partij: 'weet ik niet' }); expect(u).toMatchObject({ verbruik: { partij: null }, melding: expect.stringContaining('niet te herleiden') }); expect(teHerleiden([schouder, { ...schouder, partij: null }])).toBe(false); expect(legVerbruikVast({ ...schouder, gram: null })).toHaveProperty('nietOpgeslagen'); });
});
const stappen = [{ id: 'drogen', naam: 'Drogen', na: [] }, { id: 'rub', naam: 'Rub erop', na: ['drogen'] }];
describe('BATCH-03 Keukenschermbeheerder', () => {
    it('slaagt: toont de eerste open stap', () => { expect(volgendeStap(stappen, [], true).stap?.id).toBe('drogen'); expect(volgendeStap(stappen, ['drogen'], true).stap?.id).toBe('rub'); });
    it('faalt: voorganger open = niet te starten; niet vrijgegeven = geen stap', () => { expect(magStarten(stappen[1], [])).toBe(false); expect(volgendeStap([stappen[1]], [], true)).toEqual({ stap: null, wachtOp: ['drogen'] }); expect(volgendeStap(stappen, [], false).stap).toBeNull(); });
});
describe('BATCH-04 Procesregistrator', () => {
    it('slaagt: beide tijden staan in het log', () => { const l = new Uitvoeringslog(); l.start(stappen[0], '06:05', 'Jan'); expect(l.klaar('drogen', '15:40', 'duurde langer')).toMatchObject({ start: '06:05', klaar: '15:40', afwijking: 'duurde langer' }); });
    it('faalt: klaar zonder start vraagt de starttijd; te vroeg starten kan niet', () => { const l = new Uitvoeringslog(); expect(l.klaar('drogen', '15:40')).toHaveProperty('vraag'); expect(() => l.start(stappen[1], '06:00', 'Jan')).toThrow('drogen'); l.start(stappen[0], '06:05', 'Jan'); expect(l.klaar('drogen', '05:00')).toHaveProperty('vraag'); });
});
const vp = { batch: batch.nummer, verpakt: 26, afgekeurd: 0, verpakking: 'bakje 500', sealGecontroleerd: true, door: 'Jan' };
describe('BATCH-05 Verpakkingsmedewerker', () => {
    it('slaagt: 26 verpakt en 0 afgekeurd', () => expect(maakVerpakkingsstaat(vp)).toMatchObject({ verpakt: 26, afgekeurd: 0, reden: null }));
    it('faalt: afkeur zonder reden, of zonder sealcontrole', () => { expect(() => maakVerpakkingsstaat({ ...vp, afgekeurd: 1 })).toThrow('reden'); expect(() => maakVerpakkingsstaat({ ...vp, sealGecontroleerd: false })).toThrow('seal'); });
});
const opbrengst = telOpbrengst({ batch: batch.nummer, bruikbaarGram: 13000, porties: 26 }, 'Jan', '16:00');
describe('BATCH-06 Opbrengstteller', () => {
    it('slaagt: 13 kg en 26 bakjes met naam en tijd', () => expect(opbrengst).toMatchObject({ bruikbaarGram: 13000, porties: 26, door: 'Jan', op: '16:00' }));
    it('faalt: weet ik niet = geen opbrengst, en dan boekt BATCH-07 niet', () => { const u = telOpbrengst({ batch: batch.nummer, weetIkNiet: true }, 'Jan', '16:00'); expect(u).toHaveProperty('geenOpbrengst'); expect(productieopdracht({ batch, verbruik: [schouder], opbrengst: u, verpakking: null, partij: vrij, standNu: {}, op: DAG })).toEqual({ wacht: 'opbrengst' }); });
});
const vrij = beslisPartij(nieuwePartij(batch.nummer), { keuze: 'vrijgeven', door: MATHIJS, op: '16:10' }).partij;
describe('BATCH-07 Productieboeker', () => {
    const maak = (partij = vrij) => productieopdracht({ batch, verbruik: [schouder], opbrengst, verpakking: maakVerpakkingsstaat(vp), partij, standNu: { schouder: 0 }, op: DAG });
    it('slaagt: één boeking met beide kanten, ook bij twee keer', () => {
        const l = new Voorraadlogboek(), o = maak() as Boekopdracht, a = ok('boek productie', `voorraad:${batch.nummer}`);
        expect(voerUit(o, a, l, schaduw).status).toBe('schaduw');
        voerUit(o, a, l, echt); voerUit(o, a, l, echt);
        expect(l.mutaties.map((m) => [m.artikelId, m.delta])).toEqual([['schouder', -20000], ['bakje', 26]]);
        expect(productieGeboekt(l.mutaties, batch, 26)).toBe(true);
    });
    it('faalt: zonder vrijgave geen boeking; ander aantal verpakt is een vraag', () => { expect(maak(nieuwePartij(batch.nummer))).toEqual({ wacht: expect.stringContaining('kwaliteitsbesluit') }); expect(productieopdracht({ batch, verbruik: [schouder], opbrengst, verpakking: maakVerpakkingsstaat({ ...vp, verpakt: 25 }), partij: vrij, standNu: {}, op: DAG })).toHaveProperty('wacht'); });
});
describe('BATCH-51 Temperatuurverloop', () => {
    const o = { van: `${DAG}T06:05`, tot: `${DAG}T07:05`, stilMinuten: 20, verbonden: true }, w = (t: string) => ({ op: `${DAG}T${t}`, graden: 60 });
    it('slaagt: werkende koppeling geeft een verloop zonder gat', () => expect(legVerloopVast('PP', ['06:10', '06:25', '06:40', '06:55', '06:55'].map(w), o)).toMatchObject({ punten: [{}, {}, {}, {}], gaten: [], openMeettaak: null }));
    it('faalt: weggevallen koppeling geeft een gat en een open meettaak', () => {
        expect(legVerloopVast('PP', ['06:10', '06:55'].map(w), o)).toMatchObject({ gaten: [{ van: `${DAG}T06:10`, tot: `${DAG}T06:55` }], openMeettaak: expect.stringContaining('06:10 tot 06:55') });
        expect(legVerloopVast('PP', [w('06:55')], { ...o, stilMinuten: null, verbonden: false }).openMeettaak).toBeTruthy();
        expect(legVerloopVast('PP', [], o).gaten).toHaveLength(1);
    });
});

describe('KWAL-01 Fichebeheerder', () => {
    const f = (versie: number, leverancierId = 'l1') => ({ id: `f${versie}`, variantId: 'rub', leverancierId, versie, datum: '2027-01-01' });
    it('slaagt: de nieuwste versie', () => expect(zoekFiche('rub', 'l1', [f(1), f(3), f(2), f(9, 'l2')])).toMatchObject({ fiche: { versie: 3 }, naarEtiket: true }));
    it('faalt: geen fiche = open punt en niet naar het etiket', () => expect(zoekFiche('rub', 'l1', [f(9, 'l2')])).toMatchObject({ openPunt: expect.any(String), naarEtiket: false }));
});
describe('KWAL-02 Specificatielezer', () => {
    const bron = { id: 'fiche', soort: 'productspecificatie', tekst: 'Rub Voorbeeld\nIngrediënten:\nzout, paprika, mosterdzaad\nBevat mosterd\nBewaren: droog' };
    it('slaagt: de passage met paginanummer, opgehaald door de software', () => { expect(opdrachtFiche(bron).systeem).toContain('Alleen de plek'); expect(keurAanwijzing(bron, '{"plekken": [{"p": 1, "r": 3}, {"p": 1, "r": 4}]}')).toMatchObject({ uitkomst: 'aangewezen', gevonden: [{ p: 1, r: 3, tekst: 'zout, paprika, mosterdzaad' }, { r: 4 }], overgenomen: null }); });
    it('faalt: geen lijst = niet gevonden; wat de AI zelf invult valt weg', () => {
        expect(keurAanwijzing({ ...bron, tekst: 'Rub Voorbeeld\nBewaren: droog' }, '{"plekken": [{"p": 1, "r": 2}]}').uitkomst).toBe('niet gevonden');
        expect(keurAanwijzing(bron, '{"plekken": [{"p": 1, "r": 5}, {"p": 9, "r": 1}], "allergenen": ["mosterd"], "vrijgegeven": true}')).toMatchObject({ uitkomst: 'niet gevonden', genegeerd: ['allergenen', 'vrijgegeven'], overgenomen: null });
    });
});
describe('KWAL-03 Allergenenvergelijker', () => {
    const b = (allergenen: string[], ficheVersie = 1) => ({ door: 'Mathijs', op: DAG, allergenen, ficheVersie });
    const recept = (rub: object) => ({ id: 'pp', naam: 'Pulled pork', delen: [{ id: 's', naam: 'schouder', bevestigd: b([]) }, { id: 'r', naam: 'saus', delen: [{ id: 'm', naam: 'mosterd', ...rub }] }] });
    it('slaagt: alles bevestigd = compleet', () => expect(vergelijkAllergenen(recept({ bevestigd: b(['mosterd']), ficheVersie: 1 }))).toMatchObject({ stand: 'compleet', samen: ['mosterd'], mist: [] }));
    it('faalt: één zonder bevestiging, of met een nieuwere specificatie = te verifiëren', () => { expect(vergelijkAllergenen(recept({}))).toMatchObject({ stand: 'te verifiëren', mist: ['mosterd: nog niet bevestigd'], samen: null }); expect(vergelijkAllergenen(recept({ bevestigd: b(['mosterd'], 1), ficheVersie: 2 })).mist).toEqual(['mosterd: de specificatie is vernieuwd']); });
});
const plan: Controleplan = { productId: 'bakje', versie: 1, vastgezetDoor: MATHIJS, punten: [{ id: 'kern', stapId: 'roken', naam: 'testwaarde', min: 10, max: 20, soort: 'waarde' }, { id: 'schoon', stapId: 'roken', naam: 'handen', min: null, max: null, soort: 'gedaan' }] };
const taken = planMetingen({ productId: 'bakje', partijId: 'PP', stapId: 'roken', plannen: [plan] }).taken;
describe('KWAL-04 Meetplanner', () => {
    it('slaagt: een stap met controlepunt opent een meettaak', () => expect(taken).toMatchObject([{ status: 'open', punt: { id: 'kern' } }, { punt: { id: 'schoon' } }]));
    it('faalt: zonder eigen plan geen taak maar een melding; een plan van een ander telt niet', () => { expect(planMetingen({ productId: 'worst', partijId: 'PP', stapId: 'roken', plannen: [plan] })).toEqual({ taken: [], melding: 'het controleplan ontbreekt' }); expect(planMetingen({ productId: 'bakje', partijId: 'PP', stapId: 'roken', plannen: [{ ...plan, vastgezetDoor: JAN }] }).melding).toBeTruthy(); });
});
const meet = (waarde: number, op = '15:45') => legMetingVast(taken[0], { waarde, apparaat: 'steekthermometer' }, 'Jan', op).meting!;
const handen = legMetingVast(taken[1], { gedaan: true }, 'Jan', '15:46').meting!;
describe('KWAL-05 Meetmedewerker', () => {
    it('slaagt: waarde met naam, tijd en apparaat', () => expect(legMetingVast(taken[0], { waarde: 15, apparaat: 'steekthermometer' }, 'Jan', '15:45')).toMatchObject({ taak: { status: 'gemeten' }, meting: { waarde: 15, door: 'Jan', op: '15:45' } }));
    it('faalt: weet ik niet, geen waarde of geen apparaat laat het open', () => { for (const i of [{ weetIkNiet: true as const }, { waarde: null, apparaat: 'x' }, { waarde: 15 }]) expect(legMetingVast(taken[0], i, 'Jan', '15:45')).toMatchObject({ taak: { status: 'open' }, meting: null }); });
});
describe('KWAL-06 Afwijkingsbewaker', () => {
    it('slaagt: binnen de grens geen blokkade; de laatste meting telt', () => { expect(bewaakAfwijking(taken, [meet(15), handen])).toEqual({ apart: false, redenen: [] }); expect(bewaakAfwijking(taken, [meet(15, '16:00'), meet(5, '15:00'), handen]).apart).toBe(false); });
    it('faalt: ontbrekend, buiten de grens, zonder grens of zonder plan staat apart met de reden', () => {
        expect(bewaakAfwijking(taken, [handen])).toEqual({ apart: true, redenen: ['testwaarde: niet gemeten'] });
        expect(bewaakAfwijking(taken, [meet(9), handen]).redenen[0]).toContain('lager dan 10');
        expect(bewaakAfwijking(taken, [meet(21), handen]).redenen[0]).toContain('hoger dan 20');
        expect(bewaakAfwijking([{ ...taken[0], punt: { ...taken[0].punt, min: null, max: null } }], [meet(15)]).apart).toBe(true);
        expect(bewaakAfwijking([], [], 'het controleplan ontbreekt').apart).toBe(true);
    });
});
describe('KWAL-07 Kwaliteitsverantwoordelijke', () => {
    it('slaagt: vrijgave maakt verkoopbaar met naam en tijd; iedereen mag blokkeren', () => { expect(isVerkoopbaar(vrij)).toBe(true); expect(vrij.log[0]).toMatchObject({ wat: 'vrijgeven', door: 'Mathijs', op: '16:10' }); expect(isVerkoopbaar(blokkeer(vrij, JAN, '17:00', 'ruikt raar'))).toBe(false); });
    it('faalt: afkeur gaat naar derving en komt nooit terug; Jan geeft niet vrij; open blokkade vraagt een reden', () => {
        const af = beslisPartij(nieuwePartij('x'), { keuze: 'afkeuren', door: MATHIJS, op: '1', reden: 'niet goed' });
        expect(af).toMatchObject({ naarDerving: true, partij: { stand: 'afgekeurd' } });
        expect(() => beslisPartij(af.partij, { keuze: 'vrijgeven', door: MATHIJS, op: '2', reden: 'x' })).toThrow('niet terug');
        expect(blokkeer(af.partij, JAN, '2', 'x').stand).toBe('afgekeurd');
        expect(() => beslisPartij(nieuwePartij('x'), { keuze: 'vrijgeven', door: JAN, op: '1' })).toThrow('Mathijs');
        expect(() => beslisPartij(nieuwePartij('x', ['niet gemeten']), { keuze: 'vrijgeven', door: MATHIJS, op: '1' })).toThrow('niet gemeten');
    });
});
describe('KWAL-51 Dagelijkse lijst', () => {
    const lijst = { vastgezetDoor: MATHIJS, vanaf: '2027-01-11', taken: [{ id: 'k', naam: 'koeling', plek: 'winkel', weekdagen: [1, 2] }, { id: 'v', naam: 'vloer', plek: 'makerij', weekdagen: [2] }] };
    it('slaagt: de taken van dinsdag staan klaar; wat maandag is overgeslagen blijft zichtbaar', () => expect(zetLijstKlaar(lijst, DAG, [{ taakId: 'v', dag: DAG }], 7).taken).toMatchObject([{ id: 'k', dag: '2027-01-11', stand: 'overgeslagen' }, { id: 'k', dag: DAG, stand: 'open' }, { id: 'v', stand: 'gedaan' }]));
    it('faalt: zonder vastgezette lijst niets en een melding', () => { expect(zetLijstKlaar(null, DAG, [], 7)).toEqual({ taken: [], melding: 'de lijst ontbreekt' }); expect(zetLijstKlaar({ ...lijst, vastgezetDoor: JAN }, DAG, [], 7).melding).toBeTruthy(); });
});

const sj: Sjabloon = { id: 'bakje', versie: 1, productgroep: 'maaltijd', verpakking: 'bakje', printer: 'Zebra', breedteMm: 100, hoogteMm: 35 };
describe('ETIKET-01 Sjabloonkeuze', () => {
    it('slaagt: bakje op de Zebra, nieuwste versie', () => expect(kiesSjabloon(sj, [sj, { ...sj, versie: 2 }])).toMatchObject({ id: 'bakje', versie: 2 }));
    it('faalt: geen sjabloon, of twee die passen, geeft geen etiket', () => { expect(kiesSjabloon({ ...sj, verpakking: 'emmer' }, [sj])).toHaveProperty('geenEtiket'); expect(kiesSjabloon(sj, [sj, { ...sj, id: 'ander' }])).toHaveProperty('geenEtiket'); });
});
describe('ETIKET-02 Datumcontroleur', () => {
    it('slaagt: de gekozen datum komt precies zo over', () => expect(controleerDatum('2027-01-20', 'Jan')).toEqual({ datum: '2027-01-20', grondslag: 'gekozen door Jan' }));
    it('faalt: geen datum, of een die niet bestaat, is stop', () => { for (const d of [null, '', '2027-02-30', 'morgen']) expect(controleerDatum(d, 'Jan')).toHaveProperty('stop'); expect(controleerDatum('2027-01-20', null)).toHaveProperty('stop'); });
});
const bron: Etiketbron = { naam: 'Pulled pork', inhoud: '500 g', partij: 'PP-01', datum: controleerDatum('2027-01-20', 'Jan'), ingredienten: { lijst: ['varkensvlees', 'rub (*mosterd*)'], allergenen: ['mosterd'], goedgekeurdDoor: 'Mathijs' }, bewaren: 'koel' };
const past = (v: Proefetiket['velden']) => (v.ingredienten.length > 60 ? 'de ingrediënten passen niet' : null), proef = maakProefetiket(sj, bron, past) as Proefetiket;
describe('ETIKET-03 Etiketteringsmedewerker', () => {
    it('slaagt: alles gevuld = proefetiket', () => expect(proef).toMatchObject({ status: 'proef', velden: { partij: 'PP-01', datum: '2027-01-20', ingredienten: 'varkensvlees, rub (*mosterd*)' } }));
    it('faalt: leeg, niet goedgekeurd, allergeen niet gemarkeerd of te lang = geen etiket met de reden', () => {
        const zonder = (o: object) => maakProefetiket(sj, { ...bron, ...o }, past);
        expect(zonder({ ingredienten: null })).toEqual({ geenEtiket: ['ingrediënten ontbreken'] });
        expect(zonder({ partij: '', datum: controleerDatum(null, 'Jan') })).toMatchObject({ geenEtiket: [expect.stringContaining('partij'), expect.stringContaining('datum')] });
        expect(zonder({ ingredienten: { ...bron.ingredienten, goedgekeurdDoor: null } })).toHaveProperty('geenEtiket');
        expect(zonder({ ingredienten: { ...bron.ingredienten, lijst: ['rub (mosterd)'] } })).toHaveProperty('geenEtiket');
        expect(zonder({ ingredienten: { lijst: ['a'.repeat(80)], allergenen: [], goedgekeurdDoor: 'M' } })).toEqual({ geenEtiket: ['de ingrediënten passen niet'] });
    });
});
const gk = keurProef(proef, { gescand: 'PP-01', gekeken: true, door: 'Jan', op: '16:20' }) as Goedkeuring;
describe('ETIKET-05 Printcontroleur', () => {
    it('slaagt: een proef die goed scant is goedgekeurd', () => expect(gk).toMatchObject({ partij: 'PP-01', door: 'Jan' }));
    it('faalt: niet of verkeerd gescand = geen akkoord en geen oplage', () => { for (const gescand of [null, 'PP-02']) { const u = keurProef(proef, { gescand, gekeken: true, door: 'Jan', op: '1' }); expect(u).toHaveProperty('geenAkkoord'); } expect(oplageopdracht({ partij: 'PP-01', verpakt: 26, goedkeuring: null, sjabloon: sj })).toHaveProperty('wacht'); });
});
describe('ETIKET-06 Afdrukbeheerder', () => {
    it('slaagt: 26 bakjes = 26 etiketten in het printlog, één keer', () => { const l = new Printlog(), o = oplageopdracht({ partij: 'PP-01', verpakt: 26, goedkeuring: gk, sjabloon: sj }); if ('wacht' in o) throw new Error(o.wacht); voerUit(o, ok('print', 'Zebra'), l, echt); voerUit(o, ok('print', 'Zebra'), l, echt); expect(l.regels).toMatchObject([{ aantal: 26, soort: 'oplage' }]); });
    it('faalt: herprint is een nieuwe regel met reden, zonder voorraad; nieuw sjabloon vraagt een nieuwe proef', () => {
        const l = new Printlog(); voerUit(herprintopdracht({ id: 'h1', partij: 'PP-01', aantal: 2, reden: 'gescheurd', printer: 'Zebra' }), ok('print', 'Zebra'), l, echt);
        expect(l.regels).toEqual([{ nr: 1, partij: 'PP-01', aantal: 2, soort: 'herprint', reden: 'gescheurd', printer: 'Zebra' }]);
        expect(() => herprintopdracht({ id: 'h2', partij: 'PP-01', aantal: 2, reden: '', printer: 'Zebra' })).toThrow('reden');
        expect(oplageopdracht({ partij: 'PP-01', verpakt: 26, goedkeuring: gk, sjabloon: { ...sj, versie: 2 } })).toHaveProperty('wacht');
    });
});

const stuk: Stuk = { code: '29A', productId: 'kaas', gewichtG: 412, kiloprijsCents: 2495, prijsCents: 1028, datum: '2027-01-20', status: 'op_voorraad', proef: false };
describe('STICKER-01 t/m 05: wat het kantoor leest', () => {
    it('STICKER-01 slaagt: een bevestigd gewicht geeft geen punt; faalt: zonder gewicht wel', () => { expect(leesStuk(stuk).punten).toEqual([]); expect(leesStuk({ ...stuk, gewichtG: null }).punten).toContain('geen bevestigd gewicht'); });
    it('STICKER-02 slaagt: 0,412 kg x 24,95 = 10,28; faalt: andere prijs of geen kiloprijs', () => { expect(leesStuk(stuk).punten).toEqual([]); expect(leesStuk({ ...stuk, prijsCents: 1027 }).punten[0]).toContain('1028'); expect(leesStuk({ ...stuk, kiloprijsCents: null }).punten).toContain('geen kiloprijs'); });
    it('STICKER-03 slaagt: code en datum aanwezig; faalt: zonder datum of code', () => { expect(leesStuk({ ...stuk, datum: null, code: '' }).punten).toEqual(['geen datum', 'geen code']); });
    it('STICKER-04 slaagt: een kopie is geen tweede stuk; faalt: onbekende sticker', () => expect(telStukken([stuk, { ...stuk, code: 'P', proef: true }], [{ code: '29A' }, { code: 'XX' }])).toEqual({ stuks: 1, kopieen: 1, onbekendeKopie: ['XX'] }));
    it('STICKER-05 slaagt: geldig op de bon; faalt: verkocht, over datum, proef of onbekend', () => { expect(stukTeVerkopen(stuk, DAG)).toEqual({ ok: true, prijsCents: 1028 }); expect(stukTeVerkopen(stuk, '2027-01-20').ok).toBe(true); for (const s of [{ ...stuk, status: 'verkocht' as const }, { ...stuk, datum: '2027-01-11' }, { ...stuk, proef: true }, { ...stuk, status: 'naar_keuken' as const }, null]) expect(stukTeVerkopen(s, DAG).ok).toBe(false); });
});

describe('TRACE-01 Herkomstonderzoeker', () => {
    it('slaagt: de bronpartijen, ook door een tussenproduct heen', () => expect(zoekHerkomst(batch.nummer, [schouder, { ...schouder, grondstof: 'rub', partij: 'RUB-1' }, { batch: 'RUB-1', grondstof: 'zout', gram: 1, partij: 'Z9', door: 'Jan' }])).toEqual({ bronnen: [{ grondstof: 'schouder', partij: 'L-MA', via: batch.nummer }, { grondstof: 'zout', partij: 'Z9', via: 'RUB-1' }], onbekend: [] }));
    it('faalt: zonder verbruik of partij is de herkomst onbekend', () => { expect(zoekHerkomst('PP-X', []).onbekend).toEqual(['PP-X: geen verbruik vastgelegd']); expect(zoekHerkomst(batch.nummer, [{ ...schouder, partij: null }]).onbekend).toHaveLength(1); });
});
describe('TRACE-02 Bestemmingsonderzoeker', () => {
    const b = [{ waar: 'bon' as const, id: 'b', aantal: 13, herleidbaar: true }, { waar: 'doos' as const, id: 'd', aantal: 10, herleidbaar: true }, { waar: 'voorraad' as const, id: 'v', aantal: 3, herleidbaar: true }];
    it('slaagt: 13 + 10 + 3 = 26', () => expect(zoekBestemming(26, [...b, b[0]])).toMatchObject({ bekendAantal: 26, sluit: true, onbekend: [] }));
    it('faalt: zonder stukcode onbekend; het verschil heeft een naam', () => { expect(zoekBestemming(26, [{ ...b[0], herleidbaar: false }, b[1]])).toMatchObject({ bekendAantal: 10, sluit: false, onbekend: [{ aantal: 13 }, { aantal: 3, waarom: 'nergens vastgelegd' }] }); expect(zoekBestemming(20, b).onbekend[0].aantal).toBe(-6); });
});
describe('TRACE-03 Blokkadebeheerder', () => {
    const z = zetApart(['PP-01', 'PP-01'], [{ naam: 'kassa', online: false }, { naam: 'webshop', online: true }], '14:00');
    it('slaagt: elk kanaal dicht en direct een melding', () => { expect(isGeblokkeerd(z.blokkades, 'PP-01', 'webshop')).toBe(true); expect(z.melding).toMatchObject({ aan: 'Mathijs', soort: 'voedselveiligheid' }); expect(z.blokkades).toHaveLength(2); });
    it('faalt: een offline tablet staat in de melding en gaat dicht zodra hij online is; opheffen doet alleen Mathijs', () => {
        expect(z.melding.tekst).toContain('kassa is offline');
        expect(z.blokkades[0].stand).toBe('wacht tot online');
        expect(kanaalOnline(z.blokkades, 'kassa')[0].stand).toBe('dicht');
        expect(() => hefOp(z.blokkades, 'PP-01', JAN)).toThrow('Mathijs');
        expect(isGeblokkeerd(hefOp(z.blokkades, 'PP-01', MATHIJS), 'PP-01', 'webshop')).toBe(false);
    });
});
describe('TRACE-04 Berichtvoorbereider', () => {
    const f = [{ tekst: 'Uw doos D-TEST-01 bevat 2 bakjes van partij PP-01', bevestigd: true }, { tekst: 'de koeling stond open', bevestigd: false }];
    it('slaagt: een concept met alleen bevestigde feiten', () => { expect((opdrachtBericht('klant', f) as { stukken: string[] }).stukken.join()).not.toContain('koeling'); expect(maakBericht('klant', f, '{"tekst": "Uw doos bevat 2 bakjes van partij PP-01. Eet ze niet op."}')).toMatchObject({ bericht: { status: 'concept', bron: 'ai' }, redenen: [] }); });
    it('faalt: een oorzaak, vermoeden, toezegging of verzonnen getal komt er niet in', () => {
        for (const t of ['Waarschijnlijk is het niet goed.', 'Dit komt door de leverancier.', 'De koeling stond open.', 'Wij vergoeden alles.', 'Het gaat om 7 bakjes.']) { const u = maakBericht('klant', f, JSON.stringify({ tekst: t })); expect(u).toMatchObject({ bericht: { bron: 'sjabloon' } }); expect('bericht' in u && u.bericht.tekst).not.toContain('koeling'); }
        expect(maakBericht('klant', [f[1]], null)).toHaveProperty('geenConcept');
    });
});
describe('TRACE-05 Incidentcoördinator', () => {
    const i = openIncident('I-1', ['PP-01', 'PP-02']), b = legStapVast(i, { wat: 'afgekeurd', door: MATHIJS, op: '1', partij: 'PP-01', besluit: 'afgekeurd' });
    it('slaagt: een besluit per partij, dan kan het dicht', () => expect(sluitIncident(legStapVast(b, { wat: 'vrij', door: MATHIJS, op: '2', partij: 'PP-02', besluit: 'vrijgegeven' }), MATHIJS, '3')).toMatchObject({ gesloten: { door: 'Mathijs' }, stappen: [{}, {}] }));
    it('faalt: een partij zonder besluit houdt het open; alleen Mathijs legt vast', () => { expect(sluitIncident(b, MATHIJS, '3')).toEqual({ open: ['PP-02'] }); expect(() => sluitIncident(b, JAN, '3')).toThrow('Mathijs'); expect(() => legStapVast(i, { wat: 'x', door: JAN, op: '1' })).toThrow('Mathijs'); });
});

const plank = { id: 'plank', versie: 1, vakken: [{ naam: 'bier', productId: 'bier', perPakket: 2 }, { naam: 'worst', productId: 'worst', perPakket: 1 }, { naam: 'kaas', productId: 'kaas', perPakket: 1 }] };
describe('PAKKET-01 Pakketontleder', () => {
    it('slaagt: 3 planken = 6 bier, 3 worst, 3 kaas, met versie', () => expect(ontleedPakket(plank, 3)).toMatchObject({ versie: 1, regels: [{ aantal: 6 }, { aantal: 3 }, { aantal: 3 }] }));
    it('faalt: een vak zonder keuze is niet verkoopbaar', () => expect(ontleedPakket({ ...plank, vakken: [...plank.vakken, { naam: 'saus', productId: null, perPakket: 1 }] }, 3)).toEqual({ nietVerkoopbaar: 'nog geen keuze in: saus' }));
});
describe('PAKKET-02 Pakketcapaciteitsplanner', () => {
    const per = [{ productId: 'bier', aantal: 2 }, { productId: 'worst', aantal: 1 }];
    it('slaagt: 42 bier en 5 worst = 5, worst begrenst', () => expect(planCapaciteit(per, { bier: 42, worst: 5 })).toMatchObject({ maximum: 5, begrenst: 'worst' }));
    it('faalt: niet bijgehouden = maximum onbekend, met dat onderdeel', () => expect(planCapaciteit(per, { bier: 42, worst: null })).toEqual({ maximum: null, begrenst: 'bier', onbekend: ['worst'], hooguit: 21 }));
});
describe('PAKKET-03 Pakketcalculator', () => {
    const o = [{ naam: 'bier', aantal: 2, kostCents: 273 }, { naam: 'worst', aantal: 1, kostCents: 200 as number | null }], doos = [{ naam: 'doos', cents: 60 }, { naam: 'sausflesje', cents: 30, zitAlIn: 'saus' }];
    it('slaagt: onderdelen plus doos, niets dubbel, arbeid alleen met gemeten tijd', () => { expect(rekenPakket(o, doos, { minuten: null, uurloonCents: 2000 })).toMatchObject({ kostCents: 806, nietDubbel: ['sausflesje zit al in saus'] }); expect(rekenPakket(o, doos, { minuten: 3, uurloonCents: 2000 }).kostCents).toBe(906); });
    it('faalt: een onderdeel zonder kostprijs staat op onbekend', () => expect(rekenPakket([o[0], { ...o[1], kostCents: null }], doos, { minuten: null, uurloonCents: null })).toMatchObject({ kostCents: null, bekendCents: 606, onbekend: ['worst'] }));
});
describe('PAKKET-04 Inpakcontroleur', () => {
    const s = beginInpakken('D1', [{ productId: 'bier', aantal: 2 }, { productId: 'worst', aantal: 1 }]);
    it('slaagt: alles afgevinkt = klaar', () => { expect(vinkAf(s, 'bier').status).toBe('open'); expect(vinkAf(vinkAf(s, 'bier'), 'worst').status).toBe('klaar'); });
    it('faalt: een vervanging wacht op Mathijs; een nieuwe vervanging opnieuw', () => { const v = vinkAf(vinkAf(s, 'bier'), 'worst', 'kaas'); expect(v).toMatchObject({ status: 'wacht op Mathijs', regels: [{}, { vervangenDoor: 'kaas' }] }); expect(() => keurVervanging(v, JAN)).toThrow(); const a = keurVervanging(v, MATHIJS); expect(a.status).toBe('klaar'); expect(vinkAf(a, 'bier', 'fris').status).toBe('wacht op Mathijs'); });
});
describe('PAKKET-05 Doosbeheerder', () => {
    const maak = () => { const codes = ['AA', 'AA', 'BB']; let i = 0; return new Doosregister(() => codes[i++] ?? '', 'https://voorbeeld.test/'); };
    it('slaagt: 2 dozen, 2 codes, ook als de maker zich herhaalt', () => { const r = maak(); expect([r.voor('HB-TEST-1', 1), r.voor('HB-TEST-1', 2)].map((d) => d.qr)).toEqual(['https://voorbeeld.test/AA', 'https://voorbeeld.test/BB']); });
    it('faalt: een herprint houdt dezelfde code', () => { const r = maak(); expect(r.voor('HB-TEST-1', 1)).toBe(r.voor('HB-TEST-1', 1)); expect(r.dozen).toHaveLength(1); });
});
