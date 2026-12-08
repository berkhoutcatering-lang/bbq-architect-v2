import { describe, expect, it } from 'vitest';
import type { MailFeiten } from './bericht';
import { beginStatus, isNogNietOpgehaald, planSync, type Bestaand } from './sync';

const NU = new Date('2026-12-08T08:00:00Z');
const dagenTerug = (n: number) => new Date(NU.getTime() - n * 86_400_000);
const mail = (o: Partial<MailFeiten> = {}): MailFeiten => ({
    gmailId: 'm', threadId: 't', messageId: null, references: null, vanNaam: null, vanEmail: 'jan@x.nl', afzenderEmail: 'jan@x.nl', aan: '', onderwerp: '',
    ontvangen: NU, stukje: '', labels: ['INBOX'], lijstUitschrijven: false, bijlagen: [], heeftPdf: false, ...o,
});

describe('beginStatus (eerste keer ophalen)', () => {
    const o = { nu: NU, antwoordVanMijInGesprek: false };
    it('alles van de laatste 3 dagen is open', () => {
        expect(beginStatus(mail({ ontvangen: dagenTerug(2.9) }), 'overig', o)).toBe('open');
    });
    it('oudere Overig is van vóór de start', () => {
        expect(beginStatus(mail({ ontvangen: dagenTerug(3.1) }), 'overig', o)).toBe('afgehandeld');
    });
    it('onbeantwoorde vraag van 10 dagen is open', () => {
        expect(beginStatus(mail({ ontvangen: dagenTerug(10) }), 'vragen', o)).toBe('open');
        expect(beginStatus(mail({ ontvangen: dagenTerug(10) }), 'aanvragen', o)).toBe('open');
    });
    it('beantwoorde vraag van 10 dagen is afgehandeld', () => {
        expect(beginStatus(mail({ ontvangen: dagenTerug(10) }), 'vragen', { nu: NU, antwoordVanMijInGesprek: true })).toBe('afgehandeld');
    });
    it('factuur van 10 dagen is open, van 15 dagen niet', () => {
        expect(beginStatus(mail({ ontvangen: dagenTerug(10) }), 'facturen', o)).toBe('open');
        expect(beginStatus(mail({ ontvangen: dagenTerug(15) }), 'facturen', o)).toBe('afgehandeld');
    });
    it('verstuurd is altijd afgehandeld', () => {
        expect(beginStatus(mail({ ontvangen: dagenTerug(0) }), 'verstuurd', o)).toBe('afgehandeld');
    });
});

describe('planSync (bijhouden)', () => {
    const rij = (o: Partial<Bestaand>): Bestaand => ({ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: '<a@x>', status: 'open', vanMij: false, ...o });

    it('voegt een nieuw bericht toe', () => {
        const p = planSync([{ soort: 'nieuw', gmailId: 'g2', threadId: 't2', labels: ['INBOX'] }], [], new Map([['g2', mail({ gmailId: 'g2', threadId: 't2' })]]));
        expect(p.toevoegen.map((f) => f.gmailId)).toEqual(['g2']);
    });
    it('voegt hetzelfde bericht niet twee keer toe (gmailId of Message-ID)', () => {
        const feiten = new Map([
            ['g1', mail({ gmailId: 'g1', threadId: 't1', messageId: '<a@x>' })],
            ['g3', mail({ gmailId: 'g3', threadId: 't3', messageId: '<a@x>' })],
            ['g4', mail({ gmailId: 'g4', threadId: 't4', messageId: '<b@x>' })],
            ['g5', mail({ gmailId: 'g5', threadId: 't5', messageId: '<b@x>' })],
        ]);
        const p = planSync(['g1', 'g3', 'g4', 'g5'].map((g) => ({ soort: 'nieuw' as const, gmailId: g, threadId: 't', labels: ['INBOX'] })), [rij({})], feiten);
        expect(p.toevoegen.map((f) => f.gmailId)).toEqual(['g4']);
    });
    it('eigen antwoord in het gesprek handelt de open mail af, heropent niets', () => {
        const p = planSync([{ soort: 'nieuw', gmailId: 'g9', threadId: 't1', labels: ['SENT'] }], [rij({})],
            new Map([['g9', mail({ gmailId: 'g9', threadId: 't1', labels: ['SENT'] })]]));
        expect(p.afhandelenGmail).toEqual(['r1']);
        expect(p.toevoegen.map((f) => f.gmailId)).toEqual(['g9']);
    });
    it('antwoord van de klant op een afgehandelde mail komt als nieuwe open mail binnen', () => {
        const p = planSync([{ soort: 'nieuw', gmailId: 'g9', threadId: 't1', labels: ['INBOX'] }], [rij({ status: 'afgehandeld' })],
            new Map([['g9', mail({ gmailId: 'g9', threadId: 't1' })]]));
        expect(p.toevoegen.map((f) => f.gmailId)).toEqual(['g9']);
        expect(p.afhandelenGmail).toEqual([]);
    });
    it('gearchiveerd in Gmail → afgehandeld', () => {
        const p = planSync([{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }], [rij({})], new Map());
        expect(p.afhandelenGmail).toEqual(['r1']);
    });
    it('alleen gelezen in Gmail verandert niets', () => {
        const p = planSync([{ soort: 'label_weg', gmailId: 'g1', labels: ['UNREAD'] }], [rij({})], new Map());
        expect(p).toEqual({ toevoegen: [], afhandelenGmail: [], alBeantwoord: [] });
    });
    it('archiveren van een al afgehandelde mail doet niets', () => {
        const p = planSync([{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }], [rij({ status: 'afgehandeld' })], new Map());
        expect(p.afhandelenGmail).toEqual([]);
    });
    it('"uit de inbox" in de historie, maar de mail staat er nu weer in (ongedaan gemaakt): niet afhandelen', () => {
        const p = planSync([{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }], [rij({})], new Map(), { nogInInbox: new Set(['g1']) });
        expect(p.afhandelenGmail).toEqual([]);
    });
    it('klant mailt en hij antwoordt in Gmail vóór de volgende ophaalronde: de mail komt als beantwoord binnen', () => {
        const feiten = new Map([
            ['in', mail({ gmailId: 'in', threadId: 'T', ontvangen: dagenTerug(0.5) })],
            ['uit', mail({ gmailId: 'uit', threadId: 'T', labels: ['SENT'], ontvangen: dagenTerug(0.4) })],
        ]);
        const p = planSync([{ soort: 'nieuw', gmailId: 'in', threadId: 'T', labels: ['INBOX'] }, { soort: 'nieuw', gmailId: 'uit', threadId: 'T', labels: ['SENT'] }], [], feiten);
        expect(p.toevoegen.map((f) => f.gmailId)).toEqual(['in', 'uit']);
        expect(p.alBeantwoord).toEqual(['in']);
    });
    it('antwoord van de klant ná zijn eigen bericht blijft open', () => {
        const feiten = new Map([
            ['uit', mail({ gmailId: 'uit', threadId: 'T', labels: ['SENT'], ontvangen: dagenTerug(0.5) })],
            ['in', mail({ gmailId: 'in', threadId: 'T', ontvangen: dagenTerug(0.4) })],
        ]);
        const p = planSync([{ soort: 'nieuw', gmailId: 'uit', threadId: 'T', labels: ['SENT'] }, { soort: 'nieuw', gmailId: 'in', threadId: 'T', labels: ['INBOX'] }], [], feiten);
        expect(p.alBeantwoord).toEqual([]);
    });
    it('een mail die bleef hangen tijdens het versturen sluit zodra zijn eigen antwoord in het gesprek staat', () => {
        const p = planSync([{ soort: 'nieuw', gmailId: 'g9', threadId: 't1', labels: ['SENT'] }], [rij({ status: 'bezig' })],
            new Map([['g9', mail({ gmailId: 'g9', threadId: 't1', labels: ['SENT'] })]]));
        expect(p.afhandelenGmail).toEqual(['r1']);
    });
    it('een bericht zonder feiten (weg in Gmail) wordt overgeslagen', () => {
        const p = planSync([{ soort: 'nieuw', gmailId: 'gx', threadId: 'tx', labels: ['INBOX'] }], [], new Map());
        expect(p.toevoegen).toEqual([]);
    });
});

describe('isNogNietOpgehaald (zoektreffers)', () => {
    const laatst = dagenTerug(0.1);
    it('in de inbox en nieuwer dan de laatste ophaalronde: nieuwe mail, niet als oud wegzetten', () => {
        expect(isNogNietOpgehaald(mail({ ontvangen: NU }), laatst)).toBe(true);
    });
    it('ouder dan de laatste ophaalronde: mag als "van vóór de start" bewaard worden', () => {
        expect(isNogNietOpgehaald(mail({ ontvangen: dagenTerug(20) }), laatst)).toBe(false);
    });
    it('gearchiveerd is nooit nieuwe mail', () => {
        expect(isNogNietOpgehaald(mail({ ontvangen: NU, labels: [] }), laatst)).toBe(false);
    });
    it('zelf verstuurd na de laatste ophaalronde: de ronde moet hem nog zien, want die sluit de vraag in dat gesprek', () => {
        expect(isNogNietOpgehaald(mail({ ontvangen: NU, labels: ['SENT'] }), laatst)).toBe(true);
        expect(isNogNietOpgehaald(mail({ ontvangen: NU, labels: ['SENT', 'INBOX'] }), laatst)).toBe(true);
    });
    it('zelf verstuurd vóór de laatste ophaalronde: mag gewoon bewaard worden', () => {
        expect(isNogNietOpgehaald(mail({ ontvangen: dagenTerug(20), labels: ['SENT'] }), laatst)).toBe(false);
    });
    it('nog nooit opgehaald: alles in de inbox is nieuw', () => {
        expect(isNogNietOpgehaald(mail({ ontvangen: dagenTerug(5) }), null)).toBe(true);
    });
});
