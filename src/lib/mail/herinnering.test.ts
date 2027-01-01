import { describe, expect, it } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import { herinneringen, isHerinnering, laadHerinneringen, ZOEKWOORDEN, type HerinneringMail } from './herinnering';

const mail = (id: string, onderwerp: string, p: Partial<HerinneringMail> = {}): HerinneringMail => ({ id, onderwerp, van_naam: 'Proefhandel', van_email: 'admin@proefhandel.test', stukje: '', ontvangen_at: `2026-12-${id.padStart(2, '0')}T09:00:00Z`, heeft_bijlage: false, factuur_bedrag_cents: null, ...p });

/** Verzonnen onderwerpen, in de vorm waarin ze echt binnenkomen. */
const ECHT = [
    'Laatste sommatie factuur 12', 'Openstaande rekening', 'Herinneringsfactuur 12', 'Betalingsachterstand', 'Reminder invoice 12', 'Tweede aanmaning', 'Aanmaningen', 'Factuurherinnering', 'Achterstallige betaling', 'RE: Herinnering factuur 12', 'Betalingsherinnering 901', 'Aanmaning factuur 12', 'Herinnering openstaande facturen', 'Tweede herinnering: factuur 88', 'Openstaande posten', 'Payment reminder', 'RE: Betalingsherinnering - Factuur 88', 'Fwd: Betalingsherinnering — Factuur 88', 'Herinnering: rekening 88', 'Achterstallige facturen', 'Herinnering: uw rekening van oktober', 'Herinnering uw rekening 88', 'Herinnering: je rekening staat nog open', 'Herinnering: open rekening 12', 'Achterstallige huur', 'Achterstallige premie', 'Achterstallige termijnen', 'Betaling achterstallig', 'Huurachterstand november', 'Factuur 88 is verlopen', 'Onbetaalde factuur 12', 'Uw incasso is mislukt', 'Past due invoice 12', 'Mahnung', 'Zahlungserinnerung', 'Ingebrekestelling',
    /* "rekening" of "controleer" erbij maakt een echte aanmaning niet onschuldig. */
    'Aanmaning: houd rekening met incassokosten', 'Betalingsherinnering: controleer uw rekening', 'Laatste aanmaning: open uw rekening', 'Openstaande facturen: controleer uw rekening', 'Herinnering: controleer openstaande rekening 88', 'Herinnering: controleer uw rekening, saldo openstaand', 'Herinnering: controleer en betaal uw rekening', 'Herinnering: houd er rekening mee dat factuur 12 nog betaald moet worden', 'Openstaande post bij Sligro', 'Onze betalingsherinnering is verzonden op 3 december', 'Herinnering: je factuur staat klaar om te betalen',
    /* Een factuur die klaarstaat is geen herinnering, tenzij het de zoveelste keer is, er een nummer bij staat of er om geld gevraagd wordt; ook als dat ervóór staat. */
    'Laatste herinnering: uw factuur 12 staat klaar', 'Herinnering: betaal uw factuur, deze is beschikbaar in Mijn omgeving', 'Laatste herinnering: uw factuur staat klaar', 'Tweede herinnering: je factuur is beschikbaar', 'Eerste herinnering: uw factuur staat klaar', 'Herinnering: factuur 88 staat klaar', 'Graag voldoen, herinnering: uw factuur staat klaar', 'Herinnering: graag overmaken, uw factuur staat klaar', 'Final reminder: your invoice is ready', 'Second reminder: your invoice is available', 'Reminder: please pay your invoice, it is available online',
    'Laatste herinnering: controleer uw rekening', 'Tweede herinnering: open uw rekening', '2e herinnering: controleer uw rekening', 'Zo snel mogelijk betalen: factuur 12 nog niet betaald, anders sturen wij een incassobureau',
    'Factuur 12 nog niet betaald', 'Factuur 12 nog niet voldaan', 'Factuur 12 niet volledig betaald', 'Wij hebben uw betaling nog niet ontvangen', 'Betaling nog niet mogen ontvangen', 'Nog geen betaling ontvangen', 'Openstaande betaling', 'Factuur 12 staat nog open', 'Verlopen factuur 12', 'Uw factuur is vervallen', 'Vervallen facturen', 'Mislukte incasso', 'Mislukte automatische incasso', 'Uw betaling is mislukt', 'Uw betaling is niet gelukt', 'Uw incasso is geweigerd', 'Uw incasso is gestorneerd',
    'Unpaid invoice', 'Outstanding invoice', 'Overdue invoice 12', 'Reminder: your payment is due', 'Your payment is due', 'Payment failed', 'Failed payment', 'Payment declined', 'Offene Rechnung',
    'Openstaande energierekening', 'Openstaande leveranciersfactuur', 'Openstaande vordering', 'Onbetaalde energierekening 12', 'Herinnering energierekening', 'Uw energierekening staat nog open',
    'Er staat nog een factuur open', 'Er staan nog 2 facturen open', 'Er staat nog een factuur van € 12,50 open', 'Factuur 12 staat nog steeds open', 'Factuur 12 nog steeds open', 'Factuur 12 nog open',
    'Herinnering betaling', 'Herinnering: betaling factuur 12', 'Laatste herinnering voor uw betaling', 'Dreigende incasso', 'Wij dreigen met incasso', 'Incassokosten factuur 12', 'Aankondiging incassokosten', 'Uw dossier gaat naar het incassobureau', 'Geen betaling: incassokosten volgen', 'Voorkom incassokosten, betaal vandaag',
    'Betalingstermijn verstreken', 'De betalingstermijn van factuur 12 is verlopen', 'Betaaltermijn overschreden', 'Vervaldatum factuur 12 verstreken', 'Uw betaling is geweigerd', 'Uw betaling is gestorneerd',
];
const GEWOON = [
    'Een herinnering om je aankoop te beoordelen', 'Reminder: maak jouw collega nog lid', 'Machtigen voor automatische incasso', 'Factuur 901', 'Herinnering: houd rekening met drukte rond de feestdagen', 'Herinnering: bevestig je rekening', 'Achterstallig onderhoud aan uw dak?', 'Achterstallige vakantiedagen', 'Achterstallige administratie', 'Herinnering: hou rekening met drukte', 'Herinnering: open vandaag een zakelijke rekening', 'Herinnering: controleer je rekeningnummer', 'Je betalingsherinnering is verzonden', 'Uw betalingsherinnering is verstuurd', 'Openstaande post bij PostNL', 'Je abonnement is verlopen', 'Machtiging incasso',
    'Herinnering: je factuur staat klaar', 'Herinnering: uw facturen zijn nu beschikbaar', 'Reminder: your invoice is ready', 'Reminder: your invoices are now available', 'Zo verstuur je een betalingsherinnering', 'Hoe je een aanmaning verstuurt', 'Hoe verstuur ik een betalingsherinnering?', 'Je factuuradres is verlopen', 'Herinnering: controleer je factuurgegevens', 'Herinnering: houd er rekening mee dat we dicht zijn', 'Houd er rekening mee', 'Herinnering: afspraak morgen om 10.00 uur', 'Factuur 12 komt te vervallen', 'Je pakket is nog niet ontvangen', 'Uw betaling is ontvangen', 'Openstaande vacature', null,
    'Incassomachtiging', 'Incassomachtiging tekenen', 'Automatische incasso', 'Automatische incasso factuur 12', 'Aankondiging automatische incasso', 'Uw factuur wordt automatisch geïncasseerd', 'Incassobureau nodig?', 'Bespaar 50% op incassokosten', 'Nooit meer incassokosten: gratis webinar', 'Factureren zonder incassokosten', 'Zo voorkom je incassokosten', 'Wat doet een incassobureau?',
    'Nieuwe factuur', 'Nieuwe factuur 12 van Proefhandel', 'Uw energierekening van december', 'Je factuur staat klaar', 'Er staat een nieuwe factuur voor je klaar', 'Er staat nog een factuur klaar, open hem hier', 'Er staat nog een factuur klaar. Open hem hier', 'Er staat nog een factuur voor je klaar - open hem in de app', 'Er staat nog een factuur klaar (open de app)', 'Betaling ontvangen, we zijn nog open tot 17.00', 'Factuur 12: betalingstermijn 30 dagen', 'Je betalingstermijn is aangepast', 'Betaling factuur 12 ontvangen', 'Herinnering: betaling ontvangen', 'Herinnering: 20% korting bij betaling met iDEAL', 'Herinnering: open een spaarrekening', 'Herinnering: deponeer je jaarrekening', 'Openstaande berekening', 'Er staat nog een plek open', 'Er staan nog tafels open voor vrijdag', 'De termijn om te reageren is verstreken',
];

describe('betalingsherinneringen', () => {
    it('herkent herinneringen en aanmaningen', () => {
        for (const o of ECHT) expect(isHerinnering({ onderwerp: o, stukje: '' }), o).toBe(true);
    });
    it('zegt het onderwerp te weinig, dan telt het begin van de mail', () => {
        for (const t of ['Volgens onze administratie is dit nog niet betaald.', 'Factuur 12 staat nog open.', 'Er staat nog een bedrag van € 12.50 open.', 'Wij hebben nog geen betaling ontvangen.', 'Geen betaling ontvangen', 'Uw betaling hebben wij nog niet mogen ontvangen.', 'Tot op heden hebben wij het bedrag niet ontvangen.', 'Wij hebben het bedrag van € 12.50 niet ontvangen.', 'Volgens afspraak betaalt u in 14 dagen, maar factuur 12 staat nog open.', 'Dit staat nog open'])
            for (const o of ['Eerste herinnering', 'Herinnering klant 12', 'Reminder']) expect(isHerinnering({ onderwerp: o, stukje: t }), `${o}: ${t}`).toBe(true);
        for (const [o, t] of [['Herinnering: uw afspraak van morgen', 'Kunt u niet? Er staat nog een plek open op vrijdag.'], ['Herinnering voor je afspraak', 'We hebben je bevestiging nog niet ontvangen.'], ['Herinnering', 'De inschrijving staat nog open tot vrijdag.'], ['Bestelling 12', 'Er staat nog € 12,50 open.'], ['Eerste herinnering', 'Tot morgen!'], ['Herinnering', 'Bedankt voor je betaling. Heb je de bestelling niet ontvangen, bel dan even.']])
            expect(isHerinnering({ onderwerp: o, stukje: t }), o).toBe(false);
    });
    it('gewone mail met het woord herinnering telt niet', () => {
        for (const o of GEWOON) expect(isHerinnering({ onderwerp: o, stukje: 'Laat weten wat je vond.' }), String(o)).toBe(false);
    });
    it('ook tussen honderden mails in Overig komt elke vorm boven, en elk zoekwoord is daar nodig voor', async () => {
        const rijen = ECHT.map((o, i) => ({ ...mail('9', o, { van_email: `a${i}@proefhandel.test` }), id: `m${i}`, organization_id: 'org', user_id: 'eigenaar', van_mij: false, status: 'open', map: 'overig' }));
        const gevonden = await laadHerinneringen(nepSupabase({ mail_berichten: rijen }).client, 'org', 'eigenaar');
        expect(ECHT.filter((_, i) => !gevonden.some((h) => h.mailId === `m${i}`))).toEqual([]);
        const alleen = (w: string) => ECHT.some((o) => ZOEKWOORDEN.filter((z) => o.toLowerCase().includes(z)).join() === w);
        expect(ZOEKWOORDEN.filter((w) => !alleen(w))).toEqual([]);
    });
    it('een antwoord op onze eigen herinnering, een automatisch antwoord en een teruggekomen mail tellen niet', () => {
        for (const [o, van] of [['Re: Betalingsherinnering — Factuur F-12 — Proefzaak', 'klant@voorbeeld.test'], ['Antw: RE: Betalingsherinnering — Factuur F-12 — Proefzaak', 'klant@voorbeeld.test'], ['Automatisch antwoord: Betalingsherinnering — Factuur F-12', 'klant@voorbeeld.test'], ['Automatic reply: Payment reminder', 'klant@voorbeeld.test'], ['Undeliverable: Betalingsherinnering', 'x@voorbeeld.test'], ['Betalingsherinnering', 'MAILER-DAEMON@voorbeeld.test']])
            expect(isHerinnering({ onderwerp: o, stukje: '', van_email: van }), o).toBe(false);
    });
    it('twee leveranciers via hetzelfde boekhoudpakket blijven twee regels', () => {
        const uit = herinneringen([mail('3', 'Betalingsherinnering', { van_email: 'noreply@pakket.test', van_naam: 'Brouwer A' }), mail('4', 'Aanmaning', { van_email: 'noreply@pakket.test', van_naam: 'Bakker B' }), mail('5', 'Aanmaning', { van_email: null, van_naam: null }), mail('6', 'Aanmaning', { van_email: null, van_naam: null })]);
        expect(uit.map((h) => [h.van, h.aantal])).toEqual([['onbekende afzender', 1], ['onbekende afzender', 1], ['Bakker B', 1], ['Brouwer A', 1]]);
    });
    it('meer mails van één afzender: één lopende zin, ook als een bedrag niet gelezen is', () => {
        const onder = (...p: Partial<HerinneringMail>[]) => herinneringen(p.map((x, i) => mail(String(9 - i), 'Aanmaning', x)))[0].onder.replace(/\s/g, ' ').split(' · ')[0];
        const met = { stukje: 'Er staat nog € 12,50 open.' }, bijlage = { heeft_bijlage: true };
        expect(onder(bijlage, met)).toBe('Kijk in de mail of de bijlage voor de bedragen');
        expect(onder(met, {})).toBe('Kijk in de mail voor de bedragen');
        expect(onder({ factuur_bedrag_cents: 5000 }, bijlage)).toBe('€ 50,00, kijk in de mail of de bijlage voor de rest');
        expect(onder({ factuur_bedrag_cents: 5000 }, { factuur_bedrag_cents: 100 }, { factuur_bedrag_cents: 200 })).toBe('€ 50,00, € 1,00 en € 2,00');
        expect(onder(met, met)).toBe('Het bedrag staat in de mail');
    });
    it('één regel per afzender, nieuwste eerst, bedragen nooit opgeteld', () => {
        const uit = herinneringen([mail('3', 'Betalingsherinnering A', { factuur_bedrag_cents: 12740 }), mail('9', 'Aanmaning B', { factuur_bedrag_cents: 5000 }), mail('10', 'Betalingsherinnering', { van_email: 'x@anders.test', van_naam: null })]);
        expect(uit.map((h) => [h.mailId, h.aantal])).toEqual([['10', 1], ['9', 2]]);
        expect(uit[1].onder.replace(/\s/g, ' ')).toBe('€ 50,00 en € 127,40 · laatste mail 9 december');
        expect(uit[0].titel).toBe('Betalingsherinnering van x@anders.test');
    });
    it('zegt waar het bedrag staat als het niet gelezen is', () => {
        const onder = (p: Partial<HerinneringMail>) => herinneringen([mail('9', 'Betalingsherinnering', p)])[0].onder;
        expect(onder({ heeft_bijlage: true })).toBe('Kijk in de mail of de bijlage voor het bedrag · 9 december');
        expect(onder({ heeft_bijlage: true, stukje: 'Wij missen nog 127,40 euro' })).toBe('Het bedrag staat in de mail · 9 december');
        expect(onder({ heeft_bijlage: true, stukje: 'Er staat nog € 12,50 open' })).toBe('Het bedrag staat in de mail · 9 december');
        expect(onder({})).toBe('Kijk in de mail voor het bedrag · 9 december');
    });
});
