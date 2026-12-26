import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const leesBonUit = vi.hoisted(() => vi.fn());
const zetBonInKistje = vi.hoisted(() => vi.fn(async () => ({ soort: 'klaar', kaart: { staat: 'bewaard', nakijken: [] } })));
vi.mock('@/lib/souschef/bonServer', () => ({ leesBonUit, bewaarGelezenBon: vi.fn(), zetBonInKistje }));
const pdfTekst = vi.hoisted(() => vi.fn(async (): Promise<string | null> => 'Factuur 1'));
vi.mock('./kistjeServer', () => ({ pdfTekst }));
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import { factuurNaarKistje, leesOpenFacturen } from './factuurServer';
import type { Gmail } from './gmailApi';

const kistje = { uitslag: 'niet', op: '2026-12-28T05:10:00.000Z', pogingen: 1, bonIds: [], reden: 'Dit is een creditfactuur: daar krijg je geld en btw van terug. Verwerk hem zelf.' };
const mail = (over = {}) => ({ id: 'm1', gmail_id: 'g1', user_id: 'u1', map: 'facturen', status: 'open', heeft_bijlage: true, factuur_gelezen_at: null, factuur_uitlezing: { kistje }, ontvangen_at: '2026-11-19T09:00:00Z', ...over });
const gmail = {
    haalVol: async () => ({ id: 'g1', threadId: 't1', payload: { mimeType: 'multipart/mixed', headers: [], parts: [{ partId: '1', mimeType: 'application/pdf', filename: 'factuur.pdf', body: { attachmentId: 'a', size: 4 } }] } }),
    bijlage: async () => Buffer.from('test'),
} as unknown as Gmail;

describe('leesOpenFacturen: het bedrag erbij als hij het mailscherm opent', () => {
    beforeEach(() => leesBonUit.mockReset());
    it('de uitkomst van de ochtendronde blijft staan: anders is de reden weg en begint die ronde opnieuw', async () => {
        for (const stap of [
            { soort: 'lees', extract: { bon_preview: { totaal_bedrag: 12.5, datum: '2026-11-19' }, image_hash: 'h' } },
            { soort: 'klaar', kaart: { totaal: 12.5, datum: '2026-11-19', bonId: 7 } },
        ]) {
            leesBonUit.mockResolvedValue(stap);
            const { client, db } = nepSupabase({ mail_berichten: [mail()] });
            expect(await leesOpenFacturen(client, gmail, { userId: 'u1', max: 3 })).toEqual({ gelezen: 1 });
            expect(db.mail_berichten[0]).toMatchObject({ factuur_bedrag_cents: 1250, factuur_uitlezing: { kistje } });
        }
    });
    it('is er nog geen uitkomst, dan verzint hij die niet', async () => {
        leesBonUit.mockResolvedValue({ soort: 'klaar', kaart: { totaal: 12.5, datum: '2026-11-19', bonId: 7 } });
        const { client, db } = nepSupabase({ mail_berichten: [mail({ factuur_uitlezing: null })] });
        await leesOpenFacturen(client, gmail, { userId: 'u1', max: 3 });
        expect(db.mail_berichten[0].factuur_uitlezing).toEqual({ al_in_kistje: true, bon_id: 7 });
    });
});

describe('creditfactuur in het mailscherm: ook als de ochtendronde hem nog niet zag', () => {
    beforeEach(() => { leesBonUit.mockReset(); zetBonInKistje.mockClear(); });
    it('leest hem niet betaald uit en toont geen bedrag', async () => {
        pdfTekst.mockResolvedValueOnce('CREDITNOTA 3');
        const { client, db } = nepSupabase({ mail_berichten: [mail({ factuur_uitlezing: null })] });
        expect(await leesOpenFacturen(client, gmail, { userId: 'u1', max: 3 })).toEqual({ gelezen: 0 });
        expect(leesBonUit).not.toHaveBeenCalled();
        expect(db.mail_berichten[0].factuur_gelezen_at).toEqual(expect.any(String));
        expect(db.mail_berichten[0].factuur_bedrag_cents ?? null).toBeNull();
    });
    it('de knop bewaart hem niet als uitgave, een gewone factuur wel', async () => {
        pdfTekst.mockResolvedValueOnce('CREDITNOTA 3');
        const { client } = nepSupabase({ mail_berichten: [mail({ factuur_uitlezing: null })] });
        expect(await factuurNaarKistje(client, gmail, { userId: 'u1', mailId: 'm1' })).toMatchObject({ ok: false, fout: expect.stringMatching(/creditfactuur/) });
        expect(zetBonInKistje).not.toHaveBeenCalled();
        expect(await factuurNaarKistje(client, gmail, { userId: 'u1', mailId: 'm1' })).toMatchObject({ ok: true });
    });
});
