import { describe, expect, it } from 'vitest';
import { KAMERS, KETTINGEN, kamerVan } from './register';
import { isTestwerk } from '../testwerk';
import { bouwStand, kamerzin, voorJou, zwaarste, type Bronnen } from './stand';
import { factuurbord, type Bordkaart } from './factuurbord';
import { kantoorTaken } from './lijst';
import { voorbeeldBronnen } from './voorbeeld';
import { dbBoek, geenBoek, metKlus, verdeel, type Boek, type NieuweOpdracht } from './opdrachten';
import { factuurkeurder, isMooiePrijs, lijstkeurder, ontvangstkeurder, paspoortkeurder, reparatiekeurder } from './reviewers';
import type { PlanRegel } from '../drankketen';

const NU = new Date('2026-12-21T06:00:00Z');

const leeg = (extra: Partial<Bronnen> = {}): Bronnen => ({
    nu: NU, opdrachten: null, ketens: [], bolletjes: [], keuzes: [], wachtendOpJou: 0,
    kosten: { vandaagEur: 0, veertienEur: 0, perKetting: [] }, teUitpakken: 0, paspoorten: [], studioFotos: [], concepten: [], bron: 'live', ...extra,
});

describe('register', () => {
    it('heeft 13 kamers, elk met hooguit zes agents en één reviewer', () => {
        expect(KAMERS).toHaveLength(13);
        for (const k of KAMERS) {
            expect(k.agents.length).toBeGreaterThan(0);
            expect(k.agents.length).toBeLessThanOrEqual(6);
            expect(k.reviewer.naam).toBeTruthy();
        }
    });
    it('elke agent heeft een uniek id en een klus', () => {
        const ids = KAMERS.flatMap((k) => k.agents.map((a) => a.id));
        expect(new Set(ids).size).toBe(ids.length);
        expect(KAMERS.flatMap((k) => k.agents).every((a) => a.klus.length > 5)).toBe(true);
    });
    it('allergenen en etiketten: geen AI-agent heeft die als klus', () => {
        for (const a of KAMERS.flatMap((k) => k.agents).filter((x) => x.ai)) {
            expect(a.klus.toLowerCase()).not.toMatch(/allergeen|allergenen/);
        }
    });
    it('elke ketting wijst naar kamers die bestaan', () => {
        for (const k of KETTINGEN) for (const s of [...k.kamers, ...(k.los ?? [])]) expect(kamerVan(s), `${k.soort} → ${s}`).toBeTruthy();
    });
});

describe('gelezen facturen op het bord', () => {
    const kaart = (o: Partial<Bordkaart> = {}): Bordkaart => ({
        id: 'k', dossierId: 'd', afzender: 'a@b.test', factuurnummer: 'VF-1', datum: null, totaalCents: null, credit: false, stand: 'klopt', punten: [], leverancier: 'Brouwerij Test',
        vraag: null, vraagtekst: null, vraagjes: [], zelfInvoeren: false, magKlaar: true, nummers: { kvk: null, btw: null, iban: null }, regels: [], sinds: '2026-12-20T10:00:00Z', telling: null, verschillen: 0, ...o,
    });
    const kamer = (slug: string, ...k: Bordkaart[]) => bouwStand(leeg({ facturen: factuurbord(k) })).kamers.find((x) => x.slug === slug)!;
    it('een open vraag wacht op jou bij het Secretariaat', () => {
        const k = kamer('secretariaat', kaart({ vraag: 'leverancier' }));
        expect(k.lampje).toBe('wacht_op_jou');
        expect(k.bord[0].onderwerp).toBe('Brouwerij Test VF-1: Van welke leverancier is deze factuur?');
    });
    it('nieuwe nummers van een leverancier wachten ook op jou, net als op de besluitenlijst', () => {
        expect(kamer('secretariaat', kaart({ vraag: 'leverancier', leverancier: null, afzender: 'Proefhuis' })).bord[0].onderwerp).toBe('Proefhuis VF-1: Van welke leverancier is deze factuur?');
        expect(kamer('secretariaat', kaart({ vraag: 'leverancier', vraagtekst: 'zelfde factuur' })).bord[0].onderwerp).toContain('Stond deze factuur er al?');
        expect(kamer('secretariaat', kaart({ nieuweNummers: true })).bord[0]).toMatchObject({ status: 'wacht_op_jou', onderwerp: 'Brouwerij Test VF-1: Horen deze nummers bij deze leverancier?' });
        expect(kamer('secretariaat', kaart({ nieuweNummers: true, vraag: 'dubbel' })).bord[0].onderwerp).toContain('Stond deze factuur er al?');
    });
    it('klopt de factuur niet, dan staat Factuur & prijs vast bij de juiste agent', () => {
        const k = kamer('factuur-prijs', kaart({ stand: 'klopt_niet', punten: ['1 cent verschil'] }));
        expect(k.reviewer).toMatchObject({ status: 'vast', zin: '1 cent verschil' });
        expect(kamer('factuur-prijs', kaart({ stand: 'niet_gelezen' })).agents.find((a) => a.id === 'factuurlezer')!.status).toBe('vast');
    });
    it('Ontvangst: van klaarzetten tot het aantal verschillen', () => {
        expect(kamer('ontvangst', kaart({ magKlaar: false })).bord).toEqual([]);
        expect(kamer('ontvangst', kaart()).bord).toMatchObject([{ status: 'wacht_op_jou', onderwerp: expect.stringContaining('Klaarzetten om te tellen?') }]);
        expect(kamer('ontvangst', kaart({ telling: 'open' })).bord[0]).toMatchObject({ status: 'wacht_op_jou', onderwerp: 'Brouwerij Test VF-1: Wacht op uitpakken en tellen' });
        expect(kamer('ontvangst', kaart({ telling: 'open', verschillen: 2 })).bord[0].onderwerp).toContain('2 verschillen wachten');
        expect(kamer('ontvangst', kaart({ telling: 'geboekt' })).bord[0].status).toBe('klaar');
        /* Alles geteld: op echt hoort er dan geboekt te zijn. Kijkt het kantoor alleen mee, dan is het klaar. */
        expect(kamer('ontvangst', kaart({ telling: 'geteld', echt: true })).bord[0]).toMatchObject({ status: 'wacht_op_jou', onderwerp: expect.stringContaining('nog niet geboekt') });
        expect(kamer('ontvangst', kaart({ telling: 'geteld' })).bord[0].status).toBe('klaar');
        expect(kamer('ontvangst', kaart({ telling: 'geteld', verschillen: 1 })).bord[0].onderwerp).toContain('1 verschil wacht');
    });
    it('het voorstel voor het schap wacht één keer per levering, en staat op je lijst', () => {
        for (const o of [{ telling: 'geboekt', echt: true }, { telling: 'geteld' }] as const) expect(kamer('ontvangst', kaart({ ...o, schap: true })).bord).toMatchObject([{ status: 'wacht_op_jou', onderwerp: 'Brouwerij Test VF-1: Geteld. Mag dit naar het schap?' }]);
        for (const o of [{ verschillen: 1 }, { echt: true }, {}]) expect(factuurbord([kaart({ telling: 'geteld', schap: true, ...o })]).filter((r) => r.status === 'wacht_op_jou')).toHaveLength(1);
        const facturen = factuurbord([kaart({ telling: 'geboekt', schap: true })]);
        expect(bouwStand(leeg({ facturen })).penthouse.facturen).toBe(1);
        expect(kantoorTaken(leeg({ facturen }))).toMatchObject([{ soort: 'tellen', titel: 'Geteld. Mag dit naar het schap?', href: '/kantoor/besluiten' }]);
    });
    it('wat op jou wacht valt niet van een vol bord, en andere kettingen blijven staan', () => {
        const vol = Array.from({ length: 9 }, (_, i) => kaart({ id: `n${i}`, sinds: '2026-12-21T10:00:00Z' }));
        expect(kamer('secretariaat', ...vol, kaart({ vraag: 'dubbel' })).bord[0].status).toBe('wacht_op_jou');
        const vast = kamer('factuur-prijs', ...vol, kaart({ stand: 'niet_gelezen', punten: ['een scan'] }));
        expect([vast.bord[0].status, vast.lampje]).toEqual(['vast', 'vast']);
        const s = bouwStand(leeg({ facturen: factuurbord([kaart()]), ketens: [{ id: 'dk', soort: 'drank', titel: 'Drank', status: 'klaar', created_at: '2026-12-19T10:00:00Z' }] }));
        expect(s.kamers.find((x) => x.slug === 'factuur-prijs')!.bord.map((r) => r.id)).toEqual(['k:factuur-prijs:manager', 'dk']);
    });
    it('dezelfde factuur in twee mails: één keer tellen en één keer beslissen', () => {
        const twee = factuurbord([kaart({ telling: 'open' }), kaart({ id: 'k2', telling: 'open' }), kaart({ id: 'k3', dossierId: 'd3', telling: 'open' })]);
        expect(twee.filter((r) => r.kamer === 'ontvangst').map((r) => r.keten_id)).toEqual(['k', 'k3']);
        expect(twee.filter((r) => r.kamer === 'secretariaat')).toHaveLength(3);
        expect(factuurbord([kaart({ dossierId: null }), kaart({ id: 'k2', dossierId: null })]).filter((r) => r.kamer === 'ontvangst')).toHaveLength(2);
    });
    it('kon hij iets niet lezen, dan wacht dat op jou, net als op de besluitenlijst', () => {
        const mist = kaart({ stand: 'niet_gelezen', magKlaar: false, vraagjes: [{ vak: 'datum' }] as never });
        expect(kamer('factuur-prijs', mist)).toMatchObject({ bord: [{ status: 'wacht_op_jou', onderwerp: 'Brouwerij Test VF-1: Vul in wat ik niet kon lezen' }] });
        const taken = (k: Bordkaart) => kantoorTaken(leeg({ facturen: factuurbord([k]) })).filter((t) => t.titel.startsWith('Vul in'));
        expect(taken(mist)).toMatchObject([{ soort: 'factuur', titel: 'Vul in wat ik niet kon lezen', href: '/kantoor/besluiten' }]);
        /* Staat er eerst nog een andere vraag open, dan toont Besluiten die. */
        expect(taken({ ...mist, vraag: 'leverancier' })).toHaveLength(0);
    });
    it('dubbel: alleen klaar bij het Secretariaat', () => { expect(factuurbord([kaart({ stand: 'dubbel' })]).map((r) => r.kamer)).toEqual(['secretariaat']); });
});

describe('proefwerk in het hotel', () => {
    const keten = (id: string, o: Partial<Bronnen['ketens'][number]> = {}): Bronnen['ketens'][number] =>
        ({ id, soort: 'twijfel', titel: `Mail ${id}`, status: 'wacht_op_jou', created_at: '2026-12-20T10:00:00Z', proef: true, ...o });
    const kamer = (slug: string, b: Partial<Bronnen>) => bouwStand(leeg(b)).kamers.find((x) => x.slug === slug)!;
    const twintig = Array.from({ length: 20 }, (_, i) => keten(`p${i}`));

    it('proefwerk wacht niet op jou, en telt helemaal mee al past het niet op het bord', () => {
        const k = kamer('secretariaat', { ketens: twintig });
        expect(k.lampje).toBe('proef');
        expect(k.tel).toMatchObject({ proef: 20, wacht_op_jou: 0 });
        expect(k.bord).toHaveLength(8);
        expect(k.manager.status).toBe('klaar');
        expect(k.manager.zin).toBe('20 keer meegeoefend');
        expect(kamerzin(k)).toBe('Oefende mee · 20');
        expect(kamer('ontvangst', { ketens: [keten('d', { soort: 'drank' })] }).lampje).toBe('proef');
    });
    it('een echte vraag gaat voor, ook als hij ouder is dan een vol bord proefwerk', () => {
        const k = kamer('secretariaat', { ketens: [...twintig, keten('echt', { proef: false, created_at: '2026-12-01T10:00:00Z' })] });
        expect(k.lampje).toBe('wacht_op_jou');
        expect(k.bord[0].id).toBe('echt');
        expect(kamerzin(k)).toBe('Wacht op jou · 1');
    });
    it('een werkbon van een proefketting wacht ook niet op jou; een storing blijft een storing', () => {
        const bon = { id: 'b', keten_id: 'd', kamer: 'ontvangst', wie: 'manager', onderwerp: 'Bier', status: 'wacht_op_jou' as const, kosten_cents: null, fout: null, created_at: '2026-12-20T10:00:00Z' };
        expect(kamer('ontvangst', { ketens: [keten('d', { soort: 'drank' })], opdrachten: [bon] }).lampje).toBe('proef');
        expect(kamer('ontvangst', { ketens: [keten('d', { soort: 'drank', proef: false })], opdrachten: [bon] }).lampje).toBe('wacht_op_jou');
        expect(kamer('secretariaat', { ketens: [keten('f', { status: 'fout' })] }).lampje).toBe('vast');
    });
    it('het getal hoort bij het woord: wat loopt telt niet mee bij wat wacht', () => {
        const k = kamer('secretariaat', { ketens: [keten('a', { proef: false }), keten('b', { proef: false, status: 'bezig' }), keten('c')] });
        expect(kamerzin(k)).toBe('Wacht op jou · 1');
    });
    it('facturen die op jou wachten staan ook in het penthouse, elke factuur één keer', () => {
        const rij = (id: string, keten_id: string, kamer: string, status: 'wacht_op_jou' | 'klaar') => ({ id, keten_id, kamer, wie: 'manager', onderwerp: 'F', status, kosten_cents: null, fout: null, created_at: '2026-12-20T10:00:00Z' });
        const s = bouwStand(leeg({ facturen: [rij('1', 'x', 'secretariaat', 'wacht_op_jou'), rij('2', 'x', 'ontvangst', 'wacht_op_jou'), rij('3', 'y', 'secretariaat', 'klaar')] }));
        expect(s.penthouse.facturen).toBe(1);
        expect(voorJou(s.penthouse)).toEqual({ zin: '1 factuur voor jou', href: '/kantoor/besluiten' });
        expect(voorJou({ ...s.penthouse, facturen: 2, keuzes: [{ vraag: 'a', gekozen: null }, { vraag: 'b', gekozen: 'A' }] })).toEqual({ zin: '1 keuze en 2 facturen voor jou', href: '/kantoor/vandaag' });
        expect(voorJou(bouwStand(leeg()).penthouse)).toEqual({ zin: null, href: '/kantoor/vandaag' });
    });
    it('herkent de testfactuur, en niets anders', () => {
        expect(isTestwerk('Elings · TEST kantoor — factuur Elings (niet echt)')).toBe(true);
        for (const t of ['Brouwerij Test · Factuur 12', 'Testbrouwerij factuur', null]) expect(isTestwerk(t)).toBe(false);
    });
});

describe('stand van het hotel', () => {
    it('zwaarste status wint', () => {
        expect(zwaarste(['klaar', 'bezig', 'vrij'])).toBe('bezig');
        expect(zwaarste(['klaar', 'wacht_op_jou', 'vast'])).toBe('vast');
        expect(zwaarste([])).toBe('vrij');
    });
    it('fase 1 is open; fase 2 en 3 zijn gebouwd maar staan uit', () => {
        const s = bouwStand(leeg());
        expect(s.kamers.filter((k) => k.open).map((k) => k.slug)).toEqual(['secretariaat', 'onderhoud', 'factuur-prijs', 'ontvangst', 'bierkenner', 'studio', 'etalage']);
        expect(s.kamers.filter((k) => !k.open && k.gebouwd).map((k) => k.slug)).toEqual(['keuken', 'bestellen', 'cijfers', 'beeld', 'klant', 'ideeen']);
        expect(s.kamers.find((k) => k.slug === 'cijfers')!.manager.zin).toBe('Gebouwd, staat uit.');
    });
    it('een gebouwde kamer gaat open zodra er een klus op het bord staat', () => {
        const b = leeg();
        const s = bouwStand({ ...b, opdrachten: [{ id: 'o1', kamer: 'cijfers', wie: 'weekrapporteur', onderwerp: 'Weekrapport', status: 'klaar', keten_id: null, kosten_cents: 0, fout: null, created_at: NU.toISOString(), updated_at: NU.toISOString() } as never] });
        const c = s.kamers.find((k) => k.slug === 'cijfers')!;
        expect(c.open).toBe(true);
        expect(c.bord).toHaveLength(1);
    });
    it('het opdrachtenbord bepaalt de status van een poppetje', () => {
        const s = bouwStand(voorbeeldBronnen(NU));
        const bier = s.kamers.find((k) => k.slug === 'bierkenner')!;
        expect(bier.agents.find((a) => a.id === 'feitenzoeker')!.status).toBe('vast');
        expect(bier.agents.find((a) => a.id === 'smaakschrijver')!.status).toBe('bezig');
        expect(bier.lampje).toBe('vast');
        const ontvangst = s.kamers.find((k) => k.slug === 'ontvangst')!;
        expect(ontvangst.agents.find((a) => a.id === 'barcodekoppelaar')!.status).toBe('wacht_op_jou');
    });
    it('zonder bord: de drankketen staat op het bord van zijn kamers, de ontvangst wacht op jou', () => {
        const s = bouwStand(leeg({
            ketens: [{ id: 'k1', soort: 'drank', titel: 'Elings · F1', status: 'wacht_op_jou', created_at: '2026-12-20T05:00:00Z', plan: { review: { goed: true, punten: [] } } }],
            teUitpakken: 1,
        }));
        const fp = s.kamers.find((k) => k.slug === 'factuur-prijs')!;
        expect(fp.bord[0]).toMatchObject({ onderwerp: 'Elings · F1', status: 'klaar' });
        expect(fp.reviewer.status).toBe('klaar');
        const o = s.kamers.find((k) => k.slug === 'ontvangst')!;
        expect(o.bord[0].status).toBe('wacht_op_jou');
        expect(o.agents.find((a) => a.id === 'ontvangstboeker')!.status).toBe('wacht_op_jou');
    });
    it('een storing staat één keer in het gebouw: bij Onderhoud, niet bij elk team', () => {
        const s = bouwStand(leeg({ bolletjes: [{ taak: 'kantoor-drankketen', kleur: 'rood', reden: 'De laatste run mislukte.', laatsteRun: null }] }));
        expect(s.kamers.filter((k) => k.lampje === 'vast').map((k) => k.slug)).toEqual(['onderhoud']);
        expect(s.kamers.find((k) => k.slug === 'onderhoud')!.manager.zin).toBe('1 vaste taak loopt niet');
        expect(s.kamers.find((k) => k.slug === 'factuur-prijs')!.agents.find((a) => a.id === 'factuurlezer')).toMatchObject({ status: 'vrij', zin: 'Staat stil door een storing. Zie Onderhoud.' });
    });
    it('een kapotte koppeling maakt alleen Onderhoud rood, met de naam erbij', () => {
        const onderhoud = (o: Partial<Bronnen>) => { const s = bouwStand(leeg(o)); expect(s.kamers.filter((k) => k.lampje === 'vast').map((k) => k.slug)).toEqual(['onderhoud']); return s.kamers.find((k) => k.slug === 'onderhoud')!; };
        const rood = [{ taak: 'kantoor-lijst', kleur: 'rood' as const, reden: 'x', laatsteRun: null }];
        expect(onderhoud({ kapot: ['Proefkassa'] })).toMatchObject({ storing: 'Proefkassa werkt niet', manager: { zin: 'Proefkassa werkt niet', status: 'vast' } });
        expect(onderhoud({ kapot: ['Proefkassa', 'Proefpost'], bolletjes: rood }).storing).toBe('2 koppelingen werken niet, 1 vaste taak loopt niet');
        expect(bouwStand(leeg()).kamers.find((k) => k.slug === 'onderhoud')!.storing).toBeUndefined();
    });
    it('de kelder telt de bolletjes en wie vaak vastloopt', () => {
        const s = bouwStand(voorbeeldBronnen(NU));
        expect(s.kelder.bolletjes).toMatchObject({ groen: 5, oranje: 1, rood: 0 });
        expect(s.kelder.vaakAfgekeurd.map((x) => x.wie)).toContain('keurmeester');
        expect(s.penthouse.keuzes).toHaveLength(3);
    });
});

function nepBoek() {
    const rijen: (NieuweOpdracht & { eind?: string; fout?: string })[] = [];
    const boek: Boek = {
        open: async (o) => {
            const r: NieuweOpdracht & { eind?: string; fout?: string } = { ...o };
            rijen.push(r);
            return {
                klaar: async () => { r.eind = 'klaar'; },
                vast: async (fout) => { r.eind = 'vast'; r.fout = fout; },
                wachtOpJou: async () => { r.eind = 'wacht_op_jou'; },
            };
        },
    };
    return { boek, rijen };
}

describe('opdrachtenbord en Verdeler', () => {
    it('de Verdeler maakt een werkbon per kamer; de ontvangst wacht op jou', async () => {
        const { boek, rijen } = nepBoek();
        const n = await verdeel(boek, { orgId: 'o', ketenId: 'k', soort: 'drank', onderwerp: 'Elings' });
        expect(n).toBe(5);
        expect(rijen.map((r) => `${r.kamer}:${r.status}`)).toEqual([
            'factuur-prijs:bezig', 'bierkenner:wacht', 'studio:wacht', 'etalage:wacht', 'ontvangst:wacht_op_jou',
        ]);
    });
    it('metKlus zet een klus op klaar, of op vast met de fout', async () => {
        const { boek, rijen } = nepBoek();
        expect(await metKlus(boek, { orgId: 'o', kamer: 'studio', wie: 'belichter' }, async () => 7)).toBe(7);
        await expect(metKlus(boek, { orgId: 'o', kamer: 'studio', wie: 'belichter' }, async () => { throw new Error('boem'); })).rejects.toThrow('boem');
        expect(rijen.map((r) => r.eind)).toEqual(['klaar', 'vast']);
        expect(rijen[1].fout).toBe('boem');
    });
    it('geenBoek doet niets, en dbBoek breekt nooit als de tabel ontbreekt', async () => {
        await expect(metKlus(geenBoek, { orgId: 'o', kamer: 'x', wie: 'y' }, async () => 1)).resolves.toBe(1);
        const kapot = { from: () => ({ insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { message: 'relation "kantoor_opdrachten" does not exist' } }) }) }) }) };
        const boek = dbBoek(kapot as never);
        await expect(metKlus(boek, { orgId: 'o', kamer: 'x', wie: 'y' }, async () => 2)).resolves.toBe(2);
        const gooit = { from: () => { throw new Error('weg'); } };
        await expect(metKlus(dbBoek(gooit as never), { orgId: 'o', kamer: 'x', wie: 'y' }, async () => 3)).resolves.toBe(3);
    });
});

const regel = (naam: string, prijs: number | null, let_op: string[] = []): PlanRegel => ({
    regel: { naam } as PlanRegel['regel'], actie: 'nieuw', reden: '', productId: null, prijsVoorstelCents: prijs, let_op, ontbreekt: [],
});

describe('reviewers', () => {
    it('mooie prijzen', () => {
        expect([300, 325, 350, 375, 395, 425].every(isMooiePrijs)).toBe(true);
        expect([340, 362, 399].some(isMooiePrijs)).toBe(false);
    });
    it('Factuurkeurder: goed als alles klopt', () => {
        expect(factuurkeurder({ plan: [regel('A', 350), regel('B', 425)], verschilCents: 1, voorraadMutaties: 0, nieuwePaspoorten: [{ naam: 'B', barcode: null }] }).goed).toBe(true);
    });
    it('Factuurkeurder: keurt af bij verschil, voorraad, barcode, lelijke prijs en €5 zonder vlag', () => {
        const o = factuurkeurder({ plan: [regel('A', 362), regel('B', 550)], verschilCents: 40, voorraadMutaties: 1, nieuwePaspoorten: [{ naam: 'B', barcode: '871' }] });
        expect(o.goed).toBe(false);
        expect(o.punten.join(' ')).toMatch(/factuurtotaal/);
        expect(o.punten.join(' ')).toMatch(/voorraadmutatie/);
        expect(o.punten.join(' ')).toMatch(/barcodevak/);
        expect(o.punten.join(' ')).toMatch(/mooie prijs/);
        expect(o.punten.join(' ')).toMatch(/boven €5 zonder vlag/);
    });
    it('Lijstkeurder: stuurt schaduw en dubbel terug', () => {
        const k = (id: string, modus: 'echt' | 'schaduw') => ({ id, soort: 'drank', titel: id, modus, akkoord_niveau: 1, plan: {}, created_at: '2026-12-20T00:00:00Z' });
        const optie = [{ letter: 'A' as const, tekst: 'ja' }, { letter: 'B' as const, tekst: 'kijk' }, { letter: 'C' as const, tekst: 'later' }];
        const o = lijstkeurder({
            keuzes: [{ keten_id: 'a', positie: 1, vraag: 'A?', opties: optie }, { keten_id: 'b', positie: 2, vraag: 'B?', opties: optie }],
            kettingen: new Map([['a', k('a', 'echt')], ['b', k('b', 'schaduw')]]),
        });
        expect(o.terug).toEqual(['b']);
    });
    it('Ontvangstkeurder: voorraad zonder aftik, dubbele barcode, verschil zonder notitie', () => {
        const r = { naam: 'X', productId: 'p1', barcode: '1', afgetikt: true, ontvangen: 10, kapot: 1, gefactureerd: 12, afwijkingNotitie: null, voorraadMutatie: 9, mutatieBron: 'aftik' as const, verkoopbaar: false };
        const o = ontvangstkeurder([r, { ...r, naam: 'Y', productId: 'p2' }, { ...r, naam: 'Z', productId: 'p3', barcode: null, voorraadMutatie: 5, mutatieBron: 'factuur' as const }]);
        expect(o.goed).toBe(false);
        expect(o.punten.join(' ')).toMatch(/zonder jouw aftik/);
        expect(o.punten.join(' ')).toMatch(/hoort bij 2 producten/);
        expect(o.punten.join(' ')).toMatch(/zonder notitie/);
        expect(o.barcodeNogScannen).toEqual(['Z']);
        expect(o.creditnota).toEqual(['X', 'Y', 'Z']);
    });
    it('Paspoortkeurder: bron verplicht, geen Untappd, hooguit 15%, cijfer en allergenen alleen jij', () => {
        const o = paspoortkeurder({
            vakjes: {
                alcohol: { status: 'concept', waarde: 16, bron: { url: 'https://untappd.com/b/x' } },
                stijl: { status: 'concept', waarde: 'IPA', bron: null },
                inhoud_cl: { status: 'leeg', melding: 'niet gevonden' },
                smaaktekst: { status: 'concept', waarde: 'Fris en gezond' },
                allergenen: { status: 'concept', waarde: 'gluten', door: 'claude' },
            },
        });
        const t = o.punten.join(' ');
        expect(t).toMatch(/Untappd/);
        expect(t).toMatch(/stijl: heeft geen bronlink/);
        expect(t).toMatch(/16%/);
        expect(t).toMatch(/gezond/);
        expect(t).toMatch(/allergenenvak/);
        expect(t).not.toMatch(/inhoud_cl/);
    });
    it('Reparatiekeurder: tests, mappen, sleutels en de drie delen', () => {
        const goed = reparatiekeurder({ testsGroen: true, nieuweTests: 1, gewijzigdeBestanden: ['src/lib/mail/x.ts'], toegestaneMappen: ['src/lib/mail'], diff: '+const a = 1', prOpen: true, gemerged: false, beschrijving: 'Wat mis was: x. Wat veranderd is: y. Hoe te testen: z.' });
        expect(goed.goed).toBe(true);
        const fout = reparatiekeurder({ testsGroen: false, nieuweTests: 0, gewijzigdeBestanden: ['src/app/x.ts'], toegestaneMappen: ['src/lib/mail'], diff: '+drop table klanten;\n+const k = "sk-ant-api03-abcdefghijkl"', prOpen: true, gemerged: true, beschrijving: 'fix' });
        expect(fout.punten.length).toBe(7);
    });
});

it('een medewerker ziet de kamers, niet wat op de eigenaar wacht of wat het kost', async () => {
    const { bouwStand, voorMedewerker } = await import('./stand');
    const { voorbeeldBronnen } = await import('./voorbeeld');
    const s = bouwStand(voorbeeldBronnen()), m = voorMedewerker(s);
    expect(s.taken.length).toBeGreaterThan(0);
    expect(m.kamers.map((k) => [k.slug, k.open, k.lampje, k.tel, k.bord.length])).toEqual(s.kamers.map((k) => [k.slug, k.open, k.lampje, k.tel, k.bord.length]));
    expect(m.medewerker).toBe(true);
    expect([m.taken, m.nacht, m.penthouse.keuzes, m.penthouse.facturen, m.kelder.vandaagEur, m.kelder.perKetting]).toEqual([[], null, [], 0, null, []]);
});

it('naar een medewerker gaan geen namen, nummers, mailadressen, links of kosten mee', async () => {
    const { voorMedewerker } = await import('./stand');
    const toen = '2026-12-21T05:00:00Z';
    const op = (id: string, kamer: string, wie: string, status: 'wacht_op_jou' | 'vast' | 'klaar', fout: string | null = null) => ({ id, keten_id: null, kamer, wie, onderwerp: 'Proefgroothandel factuur PG-4471', status, kosten_cents: 37, fout, created_at: toen, mail: 'info@proefgroothandel.test' });
    const s = bouwStand(leeg({
        opdrachten: [op('a', 'factuur-prijs', 'manager', 'wacht_op_jou'), op('b', 'factuur-prijs', 'factuurlezer', 'vast', 'PG-4471 telt niet op'), op('c', 'studio', 'keurmeester', 'klaar')],
        facturen: [op('d', 'factuur-prijs', 'manager', 'wacht_op_jou')],
        ketens: [{ id: 'k', soort: 'drank', titel: 'Proefgroothandel factuur PG-4471', status: 'wacht_op_jou', created_at: toen, plan: { review: { goed: false, punten: ['PG-4471 mist een prijs'] } } }],
        paspoorten: [{ naam: 'Proefgroothandel tripel', vakjes: { stijl: { status: 'klaar' } }, updated_at: toen }],
        concepten: [{ soort: 'kaartje', titel: 'Proefgroothandel tripel', status: 'klaar', opmerkingen: 0, created_at: toen }],
    }));
    const uit = JSON.stringify(voorMedewerker(s));
    expect(JSON.stringify(s)).toContain('info@proefgroothandel.test');
    for (const geheim of ['Proefgroothandel', 'PG-4471', '@', '"href"', 'op jou']) expect(uit).not.toContain(geheim);
    expect([...uit.matchAll(/"kostenCents":(\d+)/g)].every((m) => m[1] === '0')).toBe(true);
    expect(uit).toContain('Opdracht: wacht op de eigenaar');
});

describe('niet te lezen of stil is niet "alles klaar"', () => {
    const slug = (s: ReturnType<typeof bouwStand>, k: string) => s.kamers.find((x) => x.slug === k)!;
    const klus = { id: 'a', keten_id: null, kamer: 'factuur-prijs', wie: 'manager', onderwerp: 'Proef', status: 'klaar' as const, kosten_cents: 0, fout: null, created_at: '2026-12-21T05:00:00Z' };
    it('staat iemand stil door een storing, dan zegt de kamer dat', () => {
        const k = slug(bouwStand(leeg({ opdrachten: [klus], bolletjes: [{ taak: 'kantoor-drankketen', kleur: 'rood', reden: 'x', laatsteRun: null }] })), 'factuur-prijs');
        expect(k).toMatchObject({ lampje: 'klaar', stil: true, manager: { zin: 'Staat deels stil' } });
        expect(kamerzin(k)).toBe('Staat deels stil');
        expect(kamerzin(slug(bouwStand(leeg({ opdrachten: [klus] })), 'factuur-prijs'))).toBe('Alles klaar');
    });
    it('zijn de vaste taken niet te lezen, dan zegt het team dat en niet "rustig"', () => {
        const s = bouwStand(leeg({ opdrachten: [klus], mist: ['de vaste taken'] }));
        expect(slug(s, 'factuur-prijs').agents.find((a) => a.id === 'factuurlezer')!.zin).toBe('Niet te lezen of dit liep.');
        expect([kamerzin(slug(s, 'factuur-prijs')), kamerzin(slug(s, 'onderhoud'))]).toEqual(['Niet alles was te lezen', 'Niet alles was te lezen']);
        expect(slug(s, 'onderhoud').manager.zin).toBe('Niet alles was te lezen');
        expect(slug(s, 'beeld').onbekend).toBeUndefined();
    });
    it('elke bron die kan ontbreken, hoort bij een kamer', async () => {
        const { MIST_RAAKT } = await import('./stand');
        const { readFileSync } = await import('node:fs');
        const bron = readFileSync(new URL('./bronnen.ts', import.meta.url), 'utf8');
        const namen = [...bron.matchAll(/(?:mist\.add\(|^ {8}(?:veilig\(.*|\}), (?:.*, )?)'([^']+)'\)/gm)].map((m) => m[1]);
        expect(namen.length).toBeGreaterThanOrEqual(8);
        for (const n of namen) expect(MIST_RAAKT[n], n).toBeDefined();
    });
});

describe('het pand', async () => {
    const { PAND_KAMERS } = await import('./pand');
    const { KAMERS } = await import('./register');
    it('elke kamer van fase 1 staat in het pand', () => {
        for (const k of KAMERS.filter((x) => x.fase === 1)) expect(PAND_KAMERS.some((p) => p.slug === k.slug)).toBe(true);
    });
});
