import { describe, expect, it } from 'vitest';
import type { MailFeiten } from './bericht';
import { isAanvraagformulier, isDienstAfzender, prioriteit, sorteerMetRegels, type SorteerContext } from './sorteer';

const mail = (o: Partial<MailFeiten> = {}): MailFeiten => ({
    gmailId: 'm', threadId: 't', messageId: null, references: null, vanNaam: null, vanEmail: 'jan@x.nl', afzenderEmail: o.vanEmail ?? 'jan@x.nl', aan: '', onderwerp: 'Vraag',
    ontvangen: new Date('2026-12-07T09:00:00Z'), stukje: '', labels: ['INBOX'], lijstUitschrijven: false, bijlagen: [], heeftPdf: false, ...o,
});
const ctx = (o: Partial<SorteerContext> = {}): SorteerContext => ({
    eigenRegel: null, isAanvraagformulier: false, openLeadZonderOfferte: false, openOfferte: false, gesprekOverOfferte: false, isLeverancier: false, ...o,
});
const pdf = { bijlagen: [{ deel: '1', naam: 'scan.pdf', soort: 'application/pdf' }], heeftPdf: true };

describe('sorteerMetRegels', () => {
    it('eigen verstuurde mail → verstuurd', () => {
        expect(sorteerMetRegels(mail({ labels: ['SENT'] }), ctx())?.map).toBe('verstuurd');
    });
    it('eigen keuze van Mathijs wint', () => {
        const r = sorteerMetRegels(mail({ lijstUitschrijven: true }), ctx({ eigenRegel: 'vragen' }));
        expect(r).toEqual({ map: 'vragen', reden: 'Zo zette je mail van deze afzender eerder' });
    });
    it('een mail van jou die niet aankwam → vragen, niet weggestopt in Overig', () => {
        const r = sorteerMetRegels(mail({ vanEmail: 'mailer-daemon@googlemail.com', onderwerp: 'Delivery Status Notification (Failure)' }), ctx());
        expect(r).toEqual({ map: 'vragen', reden: 'In Vragen omdat: een mail van jou is niet aangekomen' });
        expect(sorteerMetRegels(mail({ vanEmail: 'postmaster@outlook.com', onderwerp: 'Undeliverable: Offerte bruiloft' }), ctx())?.map).toBe('vragen');
        expect(sorteerMetRegels(mail({ vanEmail: 'bounces@mail.strato.nl', onderwerp: 'Mail delivery failed: returning message to sender' }), ctx())?.map).toBe('vragen');
    });
    it('een gewone melding van een dienst blijft in Overig, ook met "delivery" in het onderwerp', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'no-reply@postnl.nl', onderwerp: 'Your delivery is on its way' }), ctx())?.map).toBe('overig');
    });
    it('aanvraagformulier → aanvragen', () => {
        expect(sorteerMetRegels(mail(), ctx({ isAanvraagformulier: true }))?.map).toBe('aanvragen');
    });
    it('open aanvraag zonder offerte → aanvragen', () => {
        expect(sorteerMetRegels(mail(), ctx({ openLeadZonderOfferte: true }))?.map).toBe('aanvragen');
    });
    it('open offerte → offertes', () => {
        expect(sorteerMetRegels(mail(), ctx({ openOfferte: true }))?.map).toBe('offertes');
        expect(sorteerMetRegels(mail(), ctx({ gesprekOverOfferte: true }))?.map).toBe('offertes');
    });
    it('pdf van een leverancier → facturen', () => {
        const r = sorteerMetRegels(mail(pdf), ctx({ isLeverancier: true }));
        expect(r).toEqual({ map: 'facturen', reden: 'In Facturen omdat: pdf van een bekende leverancier' });
    });
    it('pdf met factuur in de naam → facturen', () => {
        expect(sorteerMetRegels(mail({ ...pdf, onderwerp: 'Uw factuur december' }), ctx())?.map).toBe('facturen');
        expect(sorteerMetRegels(mail({ bijlagen: [{ deel: '1', naam: 'Invoice-123.pdf', soort: 'application/pdf' }], heeftPdf: true }), ctx())?.map).toBe('facturen');
    });
    it('factuur van een noreply-adres gaat naar facturen, niet naar overig', () => {
        expect(sorteerMetRegels(mail({ ...pdf, vanEmail: 'noreply@sligro.nl', onderwerp: 'Factuur 2026-1234' }), ctx())?.map).toBe('facturen');
    });
    it('pdf zonder factuur-kenmerk is geen factuur', () => {
        expect(sorteerMetRegels(mail(pdf), ctx())).toBeNull();
    });
    it('nieuwsbrief, dienst of reclame → overig', () => {
        expect(sorteerMetRegels(mail({ lijstUitschrijven: true }), ctx())?.map).toBe('overig');
        expect(sorteerMetRegels(mail({ vanEmail: 'notifications@github.com' }), ctx())?.map).toBe('overig');
        expect(sorteerMetRegels(mail({ labels: ['INBOX', 'CATEGORY_PROMOTIONS'] }), ctx())?.map).toBe('overig');
    });
    it('een aanvraag gaat voor een nieuwsbrief-kop', () => {
        expect(sorteerMetRegels(mail({ lijstUitschrijven: true }), ctx({ openLeadZonderOfferte: true }))?.map).toBe('aanvragen');
    });
    it('gewone klantvraag → laat de AI kiezen', () => {
        expect(sorteerMetRegels(mail(), ctx())).toBeNull();
    });
});

describe('isDienstAfzender', () => {
    it.each(['noreply@x.nl', 'no-reply@x.nl', 'notifications@github.com', 'mailer@vercel.com', 'x@accounts.google.com', 'info@strato.nl'])('%s is een dienst', (a) => {
        expect(isDienstAfzender(a)).toBe(true);
    });
    it('een klant is geen dienst', () => {
        expect(isDienstAfzender('jan@gmail.com')).toBe(false);
    });
});

describe('prioriteit', () => {
    it('aanvragen eerst, dan facturen, vragen, offertes', () => {
        expect([prioriteit('aanvragen'), prioriteit('facturen'), prioriteit('vragen'), prioriteit('offertes'), prioriteit('overig')]).toEqual([1, 2, 3, 4, 9]);
    });
});

describe('antwoordadres en echte afzender', () => {
    it('contactformulier: afzender is een no-reply, antwoordadres is een mens → niet naar Overig', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'sanne@voorbeeld.nl', afzenderEmail: 'noreply@mijnsite.nl' }), ctx())).toBeNull();
    });
    it('melding van een bekende dienst blijft Overig, ook met een antwoordadres', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'support@bedrijf.nl', afzenderEmail: 'notifications@github.com' }), ctx())?.map).toBe('overig');
    });
});

describe('isAanvraagformulier', () => {
    const eigen = 'noreply@hop-bites.nl';
    it('onderwerp van het formulier en onze eigen afzender, ook al is het antwoordadres van de klant', () => {
        expect(isAanvraagformulier({ onderwerp: 'Nieuwe aanvraag van Sanne de Vries — 14 juni', afzenderEmail: eigen }, eigen)).toBe(true);
    });
    it('iemand anders met hetzelfde onderwerp telt niet', () => {
        expect(isAanvraagformulier({ onderwerp: 'Nieuwe aanvraag van Sanne', afzenderEmail: 'iemand@anders.nl' }, eigen)).toBe(false);
    });
    it('ander onderwerp telt niet', () => {
        expect(isAanvraagformulier({ onderwerp: 'Re: Nieuwe aanvraag van Sanne', afzenderEmail: eigen }, eigen)).toBe(false);
    });
    it('zonder ingestelde eigen afzender beslist het onderwerp', () => {
        expect(isAanvraagformulier({ onderwerp: 'Nieuwe aanvraag van Sanne', afzenderEmail: 'x@y.nl' }, '')).toBe(true);
    });
});
