import { describe, expect, it } from 'vitest';
import { GmailToegangFout, type RuwBericht } from '@/lib/souschef/gmail';
import { GmailTeDrukFout } from './gmailApi';
import { haalOudeFacturen } from './oudeFacturen';
import type { MailOpslag, NieuweRij } from './ophalen';
import { LEGE_CONTEXT, type SorteerContext } from './sorteer';
import type { Bestaand } from './sync';

const NU = new Date('2026-12-28T04:30:00Z');
const s = (d: string) => Date.parse(d) / 1000;
const GEEN_KOPPELS = { klantId: null, leadId: null, offerteId: null, eventId: null, winkelOrderId: null, leverancierId: null };

function ruw(id: string, o: { onderwerp?: string; bestand?: string; labels?: string[]; van?: string; op?: string; messageId?: string } = {}): RuwBericht {
    return {
        id, threadId: `t-${id}`, labelIds: o.labels ?? ['INBOX'], internalDate: String(Date.parse(o.op ?? '2026-11-11T09:00:00Z')), snippet: 'hoi',
        payload: {
            mimeType: 'multipart/mixed',
            headers: [{ name: 'From', value: o.van ?? 'a@testslager.test' }, { name: 'Subject', value: o.onderwerp ?? 'Factuur 1' }, { name: 'Message-ID', value: o.messageId ?? `<${id}@x>` }],
            parts: [{ partId: '1', mimeType: 'application/pdf', filename: o.bestand ?? 'stuk.pdf', body: { attachmentId: 'att-1', size: 1000 } }],
        },
    };
}

function maak(o: { berichten: RuwBericht[]; bestaand?: Bestaand[]; nooitOpgehaald?: boolean; tijdOp?: () => boolean; ctx?: Partial<SorteerContext>; struikel?: Record<string, Error>; nu?: Date }) {
    const log: string[] = [];
    const toegevoegd: NieuweRij[] = [];
    const bron = {
        async lijstBerichten(q: string) { log.push(`lijst:${q}`); return o.berichten.map((b) => b.id); },
        async haalVol(id: string) {
            if (o.struikel?.[id]) throw o.struikel[id];
            log.push(`vol:${id}`);
            return o.berichten.find((b) => b.id === id) ?? null;
        },
    };
    const rijen = (): Bestaand[] => [...(o.bestaand ?? []), ...toegevoegd.map((r) => ({ id: `rij:${r.feiten.gmailId}`, gmailId: r.feiten.gmailId, threadId: r.feiten.threadId, messageId: r.feiten.messageId, status: r.status, vanMij: false }))];
    const opslag: Pick<MailOpslag, 'stand' | 'bestaand' | 'context' | 'voegToe'> = {
        async stand() { return o.nooitOpgehaald ? null : { historyId: '1', labels: {} }; },
        async bestaand(q) { return rijen().filter((b) => q.gmailIds.includes(b.gmailId) || q.threadIds.includes(b.threadId) || (!!b.messageId && q.messageIds.includes(b.messageId))); },
        async context(feiten) { return new Map(feiten.map((f) => [f.gmailId, { sorteer: { ...LEGE_CONTEXT, ...o.ctx }, koppels: { ...GEEN_KOPPELS, leverancierId: 7 } }])); },
        async voegToe(r) { toegevoegd.push(...r); },
    };
    return { run: () => haalOudeFacturen(bron, opslag, { nu: o.nu ?? NU, tijdOp: o.tijdOp }), log, toegevoegd };
}

describe('haalOudeFacturen', () => {
    it('haalt een factuur van vóór de eerste ophaalronde op, als afgehandelde mail en zonder de inbox te vullen', async () => {
        const m = maak({ berichten: [ruw('a')] });
        expect(await m.run()).toEqual({ opgehaald: 1, facturen: 1, nogTeDoen: 0, mislukt: 0 });
        expect(m.toegevoegd[0]).toMatchObject({ status: 'afgehandeld', hoe: 'voor_start', keuze: { map: 'facturen', bron: 'regel' }, koppels: { leverancierId: 7 } });
    });
    it('vraagt Gmail alleen om mail met een pdf, van 1 oktober tot 45 dagen terug: jongere mail zou in het kantoor als nieuwe levering tellen', async () => {
        const m = maak({ berichten: [] });
        await m.run();
        expect(m.log).toEqual([`lijst:filename:pdf -in:sent -in:drafts after:${s('2026-09-30T22:00:00Z')} before:${s('2026-11-13T04:30:00Z')}`]);
    });
    it('wat er al staat wordt niet opnieuw opgevraagd: de tweede ronde kost alleen de lijst', async () => {
        const m = maak({ berichten: [ruw('a'), ruw('b', { onderwerp: 'Folder' })] });
        await m.run();
        m.log.length = 0;
        expect(await m.run()).toEqual({ opgehaald: 0, facturen: 0, nogTeDoen: 0, mislukt: 0 });
        expect(m.log.filter((l) => l.startsWith('vol:'))).toEqual([]);
        expect(m.toegevoegd).toHaveLength(2);
    });
    it('geen factuur? Dan naar Overig, zonder AI te vragen, ook als een regel er een aanvraag of offerte van zou maken', async () => {
        const m = maak({ berichten: [ruw('a', { onderwerp: 'Huurovereenkomst' })] });
        await m.run();
        expect(m.toegevoegd[0]).toMatchObject({ keuze: { map: 'overig', bron: 'regel' }, status: 'afgehandeld' });
        const n = maak({ berichten: [ruw('a', { onderwerp: 'Factuur 2' })], ctx: { openOfferte: true } });
        await n.run();
        expect(n.toegevoegd[0].keuze.map).toBe('overig');
    });
    it('een kopie van zijn eigen verkoopfactuur is geen inkoopfactuur: die komt niet in een mapje waar het bonnenkistje kijkt', async () => {
        const m = maak({ berichten: [ruw('a', { onderwerp: 'Factuur F1 van ons' })], ctx: { vanEigenSite: true } });
        await m.run();
        expect(m.toegevoegd[0].keuze.map).toBe('verstuurd');
    });
    it('gearchiveerde mail telt mee; verstuurd, concept, spam en prullenbak niet', async () => {
        const m = maak({ berichten: [ruw('arch', { labels: ['CATEGORY_UPDATES'] }), ruw('sent', { labels: ['SENT'] }), ruw('spam', { labels: ['SPAM'] }), ruw('weg', { labels: ['TRASH'] }), ruw('concept', { labels: ['DRAFT'] })] });
        expect(await m.run()).toMatchObject({ opgehaald: 1 });
        expect(m.toegevoegd.map((r) => r.feiten.gmailId)).toEqual(['arch']);
    });
    it('dezelfde mail die er al onder een ander nummer staat, of twee keer in de lijst zit, komt er niet nog eens bij', async () => {
        const er: Bestaand = { id: 'r1', gmailId: 'ander', threadId: 't', messageId: '<zelfde@x>', status: 'open', vanMij: false };
        const m = maak({ berichten: [ruw('a', { messageId: '<zelfde@x>' }), ruw('b', { messageId: '<b@x>' }), ruw('c', { messageId: '<b@x>' })], bestaand: [er] });
        await m.run();
        expect(m.toegevoegd.map((r) => r.feiten.gmailId)).toEqual(['b']);
    });
    it('is de tijd op, dan stopt hij na een portie en gaat de volgende ochtend verder', async () => {
        const m = maak({ berichten: Array.from({ length: 45 }, (_, i) => ruw(`f${i}`)), tijdOp: () => true });
        expect(await m.run()).toEqual({ opgehaald: 20, facturen: 20, nogTeDoen: 25, mislukt: 0 });
        expect(await m.run()).toEqual({ opgehaald: 20, facturen: 20, nogTeDoen: 5, mislukt: 0 });
        expect(await m.run()).toEqual({ opgehaald: 5, facturen: 5, nogTeDoen: 0, mislukt: 0 });
        expect(new Set(m.toegevoegd.map((r) => r.feiten.gmailId)).size).toBe(45);
    });
    it('vraagt Gmail halverwege om rust of is de koppeling weg, dan stopt hij; wat al binnen was blijft staan', async () => {
        for (const fout of [new GmailTeDrukFout('Gmail gaf 429'), new GmailToegangFout()]) {
            const m = maak({ berichten: Array.from({ length: 30 }, (_, i) => ruw(`f${i}`)), struikel: { f25: fout } });
            await expect(m.run()).rejects.toThrow(fout.message);
            expect(m.toegevoegd).toHaveLength(20);
        }
    });
    it('één mail die niet op te halen is houdt de rest niet tegen, en telt als mislukt', async () => {
        const m = maak({ berichten: Array.from({ length: 30 }, (_, i) => ruw(`f${i}`)), struikel: { f5: new Error('Gmail gaf 500') } });
        expect(await m.run()).toEqual({ opgehaald: 29, facturen: 29, nogTeDoen: 0, mislukt: 1 });
    });
    it('is er nog nooit mail opgehaald, of valt er niets terug te kijken, dan vraagt hij Gmail niets', async () => {
        for (const o of [{ nooitOpgehaald: true }, { nu: new Date('2027-02-02T04:30:00Z') }]) {
            const m = maak({ berichten: [ruw('a')], ...o });
            expect(await m.run()).toEqual({ opgehaald: 0, facturen: 0, nogTeDoen: 0, mislukt: 0 });
            expect(m.log).toEqual([]);
        }
    });
});
