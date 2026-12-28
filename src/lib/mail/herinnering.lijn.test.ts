import { describe, expect, it } from 'vitest';
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import { maakOchtendlijsten } from '@/lib/kantoor/ochtendlijst';
import { leesFeiten } from './bericht';
import { laadHerinneringen } from './herinnering';
import { LEGE_CONTEXT, sorteerMetRegels } from './sorteer';

/* De hele lijn met verzonnen mail: zoals hij uit Gmail komt, door het sorteren, tot de melding om 07:00 en de regel op het scherm. */
const OCHTEND = new Date('2026-12-20T06:00:00Z');
const ruw = (id: string, van: string, onderwerp: string, stukje: string, pdf = false) => ({
    id, threadId: id, internalDate: String(Date.parse('2026-12-18T09:00:00Z')), snippet: stukje, labelIds: ['INBOX'],
    payload: { mimeType: 'multipart/mixed', headers: [{ name: 'From', value: van }, { name: 'To', value: 'ik@voorbeeld.test' }, { name: 'Subject', value: onderwerp }],
        parts: pdf ? [{ partId: '1', mimeType: 'application/pdf', filename: 'stuk.pdf', body: { attachmentId: 'a1' } }] : [] },
});
function inbox(berichten: ReturnType<typeof ruw>[]) {
    return berichten.map((b) => {
        const f = leesFeiten(b as never);
        /* Kiezen de vaste regels niets, dan is het gewone post van een mens. */
        const map = sorteerMetRegels(f, LEGE_CONTEXT)?.map ?? 'vragen';
        return { id: b.id, organization_id: 'org', user_id: 'eigenaar', van_mij: false, status: 'open', map, van_naam: f.vanNaam, van_email: f.vanEmail, onderwerp: f.onderwerp, stukje: f.stukje, ontvangen_at: f.ontvangen.toISOString(), heeft_bijlage: f.bijlagen.length > 0, factuur_bedrag_cents: null };
    });
}

describe('Een herinnering door de hele lijn', () => {
    it('van Gmail tot melding en scherm, ook van een noreply-adres dat in Overig belandt', async () => {
        const mails = inbox([
            ruw('m1', 'Proefbrouwer <administratie@proefbrouwer.test>', 'Herinnering openstaande factuur P-12', 'Volgens ons staat er nog € 12,50 open.', true),
            ruw('m2', 'Pakket <noreply@pakket.test>', 'Tweede aanmaning', 'Zie onze eerdere berichten.'),
            ruw('m3', 'Payments <noreply@pay.test>', 'Payment reminder', 'Your payment is late.'),
            ruw('m4', 'Winkel <nieuws@winkel.test>', 'Herinnering: beoordeel je aankoop', 'Vertel wat je vond.'),
            ruw('m5', 'Klant <klant@voorbeeld.test>', 'Re: Betalingsherinnering — Factuur P-99 — Proefzaak', 'Ik betaal morgen.'),
        ]);
        expect(mails.map((m) => m.map)).toEqual(['facturen', 'overig', 'overig', 'vragen', 'vragen']);

        const { client, db } = nepSupabase({
            mail_berichten: mails, kantoor_ketens: [], kantoor_kettingsoorten: [{ soort: 'twijfel', modus: 'schaduw' }],
            organization_members: [{ organization_id: 'org', user_id: 'eigenaar', role: 'Admin', status: 'active' }],
            kantoor_push_abonnementen: [{ id: 'p1', organization_id: 'org', user_id: 'eigenaar', endpoint: 'https://push.example/1', p256dh: 'x', auth: 'y' }],
        }, { kantoor_lijsten: [['organization_id', 'datum']] });

        const meldingen: string[] = [];
        expect(await maakOchtendlijsten(client, async (_a, t) => { meldingen.push(t); return { statusCode: 201 }; }, OCHTEND)).toMatchObject({ gepusht: 1, mislukt: 0 });
        expect(JSON.parse(meldingen[0]).title).toBe('Er liggen 3 betalingsherinneringen');
        expect(meldingen[0]).not.toMatch(/Proefbrouwer|12,50/);

        const scherm = await laadHerinneringen(client, 'org', 'eigenaar');
        expect(scherm.map((h) => [h.mailId, h.onder]).sort()).toEqual([
            ['m1', 'Het bedrag staat in de mail · 18 december'],
            ['m2', 'Kijk in de mail voor het bedrag · 18 december'],
            ['m3', 'Kijk in de mail voor het bedrag · 18 december'],
        ]);
        /* Afgehandeld is weg. */
        db.mail_berichten.forEach((m) => { m.status = 'afgehandeld'; });
        expect(await laadHerinneringen(client, 'org', 'eigenaar')).toEqual([]);
    });
});
