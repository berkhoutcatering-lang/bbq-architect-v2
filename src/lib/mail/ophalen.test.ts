import { afterEach, describe, expect, it, vi } from 'vitest';
import { GmailToegangFout, type RuwBericht } from '@/lib/souschef/gmail';
import { vanMij } from './bericht';
import { GmailTeDrukFout } from './gmailApi';
import { haalMailOp, haalTreffers, hersorteer, type MailBron, type MailOpslag, type NieuweRij, type TeHersorteren } from './ophalen';
import type { Bestaand, HistorieGebeurtenis } from './sync';
import { LEGE_CONTEXT, SORTEER_VERSIE, type Keuze, type SorteerContext } from './sorteer';

const NU = new Date('2026-12-08T08:00:00Z');
const dagenTerug = (n: number) => String(NU.getTime() - n * 86_400_000);

function ruw(id: string, o: { thread?: string; van?: string; onderwerp?: string; labels?: string[]; dagen?: number; lijst?: boolean }): RuwBericht {
    const koppen = [{ name: 'From', value: o.van ?? 'jan@x.nl' }, { name: 'Subject', value: o.onderwerp ?? 'Vraag' }, { name: 'Message-ID', value: `<${id}@x>` }];
    if (o.lijst) koppen.push({ name: 'List-Unsubscribe', value: '<mailto:a@b>' });
    return { id, threadId: o.thread ?? `t-${id}`, labelIds: o.labels ?? ['INBOX'], internalDate: dagenTerug(o.dagen ?? 0), snippet: 'hoi', payload: { headers: koppen } };
}

const LEEG_CTX: SorteerContext = LEGE_CONTEXT;
const GEEN_KOPPELS = { klantId: null, leadId: null, offerteId: null, eventId: null, winkelOrderId: null, leverancierId: null };

const b64 = (t: string) => Buffer.from(t, 'utf8').toString('base64url');

/** Zoals Gmail het echt geeft: de korte vorm (format=metadata) heeft alleen kopregels, de volledige ook tekst en bijlagen. */
function metBijlage(kaal: RuwBericht, tekst: string, bestand: string): RuwBericht {
    return { ...kaal, payload: { ...kaal.payload, mimeType: 'multipart/mixed', parts: [
        { partId: '0', mimeType: 'text/plain', body: { data: b64(tekst), size: tekst.length } },
        { partId: '1', mimeType: 'application/pdf', filename: bestand, body: { attachmentId: 'att-1', size: 1000 } },
    ] } };
}

interface Opzet {
    berichten: RuwBericht[]; vol?: RuwBericht[];
    /** Wat Gmail teruggeeft op de vier zoekopdrachten van de eerste ronde. */
    inbox?: string[]; sent?: string[]; metBijlage?: string[]; recent?: string[];
    stand?: { historyId: string } | null; historie?: HistorieGebeurtenis[] | 'te_oud'; bestaand?: Bestaand[]; fout?: boolean;
    /** Is de tijd van deze ronde op? Dan stopt hij na de portie waar hij mee bezig is. */
    tijdOp?: () => boolean;
    /** Bij dit bericht weigert Gmail (te veel verzoeken). */
    struikel?: string;
    struikelFout?: Error;
    /** Antwoorden op andere zoekopdrachten (het zoekvak). */
    zoek?: Record<string, string[]>;
}

function maak(o: Opzet) {
    const log: string[] = [];
    const toegevoegd: NieuweRij[] = [];
    const afgehandeld: string[] = [];
    let stand: { historyId: string } | null = o.stand ?? null;
    const bewaard: Parameters<MailOpslag['bewaarStand']>[0][] = [];
    const haal = (soort: 'meta' | 'vol', id: string) => {
        if (id === o.struikel) throw o.struikelFout ?? new Error('Gmail gaf 403 (te veel verzoeken)');
        log.push(`${soort}:${id}`);
        return (soort === 'vol' ? o.vol?.find((b) => b.id === id) : undefined) ?? o.berichten.find((b) => b.id === id) ?? null;
    };
    const bron: MailBron = {
        async lijstBerichten(q) {
            log.push(`lijst:${q}`);
            if (o.fout) throw new GmailToegangFout();
            if (q === 'in:inbox newer_than:14d') return o.inbox ?? [];
            if (q === 'in:sent newer_than:14d') return o.sent ?? [];
            if (q === 'newer_than:14d has:attachment') return o.metBijlage ?? [];
            if (q === 'in:inbox newer_than:3d') return o.recent ?? [];
            if (o.zoek?.[q]) return o.zoek[q];
            throw new Error(`onbekende zoekopdracht: ${q}`);
        },
        async haalMeta(id) { return haal('meta', id); },
        async haalVol(id) { return haal('vol', id); },
        async historieSinds(sinds) {
            log.push('historie');
            if (o.historie === 'te_oud') return { te_oud: true };
            /* Zoals Gmail: alleen wat ná dit punt gebeurde. */
            return { gebeurtenissen: (o.historie ?? []).filter((g) => !g.historieId || Number(g.historieId) > Number(sinds)), historyId: '900' };
        },
        async huidigeHistoryId() { return '500'; },
        async zorgVoorLabels(namen) { return Object.fromEntries(namen.map((n) => [n, `L:${n}`])); },
        async labelsVoorVeel(ids, w) { log.push(`labels:${w.erbij?.join()}:${ids.length}`); },
    };
    /** Wat al in de database staat: wat de test meegaf, plus wat deze en eerdere rondes toevoegden. */
    const rijen = (): Bestaand[] => [
        ...(o.bestaand ?? []),
        ...toegevoegd.map((r) => ({
            id: `rij:${r.feiten.gmailId}`, gmailId: r.feiten.gmailId, threadId: r.feiten.threadId, messageId: r.feiten.messageId,
            status: afgehandeld.includes(`rij:${r.feiten.gmailId}`) ? 'afgehandeld' : r.status, vanMij: vanMij(r.feiten), ontvangen: r.feiten.ontvangen.getTime(),
        })),
    ];
    const opslag: MailOpslag = {
        async stand() { return stand ? { historyId: stand.historyId, labels: {} } : null; },
        async bewaarStand(s) { stand = { historyId: s.historyId }; bewaard.push(s); log.push(`${s.tussenstand ? 'tussenstand' : 'stand'}:${s.historyId}`); },
        async bestaand(q) {
            return rijen().filter((b) => q.gmailIds.includes(b.gmailId) || q.threadIds.includes(b.threadId) || (!!b.messageId && q.messageIds.includes(b.messageId)));
        },
        async context(feiten) { return new Map(feiten.map((f) => [f.gmailId, { sorteer: LEEG_CTX, koppels: GEEN_KOPPELS }])); },
        async voegToe(nieuw) { toegevoegd.push(...nieuw); },
        async handelAfGmail(ids) { afgehandeld.push(...ids); log.push('afhandelen'); },
        async laatOudeClaimsLos(ouderDan) { log.push(`claims-los:${ouderDan.toISOString()}`); },
        async teHersorteren() { return []; },
        async zetMapOpnieuw() { return true; },
        async bewaarSorteerVersie() { /* niet in deze tests */ },
    };
    const aiTekst: string[] = [];
    const aiKies = async (_f: unknown, tekst: string) => { aiTekst.push(tekst); return { map: 'vragen' as const, reden: 'ai' }; };
    return { run: () => haalMailOp(bron, opslag, { nu: NU, aiKies, tijdOp: o.tijdOp }), bron, log, toegevoegd, afgehandeld, aiTekst, bewaard, stand: () => stand };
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
    it('ongedaan gemaakt: een oude "uit de inbox"-melding sluit de mail niet opnieuw', async () => {
        const m = maak({
            stand: { historyId: '100' }, berichten: [ruw('g1', { labels: ['INBOX'] })],
            historie: [{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }],
            bestaand: [{ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: null, status: 'open', vanMij: false }],
        });
        await m.run();
        expect(m.afgehandeld).toEqual([]);
    });
    it('echt gearchiveerd (de mail staat niet meer in de inbox) wordt wel afgehandeld', async () => {
        const m = maak({
            stand: { historyId: '100' }, berichten: [ruw('g1', { labels: ['CATEGORY_PERSONAL'] })],
            historie: [{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }],
            bestaand: [{ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: null, status: 'open', vanMij: false }],
        });
        await m.run();
        expect(m.afgehandeld).toEqual(['r1']);
    });
    it('klant mailde en hij antwoordde al in Gmail: komt binnen als afgehandeld, niet als wachtend', async () => {
        const m = maak({
            stand: { historyId: '100' },
            berichten: [ruw('in', { thread: 'T', dagen: 0.5 }), ruw('uit', { thread: 'T', dagen: 0.4, labels: ['SENT'], van: 'ik@hop-bites.nl' })],
            historie: [{ soort: 'nieuw', gmailId: 'in', threadId: 'T', labels: ['INBOX'] }, { soort: 'nieuw', gmailId: 'uit', threadId: 'T', labels: ['SENT'] }],
        });
        await m.run();
        expect(m.toegevoegd.find((x) => x.feiten.gmailId === 'in')).toMatchObject({ status: 'afgehandeld', hoe: 'gmail' });
    });
    it('laat na elke ronde claims los die langer dan tien minuten hangen, pas ná het afhandelen', async () => {
        const m = maak({
            stand: { historyId: '100' }, berichten: [],
            historie: [{ soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] }],
            bestaand: [{ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: null, status: 'open', vanMij: false }],
        });
        await m.run();
        const los = m.log.indexOf('claims-los:2026-12-08T07:50:00.000Z');
        expect(los).toBeGreaterThan(m.log.indexOf('afhandelen'));
        const eerste = maak({ berichten: [ruw('c', { dagen: 1 })], inbox: ['c'] });
        await eerste.run();
        expect(eerste.log).toContain('claims-los:2026-12-08T07:50:00.000Z');
    });
    it('onthoudt het begin van de ronde als "tot hier gelezen": mail die tijdens de ronde binnenkomt is dan nog nieuw voor het zoekvak', async () => {
        const m = maak({ stand: { historyId: '100' }, berichten: [ruw('n', { dagen: 0 })], historie: [{ soort: 'nieuw', gmailId: 'n', threadId: 't-n', labels: ['INBOX'] }] });
        await m.run();
        expect(m.bewaard.map((s) => s.gelezenOp)).toEqual([NU]);
        const eerste = maak({ berichten: [ruw('c', { dagen: 1 })], inbox: ['c'] });
        await eerste.run();
        expect(eerste.bewaard.map((s) => s.gelezenOp)).toEqual([NU]);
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
    it('factuur met pdf komt in Facturen: bijlagen staan alleen in de volledige Gmail-vorm', async () => {
        const kaal = ruw('f', { van: 'administratie@slager.nl', onderwerp: 'Factuur 2026-1187', dagen: 1 });
        const m = maak({ berichten: [kaal], vol: [metBijlage(kaal, 'Bijgaand onze factuur over week 49.', 'Factuur-2026-1187.pdf')], inbox: ['f'], metBijlage: ['f'] });
        await m.run();
        expect(m.toegevoegd[0].keuze).toMatchObject({ map: 'facturen', bron: 'regel' });
        expect(m.toegevoegd[0].feiten.bijlagen).toEqual([{ deel: '1', naam: 'Factuur-2026-1187.pdf', soort: 'application/pdf' }]);
    });
    it('de AI krijgt de tekst van de mail, niet alleen het onderwerp', async () => {
        const kaal = ruw('q', { onderwerp: 'Vraagje', dagen: 0 });
        const m = maak({ berichten: [kaal], vol: [metBijlage(kaal, 'Zit er selderij in de rub van de brisket?', 'foto.pdf')], inbox: ['q'], recent: ['q'] });
        await m.run();
        expect(m.aiTekst[0]).toContain('Vraagje');
        expect(m.aiTekst[0]).toContain('Zit er selderij in de rub van de brisket?');
    });
    it('zet BBQ-labels in Gmail', async () => {
        const m = maak({ berichten: [ruw('c', { dagen: 1 })], inbox: ['c'] });
        await m.run();
        expect(m.log).toContain('labels:L:BBQ/Vragen:1');
    });
});

const eigen = { labels: ['SENT'], van: 'ik@hop-bites.nl' };
const reeks = (n: number, o: Parameters<typeof ruw>[1] = {}) => Array.from({ length: n }, (_, i) => ruw(`m${i}`, { thread: `T${i}`, ...o }));
const begint = (log: string[], kop: string) => log.filter((l) => l.startsWith(kop));

describe('haalMailOp: binnen het tegoed van Google blijven', () => {
    it('eerste keer: alleen mail met een bijlage en mail van de laatste drie dagen komt volledig binnen, de rest kort', async () => {
        const m = maak({
            berichten: [ruw('oud', { dagen: 9 }), ruw('pdf', { dagen: 9 }), ruw('vers', { dagen: 1 }), ruw('s', { dagen: 5, ...eigen })],
            inbox: ['vers', 'oud', 'pdf'], sent: ['s'], metBijlage: ['pdf'], recent: ['vers'],
        });
        await m.run();
        expect(begint(m.log, 'vol:').sort()).toEqual(['vol:pdf', 'vol:vers']);
        expect(begint(m.log, 'meta:').sort()).toEqual(['meta:oud', 'meta:s']);
        expect(m.toegevoegd).toHaveLength(4);
    });
    it('eerste keer: is de tijd op, dan blijft staan wat binnen is, en de volgende ronde haalt de rest zonder dubbel werk', async () => {
        const berichten = reeks(50, { dagen: 5 });
        const m = maak({ berichten, inbox: berichten.map((b) => b.id), tijdOp: () => true });

        const eerste = await m.run();
        expect(eerste).toMatchObject({ nieuw: 20, nogTeDoen: 30, eersteKeer: true });
        expect(m.toegevoegd).toHaveLength(20);
        expect(m.stand()).toBeNull(); // nog niet klaar: de volgende ronde begint weer bij de lijst

        expect(await m.run()).toMatchObject({ nieuw: 20, nogTeDoen: 10 });
        expect(m.stand()).toBeNull();

        expect(await m.run()).toMatchObject({ nieuw: 10, nogTeDoen: 0 });
        expect(m.stand()).toEqual({ historyId: '500' });
        expect(new Set(m.toegevoegd.map((r) => r.feiten.gmailId)).size).toBe(50);
        expect(begint(m.log, 'meta:')).toHaveLength(50); // elke mail is één keer bij Gmail opgevraagd
    });
    it('eerste keer zonder tijdsgrens: alles in één ronde, en de labels in Gmail in één keer', async () => {
        const berichten = reeks(45, { dagen: 5 });
        const m = maak({ berichten, inbox: berichten.map((b) => b.id) });
        expect(await m.run()).toMatchObject({ nieuw: 45, nogTeDoen: 0 });
        expect(begint(m.log, 'labels:')).toEqual(['labels:L:BBQ/Vragen:45']);
    });
    it('eerste keer: weigert Gmail halverwege, dan is wat al binnen was niet verloren', async () => {
        const berichten = reeks(50, { dagen: 5 });
        const m = maak({ berichten, inbox: berichten.map((b) => b.id), struikel: 'm25' });
        await expect(m.run()).rejects.toThrow('te veel verzoeken');
        expect(m.toegevoegd).toHaveLength(20);
        expect(m.stand()).toBeNull();
    });
    it('eerste keer: zijn eigen antwoord telt ook als de vraag in een latere portie zit', async () => {
        const vragen = reeks(25, { dagen: 10 });
        const m = maak({ berichten: [...vragen, ruw('s', { dagen: 9, thread: 'T24', ...eigen })], inbox: vragen.map((b) => b.id), sent: ['s'] });
        await m.run();
        const status = (id: string) => m.toegevoegd.find((r) => r.feiten.gmailId === id)?.status;
        expect(status('m24')).toBe('afgehandeld'); // beantwoord, 10 dagen oud
        expect(status('m23')).toBe('open'); // niet beantwoord
    });
    it('eerste keer, verder gaan: verstuurde mail die er al staat telt nog steeds als antwoord', async () => {
        const vragen = reeks(25, { dagen: 10 });
        const m = maak({ berichten: [...vragen, ruw('s', { dagen: 9, thread: 'T24', ...eigen })], inbox: vragen.map((b) => b.id), sent: ['s'], tijdOp: () => true });
        await m.run(); // de verstuurde mail en de eerste 19 vragen
        await m.run(); // de rest, in een nieuwe ronde
        expect(m.toegevoegd.find((r) => r.feiten.gmailId === 'm24')?.status).toBe('afgehandeld');
        expect(begint(m.log, 'meta:s')).toHaveLength(1);
    });
    it('bijhouden: veel nieuwe mail en de tijd is op: de stand blijft staan en de volgende ronde gaat verder', async () => {
        const berichten = reeks(30, { dagen: 0 });
        const m = maak({
            stand: { historyId: '100' }, berichten, tijdOp: () => true,
            historie: berichten.map((b) => ({ soort: 'nieuw' as const, gmailId: b.id, threadId: b.threadId, labels: ['INBOX'] })),
        });
        expect(await m.run()).toMatchObject({ nieuw: 20, nogTeDoen: 10, eersteKeer: false });
        expect(m.stand()).toEqual({ historyId: '100' });
        expect(await m.run()).toMatchObject({ nieuw: 10, nogTeDoen: 0, eersteKeer: false });
        expect(m.stand()).toEqual({ historyId: '900' });
        expect(begint(m.log, 'vol:')).toHaveLength(30);
        expect(begint(m.log, 'lijst:')).toEqual([]);
    });
    it('bijhouden: "uit de inbox gehaald" wacht tot alle nieuwe mail binnen is', async () => {
        const berichten = reeks(30, { dagen: 0 });
        const m = maak({
            stand: { historyId: '100' }, berichten, tijdOp: () => true,
            historie: [
                { soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'] },
                ...berichten.map((b) => ({ soort: 'nieuw' as const, gmailId: b.id, threadId: b.threadId, labels: ['INBOX'] })),
            ],
            bestaand: [{ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: null, status: 'open', vanMij: false }],
        });
        await m.run();
        expect(m.afgehandeld).toEqual([]);
        const tweede = await m.run();
        expect(m.afgehandeld).toEqual(['r1']);
        expect(tweede.afgehandeld).toBe(1);
    });
    it('bijhouden: zijn antwoord in een latere portie sluit de vraag die al als wachtend binnen was', async () => {
        const vulling = reeks(25, { dagen: 0 });
        const vraag = ruw('vraag', { thread: 'TV', dagen: 0.5 });
        const antwoord = ruw('antwoord', { thread: 'TV', dagen: 0.1, ...eigen });
        const alle = [vraag, ...vulling, antwoord];
        const m = maak({ stand: { historyId: '100' }, berichten: alle, historie: alle.map((b) => ({ soort: 'nieuw' as const, gmailId: b.id, threadId: b.threadId, labels: b.labelIds ?? [] })) });
        await m.run();
        expect(m.toegevoegd.find((r) => r.feiten.gmailId === 'vraag')?.status).toBe('open');
        expect(m.afgehandeld).toEqual(['rij:vraag']);
    });
});

describe('haalMailOp: bijhouden met een wijzer in de geschiedenis van Gmail', () => {
    /** Meldingen zoals Gmail ze geeft: elk met zijn eigen punt in de geschiedenis, oplopend vanaf 101. */
    const meldingen = (berichten: RuwBericht[], vanaf = 101): HistorieGebeurtenis[] =>
        berichten.map((b, i) => ({ soort: 'nieuw' as const, gmailId: b.id, threadId: b.threadId, labels: ['INBOX'], historieId: String(vanaf + i) }));
    const totKlaar = async (m: ReturnType<typeof maak>, max = 12) => {
        const uitslagen = [];
        for (let i = 0; i < max; i++) {
            uitslagen.push(await m.run());
            if (uitslagen[i].nogTeDoen === 0) break;
        }
        return uitslagen;
    };

    it('na elke portie schuift de stand op, en de volgende ronde gaat daar verder', async () => {
        const berichten = reeks(30, { dagen: 0 });
        const m = maak({ stand: { historyId: '100' }, berichten, historie: meldingen(berichten), tijdOp: () => true });
        expect(await m.run()).toMatchObject({ nieuw: 20, nogTeDoen: 10, eersteKeer: false });
        expect(m.stand()).toEqual({ historyId: '120' });
        expect(await m.run()).toMatchObject({ nieuw: 10, nogTeDoen: 0 });
        expect(m.stand()).toEqual({ historyId: '900' });
        expect(begint(m.log, 'vol:')).toHaveLength(30);
    });
    it('een tussenstand telt niet als "alles is opgehaald": zoeken mag nieuwe mail dan nog niet als oud wegzetten', async () => {
        const berichten = reeks(30, { dagen: 0 });
        const m = maak({ stand: { historyId: '100' }, berichten, historie: meldingen(berichten), tijdOp: () => true });
        await m.run();
        expect(m.log).toContain('tussenstand:120');
        expect(begint(m.log, 'stand:')).toEqual([]);
        await m.run();
        expect(m.log).toContain('stand:900');
    });
    it('mail die hij in Gmail al weggooide houdt de rij niet op: elke mail wordt één keer opgevraagd', async () => {
        const weg = Array.from({ length: 70 }, (_, i) => ({ id: `weg${i}`, threadId: `W${i}` }) as RuwBericht); // staan niet meer in Gmail
        const echt = reeks(5, { dagen: 0 });
        const m = maak({ stand: { historyId: '100' }, berichten: echt, historie: meldingen([...weg, ...echt]), tijdOp: () => true });
        const uitslagen = await totKlaar(m);
        expect(uitslagen[uitslagen.length - 1].nogTeDoen).toBe(0);
        expect(m.toegevoegd.map((r) => r.feiten.gmailId).sort()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
        expect(begint(m.log, 'vol:')).toHaveLength(75);
        expect(m.stand()).toEqual({ historyId: '900' });
    });
    it('"uit de inbox gehaald" wordt op zijn eigen plek in de rij verwerkt, niet eerder', async () => {
        const berichten = reeks(30, { dagen: 0 });
        const m = maak({
            stand: { historyId: '100' }, berichten, tijdOp: () => true,
            historie: [...meldingen(berichten.slice(0, 25)), { soort: 'label_weg', gmailId: 'g1', labels: ['INBOX'], historieId: '126' }, ...meldingen(berichten.slice(25), 127)],
            bestaand: [{ id: 'r1', gmailId: 'g1', threadId: 't1', messageId: null, status: 'open', vanMij: false }],
        });
        const eerste = await m.run();
        expect(m.afgehandeld).toEqual([]);
        expect(eerste.afgehandeld).toBe(0);
        const tweede = await m.run();
        expect(m.afgehandeld).toEqual(['r1']);
        expect(tweede).toMatchObject({ afgehandeld: 1, nogTeDoen: 0 });
    });
    it('één punt in de geschiedenis met meerdere berichten wordt niet doormidden geknipt: anders slaat de volgende ronde de rest over', async () => {
        const berichten = reeks(30, { dagen: 0 });
        /* m18 t/m m22 horen bij hetzelfde punt (119): de grens van twintig valt er middenin. */
        const punt = (i: number) => String(i < 18 ? 101 + i : i <= 22 ? 119 : 97 + i);
        const historie = berichten.map((b, i) => ({ soort: 'nieuw' as const, gmailId: b.id, threadId: b.threadId, labels: ['INBOX'], historieId: punt(i) }));
        const m = maak({ stand: { historyId: '100' }, berichten, historie, tijdOp: () => true });
        const uitslagen = await totKlaar(m);
        expect(uitslagen[uitslagen.length - 1].nogTeDoen).toBe(0);
        expect(m.toegevoegd.map((r) => r.feiten.gmailId).sort()).toEqual(berichten.map((b) => b.id).sort());
        expect(begint(m.log, 'tussenstand:')).toEqual(['tussenstand:119']);
        expect(begint(m.log, 'vol:')).toHaveLength(30);
    });
    it('loopt een ronde stuk ná een tussenstand, dan gaat de volgende verder vanaf dat punt en komt alles één keer binnen', async () => {
        const berichten = reeks(50, { dagen: 0 });
        const opzet: Opzet = { stand: { historyId: '100' }, berichten, historie: meldingen(berichten), struikel: 'm25', struikelFout: new Error('Gmail gaf 500') };
        const m = maak(opzet);
        await expect(m.run()).rejects.toThrow('Gmail gaf 500');
        expect(m.stand()).toEqual({ historyId: '120' });
        expect(m.toegevoegd).toHaveLength(20);
        expect(begint(m.log, 'labels:')).toEqual(['labels:L:BBQ/Vragen:20']); // het eerste stuk had zijn label al vóór de fout
        opzet.struikel = undefined;
        expect(await m.run()).toMatchObject({ nieuw: 30, nogTeDoen: 0 });
        expect(new Set(m.toegevoegd.map((r) => r.feiten.gmailId)).size).toBe(50);
        expect(m.toegevoegd).toHaveLength(50);
        expect(m.stand()).toEqual({ historyId: '900' });
        expect(begint(m.log, 'vol:m0')).toHaveLength(1); // wat vóór de tussenstand binnen was, wordt niet opnieuw opgevraagd
    });
    it('weigert Gmail halverwege een eerste ronde met een gewone fout, dan krijgt wat al binnen was toch zijn label in Gmail', async () => {
        const berichten = reeks(50, { dagen: 5 });
        const m = maak({ berichten, inbox: berichten.map((b) => b.id), struikel: 'm25', struikelFout: new Error('Gmail gaf 500') });
        await expect(m.run()).rejects.toThrow('Gmail gaf 500');
        expect(begint(m.log, 'labels:')).toEqual(['labels:L:BBQ/Vragen:20']);
    });
    it('weigert Gmail omdat het te druk is, dan vragen we niet óók nog om labels', async () => {
        const berichten = reeks(50, { dagen: 5 });
        const m = maak({ berichten, inbox: berichten.map((b) => b.id), struikel: 'm25', struikelFout: new GmailTeDrukFout('Gmail gaf 403 (te veel verzoeken)') });
        await expect(m.run()).rejects.toBeInstanceOf(GmailTeDrukFout);
        expect(begint(m.log, 'labels:')).toEqual([]);
        expect(m.toegevoegd).toHaveLength(20);
    });
});

describe('haalTreffers: zoektreffers die we nog niet kennen', () => {
    const kaal = ruw('pdf', { van: 'administratie@slager.nl', onderwerp: 'Factuur 2025-0412', dagen: 200, labels: [] });
    const berichten = [kaal, ruw('los', { dagen: 300, labels: [] })];
    const vol = [metBijlage(kaal, 'Bijgaand onze factuur.', 'Factuur-2025-0412.pdf')];

    it('een treffer met een bijlage komt volledig binnen (anders mist de paperclip), de rest kort', async () => {
        const m = maak({ berichten, vol, zoek: { '(slager) has:attachment': ['pdf'] } });
        const feiten = await haalTreffers(m.bron, 'slager', ['pdf', 'los']);
        expect(begint(m.log, 'vol:')).toEqual(['vol:pdf']);
        expect(begint(m.log, 'meta:')).toEqual(['meta:los']);
        expect(feiten.find((f) => f.gmailId === 'pdf')?.bijlagen).toEqual([{ deel: '1', naam: 'Factuur-2025-0412.pdf', soort: 'application/pdf' }]);
        expect(feiten.map((f) => f.gmailId).sort()).toEqual(['los', 'pdf']);
    });
    it('lukt het navragen van de bijlagen niet, dan komt alles kort binnen: zoeken blijft werken', async () => {
        const m = maak({ berichten, vol }); // de nep-Gmail kent deze zoekopdracht niet en geeft een fout
        const feiten = await haalTreffers(m.bron, 'slager', ['pdf', 'los']);
        expect(begint(m.log, 'vol:')).toEqual([]);
        expect(feiten).toHaveLength(2);
    });
    it('een verlopen koppeling is geen "geen bijlagen": die fout gaat naar boven', async () => {
        const m = maak({ berichten, fout: true });
        await expect(haalTreffers(m.bron, 'slager', ['pdf'])).rejects.toBeInstanceOf(GmailToegangFout);
    });
    it('concepten, spam en prullenbak komen niet in de zoekuitslag', async () => {
        const m = maak({ berichten: [ruw('d', { labels: ['DRAFT'] }), ruw('s', { labels: ['SPAM'] }), ruw('t', { labels: ['TRASH'] }), ruw('ok', { labels: [] })], zoek: { '(x) has:attachment': [] } });
        expect((await haalTreffers(m.bron, 'x', ['d', 's', 't', 'ok', 'weg'])).map((f) => f.gmailId)).toEqual(['ok']);
    });
});

describe('haalMailOp en de versie van de sorteerregels', () => {
    it('de allereerste ronde is meteen met de huidige regels gesorteerd: dat schrijft hij erbij', async () => {
        const m = maak({ berichten: [ruw('c', { dagen: 1 })], inbox: ['c'] });
        await m.run();
        expect(m.bewaard.at(-1)).toMatchObject({ eersteKeer: true, sorteerVersie: SORTEER_VERSIE });
    });
    it('een gewone ronde zegt niets over de versie: de mail die er al stond is niet opnieuw gesorteerd', async () => {
        const m = maak({ stand: { historyId: '100' }, berichten: [ruw('n', { dagen: 0 })], historie: [{ soort: 'nieuw', gmailId: 'n', threadId: 't-n', labels: ['INBOX'] }] });
        await m.run();
        expect(m.bewaard.at(-1)?.sorteerVersie).toBeUndefined();
    });
    it('opnieuw lijsten omdat Gmail de oude stand niet meer kent: ook dan blijft de versie staan', async () => {
        const m = maak({ stand: { historyId: '100' }, historie: 'te_oud', berichten: [ruw('c', { dagen: 1 })], inbox: ['c'] });
        await m.run();
        expect(m.bewaard.at(-1)).toMatchObject({ eersteKeer: true });
        expect(m.bewaard.at(-1)?.sorteerVersie).toBeUndefined();
    });
});

describe('hersorteer: de regels zijn veranderd, wachtende mail gaat er opnieuw langs', () => {
    afterEach(() => vi.restoreAllMocks());
    const LABELS = { 'BBQ/Aanvragen': 'L-aanvragen', 'BBQ/Offertes': 'L-offertes', 'BBQ/Facturen': 'L-facturen', 'BBQ/Vragen': 'L-vragen', 'BBQ/Overig': 'L-overig' };
    const rij = (gmailId: string, o: Partial<TeHersorteren> = {}): TeHersorteren => ({ id: `rij:${gmailId}`, gmailId, map: 'vragen', bron: 'ai', heeftBijlage: false, ...o });

    function opzet(o: {
        versie?: number | null; rijen?: TeHersorteren[]; berichten?: RuwBericht[]; vol?: RuwBericht[];
        ctx?: Record<string, Partial<SorteerContext>>; labels?: Record<string, string>;
        zelfVerplaatst?: string[]; struikel?: string; struikelFout?: Error; labelFout?: boolean; ai?: Keuze; zetFout?: string;
    }) {
        const log: string[] = [];
        const gezet: { id: string; keuze: Keuze & { bron: 'regel' | 'ai' } }[] = [];
        const labelWissels: { ids: string[]; erbij?: string[]; eraf?: string[] }[] = [];
        const versies: number[] = [];
        const aiGevraagd: string[] = [];
        const haal = (soort: 'meta' | 'vol', id: string) => {
            if (id === o.struikel) throw o.struikelFout ?? new Error('Gmail gaf 403 (te veel verzoeken)');
            log.push(`${soort}:${id}`);
            return (soort === 'vol' ? o.vol?.find((b) => b.id === id) : undefined) ?? o.berichten?.find((b) => b.id === id) ?? null;
        };
        const nooit = async (): Promise<never> => { throw new Error('hoort hier niet te gebeuren'); };
        const bron: MailBron = {
            lijstBerichten: nooit, historieSinds: nooit, huidigeHistoryId: nooit,
            async haalMeta(id) { return haal('meta', id); },
            async haalVol(id) { return haal('vol', id); },
            async zorgVoorLabels(namen) { log.push(`zorg:${namen.length}`); return Object.fromEntries(namen.map((n) => [n, `nieuw:${n}`])); },
            async labelsVoorVeel(ids, w) { if (o.labelFout) throw new Error('Gmail gaf 500'); labelWissels.push({ ids, ...w }); log.push('labels'); },
        };
        const opslag: MailOpslag = {
            async stand() { return o.versie === null ? null : { historyId: '100', labels: o.labels ?? LABELS, sorteerVersie: o.versie ?? SORTEER_VERSIE - 1 }; },
            bewaarStand: nooit, bestaand: nooit, voegToe: nooit, handelAfGmail: nooit, laatOudeClaimsLos: nooit,
            async context(feiten) { return new Map(feiten.map((f) => [f.gmailId, { sorteer: { ...LEEG_CTX, ...(o.ctx?.[f.gmailId] ?? {}) }, koppels: GEEN_KOPPELS }])); },
            async teHersorteren(max) { log.push(`vraag:${max}`); return (o.rijen ?? []).slice(0, max); },
            async zetMapOpnieuw(id, keuze) { if (id === o.zetFout) throw new Error('database weg'); if (o.zelfVerplaatst?.includes(id)) return false; gezet.push({ id, keuze }); log.push(`zet:${id}`); return true; },
            async bewaarSorteerVersie(v) { versies.push(v); log.push(`versie:${v}`); },
        };
        const aiKies = async (f: { gmailId: string }) => { aiGevraagd.push(f.gmailId); return o.ai ?? { map: 'vragen' as const, reden: 'ai' }; };
        return { run: () => hersorteer(bron, opslag, aiKies), log, gezet, labelWissels, versies, aiGevraagd };
    }

    it('zijn de regels niet veranderd, dan gebeurt er niets en vragen we Gmail niets', async () => {
        const m = opzet({ versie: SORTEER_VERSIE, rijen: [rij('a')], berichten: [ruw('a', {})] });
        expect(await m.run()).toEqual({ bekeken: 0, verplaatst: 0 });
        expect(m.log).toEqual([]);
    });
    it('is er nog nooit mail opgehaald, dan valt er niets te sorteren', async () => {
        const m = opzet({ versie: null });
        await m.run();
        expect(m.log).toEqual([]);
    });
    it('een factuur die de AI in Vragen zette gaat naar Facturen: in de database en met het label in Gmail', async () => {
        const kaal = ruw('h', { van: 'henri@boer.nl', onderwerp: 'Factuurnummer 2026123' });
        const m = opzet({ rijen: [rij('h', { heeftBijlage: true })], berichten: [kaal], vol: [metBijlage(kaal, 'Zie bijlage', 'scan.pdf')] });
        expect(await m.run()).toEqual({ bekeken: 1, verplaatst: 1 });
        expect(m.log.filter((l) => l.includes(':h'))).toEqual(['vol:h', 'zet:rij:h']); // volledig: alleen daar staat de bijlage in
        expect(m.gezet).toEqual([{ id: 'rij:h', keuze: { map: 'facturen', reden: 'In Facturen omdat: pdf en er staat factuur in onderwerp of bestandsnaam', bron: 'regel' } }]);
        expect(m.labelWissels).toEqual([{ ids: ['h'], erbij: ['L-facturen'], eraf: ['L-vragen'] }]);
        expect(m.versies).toEqual([SORTEER_VERSIE]);
    });
    it('mail zonder bijlage halen we in de korte vorm op: een derde van de kosten bij Google', async () => {
        const m = opzet({ rijen: [rij('k', { map: 'aanvragen', bron: 'regel' })], berichten: [ruw('k', { van: 'jan@x.nl' })], ctx: { k: { vanJezelf: true, vanEigenSite: true } } });
        await m.run();
        expect(m.log).toContain('meta:k');
        expect(m.log).not.toContain('vol:k');
        expect(m.gezet[0]).toMatchObject({ id: 'rij:k', keuze: { map: 'vragen', bron: 'regel' } });
    });
    it('koos de AI eerder en beslist er nog steeds geen regel, dan blijft de mail staan en vragen we de AI niet opnieuw', async () => {
        const m = opzet({ rijen: [rij('a', { map: 'offertes', bron: 'ai' })], berichten: [ruw('a', {})], ai: { map: 'vragen', reden: 'ai' } });
        expect(await m.run()).toEqual({ bekeken: 1, verplaatst: 0 });
        expect(m.aiGevraagd).toEqual([]);
        expect(m.gezet).toEqual([]);
        expect(m.labelWissels).toEqual([]);
        expect(m.versies).toEqual([SORTEER_VERSIE]);
    });
    it('besliste een regel eerder en nu niet meer, dan kiest de AI', async () => {
        /* Een leveringsorder van een leverancier met een pdf: was "Facturen", is nu geen regel meer. */
        const kaal = ruw('b', { van: 'verkoop@beefclub.nl', onderwerp: 'Leveringsorder 4411' });
        const m = opzet({ rijen: [rij('b', { map: 'facturen', bron: 'regel', heeftBijlage: true })], berichten: [kaal], vol: [metBijlage(kaal, 'Zie bijlage', 'order.pdf')], ctx: { b: { isLeverancier: true } }, ai: { map: 'overig', reden: 'In Overig omdat: geen actie nodig' } });
        await m.run();
        expect(m.aiGevraagd).toEqual(['b']);
        expect(m.gezet).toEqual([{ id: 'rij:b', keuze: { map: 'overig', reden: 'In Overig omdat: geen actie nodig', bron: 'ai' } }]);
        expect(m.labelWissels).toEqual([{ ids: ['b'], erbij: ['L-overig'], eraf: ['L-facturen'] }]);
    });
    it('komt er hetzelfde mapje uit, dan verandert er niets', async () => {
        const m = opzet({ rijen: [rij('n', { map: 'overig', bron: 'regel' })], berichten: [ruw('n', { lijst: true })] });
        expect(await m.run()).toEqual({ bekeken: 1, verplaatst: 0 });
        expect(m.gezet).toEqual([]);
        expect(m.labelWissels).toEqual([]);
    });
    it('zette hij de mail intussen zelf ergens neer, dan blijft ook het label in Gmail zoals hij het zette', async () => {
        const m = opzet({ rijen: [rij('n', { map: 'vragen', bron: 'ai' })], berichten: [ruw('n', { lijst: true })], zelfVerplaatst: ['rij:n'] });
        expect(await m.run()).toEqual({ bekeken: 1, verplaatst: 0 });
        expect(m.labelWissels).toEqual([]);
    });
    it('mail die in Gmail weg is of niet meer in de inbox staat, blijft liggen', async () => {
        const m = opzet({ rijen: [rij('weg'), rij('archief')], berichten: [ruw('archief', { lijst: true, labels: ['CATEGORY_UPDATES'] })] });
        expect(await m.run()).toEqual({ bekeken: 2, verplaatst: 0 });
        expect(m.gezet).toEqual([]);
        expect(m.versies).toEqual([SORTEER_VERSIE]);
    });
    it('meer dan één portie: alles komt aan bod, mails naar hetzelfde mapje gaan samen, en de versie wordt pas aan het eind bewaard', async () => {
        const ids = Array.from({ length: 45 }, (_, i) => `n${i}`);
        const m = opzet({ rijen: ids.map((id) => rij(id)), berichten: ids.map((id) => ruw(id, { lijst: true })) });
        expect(await m.run()).toEqual({ bekeken: 45, verplaatst: 45 });
        expect(m.log[0]).toBe('vraag:150');
        expect(m.labelWissels.map((w) => w.ids.length)).toEqual([20, 20, 5]); // per portie één verzoek aan Gmail, niet per mail
        expect(m.labelWissels.every((w) => w.erbij?.[0] === 'L-overig' && w.eraf?.[0] === 'L-vragen')).toBe(true);
        expect(m.log.at(-1)).toBe(`versie:${SORTEER_VERSIE}`);
        expect(m.log.filter((l) => l.startsWith('versie:'))).toHaveLength(1);
    });
    it('breekt het midden in een portie af, dan krijgt wat al verplaatst is toch zijn label in Gmail', async () => {
        const ids = ['n0', 'n1', 'n2', 'n3'];
        const m = opzet({ rijen: ids.map((id) => rij(id)), berichten: ids.map((id) => ruw(id, { lijst: true })), zetFout: 'rij:n2' });
        await expect(m.run()).rejects.toThrow('database weg');
        expect(m.labelWissels).toEqual([{ ids: ['n0', 'n1'], erbij: ['L-overig'], eraf: ['L-vragen'] }]);
        expect(m.versies).toEqual([]);
    });
    it('geeft Gmail op één mail een gewone fout, dan blijft die portie zoals hij was en gaat de rest door: één kapotte mail houdt het niet eeuwig tegen', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const ids = Array.from({ length: 45 }, (_, i) => `n${i}`);
        const m = opzet({ rijen: ids.map((id) => rij(id)), berichten: ids.map((id) => ruw(id, { lijst: true })), struikel: 'n25', struikelFout: new Error('Gmail gaf 500') });
        expect(await m.run()).toEqual({ bekeken: 45, verplaatst: 25 });
        expect(m.labelWissels.map((w) => w.ids.length)).toEqual([20, 5]);
        expect(m.versies).toEqual([SORTEER_VERSIE]);
        expect(console.error).toHaveBeenCalledWith('[mail/hersorteren]', 'portie overgeslagen: Gmail gaf 500');
    });
    it('is de koppeling met Gmail weg, dan stopt het meteen en is de versie niet bewaard', async () => {
        const m = opzet({ rijen: [rij('n0')], berichten: [ruw('n0', { lijst: true })], struikel: 'n0', struikelFout: new GmailToegangFout() });
        await expect(m.run()).rejects.toThrow(GmailToegangFout);
        expect(m.versies).toEqual([]);
    });
    it('vraagt Google om rust, dan stopt het en is de versie niet bewaard: de volgende ronde maakt het af. Wat al verplaatst is heeft zijn label', async () => {
        const ids = Array.from({ length: 30 }, (_, i) => `n${i}`);
        const m = opzet({ rijen: ids.map((id) => rij(id)), berichten: ids.map((id) => ruw(id, { lijst: true })), struikel: 'n25', struikelFout: new GmailTeDrukFout('Gmail gaf 429') });
        await expect(m.run()).rejects.toThrow(GmailTeDrukFout);
        expect(m.versies).toEqual([]);
        expect(m.gezet).toHaveLength(20);
        expect(m.labelWissels.map((w) => w.ids.length)).toEqual([20]);
    });
    it('lukt het label in Gmail niet, dan staan de mapjes toch goed en is het klaar: labels zijn extra', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const m = opzet({ rijen: [rij('n')], berichten: [ruw('n', { lijst: true })], labelFout: true });
        expect(await m.run()).toEqual({ bekeken: 1, verplaatst: 1 });
        expect(m.gezet).toHaveLength(1);
        expect(m.versies).toEqual([SORTEER_VERSIE]);
        expect(console.error).toHaveBeenCalledWith('[mail/labels]', 'Gmail gaf 500');
    });
    it('kent de stand een label nog niet, dan zoekt hij het op in plaats van een leeg label te sturen', async () => {
        const m = opzet({ rijen: [rij('n')], berichten: [ruw('n', { lijst: true })], labels: { 'BBQ/Vragen': 'L-vragen' } });
        await m.run();
        expect(m.labelWissels).toEqual([{ ids: ['n'], erbij: ['nieuw:BBQ/Overig'], eraf: ['L-vragen'] }]);
    });
});
