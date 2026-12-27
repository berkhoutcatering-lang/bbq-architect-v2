import { describe, expect, it } from 'vitest';
import { bouwBestellijst, type BestelOrderRij } from '@/lib/bestellingen/bestellijst';
import type { PlanningDag, PlanningRegel } from '@/lib/planning/planning';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import type { OmzetOverzicht } from '@/lib/today/vandaagBlokken';
import type { KantoorTaak } from './hotel/lijst';
import type { KamerStand } from './hotel/stand';
import { ruimte } from './ruimtes';
import { bestellingenSamen, besteltaken, bewaard, dagLijn, deurFeiten, halTaken, halzin, isHerinnering, kamerlamp, weekTelling, type DeurBron, type HalTaak } from './voordeur';

const DI = '2027-01-05', ZO = '2027-01-03', MA = '2027-01-04';
const taak = (t: Partial<Taak>): Taak => ({ id: 't', urgentie: 'vandaag', tijd: '', titel: 'Taak', detail: '', actie: 'Open', href: '/x', bron: 'aandacht', ...t });
const kant = (t: Partial<KantoorTaak>): KantoorTaak => ({ id: 'k', kamer: 'factuur-prijs', soort: 'factuur', titel: 'Factuur', onder: 'Proefleverancier', href: '/kantoor/besluiten', ...t });

const WINKEL = taak({ id: 'w', bron: 'winkel', titel: 'Prijs invullen' });
const NOTITIE = taak({ id: 'n', bron: 'notitie', tijd: '17:00', titel: 'Groothandel bestellen', opKlik: () => {}, actie: 'Afvinken' });
const MAIL = taak({ id: 'm', href: '/mailbox' });
const TELAAT = taak({ id: 'f', urgentie: 'nu', href: '/facturen', titel: '2 facturen te laat' });

describe('halTaken: wat kan wachten en wat niet', () => {
    const { nu, rand } = halTaken(
        [kant({}), kant({ id: 'tel', kamer: 'ontvangst', soort: 'tellen' }), kant({ id: 'lev', kamer: 'ontvangst', soort: 'levering' }), kant({ id: 'vraag', kamer: 'penthouse', soort: 'keuze' })],
        [WINKEL, NOTITIE, MAIL, TELAAT],
    );
    it('winkel, notities en uitpakken kunnen niet wachten', () => {
        expect(nu.map((t) => t.id)).toEqual(['w', 'n', 'tel', 'lev']);
        expect(nu.map((t) => t.ruimte)).toEqual(['klant', 'planning', 'ontvangst', 'ontvangst']);
    });
    it('facturen en vragen zijn randzaken, elk onder zijn eigen kop', () => {
        expect(rand.map((t) => [t.id, t.rand, t.ruimte])).toEqual([['f', 'Facturen', 'cijfers'], ['k', 'Facturen', 'factuur'], ['vraag', 'Vragen van het kantoor', 'penthouse']]);
    });
    it('een betalingsherinnering is nooit een randzaak en staat vooraan', () => {
        const uit = halTaken([kant({ id: 'tel', soort: 'tellen' }), kant({ id: 'herinnering-m', soort: 'herinnering' })], [WINKEL]);
        expect(uit.nu[0]).toMatchObject({ id: expect.stringContaining('herinnering-m') });
        expect([isHerinnering(uit.nu[0]), isHerinnering(uit.nu[1]), uit.rand.length]).toEqual([true, false, 0]);
    });
    it('mail staat nergens op de lijst: die telt op zijn deur', () => {
        expect([...nu, ...rand].some((t) => t.id === 'm')).toBe(false);
    });
    it('er raakt niets kwijt: alles behalve mail komt ergens terecht', () => {
        expect(nu.length + rand.length).toBe(7);
    });
});

const regel = (r: Partial<PlanningRegel>): PlanningRegel => ({ id: 'r', soort: 'klus', tijd: '', titel: 'Klus', detail: '', klaar: false, href: null, ...r });
const dag = (d: string, ...regels: PlanningRegel[]): PlanningDag => ({ dag: d, regels, afhalen: 0 });

describe('dagLijn', () => {
    const plan = dag(DI, regel({ id: 'klus', tijd: '18:00' }), regel({ id: 'vlees', soort: 'maken', detail: 'nog 3 van 9 stuks' }), regel({ id: 'overleg', soort: 'afspraak', tijd: '09:00' }),
        regel({ id: 'haal', soort: 'afhalen' }), regel({ id: 'notitie-n', soort: 'notitie', tijd: '17:00' }));
    const l = dagLijn(plan, halTaken([], [WINKEL, NOTITIE]).nu, '11:20');
    it('zet alles op de klok, met wat al geweest is apart', () => {
        expect(l.eerder.map((r) => r.id)).toEqual(['overleg']);
        expect(l.straks.map((r) => [r.id, r.tijd])).toEqual([['n', '17:00'], ['klus', '18:00']]);
    });
    it('zonder tijd krijgt geen verzonnen tijd', () => expect(l.zonderTijd.map((r) => r.id)).toEqual(['w', 'vlees']));
    it('afhalen en dubbele notities staan er niet in', () => {
        expect([...l.eerder, ...l.straks, ...l.zonderTijd]).toHaveLength(5);
    });
    it('de tijd staat niet nog een keer in de tekst eronder', () => expect(l.straks[0].onder).toBe(''));
});

describe('bestelrondes en keukenklussen', () => {
    const ronde = { leverancierId: 4, dag: DI };
    const plan = dag(DI, regel({ id: 'b', soort: 'bestellen', tijd: '15:00', titel: 'Bestellen bij Proef', detail: 'moet voor 15:00 weg', ronde }), regel({ id: 'b2', soort: 'bestellen', klaar: true, titel: 'Bestellen bij Noord' }),
        regel({ id: 'keuken-5', soort: 'keuken', klusId: 5, titel: 'Schaal maken' }), regel({ id: 'keuken-6', soort: 'keuken', klusId: 6, klaar: true }));
    it('wat vandaag besteld moet worden kan niet wachten, en is af te vinken', () => {
        const gedaan: unknown[] = [];
        const t = besteltaken(plan, (r) => gedaan.push(r.ronde));
        expect(t).toHaveLength(1);
        expect(t[0]).toMatchObject({ id: 'b', ruimte: 'bestellen', rand: null, tijd: '15:00', titel: 'Bestellen bij Proef', actie: 'Gedaan', href: '/kantoor/ruimte/bestellen' });
        t[0].opKlik!();
        expect(gedaan).toEqual([ronde]);
        expect(besteltaken(undefined, () => {})).toEqual([]);
    });
    it('staat één keer op de daglijn, en een klus krijgt een knop zolang hij open is', () => {
        const klik: number[] = [];
        const l = dagLijn(plan, besteltaken(plan, () => {}), '11:20', (r) => klik.push(r.klusId!));
        expect(l.straks.map((r) => r.id)).toEqual(['b']);
        expect(l.zonderTijd.map((r) => [r.id, r.klaar, r.actie])).toEqual([['keuken-5', false, 'Klaar'], ['b2', true, undefined], ['keuken-6', true, undefined]]);
        l.zonderTijd[0].opKlik!();
        expect(klik).toEqual([5]);
    });
});

const omzet = (vandaagCents: number, bonnen: number, dagen: [string, number][] = []): OmzetOverzicht => {
    const deel = { cents: vandaagCents, bonnen, onlineCents: 0 };
    return { vandaag: deel, gisteren: deel, week: deel, maand: deel, dagen: dagen.map(([d, cents]) => ({ dag: d, cents })) };
};
const post = (aanvragen: number, totaal: number) => ({ totaal, mappen: [{ map: 'aanvragen', naam: 'Aanvragen', aantal: aanvragen }] });

/* In een bedrag staat een vaste spatie; hier telt alleen de tekst. */
const feiten = (b: DeurBron) => Object.fromEntries(Object.entries(deurFeiten(b)).map(([k, v]) => [k, v.replace(/\s/g, ' ')]));

describe('deurFeiten', () => {
    it('op een winkeldag gaat het over vandaag', () => {
        const f = feiten({ soort: 'werk', vandaag: DI, omzet: omzet(51_150, 12), planning: [dag(DI, regel({}), regel({ id: '2', klaar: true }), regel({ id: '3', soort: 'afhalen' }))], mail: post(2, 9) });
        expect(f).toEqual({ toonbank: 'Vandaag € 511,50', planning: 'Nog 1 vandaag', kassa: '12 bonnen vandaag', mail: '2 aanvragen' });
    });
    it('op zondag en maandag over de laatste dag met omzet en over dinsdag', () => {
        const dagen: [string, number][] = [['2027-01-01', 0], ['2027-01-02', 90_000], ['2027-01-03', 0]];
        const bron = { omzet: omzet(0, 0, dagen), planning: [dag(MA), dag(DI, regel({}))], mail: post(0, 3) };
        expect(feiten({ ...bron, soort: 'zondag', vandaag: ZO })).toEqual({ toonbank: 'Gisteren € 900,00', planning: 'Dinsdag 1 gepland', kassa: 'Openen', mail: '3 open' });
        expect(feiten({ ...bron, soort: 'maandag', vandaag: MA }).toonbank).toBe('Zaterdag € 900,00');
    });
    it('alleen bestellingen is iets anders dan niets gepland', () => {
        const alleen = (d: string, n: number): PlanningDag => ({ dag: d, regels: [regel({ id: 'a', soort: 'afhalen' })], afhalen: n });
        const leeg = { omzet: null, mail: null };
        expect(deurFeiten({ ...leeg, soort: 'werk', vandaag: DI, planning: [alleen(DI, 8)] }).planning).toBe('Alleen bestellingen');
        expect(deurFeiten({ ...leeg, soort: 'werk', vandaag: DI, planning: [dag(DI)] }).planning).toBe('Niets gepland');
        expect(deurFeiten({ ...leeg, soort: 'maandag', vandaag: MA, planning: [alleen(DI, 2)] }).planning).toBe('Dinsdag alleen bestellingen');
    });
    it('wat we niet weten blijft leeg', () => {
        expect(deurFeiten({ soort: 'werk', vandaag: DI, omzet: null, planning: null, mail: null })).toEqual({ toonbank: '', planning: '', kassa: '', mail: '' });
    });
});

const order = (id: number, d: string): BestelOrderRij => ({
    id, nummer: `HB-${id}`, status: 'betaald', contact_naam: `Proefklant ${id}`, contact_telefoon: null, opmerking: null, wensen: null, betaalwijze: 'bij_afhalen', betaalmethode: 'bij_afhalen',
    leverwijze: 'afhalen', bron: 'telefoon', totaal_cents: 4500, rest_cents: 4500, rest_betaald_at: null, leeftijd_geweigerd_at: null,
    winkel_order_regels: [{ id, naam: 'Borrelplank', aantal: 1, toelichting: null, klaar_op: d, prijs_volgt: false, klaargezet_at: null, opgehaald_at: null, alcohol: false, winkel_momenten: null }],
});

describe('halzin', () => {
    it('werkdag: bestellingen en wat niet kan wachten, geen randzaken', () => {
        expect(halzin({ soort: 'werk', vandaag: DI, lijst: bouwBestellijst([order(1, DI)], DI), nu: 2, rand: 5, onzeker: false })).toBe('1 bestelling vandaag, 1 nog klaarzetten. 2 dingen kunnen niet wachten.');
    });
    it('zondag: de eerste dag met bestellingen, en de randzaken', () => {
        const lijst = bouwBestellijst([order(1, DI), order(2, DI)], ZO, 'zondag');
        expect(halzin({ soort: 'zondag', vandaag: ZO, lijst, nu: 0, rand: 3, onzeker: false })).toBe('Dinsdag 5 januari 2 bestellingen. 3 randzaken liggen klaar; wat je laat liggen, staat er morgen nog.');
        expect(halzin({ soort: 'zondag', vandaag: ZO, lijst, nu: 0, rand: 0, onzeker: false })).toBe('Dinsdag 5 januari 2 bestellingen. Verder ligt er niets.');
    });
    it('maandag: telt alleen deze week', () => {
        const lijst = bouwBestellijst([order(1, DI), order(2, '2027-01-12')], MA, 'maandag');
        expect(halzin({ soort: 'maandag', vandaag: MA, lijst, nu: 0, rand: 1, onzeker: false })).toBe('1 bestelling deze week. 1 randzaak ligt klaar.');
    });
    describe('de korte dagstart van maandag', () => {
        const taken = (n: number, klaar = 0) => Array.from({ length: n }, (_, i) => ({ id: i, tekst: 'x', minuten: null, klaar: i < klaar }));
        const planning = [
            dag(DI, regel({ id: 'k1' }), regel({ id: 'l', soort: 'levering' }), regel({ id: 'q1', soort: 'keuken' }), regel({ id: 'q2', soort: 'keuken', klaar: true }), regel({ id: 'v', soort: 'voorbereiding', taken: taken(6, 1) })),
            dag('2027-01-08', regel({ id: 'k2' })), dag('2027-01-10', regel({ id: 'k3' }), regel({ id: 'l2', soort: 'levering' })),
        ];
        const los = [regel({ id: 'l3', soort: 'levering' }), regel({ id: 'v3', soort: 'voorbereiding' })];
        const lijst = bouwBestellijst([order(1, DI), order(2, DI), order(3, '2027-01-12')], MA, 'maandag');
        const zin = (mist: string[], over = {}) => halzin({ soort: 'maandag', vandaag: MA, lijst, nu: 0, rand: 1, onzeker: mist.length > 0, week: weekTelling(planning, los, mist, MA), ...over });

        it('telt bestellingen, opdrachten, leveringen en open taken tot en met zaterdag', () => {
            expect(weekTelling(planning, los, [], MA)).toEqual({ opdrachten: 2, leveringen: 1, taken: 6, bestellijstStuk: false, dagOnbekend: 1 });
            expect(zin([])).toBe('2 bestellingen, 2 opdrachten, 1 levering en 6 taken deze week. Van 1 levering is de dag niet bekend. 1 randzaak ligt klaar.');
        });
        it('wat niet te lezen was staat er zo, nooit als nul', () => {
            expect(zin(['leveringen', 'de voorbereiding'])).toBe('2 bestellingen en 2 opdrachten deze week. De leveringen en taken konden niet gelezen worden. Van 1 levering is de dag niet bekend. 1 randzaak ligt klaar.');
            for (const mist of [['bestellingen'], ['alle bestellingen (het zijn er te veel)']]) expect(weekTelling(planning, los, mist, MA).taken).toBeNull();
            expect(zin(['de planning', 'bestellijst'], { lijst: null, week: weekTelling([], [], ['de planning', 'bestellijst'], MA), rand: 0 })).toBe('De bestellingen, opdrachten, leveringen en taken konden niet gelezen worden.');
        });
        it('een lege week is echt leeg, en zolang de bestellingen laden zegt hij niets', () => {
            const niets = weekTelling([], [], [], MA), geen = bouwBestellijst([], MA, 'maandag');
            expect(zin([], { lijst: geen, week: niets, rand: 0 })).toBe('Er staat nog niets voor deze week. Verder ligt er niets.');
            expect(zin([], { lijst: null, week: niets })).toBe('1 randzaak ligt klaar.');
        });
    });
    it('zegt nooit dat er niets ligt als er iets niet geladen kon worden', () => {
        expect(halzin({ soort: 'zondag', vandaag: ZO, lijst: null, nu: 0, rand: 0, onzeker: true })).toBe('');
    });
    it('bewaard', () => expect([bewaard(0), bewaard(1), bewaard(3)]).toEqual(['Geen randzaken bewaard', '1 randzaak bewaard voor zondag', '3 randzaken bewaard voor zondag']));
});

const kamer = (slug: string, lampje: KamerStand['lampje'], open = true) => ({ slug, open, lampje }) as KamerStand;

describe('kamerlamp', () => {
    const basis = { soort: 'werk' as const, vandaag: DI, nu: [], rand: [], kamers: [kamer('factuur-prijs', 'proef'), kamer('ontvangst', 'klaar'), kamer('keuken', 'vrij', false)], planning: [] };
    const { nu, rand } = halTaken([kant({}), kant({ id: 'tel', kamer: 'ontvangst', soort: 'tellen' })], []);
    it('op een werkdag brandt de lamp alleen voor wat vandaag moet', () => {
        expect(kamerlamp(ruimte('ontvangst')!, { ...basis, nu, rand })).toEqual({ lamp: 'wacht', zin: '1 ding voor vandaag' });
        expect(kamerlamp(ruimte('factuur')!, { ...basis, nu, rand })).toEqual({ lamp: 'vrij', zin: '1 voor zondag' });
    });
    it('op zondag brandt hij ook voor randzaken', () => {
        expect(kamerlamp(ruimte('factuur')!, { ...basis, soort: 'zondag', vandaag: ZO, nu, rand })).toEqual({ lamp: 'wacht', zin: '1 voor jou' });
    });
    it('anders zegt hij wat de agents doen, of dat er nog niemand werkt', () => {
        expect(kamerlamp(ruimte('factuur')!, basis).zin).toBe('Draait op proef');
        expect(kamerlamp(ruimte('ontvangst')!, basis)).toEqual({ lamp: 'klaar', zin: 'Alles klaar' });
        expect(kamerlamp(ruimte('keuken')!, basis).zin).toBe('Hier werk je zelf');
    });
    it('verzint niets zolang de stand niet bekend is', () => {
        expect(kamerlamp(ruimte('factuur')!, { ...basis, kamers: null }).zin).toBe('');
        expect(kamerlamp(ruimte('planning')!, { ...basis, planning: null }).zin).toBe('');
    });
});

describe('bestellingen op tafel in de kamer Klant', () => {
    const t = (id: string, onder = 'Telefoon'): HalTaak => ({ id, titel: id, onder, waar: 'Klant', plaatje: 'doos', actie: 'Bekijk', href: '/', ruimte: 'klant', rand: null, tijd: '' });
    it('klaarmaken en apart zetten van één order is één regel', () => {
        expect(bestellingenSamen([t('wegzet-7'), t('bestelling-7'), t('x')]).map((r) => r.id)).toEqual(['bestelling-7', 'x']);
    });
    it('veel bestellingen worden één regel, maar een allergie blijft apart staan', () => {
        const r = bestellingenSamen([1, 2, 3, 4, 5].map((n) => t(`bestelling-${n}`, n === 2 ? '! noten' : 'Telefoon')));
        expect(r.map((x) => x.titel)).toEqual(['bestelling-2', '4 andere bestellingen klaarzetten']);
        expect(bestellingenSamen([1, 2, 3].map((n) => t(`wegzet-${n}`)))).toHaveLength(3);
    });
    it('de verzamelregel wijst naar de vakjes per dag bij Webshop, niet naar Gourmetboxen', () => {
        const samen = bestellingenSamen([1, 2, 3, 4].map((n) => t(`bestelling-${n}`))).find((x) => x.id === 'bestellingen')!;
        expect(samen.href).toBe('/verkoop/webshop');
        expect(samen.onder).toBe('Ze staan per dag bij Webshop');
    });
});
