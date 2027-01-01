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
        [{ ok: true, resultaten: [{ overzicht: { verstuurd: false, aantal: 40, fout: 'geen melding_email ingesteld' } }] }, /40 meldingen niet verstuurd: geen melding_email/],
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
    const nu = new Date('2026-12-20T12:00:00Z');
    /** Nieuwste eerst, een uur uit elkaar; 'Rejected' is een kaart die de bank weigerde. */
    const rij = (...s: string[]) => s.map((x, i) => ({ stand: x === 'Rejected' ? 'mislukt' : x, mypos_status: x === 'Rejected' ? x : x === 'mislukt' ? 'Failed' : null, created_at: new Date(nu.getTime() - (i + 1) * 3_600_000).toISOString() }));
    const oordeel = (...s: string[]) => oordeelMypos(rij(...s), nu);
    it('drie mislukt op rij is rood, met de laatste gelukte dag', () => {
        expect(oordeel('mislukt', 'geannuleerd', 'mislukt', 'mislukt', 'gelukt')).toMatchObject({ kleur: 'rood', zin: expect.stringContaining('20 december') });
        expect(oordeel('mislukt', 'mislukt', 'mislukt').kleur).toBe('rood');
    });
    it('een losse fout is oranje, gelukt is groen, niets is grijs', () => {
        expect(oordeel('mislukt', 'gelukt').kleur).toBe('oranje');
        expect(oordeel('gelukt', 'mislukt', 'mislukt', 'mislukt').kleur).toBe('groen');
        expect(oordeel('geannuleerd', 'wacht').kleur).toBe('grijs');
        expect(oordeel()).toEqual({ kleur: 'grijs', zin: 'Al even geen pinbetaling via de koppeling.' });
    });
    it('een geweigerde kaart is geen koppelfout en telt niet mee', () => {
        expect(oordeel('Rejected', 'Rejected', 'Rejected', 'gelukt').kleur).toBe('groen');
        expect(oordeel('Rejected', 'Rejected', 'Rejected').kleur).toBe('grijs');
        expect(oordeel('mislukt', 'Rejected', 'mislukt', 'Rejected', 'mislukt').kleur).toBe('rood');
    });
    it('een fout zonder antwoord van myPOS (sleutels, terminal bezet) telt wel mee', () => {
        expect(oordeelMypos(rij('mislukt', 'mislukt', 'mislukt').map((r) => ({ ...r, mypos_reden: '401: geweigerd' })), nu).zin).toMatch(/laat myPOS de koppeling/);
        expect(oordeelMypos(rij('mislukt', 'mislukt', 'mislukt'), nu).zin).not.toMatch(/laat myPOS/);
        expect(oordeelMypos(rij('mislukt', 'mislukt', 'mislukt').map((r) => ({ ...r, mypos_status: null })), nu).kleur).toBe('rood');
    });
    it('ouder dan zeven dagen telt niet: grijs in plaats van elke dag opnieuw rood', () => {
        const oud = rij('mislukt', 'mislukt', 'mislukt');
        expect(oordeelMypos(oud, new Date('2026-12-27T08:00:00Z')).kleur).toBe('rood');
        expect(oordeelMypos(oud, new Date('2026-12-27T12:00:00Z'))).toEqual({ kleur: 'grijs', zin: 'Al even geen pinbetaling via de koppeling.' });
    });
});
