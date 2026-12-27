import { describe, expect, it } from 'vitest';
import { blokkades, eigenOpbrengst, geldig, geraakt, ouders, proefUitslag, runCijfers, standenNu, versieVerschil, versieZout, volgendeStap, waaromDicht } from './dossier';
import type { Afstamming, Afwijking, Beoordeling, Controle, Meting, Portie, Proef, Run, Sleutel, Stand, Variant, Versie, Versieregel, Voorspelling } from './types';

/* Alles hieronder is fictief. */
let n = 0;
const tijd = (i: number) => new Date(Date.UTC(2027, 0, 4, 8, i)).toISOString();
const run = (id: string, o: Partial<Run> = {}): Run => ({ id, versie_id: 'v1', nummer: id, is_fictief: false, dag: '2027-01-04', materieel_id: null, apparaat: null, stand: null, positie: null, belading: null, grondstof_partij: null, productie_partij_id: null, status: 'bezig', ingetrokken_reden: null, created_at: tijd(0), ...o });
const weeg = (run_id: string, moment: Meting['moment'], netto: number | null, o: Partial<Meting> = {}): Meting => ({ id: `m${++n}`, run_id, portie_id: null, moment, grootheid: 'gewicht', ruw: '', getal: netto ?? 0, eenheid: 'g', bruto_netto: 'netto', tarra_gram: null, waarde: netto ?? 0, netto_gram: netto, methode: null, notitie: null, gemeten_at: tijd(n), is_fictief: false, herstelt_id: null, reden: null, invoer_seconden: null, created_at: tijd(n), ...o });
const portie = (id: string, run_id: string, o: Partial<Portie> = {}): Portie => ({ id, run_id, proef_id: null, volgnummer: 1, code: id, bestemming: null, bestemming_at: null, ...o });
const versie = (id: string, o: Partial<Versie> = {}): Versie => ({ id, product_id: 'p', nummer: 1, status: 'vastgelegd', vorige_id: null, reden: null, basis_gram: null, stappen: [], verpakking: 'bak A', route: 'r', kanaal: 'winkel', thuis: null, vastgelegd_at: tijd(0), created_at: tijd(0), ...o });
const regel = (naam: string, o: Partial<Versieregel> = {}): Versieregel => ({ id: naam, versie_id: 'v1', volgorde: 0, naam, component_id: null, ruw: null, eenheid: 'g', gram: 10, basis: 'rauw_vlees', fase: null, functie: null, schaalregel: 'lineair', zout_per_100g: 0, etiket_gelezen: true, ontbreekt: null, ...o });

describe('partij', () => {
    it('een verbeterde weging telt niet meer mee, de nieuwe wel', () => {
        const oud = weeg('r', 'rauw_in', 9000);
        const nieuw = weeg('r', 'rauw_in', 10000, { herstelt_id: oud.id });
        expect(geldig([oud, nieuw])).toEqual([nieuw]);
        expect(runCijfers([oud, nieuw, weeg('r', 'gaar', 6400), weeg('r', 'jus', 480)], 0)).toMatchObject({ gaar: { waarde: 64 }, onverklaard: { waarde: 3120 } });
    });
    it('bruto zonder tarra geeft geen opbrengst', () => {
        const r = runCijfers([weeg('r', 'rauw_in', 10000), weeg('r', 'gaar', null)], 0);
        expect(r.gaar.waarde).toBeNull();
        expect(r.gaar.ontbreekt).toEqual(['gewicht erna']);
    });
    it('oefenpartijen en ingetrokken partijen tellen nooit mee', () => {
        const runs = [run('a'), run('b', { is_fictief: true, dag: '2027-01-05' }), run('c', { status: 'ingetrokken', dag: '2027-01-06' })];
        const m = runs.flatMap((r) => [weeg(r.id, 'rauw_in', 1000), weeg(r.id, 'gaar', 700)]);
        expect(eigenOpbrengst(runs, m)).toMatchObject({ dagen: 1, mediaan: null });
    });
    it('intrekken raakt alles wat er verderop mee gemaakt is; mengen toont beide ouders', () => {
        const runs = [run('a'), run('b'), run('c'), run('d'), run('los')];
        const porties = [portie('1', 'a', { bestemming: 'markt' }), portie('2', 'c'), portie('3', 'd'), portie('4', 'los')];
        const af: Afstamming[] = [{ id: '1', van_run_id: 'a', van_portie_id: null, naar_run_id: 'c', gram: 5 }, { id: '2', van_run_id: 'b', van_portie_id: null, naar_run_id: 'c', gram: 7 }, { id: '3', van_run_id: null, van_portie_id: '2', naar_run_id: 'd', gram: 1 }];
        const g = geraakt('a', runs, porties, af);
        expect(g.runs.map((r) => r.id)).toEqual(['a', 'c', 'd']);
        expect(g.porties.map((p) => p.id)).toEqual(['1', '2', '3']);
        expect(ouders('c', runs, porties, af).map((o) => o.run.id)).toEqual(['a', 'b']);
        expect(ouders('d', runs, porties, af).map((o) => o.run.id)).toEqual(['c']);
    });
});

describe('versie en blokkades', () => {
    const controle = (soort: Controle['soort'], status: Controle['status'], i = 1): Controle => ({ id: `${soort}${i}`, versie_id: 'v1', soort, status, onderbouwing: 'document 12', beoordeeld_door: 'x', created_at: tijd(i) });
    const allesGoed = (['proces', 'houdbaarheid', 'allergenen', 'etiket', 'verpakking'] as const).map((s) => controle(s, 'goed'));
    it('zonder controle is alles geblokkeerd', () => expect(blokkades(versie('v1'), [], [], [], [])).toHaveLength(5));
    it('noemt welk etiket nog gelezen moet worden', () => {
        const b = blokkades(versie('v1'), [regel('rub', { etiket_gelezen: false }), regel('zout')], [], [], []);
        expect(b.find((x) => x.soort === 'allergenen')?.waarom).toBe('Etiket nog niet gelezen van: rub.');
    });
    it('de laatste controle telt; een nieuwe versie erft niets', () => {
        expect(blokkades(versie('v1'), [], allesGoed, [], [])).toEqual([]);
        expect(blokkades(versie('v1'), [], [...allesGoed, controle('verpakking', 'ingetrokken', 9)], [], []).map((b) => b.soort)).toEqual(['verpakking']);
        expect(blokkades(versie('v2'), [], allesGoed, [], [])).toHaveLength(5);
    });
    it('een open blokkerende afwijking houdt tegen, ook als alles verder goed is', () => {
        const a = { id: 'a', run_id: 'r', blokkeert: true, veiligheid: true, wat: 'rare geur', afgesloten_at: null } as Afwijking;
        expect(blokkades(versie('v1'), [], allesGoed, [a], [run('r')])).toHaveLength(1);
        expect(blokkades(versie('v1'), [], allesGoed, [{ ...a, afgesloten_at: tijd(3) }], [run('r')])).toEqual([]);
    });
    it('een melding op de partij waar dit uit komt houdt ook tegen', () => {
        const a = { id: 'a', run_id: 'bron', blokkeert: true, veiligheid: false, wat: 'te lang buiten', afgesloten_at: null } as Afwijking;
        const keten = { versies: [versie('v1')], porties: [], afstamming: [{ id: 'k', van_run_id: 'bron', van_portie_id: null, naar_run_id: 'r', gram: 100 }] };
        expect(blokkades(versie('v1'), [], allesGoed, [a], [run('bron', { versie_id: 'anders' }), run('r')], keten)).toMatchObject([{ soort: 'afwijking', runId: 'bron' }]);
    });
    it('een nieuwe versie maken lost een onveilige melding op de oude niet op', () => {
        const a = { id: 'a', run_id: 'r', blokkeert: true, veiligheid: true, wat: 'rare geur', afgesloten_at: null } as Afwijking;
        const v2 = allesGoed.map((c) => ({ ...c, versie_id: 'v2' })), keten = { versies: [versie('v1'), versie('v2')], porties: [], afstamming: [] };
        expect(blokkades(versie('v2'), [], v2, [a], [run('r')], keten)).toHaveLength(1);
        expect(blokkades(versie('v2'), [], v2, [{ ...a, veiligheid: false }], [run('r')], keten)).toEqual([]);
    });
    it('uit een ingetrokken partij wordt niet geproefd, ook niet een stap verder', () => {
        const runs = [run('bron', { status: 'ingetrokken', ingetrokken_reden: 'koeling stuk' }), run('r')], afstamming = [{ id: 'k', van_run_id: 'bron', van_portie_id: null, naar_run_id: 'r', gram: 100 }];
        expect(waaromDicht(['r'], { runs, porties: [], afstamming, afwijkingen: [] })).toContain('koeling stuk');
        expect(waaromDicht(['r'], { runs, porties: [], afstamming: [], afwijkingen: [] })).toBeNull();
    });
    it('onbekende rub: totaal zout leeg, bekend deel zichtbaar', () => {
        expect(versieZout([regel('zout', { gram: 100, zout_per_100g: 100 }), regel('rub', { zout_per_100g: null })], 6000)).toMatchObject({ waarde: null, bekendGram: 100, ontbreekt: ['zout in rub'] });
    });
    it('laat zien wat er veranderde', () => {
        const v = versieVerschil({ versie: versie('v1'), regels: [regel('zout'), regel('peper')] }, { versie: versie('v2', { verpakking: 'bak B' }), regels: [regel('zout', { gram: 12.5 })] });
        expect(v).toEqual([{ naam: 'zout', van: '10 g', naar: '12,5 g' }, { naam: 'peper', van: '10 g', naar: 'niet erin' }, { naam: 'Verpakking', van: 'bak A', naar: 'bak B' }]);
    });
    it('van elk onderdeel telt de laatste stand', () => {
        const s = (stand: number, i: number) => ({ id: `${i}`, product_id: 'p', onderdeel: 'bereiding', stand, reden: 'x', created_at: tijd(i) }) as Stand;
        const nu = standenNu([s(2, 5), s(1, 1)]);
        expect(nu.bereiding?.stand).toBe(2);
        expect(nu.grondstof).toBeNull();
    });
});

describe('proefuitslag', () => {
    const proef = { id: 'x', is_fictief: false, gestart_at: tijd(10), status: 'onthuld' } as Proef;
    const A = { id: 'A', letter: 'A', naam: 'vers', proef_id: 'x', is_referentie: true } as Variant, B = { ...A, id: 'B', letter: 'B', naam: 'bewaard', is_referentie: false };
    const porties = [portie('a1', 'r', { proef_id: 'x' }), portie('b1', 'r', { proef_id: 'x' })];
    const sleutel: Sleutel[] = [{ portie_id: 'a1', code: '101', variant_id: 'A', letter: 'A' }, { portie_id: 'b1', code: '202', variant_id: 'B', letter: 'B' }];
    const s = (proever: string, portie_id: string, score: number | null, o: Partial<Beoordeling> = {}) => ({ id: `${++n}`, proef_id: 'x', portie_id, proever, volgorde: 1, schaal: 'nul-zes@1', score, defect: null, tweede_hap: null, herkend: false, profiel: null, geen_oordeel: null, created_at: tijd(20), ...o }) as Beoordeling;
    const v = (variant_id: string, i: number) => ({ id: `v${i}`, proef_id: 'x', variant_id, wie: 'mathijs', verwachting: 'x', waarom: null, weerlegging: null, zeker_procent: 70, created_at: tijd(i) }) as Voorspelling;
    it('zes proevers van één dag blijven één productie', () => {
        const b = ['j', 'p', 'k', 'l', 'm', 'o'].flatMap((w) => [s(w, 'a1', 5), s(w, 'b1', 3)]);
        const u = proefUitslag(proef, [A, B], sleutel, b, [v('A', 5)], porties, [run('r')]);
        expect(u).toMatchObject({ proevers: 6, productiedagen: 1, winnaar: { id: 'A' } });
        expect(u.lezen[0]).toContain('één productiedag');
        expect(u.voorspeld[0]).toMatchObject({ telt: true, klopt: true });
    });
    it('één proever die drie keer hetzelfde kiest is één stem', () => {
        const u = proefUitslag(proef, [A, B], sleutel, [s('Jan', 'a1', 2), s(' jan', 'b1', 4)], [], porties, [run('r')]);
        expect(u.proevers).toBe(1);
        expect(u.perVariant.map((p) => p.voorkeur)).toEqual([0, 1]);
    });
    it('gelijkspel: geen winnaar, en dus ook geen goede of foute voorspelling', () => {
        const u = proefUitslag(proef, [A, B], sleutel, [s('j', 'a1', 4), s('j', 'b1', 4)], [v('A', 5)], porties, [run('r')]);
        expect(u.winnaar).toBeNull();
        expect(u.voorspeld[0].klopt).toBeNull();
    });
    it('een verwachting na de start telt niet, en in een oefenproef telt niets', () => {
        const b = [s('j', 'a1', 4), s('j', 'b1', 1)];
        expect(proefUitslag(proef, [A, B], sleutel, b, [v('A', 30)], porties, [run('r')]).voorspeld[0].telt).toBe(false);
        expect(proefUitslag({ ...proef, is_fictief: true }, [A, B], sleutel, b, [v('A', 5)], porties, [run('r')]).voorspeld[0].telt).toBe(false);
    });
    it('nul is een echt cijfer; geen oordeel niet', () => {
        const u = proefUitslag(proef, [A, B], sleutel, [s('j', 'a1', 0), s('j', 'b1', null, { geen_oordeel: 'verkouden' })], [], porties, [run('r')]);
        expect(u.perVariant.map((p) => p.midden)).toEqual([0, null]);
        expect(u.geenOordeel).toBe(1);
    });
});

describe('volgende stap', () => {
    const leeg = { product: { id: 'p', naam: 'Test' }, versies: [], runs: [], proeven: [], metingen: [], afwijkingen: [], besluiten: [] };
    it('veiligheid gaat voor alles', () => {
        const r = run('r');
        const s = volgendeStap({ ...leeg, runs: [r], proeven: [{ id: 'x', status: 'onthuld', titel: 't' } as Proef], afwijkingen: [{ run_id: 'r', veiligheid: true, afgesloten_at: null, wat: 'geur' } as Afwijking] });
        expect(s).toMatchObject({ dringend: true, href: '/keuken/chef/partij/r' });
    });
    it('begint bij het recept, dan een partij, dan wegen', () => {
        expect(volgendeStap(leeg).titel).toBe('Leg je recept vast');
        expect(volgendeStap({ ...leeg, versies: [versie('v1')] }).titel).toBe('Start een partij');
        expect(volgendeStap({ ...leeg, versies: [versie('v1')], runs: [run('r')] }).titel).toBe('Weeg het rauwe vlees');
        expect(volgendeStap({ ...leeg, versies: [versie('v1')], runs: [run('r')], metingen: [weeg('r', 'rauw_in', 1)] }).titel).toContain('gare');
    });
});
