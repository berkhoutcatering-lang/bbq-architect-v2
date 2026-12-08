import { describe, expect, it } from 'vitest';
import type { MailFeiten } from './bericht';
import { isAanvraagformulier, isDienstAfzender, isEigenAdres, prioriteit, sorteerMetRegels, type SorteerContext } from './sorteer';

const mail = (o: Partial<MailFeiten> = {}): MailFeiten => ({
    gmailId: 'm', threadId: 't', messageId: null, references: null, vanNaam: null, vanEmail: 'jan@x.nl', afzenderEmail: o.vanEmail ?? 'jan@x.nl', aan: '', onderwerp: 'Vraag',
    ontvangen: new Date('2026-12-07T09:00:00Z'), stukje: '', labels: ['INBOX'], lijstUitschrijven: false, bijlagen: [], heeftPdf: false, ...o,
});
const ctx = (o: Partial<SorteerContext> = {}): SorteerContext => ({
    eigenRegel: null, isAanvraagformulier: false, vanJezelf: false, vanEigenSite: false, openLeadZonderOfferte: false, openOfferte: false, gesprekOverOfferte: false, isLeverancier: false, ...o,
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

/* Aangescherpt na de eerste echte ophaalronde (8 december 2026): elk geval hieronder stond toen in het verkeerde mapje. */
describe('mail van je eigen site', () => {
    const SITE = { vanJezelf: true, vanEigenSite: true };
    const kopie = { map: 'overig', reden: 'In Overig omdat: kopie van een bevestiging van je eigen site (een antwoord zou naar jezelf gaan)' };
    it('een klantbevestiging die bij jezelf uitkomt → overig, ook als er op je eigen adres een testaanvraag openstaat', () => {
        /* De site zet zijn adres als antwoordadres: afzender en antwoordadres verschillen. */
        const kerst = mail({ vanEmail: 'berkhout.catering@gmail.com', afzenderEmail: 'info@hopbites.nl', onderwerp: 'Je Kerst-Box-bestelling staat vast' });
        expect(sorteerMetRegels(kerst, ctx({ ...SITE, openLeadZonderOfferte: true, openOfferte: true }))).toEqual(kopie);
    });
    it('"Aanvraag ontvangen" heeft geen apart antwoordadres, maar is ook een bevestiging aan de klant → overig', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'info@hopbites.nl', onderwerp: 'Aanvraag ontvangen — Hop & Bites' }), ctx(SITE))).toEqual(kopie);
    });
    it('een waarschuwing van BBQ Architect aan jou → vragen: die moet je zien', () => {
        const r = sorteerMetRegels(mail({ vanEmail: 'info@hopbites.nl', onderwerp: 'Kerst-Box-bestelling van Jan staat nog niet in de productie' }), ctx(SITE));
        expect(r).toEqual({ map: 'vragen', reden: 'In Vragen omdat: melding van BBQ Architect voor jou' });
        expect(sorteerMetRegels(mail({ vanEmail: 'info@hopbites.nl', onderwerp: 'Voorraad vandaag: 3 punten' }), ctx({ ...SITE, openLeadZonderOfferte: true }))?.map).toBe('vragen');
    });
    it('je aanvraagformulier blijft in Aanvragen: ook een aanvraag zonder mailadres (dan is het antwoordadres het onze) en je eigen test', () => {
        expect(sorteerMetRegels(mail(), ctx({ ...SITE, isAanvraagformulier: true }))?.map).toBe('aanvragen');
    });
    it('je eigen keuze voor deze afzender wint', () => {
        expect(sorteerMetRegels(mail(), ctx({ ...SITE, eigenRegel: 'overig' }))?.map).toBe('overig');
    });
    it('je eigen adres als antwoordadres bij een ander: de testaanvraag en -offerte op je eigen adres tellen niet', () => {
        const c = ctx({ vanJezelf: true, openLeadZonderOfferte: true, openOfferte: true, gesprekOverOfferte: true });
        expect(sorteerMetRegels(mail({ vanEmail: 'berkhout.catering@gmail.com', afzenderEmail: 'formulier@websitebouwer.nl' }), c)).toBeNull();
        /* De andere regels gelden gewoon. */
        expect(sorteerMetRegels(mail({ vanEmail: 'berkhout.catering@gmail.com', afzenderEmail: 'formulier@websitebouwer.nl', lijstUitschrijven: true }), c)?.map).toBe('overig');
    });
});

describe('isEigenAdres', () => {
    const eigen = ['berkhout.catering@gmail.com', 'info@hopbites.nl', ''];
    it('Gmail kent geen punten en geen +iets: het is hetzelfde postvak', () => {
        expect(isEigenAdres('berkhoutcatering@gmail.com', eigen)).toBe(true);
        expect(isEigenAdres('Berkhout.Catering+winkel@googlemail.com', eigen)).toBe(true);
    });
    it('bij een ander domein tellen punten wel', () => {
        expect(isEigenAdres('info@hopbites.nl', eigen)).toBe(true);
        expect(isEigenAdres('in.fo@hopbites.nl', eigen)).toBe(false);
    });
    it('een klant is niet van jezelf, en een leeg adres ook niet', () => {
        expect(isEigenAdres('jan@gmail.com', eigen)).toBe(false);
        expect(isEigenAdres('', eigen)).toBe(false);
    });
});

describe('facturen herkennen', () => {
    it('pdf met "Factuurnummer" of "betalingsherinnering" in het onderwerp → facturen', () => {
        expect(sorteerMetRegels(mail({ ...pdf, onderwerp: 'Factuurnummer 202604354' }), ctx())?.map).toBe('facturen');
        expect(sorteerMetRegels(mail({ ...pdf, onderwerp: 'betalingsherinnering' }), ctx())?.map).toBe('facturen');
    });
    it('een dienst meldt dat je factuur klaarstaat, zonder pdf → facturen, en de reden zegt dat de pdf er niet bij zit', () => {
        const r = sorteerMetRegels(mail({ vanEmail: 'service@strato.nl', onderwerp: 'Je STRATO factuur voor je klantnummer 78160857' }), ctx());
        expect(r).toEqual({ map: 'facturen', reden: 'In Facturen omdat: factuurmelding zonder pdf (de factuur staat bij de afzender zelf)' });
        expect(sorteerMetRegels(mail({ vanEmail: 'noreply@leverancier.nl', onderwerp: 'Your receipt from Leverancier #2752' }), ctx())?.map).toBe('facturen');
    });
    it('reclame van een dienst met "factuur" in het onderwerp blijft overig', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'noreply@boekhoudpakket.nl', onderwerp: 'Verstuur je factuur in één klik', lijstUitschrijven: true }), ctx())?.map).toBe('overig');
        expect(sorteerMetRegels(mail({ vanEmail: 'noreply@boekhoudpakket.nl', onderwerp: 'Je factuur sneller betaald', labels: ['INBOX', 'CATEGORY_PROMOTIONS'] }), ctx())?.map).toBe('overig');
    });
    it('"Uw facturen staan klaar" → facturen', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'noreply@energie.nl', onderwerp: 'Uw facturen staan klaar' }), ctx())?.map).toBe('facturen');
        expect(sorteerMetRegels(mail({ vanEmail: 'noreply@hosting.nl', onderwerp: 'Nieuwe factuur beschikbaar' }), ctx())?.map).toBe('facturen');
    });
    it('een betaalmelding over een factuur die jij stuurde is geen factuur om te betalen', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'no-reply@betaaldienst.nl', onderwerp: 'Nieuwe betaling ontvangen voor factuur F2026-018' }), ctx())?.map).toBe('overig');
        expect(sorteerMetRegels(mail({ vanEmail: 'no-reply@betaaldienst.nl', onderwerp: 'Je factuur F2026-018 is betaald' }), ctx())?.map).toBe('overig');
    });
    it('een melding van een dienst waar het woord toevallig in staat is geen factuur', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'notifications@vercel.com', onderwerp: 'Failed deployment on branch factuur-fix' }), ctx())?.map).toBe('overig');
    });
    it('een mens die zonder pdf over een factuur mailt gaat niet naar Facturen: dat kan een vraag zijn', () => {
        expect(sorteerMetRegels(mail({ vanEmail: 'boekhouding@wijnhandel.nl', onderwerp: 'Uw factuur 2673208 staat nog open' }), ctx())).toBeNull();
    });
});

describe('pdf van een bekende leverancier die geen factuur is', () => {
    const lev = ctx({ isLeverancier: true });
    it('een leveringsorder of orderbevestiging → niet in Facturen', () => {
        const order = mail({ ...pdf, vanEmail: 'notifications@beefclub29.com', onderwerp: 'Beef Club 29 BV Leveringsorder (Ref BC29/OUT/02409)' });
        expect(sorteerMetRegels(order, lev)).toEqual({ map: 'overig', reden: 'In Overig omdat: automatische melding van een dienst' });
        expect(sorteerMetRegels(mail({ ...pdf, vanEmail: 'verkoop@kroonvlees.nl', onderwerp: 'Orderbevestiging 1234' }), lev)).toBeNull();
    });
    it('"bestelling" of "order" in het onderwerp zegt niets: een webwinkel stuurt de factuur vaak mee met de verzendmelding. Liever een pakbon in Facturen dan een factuur die in Overig verdwijnt', () => {
        const verzonden = mail({ bijlagen: [{ deel: '1', naam: 'F2026-123.pdf', soort: 'application/pdf' }], heeftPdf: true, vanEmail: 'noreply@groothandel.nl', onderwerp: 'Uw order 123 is verzonden' });
        expect(sorteerMetRegels(verzonden, lev)?.map).toBe('facturen');
        expect(sorteerMetRegels(mail({ ...pdf, vanEmail: 'order@strato.de', onderwerp: 'Je bestelling bij STRATO' }), lev)?.map).toBe('facturen');
    });
    it('staat er factuur bij, in het onderwerp of in de bestandsnaam, dan blijft het een factuur', () => {
        expect(sorteerMetRegels(mail({ ...pdf, onderwerp: 'Factuur bij je bestelling 1234' }), lev)?.map).toBe('facturen');
        const metNaam = mail({ bijlagen: [{ deel: '1', naam: 'Factuur_2026-0168.pdf', soort: 'application/pdf' }], heeftPdf: true, onderwerp: 'Je bestelling bij STRATO' });
        expect(sorteerMetRegels(metNaam, lev)?.map).toBe('facturen');
    });
    it('een pdf van een leverancier zonder verdere aanwijzing blijft een factuur', () => {
        expect(sorteerMetRegels(mail({ ...pdf, onderwerp: 'Uw Slager Veerbeek week 49' }), lev)?.map).toBe('facturen');
    });
});
