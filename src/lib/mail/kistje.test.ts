import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { nepSupabase } from '@/lib/kantoor/nepSupabase.test-helper';
import type { Uitlezing } from '@/lib/souschef/bon';
import { draaiKistje, type Bestand, type KistjeHulp, type KistjeStand } from './kistje';

const NU = new Date('2026-12-28T05:10:00Z');
const u = (over: Partial<Uitlezing['bon_preview']> = {}, hash = 'h:factuur'): Uitlezing => ({
    bon_preview: { leverancier_naam: 'Testslager', leverancier_id: 4, datum: '2026-12-20', totaal_bedrag: 109, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0, ...over },
    items_with_suggestions: [], image_hash: hash, mime_type: 'application/pdf', source_type: 'pdf',
});
const mail = (over: Record<string, unknown> = {}) => ({
    id: 'm1', gmail_id: 'g1', user_id: 'u1', organization_id: 'o1', onderwerp: 'Factuur 1', van_naam: 'Testslager', van_email: 'a@test.test', map: 'facturen', status: 'open',
    heeft_bijlage: true, van_mij: false, leverancier_id: null, ontvangen_at: '2026-12-20T08:00:00Z', factuur_gelezen_at: null, factuur_uitlezing: null, factuur_bedrag_cents: null, ...over,
});
const pdf = (tekst: string, naam = 'factuur.pdf'): Bestand => ({ naam, soort: 'application/pdf', bytes: Buffer.from(tekst) });

function opzet(mails: Record<string, unknown>[], bestanden: Record<string, Bestand[]>, o: { bonnen?: Record<string, unknown>[]; lees?: KistjeHulp['lees']; magLezen?: string | null } = {}) {
    const { client, db } = nepSupabase({ mail_berichten: mails, bonnen: o.bonnen ?? [] });
    const hulp = {
        bestanden: vi.fn(async (id: string) => bestanden[id] ?? []),
        tekst: vi.fn(async (b: Buffer) => b.toString()),
        hash: (b: Buffer) => `h:${b.toString().split('\n')[0]}`,
        lees: vi.fn(o.lees ?? (async () => ({ soort: 'lees' as const, extract: u() }))),
        bewaar: vi.fn(async (x: Uitlezing) => {
            const id = 100 + db.bonnen.length;
            db.bonnen.push({ id, organization_id: 'o1', image_hash: x.image_hash, datum: x.bon_preview.datum, totaal_bedrag: x.bon_preview.totaal_bedrag });
            return { soort: 'klaar' as const, kaart: { soort: 'bon' as const, bonId: id, winkel: null, datum: null, totaal: null, staat: 'bewaard' as const, nakijken: [] } };
        }),
        magLezen: vi.fn(async () => o.magLezen ?? null),
    } satisfies KistjeHulp;
    const draai = (extra = {}) => draaiKistje(client, hulp, { userId: 'u1', orgId: 'o1', nu: NU, ...extra });
    const stand = (i = 0) => (db.mail_berichten[i].factuur_uitlezing as { kistje?: KistjeStand } | null)?.kistje;
    return { db, hulp, draai, stand };
}

describe('draaiKistje', () => {
    it('leest een nieuwe factuur, zet hem klaar en laat de mail open; de tweede ronde doet niets meer', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ inKistje: 1, gelezen: 1, fout: 0 });
        expect(t.stand()).toMatchObject({ uitslag: 'in_kistje', bonIds: [100] });
        expect(t.db.mail_berichten[0]).toMatchObject({ status: 'open', factuur_bedrag_cents: 10900, factuur_datum: '2026-12-20' });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
        expect(t.db.bonnen).toHaveLength(1);
    });
    it('al gelezen in het mailscherm: gebruikt die lezing, zonder nieuwe kosten', async () => {
        const t = opzet([mail({ factuur_uitlezing: u(), factuur_gelezen_at: '2026-12-20T09:00:00Z' })], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ inKistje: 1, gelezen: 0 });
        expect(t.hulp.lees).not.toHaveBeenCalled();
    });
    it('hetzelfde bestand staat er al: geen tweede bon en geen kosten', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'h:factuur' }] });
        expect(await t.draai()).toMatchObject({ inKistje: 1, gelezen: 0 });
        expect(t.stand()?.bonIds).toEqual([7]);
        expect(t.db.bonnen).toHaveLength(1);
    });
    it('zelfde dag en zelfde bedrag, ander bestand: niet dubbel erin, wel zeggen waarom', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o1', image_hash: 'foto', datum: '2026-12-20', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ niet: 1, inKistje: 0 });
        expect(t.stand()?.reden).toMatch(/staat al een bon/);
        expect(t.hulp.bewaar).not.toHaveBeenCalled();
    });
    it('een bon van een andere organisatie telt niet als dubbel', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { bonnen: [{ id: 7, organization_id: 'o2', image_hash: 'h:factuur', datum: '2026-12-20', totaal_bedrag: 109 }] });
        expect(await t.draai()).toMatchObject({ inKistje: 1 });
    });
    it('herinnering en bestelling worden niet gelezen en komen er niet in', async () => {
        const t = opzet([mail(), mail({ id: 'm2', gmail_id: 'g2' })], { g1: [pdf('HERINNERING\nfactuur 1')], g2: [pdf('Orderbevestiging\nfactuur')] });
        expect(await t.draai()).toMatchObject({ niet: 2, gelezen: 0 });
        expect(t.stand(0)?.reden).toMatch(/herinnering/);
        expect(t.stand(1)?.reden).toMatch(/bestelling/);
        expect(t.db.mail_berichten[0].factuur_gelezen_at).toBeNull();
    });
    it('geen bedrag of geen datum gelezen: niet bewaren, nooit gokken', async () => {
        for (const p of [{ totaal_bedrag: 0 }, { datum: null }]) {
            const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'lees', extract: u(p) }) });
            expect(await t.draai()).toMatchObject({ niet: 1 });
            expect(t.db.bonnen).toHaveLength(0);
        }
    });
    it('een storing krijgt één nieuwe kans en stopt daarna', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'even weg' }) });
        expect(await t.draai()).toMatchObject({ fout: 1 });
        expect(await t.draai()).toMatchObject({ fout: 1 });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
        expect(t.hulp.lees).toHaveBeenCalledTimes(2);
    });
    it('gelezen en het is geen factuur: zelf nakijken, geen storing en niet nog eens betaald', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'Dit is een reclameplaatje.', geenBon: true }) });
        expect(await t.draai()).toMatchObject({ niet: 1, fout: 0, fouten: [] });
        expect(t.stand()).toMatchObject({ uitslag: 'niet', reden: 'Dit is een reclameplaatje.' });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
        expect(t.hulp.lees).toHaveBeenCalledTimes(1);
    });
    it('een factuur met een reclameplaatje ernaast: de factuur staat erin, het plaatje houdt niets tegen', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => (n++ ? { soort: 'fout', fout: 'Dit is een reclameplaatje.', geenBon: true } : { soort: 'lees', extract: u() }) });
        expect(await t.draai()).toMatchObject({ inKistje: 1, fout: 0 });
        expect(t.stand()).toMatchObject({ uitslag: 'in_kistje', bonIds: [100], reden: 'Dit is een reclameplaatje.' });
    });
    it('bij een storing staat erbij welke mail en waarom', async () => {
        const t = opzet([mail()], { g1: [pdf('factuur')] }, { lees: async () => ({ soort: 'fout', fout: 'even weg' }) });
        expect(await t.draai()).toMatchObject({ fout: 1, fouten: ['mail m1: even weg'] });
    });
    it('boven het maximum of zonder budget: wachten, niets vastleggen, en wat al gelezen is gaat wel door', async () => {
        const drie = [mail(), mail({ id: 'm2', gmail_id: 'g2', ontvangen_at: '2026-12-21T08:00:00Z', factuur_uitlezing: u({ totaal_bedrag: 50 }, 'h:tweede') })];
        const t = opzet(drie, { g1: [pdf('factuur')], g2: [pdf('tweede\nfactuur')] }, { magLezen: 'budget op' });
        expect(await t.draai()).toMatchObject({ wacht: 1, inKistje: 1, gelezen: 0, gestopt: 'budget op' });
        expect(t.stand(0)).toBeUndefined();
        const m = opzet([mail()], { g1: [pdf('factuur')] });
        expect(await m.draai({ maxLezingen: 0 })).toMatchObject({ wacht: 1, gelezen: 0 });
    });
    it('twee facturen in één mail worden twee bonnen', async () => {
        let n = 0;
        const t = opzet([mail()], { g1: [pdf('factuur a'), pdf('factuur b')] }, { lees: async () => ({ soort: 'lees', extract: u({ totaal_bedrag: 10 + n }, `x${n++}`) }) });
        await t.draai();
        expect(t.stand()?.bonIds).toEqual([100, 101]);
        expect(t.db.mail_berichten[0].factuur_bedrag_cents).toBe(1000);
    });
    it('slaat testwerk, eigen mail en onbekende afzenders buiten het mapje facturen over', async () => {
        const t = opzet([mail({ onderwerp: 'TEST kantoor factuur (niet echt)' }), mail({ id: 'm2', van_mij: true }), mail({ id: 'm3', map: 'vragen', onderwerp: 'Vraag over jullie factuur' })], { g1: [pdf('factuur')] });
        expect(await t.draai()).toMatchObject({ bekeken: 0 });
    });
});
