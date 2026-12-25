import { describe, expect, it } from 'vitest';
import { aanvraagMail, aanvraagTaak, aanvragen, geleden, offerteRegels, offerteVoorzet, openLeads, telAanmeldingen, type AanvraagMail, type LeadRij } from './aanvragen';

const VANDAAG = '2026-12-28';
const lead = (over: Partial<LeadRij> = {}): LeadRij => ({
    id: 1, naam: 'Proefklant', email: 'proef@voorbeeld.test', telefoon: null, event_datum: '2027-02-13', gasten: 40, locatie: 'Proefdorp', event_type: 'Verjaardag',
    budget_indicatie: null, bericht: null, status: 'nieuw', offerte_id: null, client_naam: null, menu_prijs_indicatie: null, created_at: '2026-12-25T09:00:00Z', updated_at: '2026-12-25T09:00:00Z', ...over,
});
const mail = (over: Partial<AanvraagMail> = {}): AanvraagMail => ({ id: 'm1', lead_id: 1, van_naam: 'Proefklant', van_email: 'proef@voorbeeld.test', onderwerp: 'Barbecue', stukje: null, ontvangen_at: '2026-12-25T09:01:00Z', status: 'open', afgehandeld_hoe: null, ...over });

describe('welke aanvragen staan open', () => {
    it('niet als er een offerte is, of als hij gewonnen of verloren is', () => {
        expect(openLeads([lead({ offerte_id: 3 }), lead({ id: 2, status: 'verloren' }), lead({ id: 3, status: 'gewonnen' })], VANDAAG)).toEqual({ open: [], voorbij: 0 });
    });
    it('dezelfde klant twee keer voor dezelfde dag is er één, een andere dag niet', () => {
        const r = openLeads([lead(), lead({ id: 2, email: 'PROEF@voorbeeld.test ', created_at: '2026-12-26T09:00:00Z' }), lead({ id: 3, event_datum: '2027-03-06' })], VANDAAG);
        expect(r.open.map((l) => l.id)).toEqual([2, 3]);
    });
    it('twee aanvragen zonder mailadres blijven twee aanvragen', () => {
        expect(openLeads([lead({ email: null }), lead({ id: 2, email: null })], VANDAAG).open).toHaveLength(2);
    });
    it('een datum die voorbij is telt apart; vandaag nog niet', () => {
        expect(openLeads([lead({ event_datum: '2026-12-27' }), lead({ id: 2, event_datum: VANDAAG })], VANDAAG)).toMatchObject({ open: [{ id: 2 }], voorbij: 1 });
    });
});

describe('wat er klaarligt', () => {
    const een = (l: LeadRij, m: AanvraagMail[] = []) => aanvragen([l], m, new Map(), VANDAAG).rijen[0];
    it('een geschreven antwoord wijst naar de mail', () => {
        expect(een(lead(), [mail({ concept: true })])).toMatchObject({ stand: 'antwoord', href: '/mailbox?mail=m1', wat: 'Verjaardag, 40 personen, zaterdag 13 februari, Proefdorp', sinds: 'Wacht al 3 dagen' });
        expect(een(lead(), [mail()])).toMatchObject({ stand: 'mail', href: '/mailbox?mail=m1' });
    });
    it('zonder mail: een kort bericht, bellen, of niets', () => {
        expect(een(lead())).toMatchObject({ stand: 'vragen', href: '/mailbox?aanvraag=1' });
        expect(een(lead({ email: ' ', telefoon: '0612345678' }))).toMatchObject({ stand: 'bellen', href: null, telefoon: '0612345678' });
        expect(een(lead({ email: null }))).toMatchObject({ stand: 'niets' });
    });
    it('al beantwoord staat onderaan, tot er een nieuwe mail komt', () => {
        const klaar = mail({ status: 'afgehandeld', afgehandeld_hoe: 'verstuurd' });
        const r = aanvragen([lead(), lead({ id: 2, email: 'ander@voorbeeld.test', event_datum: null })], [klaar], new Map(), VANDAAG).rijen;
        expect(r.map((x) => [x.leadId, x.stand])).toEqual([[2, 'vragen'], [1, 'beantwoord']]);
        expect(een(lead(), [klaar, mail({ id: 'm2', ontvangen_at: '2026-12-27T10:00:00Z' })])).toMatchObject({ stand: 'mail', href: '/mailbox?mail=m2' });
    });
    it('na een antwoord op de nieuwste mail wachten de oudere mails niet meer', () => {
        const oud = mail({ id: 'm0', ontvangen_at: '2026-12-25T09:00:00Z' }), nieuw = mail({ id: 'm9', ontvangen_at: '2026-12-26T09:00:00Z', status: 'afgehandeld', afgehandeld_hoe: 'verstuurd' });
        expect(een(lead(), [oud, nieuw])).toMatchObject({ stand: 'beantwoord', sinds: 'Beantwoord, wacht op de klant', href: null });
        expect(een(lead(), [oud, { ...nieuw, afgehandeld_hoe: 'gmail' }])).toMatchObject({ stand: 'beantwoord', sinds: 'Door jou afgehandeld in de mail' });
        expect(een(lead(), [oud, { ...nieuw, afgehandeld_hoe: 'voor_start' }])).toMatchObject({ stand: 'mail', href: '/mailbox?mail=m0' });
    });
    it('al gebeld: pas weer in beeld als de klant daarna mailt', () => {
        const gebeld = lead({ status: 'in_gesprek', updated_at: '2026-12-26T12:00:00Z' });
        expect(een(gebeld, [mail()]).stand).toBe('beantwoord');
        expect(een(gebeld, [mail({ ontvangen_at: '2026-12-26T13:00:00Z' })]).stand).toBe('mail');
    });
    it('een weggelegde aanvraag komt niet via zijn mail terug, een nieuwe vraag van dezelfde klant wel', () => {
        const weg = lead({ status: 'verloren', updated_at: '2026-12-26T12:00:00Z' });
        expect(aanvragen([weg], [mail(), mail({ id: 'm2', lead_id: null })], new Map(), VANDAAG).rijen).toEqual([]);
        expect(aanvragen([weg], [mail(), mail({ id: 'm3', ontvangen_at: '2026-12-27T08:00:00Z' })], new Map(), VANDAAG).rijen.map((r) => r.id)).toEqual(['mail-m3']);
    });
    it('drie mails van dezelfde afzender is één aanvraag', () => {
        const m = (id: string, uur: number, over: Partial<AanvraagMail> = {}) => mail({ id, lead_id: null, ontvangen_at: `2026-12-27T0${uur}:00:00Z`, ...over });
        expect(aanvragen([], [m('a', 1), m('b', 3), m('c', 2)], new Map(), VANDAAG).rijen.map((r) => r.id)).toEqual(['mail-b']);
        expect(aanvragen([], [m('a', 1), m('b', 3, { status: 'afgehandeld', afgehandeld_hoe: 'verstuurd' })], new Map(), VANDAAG).rijen).toEqual([]);
    });
    it('een oude mail van een vaste klant hoort niet bij een nieuwe aanvraag', () => {
        expect(een(lead(), [mail({ lead_id: null, ontvangen_at: '2026-11-01T10:00:00Z', status: 'afgehandeld', afgehandeld_hoe: 'verstuurd' })]).stand).toBe('vragen');
    });
    it('een aanvraag die alleen in de mail staat, staat er ook', () => {
        const r = aanvragen([], [mail({ lead_id: null, concept: true }), mail({ id: 'm3', status: 'afgehandeld', afgehandeld_hoe: 'klaar' })], new Map(), VANDAAG).rijen;
        expect(r).toHaveLength(1);
        expect(r[0]).toMatchObject({ leadId: null, stand: 'antwoord', wat: 'Barbecue' });
    });
    it('zegt wat er die dag al staat en wat er ontbreekt', () => {
        const druk = new Map([['2027-02-13', { events: ['Bruiloft, 80 personen'], bestellingen: 2 }]]);
        expect(aanvragen([lead()], [], druk, VANDAAG).rijen[0]).toMatchObject({ dag: 'Op zaterdag 13 februari staat al: Bruiloft, 80 personen, 2 bestellingen om klaar te zetten.', dagVol: true, ontbreekt: [] });
        expect(een(lead())).toMatchObject({ dag: 'Op zaterdag 13 februari staat nog niets gepland.', dagVol: false });
        expect(een(lead({ event_datum: null, gasten: null, locatie: null }))).toMatchObject({ dag: null, ontbreekt: ['de datum', 'het aantal personen', 'de plek'] });
    });
    it('een datum ver weg krijgt het jaartal', () => {
        expect(een(lead({ event_datum: '2027-08-14' })).wat).toContain('14 augustus 2027');
    });
});

describe('het bericht met vragen', () => {
    it('vraagt alleen wat we niet weten en belooft niets', () => {
        const m = aanvraagMail(lead({ locatie: null }), 'Mathijs', VANDAAG);
        expect(m.onderwerp).toBe('Je aanvraag: verjaardag op zaterdag 13 februari');
        expect(m.tekst).toContain('1. Waar is het?\n2. Hoe laat willen jullie eten?\n3. Is er iemand met een allergie');
        expect(m.tekst).not.toMatch(/€|beschikbaar|vrij|kunnen wij/);
        expect(m.tekst.endsWith('Groet,\nMathijs')).toBe(true);
    });
    it('naar een allergie vragen we altijd, ook als de klant al iets over het eten schreef', () => {
        expect(aanvraagMail(lead({ bericht: 'Er zijn vier vegetariërs bij' }), 'M', VANDAAG).tekst).toContain('naast wat je al schreef nog een allergie');
    });
});

it('de offertemaker krijgt precies wat de klant opgaf', () => {
    expect(offerteVoorzet(lead({ budget_indicatie: '€ 25', bericht: 'Graag buiten' }))).toEqual({ clientName: 'Proefklant', clientAddress: 'Proefdorp', eventDate: '2027-02-13', gasten: 40, vegaCount: 0, gangen: {}, prompt: 'Verjaardag · budget € 25 · Graag buiten' });
});

it('offertes: concept, wacht, en verlopen', () => {
    const o = (over: object) => ({ id: 1, nummer: 'O-1', client_naam: 'Proefklant', status: 'verzonden', datum: '2026-12-01', geldig_tot: '2026-12-31', ...over });
    expect(offerteRegels([o({}), o({ id: 2, geldig_tot: '2026-12-15' }), o({ id: 3, status: 'concept' }), o({ id: 4, status: 'geaccepteerd' }), o({ id: 5, datum: 'onbekend', geldig_tot: null })], VANDAAG).map((r) => [r.id, r.zin, r.let])).toEqual([
        [1, 'Offerte van dinsdag 1 december, nog geen antwoord', false], [2, 'Offerte van dinsdag 1 december is verlopen zonder antwoord', true], [3, 'Concept, nog niet verstuurd', false], [5, 'Offerte, nog geen antwoord', false],
    ]);
});

it('de regel op de voordeur telt alleen wat nog geen antwoord kreeg', () => {
    expect(aanvraagTaak([lead({ status: 'in_gesprek' })], [], VANDAAG)).toBeNull();
    expect(aanvraagTaak([lead()], [], VANDAAG)).toMatchObject({ titel: '1 aanvraag wacht op antwoord', onder: 'Proefklant', rand: 'Aanvragen', ruimte: 'klant' });
    expect(aanvraagTaak([lead(), lead({ id: 2, naam: 'Ander', email: 'a@voorbeeld.test' }), lead({ id: 3, naam: 'Derde', email: 'd@voorbeeld.test' })], [], VANDAAG)).toMatchObject({ titel: '3 aanvragen wachten op antwoord', onder: 'Proefklant en 2 anderen' });
});

it('hoe lang iets wacht', () => {
    expect(['2026-12-28T08:00:00Z', '2026-12-27', '2026-12-20', '2026-11-01'].map((d) => geleden(d, VANDAAG))).toEqual(['Vandaag binnengekomen', 'Gisteren binnengekomen', 'Wacht al 8 dagen', 'Wacht al 8 weken']);
});

describe('een aanmelding is geen aanvraag', () => {
    const aanmelding = (over: Partial<LeadRij> = {}) => lead({
        naam: 'Aanmelding afhaalmoment', event_type: 'Aanmelding + specials', event_datum: null, gasten: null, locatie: null,
        bericht: 'AANMELDING — GEEN AANVRAAG Deze persoon heeft alleen een e-mailadres achtergelaten.', ...over,
    });
    it('wacht niet op antwoord en telt niet mee op de voordeur', () => {
        expect(openLeads([aanmelding()], VANDAAG).open).toEqual([]);
        expect(aanvragen([aanmelding(), lead({ id: 2, email: 'ander@voorbeeld.test' })], [], new Map(), VANDAAG).rijen.map((r) => r.leadId)).toEqual([2]);
        expect(aanvraagTaak([aanmelding()], [], VANDAAG)).toBeNull();
    });
    it('wordt apart geteld, zolang hij open staat', () => {
        expect(telAanmeldingen([aanmelding(), aanmelding({ id: 2, status: 'verloren' }), lead({ id: 3 })])).toBe(1);
    });
    it('de melding die de website er zelf bij stuurt, komt niet als mail terug', () => {
        expect(aanvragen([aanmelding()], [mail({ onderwerp: 'Nieuwe aanvraag van Aanmelding afhaalmoment' })], new Map(), VANDAAG).rijen).toEqual([]);
        expect(aanvragen([aanmelding()], [mail({ lead_id: null, onderwerp: 'Nieuwe aanvraag van Aanmelding afhaalmoment' })], new Map(), VANDAAG).rijen).toEqual([]);
    });
    it('mailt dezelfde persoon later een echte vraag, dan staat die mail er wel', () => {
        const r = aanvragen([aanmelding()], [mail({ onderwerp: 'Barbecue voor 40', ontvangen_at: '2026-12-27T10:00:00Z' })], new Map(), VANDAAG).rijen;
        expect(r).toMatchObject([{ id: 'mail-m1', leadId: null, wat: 'Barbecue voor 40' }]);
    });
});

it('telt de dagen in onze tijd: vlak na middernacht binnengekomen is vandaag', () => {
    expect(geleden('2026-12-27T23:30:00Z', VANDAAG)).toBe('Vandaag binnengekomen');
});
