/** Groen betekent gedaan: een taak die liep maar niets bereikte, is oranje. */
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => ({}) }));
vi.mock('@/lib/souschef/gmailServer', () => ({ gmailToegang: vi.fn() }));
import { beoordeel } from '@/lib/cron/logboek';
import { bolletje } from './bolletjes';
import { oordeelMypos } from './koppelingen';
import { alleTaken } from './taken';

describe('een taak zonder resultaat', () => {
    it.each([
        [{ ok: true, resultaten: [{ overzicht: { verstuurd: false, aantal: 155, fout: 'geen melding_email ingesteld' } }] }, /155 meldingen niet verstuurd: geen melding_email/],
        [{ ok: true, processedOrgs: 0, results: [] }, /0 bedrijven/],
        [{ ok: true, push_fout: 'VAPID-sleutels ontbreken' }, /VAPID/],
        [{ ok: true, mislukt: 0, push: { overgeslagen: 'geen VAPID-sleutels' } }, /VAPID/],
    ])('%j: gelukt, met een melding', (antwoord, zin) => {
        const o = beoordeel(200, antwoord);
        expect(o.gelukt).toBe(true);
        expect(o.melding).toMatch(zin);
    });
    it('niets te melden of niet aan de beurt blijft groen', () => {
        for (const a of [{ ok: true, resultaten: [{ overzicht: { verstuurd: false, aantal: 0 } }] }, { ok: true, overgeslagen: 'niet 07:00 in Amsterdam' }, { ok: true, push: { verstuurd: 0 }, push_fout: null }]) {
            expect(beoordeel(200, a)).toEqual({ gelukt: true, melding: null });
        }
    });
    it('het bolletje is oranje met de reden, en groen zonder', () => {
        const t = alleTaken()[0]!;
        const nu = new Date('2026-12-27T10:00:00Z');
        const run = (melding: string | null) => [{ taak: t.taak, gestart: nu.toISOString(), gelukt: true, melding }];
        expect(bolletje(t, run('Er is niets verwerkt: 0 bedrijven.'), nu, nu)).toMatchObject({ kleur: 'oranje', reden: 'Er is niets verwerkt: 0 bedrijven.' });
        expect(bolletje(t, run(null), nu, nu).kleur).toBe('groen');
    });
});

describe('de pinbewaker', () => {
    const rij = (...s: string[]) => s.map((stand, i) => ({ stand, created_at: `2026-12-${String(20 - i).padStart(2, '0')}T10:00:00Z` }));
    it('drie mislukt op rij is rood, met de laatste gelukte dag', () => {
        expect(oordeelMypos(rij('mislukt', 'geannuleerd', 'mislukt', 'mislukt', 'gelukt'))).toMatchObject({ kleur: 'rood', zin: expect.stringContaining('16 december') });
        expect(oordeelMypos(rij('mislukt', 'mislukt', 'mislukt')).kleur).toBe('rood');
    });
    it('een losse fout is oranje, gelukt is groen, niets is grijs', () => {
        expect(oordeelMypos(rij('mislukt', 'gelukt')).kleur).toBe('oranje');
        expect(oordeelMypos(rij('gelukt', 'mislukt', 'mislukt', 'mislukt')).kleur).toBe('groen');
        expect(oordeelMypos(rij('geannuleerd', 'wacht')).kleur).toBe('grijs');
    });
});
