/**
 * Het mail-leerlog op een echte Postgres, met verzonnen mail en een nagemaakte Gmail. Er gaat niets het internet op.
 *
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/live-aanvulling.sql"
 *   npm --prefix tools/testdb run sql -- "$PWD/tools/testdb/mensen.sql"
 *   TESTDB_ENV=tools/testdb/.api/ba.env npx vitest run src/lib/mail/leerlogServer.db.test.ts
 *
 * Zonder TESTDB_ENV slaat hij zichzelf over.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { alsGebruiker, alsServer, eis, lokaal } from '@/app/kantoor/levering.test-helper';
import type { RuwBericht } from '@/lib/souschef/gmail';
import { maakDeur } from './deur';
import { metLeerlog, type Leerregel } from './leerlog';
import { GmailStatusFout } from './gmailApi';
import { bewaarLeerregel, laadBestellingen, leesConcept, telGmailAntwoorden } from './leerlogServer';
import { verstuurAntwoord } from './versturen';

vi.mock('server-only', () => ({}));

const ORG = '00000000-0000-4000-8000-0000000000a4', IK = '00000000-0000-4000-8000-0000000000e4', ANDER = '00000000-0000-4000-8000-0000000000e5', ANDER_ORG = '00000000-0000-4000-8000-0000000000a5';
const uur = 3_600_000, NU = Date.now(), op = (uren: number) => new Date(NU - uren * uur);
const TEKST = 'Hoi Eva,\n\nWoensdag vanaf 09:00 uur staat je plank klaar. Het totaal is € 24,80 en dat betaal je bij het afhalen.\n\nGroet,\nMathijs';

describe.skipIf(!lokaal)('mail-leerlog (testdatabase)', () => {
    const sb = lokaal ? alsServer() : (null as never);
    const merk = `leer${Math.floor(Math.random() * 1e9)}`;
    const berichten = new Map<string, RuwBericht[]>();
    let n = 0;
    const gevraagd: string[] = [];
    const gmail = { haalGesprek: async (t: string) => { gevraagd.push(t); return berichten.get(t) ?? []; } };
    const bericht = (gesprek: string, id: string, uren: number, tekst: string, mij: boolean) => {
        const b: RuwBericht = { id, threadId: gesprek, labelIds: mij ? ['SENT'] : ['INBOX'], internalDate: String(op(uren).getTime()), payload: { mimeType: 'text/plain', body: { data: Buffer.from(tekst).toString('base64url') } } as RuwBericht['payload'] };
        berichten.set(gesprek, [...(berichten.get(gesprek) ?? []), b]);
    };
    async function mail(o: { gesprek: string; uren: number; mij?: boolean; tekst: string; van?: string; user?: string; org?: string }): Promise<string> {
        const g = `${merk}-g${++n}`;
        bericht(o.gesprek, g, o.uren, o.tekst, !!o.mij);
        const [r] = eis<{ id: string }[]>(await sb.from('mail_berichten').insert({ organization_id: o.org ?? ORG, user_id: o.user ?? IK, gmail_id: g, thread_id: o.gesprek, van_email: o.van ?? `${merk}_eva@proef.test`, onderwerp: 'Proef', ontvangen_at: op(o.uren).toISOString(), van_mij: !!o.mij, aan: o.mij ? `Eva <${merk}_eva@proef.test>` : '', map: o.mij ? 'verstuurd' : 'vragen' }).select('id'));
        return r.id;
    }
    const concept = async (mailId: string, uren: number, tekst = TEKST, o: { status?: string; user?: string } = {}) =>
        eis<{ id: string }[]>(await sb.from('mail_concepten').insert({ mail_id: mailId, user_id: o.user ?? IK, onderwerp: 'Re: Proef', tekst, status: o.status ?? 'klaar', created_at: op(uren).toISOString() }).select('id'))[0].id;
    const regels = async (ids: string[]) => eis<Leerregel[]>(await sb.from('mail_leerlog').select('concept_id, route, map, verschil, geschrapt, toegevoegd, bedrag_anders, controle, oordeel').in('concept_id', ids));
    const regel = (concept_id: string, o: Partial<Leerregel> = {}): Leerregel => ({ concept_id, route: 'app', map: 'vragen', verschil: 'ongewijzigd', geschrapt: [], toegevoegd: [], bedrag_anders: false, controle: 'klopt', oordeel: null, ...o });
    const ruim = async () => { for (const u of [IK, ANDER]) eis(await sb.from('mail_berichten').delete().eq('user_id', u).like('gmail_id', 'leer%').select('id')); };
    beforeAll(ruim);
    afterAll(ruim);

    const stuur = (mailId: string, conceptId: string | null, tekst: string) => {
        const wie = { userId: IK, orgId: ORG };
        const deur = metLeerlog(maakDeur(sb, IK, ORG), { lees: (m) => leesConcept(sb, { ...wie, mailId: m, conceptId }), bewaar: (r) => bewaarLeerregel(sb, wie, r), controle: 'let_op', oordeel: 'terecht', wachtMs: 5000 });
        return verstuurAntwoord(deur, { verstuur: async () => {}, wijzigLabels: async () => {} } as never, { mailId, onderwerp: 'Re: Proef', tekst, van: 'ik@proef.test' });
    };

    it('versturen via de app: één regel, zonder tekst of bedrag, en het concept is daarna gewoon verstuurd', async () => {
        const m = await mail({ gesprek: `${merk}-a`, uren: 5, tekst: 'Vraag' }), c = await concept(m, 4);
        expect(await stuur(m, c, TEKST.replace('24,80', '20,48'))).toEqual({ ok: true });
        expect((await stuur(m, c, TEKST)).ok).toBe(false);
        const r = await regels([c]);
        expect(r).toEqual([regel(c, { verschil: 'bijgeschaafd', bedrag_anders: true, controle: 'let_op', oordeel: 'terecht' })]);
        expect(eis<{ status: string; tekst: string }>(await sb.from('mail_concepten').select('status, tekst').eq('id', c).single())).toEqual({ status: 'verstuurd', tekst: TEKST.replace('24,80', '20,48') });
        /* Dezelfde mail komt daarna uit Gmail binnen: niet nog eens tellen. */
        await mail({ gesprek: `${merk}-a`, uren: 0.1, mij: true, tekst: TEKST });
        await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU) });
        expect(await regels([c])).toHaveLength(1);
    });
    it('twee tabbladen: vergeleken met het concept dat hij voor zich had, niet met het nieuwere', async () => {
        const m = await mail({ gesprek: `${merk}-b`, uren: 5, tekst: 'Vraag' });
        const oud = await concept(m, 4, TEKST, { status: 'weg' }), nieuw = await concept(m, 3, 'Hoi, bel me maar even terug als je wilt.');
        expect((await stuur(m, oud, TEKST)).ok).toBe(true);
        expect((await regels([oud, nieuw])).map((r) => [r.concept_id, r.verschil])).toEqual([[oud, 'ongewijzigd']]);
    });
    it('geen concept op zijn scherm, of een nummer van een ander of een andere mail: mail weg, geen regel', async () => {
        const vreemd = await mail({ gesprek: `${merk}-v`, uren: 5, tekst: 'x', user: ANDER, org: ANDER_ORG }), vc = await concept(vreemd, 4, TEKST, { user: ANDER });
        const andereMail = await concept(await mail({ gesprek: `${merk}-w`, uren: 5, tekst: 'x' }), 4);
        for (const id of [null, vc, andereMail]) {
            const m = await mail({ gesprek: `${merk}-c${n}`, uren: 5, tekst: 'Vraag' }), c = await concept(m, 4);
            expect((await stuur(m, id, TEKST)).ok).toBe(true);
            expect(await regels([c, vc, andereMail])).toEqual([]);
        }
        expect(await leesConcept(sb, { userId: ANDER, orgId: ORG, mailId: vreemd, conceptId: vc })).toBeNull();
    });
    it('antwoorden uit Gmail: gelijk, eigen tekst, weggegooid en onbeantwoord; een tweede ronde doet niets', async () => {
        const g = (x: string) => `${merk}-gm-${x}`;
        const zet = async (x: string, antwoord: string | null) => { const c = await concept(await mail({ gesprek: g(x), uren: 9, tekst: 'Ik kom op € 24,80' }), 8); if (antwoord !== null) await mail({ gesprek: g(x), uren: 7, mij: true, tekst: antwoord }); return c; };
        const gelijk = await zet('1', `${TEKST}\n\nOp wo 16 dec 2026 om 09:12 schreef Eva <eva@proef.test>:\n> Ik kom op € 24,80`);
        const eigen = await zet('2', 'Hoi Eva, ik bel je zo.');
        const weg = await zet('3', 'verdwijnt'), open = await zet('4', null);
        berichten.set(g('3'), berichten.get(g('3'))!.slice(0, 1));
        await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU), max: 50 });
        const r = await regels([gelijk, eigen, weg, open]);
        const van = (id: string) => r.find((x) => x.concept_id === id);
        expect(van(gelijk)).toEqual(regel(gelijk, { route: 'gmail', controle: 'uit_gesprek' }));
        expect(van(eigen)).toMatchObject({ verschil: 'niet_gebruikt', route: 'gmail' });
        expect(van(weg)).toMatchObject({ verschil: 'onbekend' });
        expect(van(open)).toBeUndefined();
        gevraagd.length = 0;
        expect(await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU), max: 50 })).toEqual({ geteld: 0 });
        expect(gevraagd).toEqual([]);
    });
    it('hooguit `max` per ronde; de volgende ronde gaat verder', async () => {
        const ids: string[] = [];
        for (const x of ['p', 'q', 'r']) { ids.push(await concept(await mail({ gesprek: `${merk}-m-${x}`, uren: 9, tekst: 'x' }), 8)); await mail({ gesprek: `${merk}-m-${x}`, uren: 7, mij: true, tekst: TEKST }); }
        expect(await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU), max: 2 })).toEqual({ geteld: 2 });
        expect(await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU), max: 2 })).toEqual({ geteld: 1 });
        expect(await regels(ids)).toHaveLength(3);
    });
    it('één gesprek dat hapert houdt de rest niet tegen; weigert Gmail het blijvend, dan vraagt hij het niet elke dag opnieuw', async () => {
        const zet = async (x: string) => { const c = await concept(await mail({ gesprek: `${merk}-h-${x}`, uren: 9, tekst: 'x' }), 8); await mail({ gesprek: `${merk}-h-${x}`, uren: 7, mij: true, tekst: TEKST }); return c; };
        const hapert = await zet('hapert'), geweigerd = await zet('geweigerd'), goed = await zet('goed');
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const stuk = { haalGesprek: async (t: string) => { if (t.endsWith('hapert')) throw new GmailStatusFout(500); if (t.endsWith('geweigerd')) throw new GmailStatusFout(400); return gmail.haalGesprek(t); } };
        expect(await telGmailAntwoorden(sb, stuk, { userId: IK, orgId: ORG, nu: new Date(NU) })).toEqual({ geteld: 2, mislukt: 1 });
        const r = await regels([hapert, geweigerd, goed]);
        expect(Object.fromEntries(r.map((x) => [x.concept_id, x.verschil]))).toEqual({ [geweigerd]: 'onbekend', [goed]: 'ongewijzigd' });
        expect(await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU) })).toEqual({ geteld: 1 });
    });
    it('via de app beantwoord: het andere concept in dat gesprek krijgt geen regel', async () => {
        const g = `${merk}-2in1`, m1 = await mail({ gesprek: g, uren: 9, tekst: 'x' }), m2 = await mail({ gesprek: g, uren: 8, tekst: 'x' });
        const c1 = await concept(m1, 7), c2 = await concept(m2, 7);
        expect((await stuur(m1, c1, TEKST)).ok).toBe(true);
        await mail({ gesprek: g, uren: 0, mij: true, tekst: TEKST });
        await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU) });
        expect((await regels([c1, c2])).map((r) => r.concept_id)).toEqual([c1]);
    });
    it('na een jaar wordt een regel gewist, en verdwijnt de mail dan gaat de regel mee', async () => {
        const m = await mail({ gesprek: `${merk}-o`, uren: 9, tekst: 'x' }), oud = await concept(m, 8, TEKST, { status: 'weg' }), jong = await concept(m, 7);
        await bewaarLeerregel(sb, { userId: IK, orgId: ORG }, regel(oud)); await bewaarLeerregel(sb, { userId: IK, orgId: ORG }, regel(jong));
        eis(await sb.from('mail_leerlog').update({ created_at: op(24 * 366).toISOString() }).eq('concept_id', oud).select());
        await telGmailAntwoorden(sb, gmail, { userId: IK, orgId: ORG, nu: new Date(NU), max: 0 });
        expect((await regels([oud, jong])).map((r) => r.concept_id)).toEqual([jong]);
        eis(await sb.from('mail_berichten').delete().eq('id', m).select());
        expect(await regels([jong])).toEqual([]);
    });
    it('de database weigert alles wat geen vast woord is', async () => {
        const c = await concept(await mail({ gesprek: `${merk}-d`, uren: 9, tekst: 'x' }), 8);
        for (const fout of [{ geschrapt: ['Hoi Eva, € 24,80'] }, { toegevoegd: ['anders'] }, { verschil: 'Hoi' }, { map: 'Eva' }, { controle: 'x' }, { oordeel: 'ja' }] as Partial<Leerregel>[])
            await expect(bewaarLeerregel(sb, { userId: IK, orgId: ORG }, regel(c, fout)), JSON.stringify(fout)).rejects.toThrow(/check constraint/);
        expect(await regels([c])).toEqual([]);
    });
    it('alleen hijzelf kan zijn regels lezen, en niemand kan ze vanuit de browser schrijven', async () => {
        const c = await concept(await mail({ gesprek: `${merk}-e`, uren: 9, tekst: 'x' }), 8);
        await bewaarLeerregel(sb, { userId: IK, orgId: ORG }, regel(c));
        const lees = async (id: string) => eis<unknown[]>(await alsGebruiker(id).from('mail_leerlog').select('id').eq('concept_id', c)).length;
        expect([await lees(IK), await lees(ANDER)]).toEqual([1, 0]);
        const ik = alsGebruiker(IK).from('mail_leerlog');
        for (const r of [await ik.insert({ ...regel(c), user_id: IK, organization_id: ORG }), await ik.update({ oordeel: 'terecht' }).eq('concept_id', c), await ik.delete().eq('concept_id', c)]) expect(r.error?.message).toMatch(/permission denied/);
    });
    it('bestellingen: alleen van deze afzender in dit bedrijf, met regelprijzen; een _ in het adres is geen joker', async () => {
        const zet = async (org: string, email: string, totaal: number) => {
            const r = await sb.from('winkel_orders').insert({ organization_id: org, contact_email: email, totaal_cents: totaal, subtotaal_cents: totaal, nu_te_betalen_cents: 0, rest_cents: totaal, nummer: `${merk}-${++n}`, token: `${merk}-t${n}`, sleutel: `${merk}-s${n}`, leverwijze: 'afhalen', contact_naam: 'Proef', reservering_tot: new Date(NU).toISOString(), terug_url: 'https://voorbeeld.example' }).select('id');
            return eis<{ id: number }[]>(r)[0].id;
        };
        const mijn = await zet(ORG, `${merk}_eva@proef.test`, 2048), joker = await zet(ORG, `${merk}xeva@proef.test`, 999), elders = await zet(ANDER_ORG, `${merk}_eva@proef.test`, 888);
        try {
            expect(await laadBestellingen(sb, ORG, `${merk}_Eva@proef.test`, null)).toEqual([{ gekoppeld: false, totaal: 2048, rest: 2048, regels: [] }]);
            expect((await laadBestellingen(sb, ORG, 'niemand@proef.test', joker)).map((x) => x.totaal)).toEqual([999]);
            expect(await laadBestellingen(sb, ORG, 'niemand@proef.test', elders)).toEqual([]);
            expect((await laadBestellingen(sb, ORG, `${merk}_eva@proef.test`, mijn)).map((x) => x.gekoppeld)).toEqual([true]);
            eis(await sb.from('winkel_orders').update({ status: 'mislukt' }).eq('id', mijn).select('id'));
            expect(await laadBestellingen(sb, ORG, `${merk}_eva@proef.test`, mijn)).toEqual([]);
        } finally { await sb.from('winkel_orders').delete().in('id', [mijn, joker, elders]); }
    });
});
