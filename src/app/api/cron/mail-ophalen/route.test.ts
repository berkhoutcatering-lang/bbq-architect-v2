import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const mailRonde = vi.hoisted(() => vi.fn());
const logboek = vi.hoisted(() => vi.fn(async (_rij: Record<string, unknown>) => ({ error: null })));
vi.mock('@/lib/mail/ronde', async (echt) => ({ ...(await echt<typeof import('@/lib/mail/ronde')>()), mailRonde }));
vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => ({ from: (t: string) => (t === 'cron_runs' ? { insert: logboek } : { select: async () => ({ data: [{ user_id: 'u1', organization_id: 'o1', scope: 'mail' }] }) }) }) }));
vi.mock('@/lib/souschef/gmail', async (echt) => ({ ...(await echt<typeof import('@/lib/souschef/gmail')>()), magMailen: () => true }));
vi.mock('@/lib/souschef/gmailServer', () => ({ gmailToegang: async () => ({ ok: true, token: 't' }) }));
import { GET } from './route';

const roep = () => GET(new Request('http://localhost/api/cron/mail-ophalen', { headers: { authorization: 'Bearer geheim' } }));

describe('de ochtendtaak', () => {
    beforeEach(() => { vi.stubEnv('CRON_SECRET', 'geheim'); logboek.mockClear(); });
    it('kijkt ook terug naar oude facturen en zet de telling in het logboek', async () => {
        mailRonde.mockResolvedValue({ nieuw: 1, concepten: 0, oud: { opgehaald: 4, facturen: 3, nogTeDoen: 0, mislukt: 0 } });
        expect(await (await roep()).json()).toMatchObject({ gelukt: 1, oude_facturen: { opgehaald: 4, facturen: 3 } });
        expect(mailRonde.mock.calls[0][2]).toMatchObject({ userId: 'u1', orgId: 'o1', oudeFacturen: true });
        expect(logboek.mock.calls[0][0]).toMatchObject({ taak: 'mail-ophalen', gelukt: true });
    });
    it('loopt er al een ronde, dan is er niets te melden', async () => {
        mailRonde.mockResolvedValue({ bezig: true });
        expect(await (await roep()).json()).toEqual({ gebruikers: 1, gelukt: 1, mislukt: 0, fouten: [] });
    });
});
