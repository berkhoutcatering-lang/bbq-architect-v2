import { describe, expect, it } from 'vitest';
import { GmailToegangFout, type RuwBericht } from '@/lib/souschef/gmail';
import { haalMailOp, type MailBron, type MailOpslag, type NieuweRij } from './ophalen';
import type { Bestaand, HistorieGebeurtenis } from './sync';
import type { SorteerContext } from './sorteer';

const NU = new Date('2026-12-08T08:00:00Z');
const dagenTerug = (n: number) => String(NU.getTime() - n * 86_400_000);

function ruw(id: string, o: { thread?: string; van?: string; onderwerp?: string; labels?: string[]; dagen?: number; lijst?: boolean }): RuwBericht {
    const koppen = [{ name: 'From', value: o.van ?? 'jan@x.nl' }, { name: 'Subject', value: o.onderwerp ?? 'Vraag' }, { name: 'Message-ID', value: `<${id}@x>` }];
    if (o.lijst) koppen.push({ name: 'List-Unsubscribe', value: '<mailto:a@b>' });
    return { id, threadId: o.thread ?? `t-${id}`, labelIds: o.labels ?? ['INBOX'], internalDate: dagenTerug(o.dagen ?? 0), snippet: 'hoi', payload: { headers: koppen } };
}

const LEEG_CTX: SorteerContext = { eigenRegel: null, isAanvraagformulier: false, openLeadZonderOfferte: false, openOfferte: false, gesprekOverOfferte: false, isLeverancier: false };
const GEEN_KOPPELS = { klantId: null, leadId: null, offerteId: null, eventId: null, winkelOrderId: null, leverancierId: null };

function maak(o: { berichten: RuwBericht[]; inbox?: string[]; sent?: string[]; stand?: { historyId: string } | null; historie?: HistorieGebeurtenis[] | 'te_oud'; bestaand?: Bestaand[]; fout?: boolean }) {
    const log: string[] = [];
    const toegevoegd: NieuweRij[] = [];
    const afgehandeld: string[] = [];
    let stand: { historyId: string } | null = o.stand ?? null;
    const bron: MailBron = {
        async lijstBerichten(q) {
            log.push(`lijst:${q}`);
            if (o.fout) throw new GmailToegangFout();
            return q.startsWith('in:inbox') ? (o.inbox ?? []) : (o.sent ?? []);
        },
        async haalMeta(id) { return o.berichten.find((b) => b.id === id) ?? null; },
        async historieSinds() {
            log.push('historie');
            if (o.historie === 'te_oud') return { te_oud: true };
            return { gebeurtenissen: o.historie ?? [], historyId: '900' };
        },
        async huidigeHistoryId() { return '500'; },
        async zorgVoorLabels(namen) { return Object.fromEntries(namen.map((n) => [n, `L:${n}`])); },
        async labelsVoorVeel(ids, w) { log.push(`labels:${w.erbij?.join()}:${ids.length}`); },
    };
    const opslag: MailOpslag = {
        async stand() { return stand ? { historyId: stand.historyId, labels: {} } : null; },
        async bewaarStand(s) { stand = { historyId: s.historyId }; log.push(`stand:${s.historyId}`); },
        async bestaand() { return o.bestaand ?? []; },
        async context(feiten) { return new Map(feiten.map((f) => [f.gmailId, { sorteer: LEEG_CTX, koppels: GEEN_KOPPELS }])); },
        async voegToe(rijen) { toegevoegd.push(...rijen); },
        async handelAfGmail(ids) { afgehandeld.push(...ids); },
    };
    const aiKies = async () => ({ map: 'vragen' as const, reden: 'ai' });
    return { run: () => haalMailOp(bron, opslag, { nu: NU, aiKies }), log, toegevoegd, afgehandeld, stand: () => stand };
}

describe('haalMailOp', () => {
    it('eerste keer: oude nieuwsbrief is van vóór de start, mail van gisteren is open', async () => {
        const m = maak({
            berichten: [
                ruw('a', { dagen: 10, lijst: true }),
                ruw('c', { dagen: 1 }),
            ],
            inbox: ['a', 'c'],
        });
        const r = await m.run();
        const per = Object.fromEntries(m.toegevoegd.map((x) => [x.feiten.gmailId, x]));
        expect(per.a).toMatchObject({ status: 'afgehandeld', hoe: 'voor_start', keuze: { map: 'overig', bron: 'regel' } });
        expect(per.c).toMatchObject({ status: 'open', keuze: { map: 'vragen', bron: 'ai' } });
        expect(r.eersteKeer).toBe(true);
        expect(m.stand()).toEqual({ historyId: '500' });
    });
    it('eerste keer: beantwoorde vraag van 10 dagen is afgehandeld', async () => {
        const m = maak({
            berichten: [ruw('v', { dagen: 10, thread: 'T' }), ruw('s', { dagen: 9, thread: 'T', labels: ['SENT'], van: 'ik@hop-bites.nl' })],
            inbox: ['v'], sent: ['s'],
        });
        await m.run();
        const v = m.toegevoegd.find((x) => x.feiten.gmailId === 'v')!;
        expect(v.status).toBe('afgehandeld');
        expect(m.toegevoegd.find((x) => x.feiten.gmailId === 's')).toMatchObject({ keuze: { map: 'verstuurd' }, status: 'afgehandeld', hoe: 'verstuurd' });
    });
    it('tweede keer: via history, zonder alles opnieuw te lijsten', async () => {
        const m = maak({
            stand: { historyId: '100' }, berichten: [ruw('n', { dagen: 0 })],
            historie: [{ soort: 'nieuw', gmailId: 'n', threadId: 't-n', labels: ['INBOX'] }],
        });
        const r = await m.run();
        expect(m.log.some((l) => l.startsWith('lijst:'))).toBe(false);
        expect(m.toegevoegd.map((x) => [x.feiten.gmailId, x.status])).toEqual([['n', 'open']]);
        expect(r).toMatchObject({ nieuw: 1, eersteKeer: false });
        expect(m.stand()).toEqual({ historyId: '900' });
    });
    it('concepten en spam komen niet binnen', async () => {
        const m = maak({
            stand: { historyId: '100' }, berichten: [ruw('d', { labels: ['DRAFT'] }), ruw('s', { labels: ['SPAM'] })],
            historie: [{ soort: 'nieuw', gmailId: 'd', threadId: 't', labels: ['DRAFT'] }, { soort: 'nieuw', gmailId: 's', threadId: 't2', labels: ['SPAM'] }],
        });
        await m.run();
        expect(m.toegevoegd).toEqual([]);
    });
    it('gearchiveerd in Gmail wordt afgehandeld', async () => {
        const m = maak({
            stand: { historyId: '100' }, berichten: [],
            historie: [{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }],
            bestaand: [{ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: null, status: 'open', vanMij: false }],
        });
        const r = await m.run();
        expect(m.afgehandeld).toEqual(['r1']);
        expect(r.afgehandeld).toBe(1);
    });
    it('history te oud → opnieuw de eerste keer', async () => {
        const m = maak({ stand: { historyId: '1' }, historie: 'te_oud', berichten: [] });
        const r = await m.run();
        expect(m.log).toContain('lijst:in:inbox newer_than:14d');
        expect(r.eersteKeer).toBe(true);
    });
    it('verlopen koppeling: fout naar boven, stand blijft staan', async () => {
        const m = maak({ berichten: [], fout: true });
        await expect(m.run()).rejects.toBeInstanceOf(GmailToegangFout);
        expect(m.stand()).toBeNull();
        expect(m.toegevoegd).toEqual([]);
    });
    it('zet BBQ-labels in Gmail', async () => {
        const m = maak({ berichten: [ruw('c', { dagen: 1 })], inbox: ['c'] });
        await m.run();
        expect(m.log).toContain('labels:L:BBQ/Vragen:1');
    });
});
