import { describe, expect, it } from 'vitest';
import { cellen } from '../gebouw';
import { RUIMTES } from '../ruimtes';
import { bordVan, inBeeld, isDeur, personen, teamsVan } from '../team';
import { factuurbord, type Bordkaart } from './factuurbord';
import { GEBOUWD, KAMERS } from './register';
import { bouwStand, type Bronnen } from './stand';
import { TECHNIEK, alsTitel, gewoon, heeftMail } from './taal';
import { voorbeeldBronnen } from './voorbeeld';

const NU = new Date('2027-01-05T07:30:00Z'), T = '2027-01-05T06:00:00Z';
const kaart = (o: Partial<Bordkaart>): Bordkaart => ({
    id: 'f', dossierId: null, afzender: 'boekhouding@proef.test', factuurnummer: 'VF-1', datum: null, totaalCents: null, credit: false, stand: 'klopt', punten: [], leverancier: null, vraag: 'leverancier', vraagtekst: null, vraagjes: [],
    zelfInvoeren: false, magKlaar: false, nummers: { kvk: null, btw: null, iban: null }, regels: [], sinds: T, telling: null, verschillen: 0, ...o,
});
const bon = (wie: string, fout: string | null, kamer = 'bierkenner') => ({ id: `${kamer}${wie}`, keten_id: null, kamer, wie, onderwerp: 'post@proef.test · Proefbier', status: 'vast' as const, kosten_cents: null, fout, created_at: T });
/** Alles wat er mis kan gaan tegelijk. */
const lelijk: Bronnen = {
    ...voorbeeldBronnen(NU),
    opdrachten: [bon('feitenzoeker', 'GEMINI_API_KEY ontbreekt'), bon('smaakschrijver', 'TypeError: fetch failed'), bon('manager', null), bon('pusher', 'VAPID-sleutels ontbreken', 'secretariaat')],
    ketens: [{ id: 'k', soort: 'twijfel', titel: 'info@proef.test · Vraag over bier', status: 'wacht_op_jou', created_at: T }],
    bolletjes: [
        { taak: 'kantoor-lijst', kleur: 'rood', reden: 'De laatste run mislukte.', laatsteRun: T }, { taak: 'kantoor-receptie', kleur: 'oranje', reden: 'VAPID-sleutels ontbreken', laatsteRun: T },
        { taak: 'onderhoud', kleur: 'oranje', reden: 'Eén geplande run gemist.', laatsteRun: T },
    ],
    facturen: factuurbord([kaart({}), kaart({ id: 'g', stand: 'klopt_niet', vraag: null, punten: ['HTTP 500'] })]),
};

describe('geen techniek op het scherm', () => {
    it('zet sleutelnamen, foutcodes en logboektaal om; een gewone zin blijft staan', () => {
        expect(gewoon('VAPID-sleutels ontbreken')).toBe('Meldingen naar je telefoon staan uit. Aanzetten kan in de instellingen van Vercel.');
        expect(gewoon('4 geplande runs gemist.')).toBe('Is 4 keer niet gestart.');
        for (const t of ['SUPABASE_URL ontbreekt', 'TypeError: x', 'PGRST202', 'ECONNRESET', 'HTTP 500', '{"a":1}', 'timeout']) expect(gewoon(t)).toBe('Er ging technisch iets mis. De uitleg staat bij Onderhoud.');
        for (const t of ['De factuur telt niet op.', 'Alcohol niet op de site van de brouwer', 'Factuur 512 van Proefhuis', 'BTW klopt niet', 'IPA 33 cl']) expect(gewoon(t)).toBe(t);
    });
    it('een naam of factuurnummer dat op een code lijkt, blijft gewoon staan', () => {
        for (const t of ['ELINGS 20261234', 'EUROMA F-12', 'INV_2026_0012 telt niet op', 'Trial and Error IPA', 'ESPRESSO Stout', 'EDELWEISS Hefe']) expect(gewoon(t)).toBe(t);
        const s = bouwStand({ ...voorbeeldBronnen(NU), opdrachten: [{ ...bon('manager', null), onderwerp: 'ACME_BREW Error: het bier' }], facturen: factuurbord([kaart({ leverancier: 'ACME_BREW', stand: 'klopt_niet', vraag: null, punten: ['HTTP 500'] })]) });
        expect(s.kamers.find((k) => k.slug === 'bierkenner')!.bord[0].onderwerp).toBe('ACME_BREW Error: het bier');
        /* De naam blijft leesbaar, alleen de reden wordt vertaald. */
        expect(s.kamers.find((k) => k.slug === 'factuur-prijs')!.bord.map((r) => r.onderwerp)).toContain('ACME_BREW VF-1: Er ging technisch iets mis. De uitleg staat bij Onderhoud.');
    });
    it('een mailadres is nooit een titel', () => {
        expect(alsTitel('info@proef.test · Factuur 12')).toBe('Onbekende afzender · Factuur 12');
        expect(alsTitel('Mail van jan@proef.test')).toBe('Mail van onbekende afzender');
        const [r] = factuurbord([kaart({})]);
        expect([r.onderwerp, r.mail]).toEqual(['Onbekende afzender VF-1', 'boekhouding@proef.test']);
        expect(factuurbord([kaart({ leverancier: 'Proefhuis' })])[0]).not.toHaveProperty('mail');
    });
    it('geen enkele kamer toont een sleutelnaam, foutcode of mailadres als titel', () => {
        for (const b of [lelijk, voorbeeldBronnen(NU)]) {
            const s = bouwStand(b);
            const teksten = [
                ...s.kamers.flatMap((k) => [k.manager.zin, k.reviewer.zin, ...k.agents.map((a) => a.zin), ...k.bord.map((r) => r.onderwerp)]), ...s.taken.map((t) => t.titel),
                ...cellen({ soort: 'werk', vandaag: '2027-01-05', nu: [], rand: [], kamers: s.kamers, planning: [], aiVandaagEur: 1 }).map((c) => c.beeld.zin),
                ...KAMERS.flatMap((k) => [k.naam, k.reviewer.naam, ...k.agents.flatMap((a) => [a.naam, a.klus])]), ...Object.values(GEBOUWD), ...RUIMTES.flatMap((r) => [r.naam, r.doet, r.jij]),
            ].filter((t): t is string => !!t);
            expect(teksten.length).toBeGreaterThan(150);
            expect(teksten.filter((t) => TECHNIEK.test(t) || heeftMail(t) || /\bhotel\b|VAPID|\bconcept|ketting\b|pull request|\bcode\b|\brun\b/i.test(t))).toEqual([]);
        }
    });
});

describe('beeld klopt met tekst', () => {
    const s = bouwStand(lelijk);
    it('wie jou nodig heeft staat vooraan; een team dat uit staat is er niet', () => {
        const ontvangst = teamsVan(RUIMTES.find((r) => r.id === 'ontvangst')!), st = bouwStand(voorbeeldBronnen(NU)).kamers;
        expect(inBeeld(ontvangst, st)[0].stand?.status).toBe('wacht_op_jou');
        expect(inBeeld(teamsVan(RUIMTES.find((r) => r.id === 'keuken')!), st)).toEqual([]);
        expect(inBeeld(ontvangst, null)).toEqual([]);
    });
    it('binnen een team heeft iedereen een ander gezicht', () => {
        for (const k of KAMERS) { const g = personen(k, null).map((p) => p.gezicht); expect(new Set(g).size).toBe(g.length); }
    });
    it('elke regel op het bord heeft een deur, behalve bij Ideeën', () => {
        for (const r of RUIMTES) for (const rij of bordVan(teamsVan(r), s.kamers)) expect(rij.href, `${rij.team}: ${rij.onderwerp}`).toMatch(/^\//);
    });
    it('een scherm dat uit staat is geen deur', () => {
        const uit = { verborgen: ['/bonnen'], isPlatformAdmin: false };
        expect([isDeur('/bonnen', uit), isDeur('/bonnen', { ...uit, verborgen: [] }), isDeur('/kantoor/besluiten', uit)]).toEqual([false, true, true]);
    });
});
