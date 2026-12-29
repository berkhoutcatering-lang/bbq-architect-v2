/** De rondes en het zetten, zonder database. Of de database hetzelfde zegt, bewijst schapServer.db.test.ts. Alles is verzonnen. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Schapvoorstel } from './schap';

const { uitpakStand } = vi.hoisted(() => ({ uitpakStand: vi.fn(async () => 'echt') }));
vi.mock('../schaduw', () => ({ uitpakStand }));
const { leesSchap, legSchapVoor, wijzigSchap, zetSchap } = await import('./schapServer');

type Rij = Record<string, unknown>;
const PLEK = '00000000-0000-4000-8000-000000000001';

/**
 * Een klein geheugen met de databasefuncties die schapServer gebruikt, met dezelfde overgangen.
 * fout: deze functie geeft de volgende keren deze code.
 */
function nep(o: { status?: string; product?: Rij; aantal?: number } = {}) {
    const n = o.aantal ?? 1, ids = Array.from({ length: n }, (_, i) => `p${i + 1}`);
    const t: Record<string, Rij[]> = {
        voorraad_invoer: [{ id: 'inv', status: o.status ?? 'concept', dossier_id: 'd', ketting_id: 'k' }],
        voorraad_invoer_regels: ids.map((id, i) => ({ volgorde: i + 1, bron_naam: `Test ${id} 24x33cl`, concept: {}, winkel_product_id: id, ontvangen_aantal: 24, bron_prijs_cents: 4800, omrekening: 24, btw_pct: 21, ean_gescand: false })),
        kantoor_ketens: [{ plan: {} }], kantoor_concepten: [], winkel_prijsbronnen: [], winkel_plaatsingen: ids.map((id) => ({ product_id: id, locatie_id: PLEK, product: { type: 'bier', actief: true } })),
        opslag_locaties: [{ id: PLEK, code: 'BIER', naam: 'Bierwand', soort: 'afdeling', parent_id: null }],
        winkel_producten: ids.map((id) => ({ id, naam: `Test ${id}`, type: 'bier', eenheid: 'stuk', prijs_per: 1, inkoop_excl_cents: 180, winkelprijs_incl_cents: 375, btw_pct: 21, statiegeld_cents: 15, actief: true, alcohol: true, alcohol_pct: 6, ean: null, foto: null, foto_url: null, pagina_status: 'geen', slug: null, ...o.product })),
        winkel_artikel_slots: ids.map((id) => ({ artikel_id: `a${id}`, standaard_product_id: id, hoeveelheid: 1, eenheid: 'stuk', per: 'stuk', artikel: { id: `a${id}`, naam: `Test ${id}`, prijs_cents: 375, btw_pct: 21, actief: true, verkoop_per: 'stuk', toonbank_gebeurtenis_id: null, kanalen: ['toonbank'], website_slug: null } })),
        winkel_artikelen: [], kantoor_opdrachten: [], kantoor_keuzes: [],
    };
    const roepen: string[] = [], fout: Record<string, string[]> = {}, grootsteIn = { n: 0 };
    let teller = 0;
    const taak = (id: unknown) => t.kantoor_opdrachten.find((x) => x.id === id)!;
    const vraag = (x: Rij, p: Rij) => { const k = { id: `b${++teller}`, opdracht_id: x.id, versie: 1 + t.kantoor_keuzes.filter((y) => taak(y.opdracht_id).object === x.object).length, echt_periode: null as string | null, voorstel: JSON.parse(JSON.stringify(p.p_voorstel)), waarschuwing: p.p_waarschuwing, actie: 'schap', taak: { dossier_id: 'd' } }; t.kantoor_keuzes.push(k); x.taakstatus = 'akkoord_nodig'; return k.id; };
    const maak = (object: unknown, versie: number, taakstatus: string) => { const x = { id: `t${++teller}`, dossier_id: 'd', object, versie, taakstatus, bewijs: null as Rij | null, updated_at: new Date().toISOString() }; t.kantoor_opdrachten.push(x); return x; };
    const functies: Record<string, (p: Rij) => unknown> = {
        kantoor_taken_maak: (p) => { for (const x of p.p_taken as Rij[]) if (!t.kantoor_opdrachten.some((y) => y.object === x.object)) maak(x.object, 1, 'gereed'); return 1; },
        kantoor_taak_zet: (p) => { const x = taak(p.p_opdracht); if (x.taakstatus !== p.p_van) throw { code: 'WV044', message: 'anders' }; return (x.taakstatus = p.p_naar); },
        kantoor_besluit_vraag: (p) => vraag(taak(p.p_opdracht), p),
        kantoor_besluit_wijzig: (p) => { const x = taak(p.p_opdracht); if (!['akkoord_nodig', 'goedgekeurd'].includes(x.taakstatus as string)) throw { code: 'WV047', message: 'anders' }; x.taakstatus = 'verouderd'; const y = maak(x.object, (x.versie as number) + 1, 'gereed'); return { opdracht_id: y.id, besluit_id: vraag(y, p) }; },
        /* Slaat over wat volgens het voorstel mist, net als de database. */
        kantoor_schap_zet: (p) => {
            const x = taak(p.p_opdracht), v = t.kantoor_keuzes.findLast((k) => k.opdracht_id === x.id)!.voorstel as Schapvoorstel;
            const uit = { regels: v.regels.filter((r) => !r.mist.length).map((r) => ({ regel: r.regel, product_id: r.product_id, na: { prijs_cents: r.prijs_cents } })), overgeslagen: v.regels.filter((r) => r.mist.length).map((r) => ({ regel: r.regel, mist: r.mist })) };
            Object.assign(x, { taakstatus: 'uitgevoerd', bewijs: { uitgevoerd: uit } });
            return { al_gedaan: false, ...uit };
        },
    };
    const sb = {
        rpc: async (f: string, p: Rij) => {
            roepen.push(f);
            const code = fout[f]?.shift();
            if (code) return { data: null, error: { code, message: 'geweigerd' } };
            try { return { data: functies[f](p), error: null }; } catch (e) { return { data: null, error: e }; }
        },
        /* Filters op bedrijf en nummer bewijst de databaseproef; hier tellen alleen de lijsten en de status mee. */
        from: (tabel: string) => {
            /* Kopieën, zoals een echte database: wat al gelezen is verandert niet meer mee. */
            let lijst = structuredClone(t[tabel]), een = false;
            const q: Rij = new Proxy({}, { get: (_, k) => {
                if (k === 'then') return (ok: (x: unknown) => unknown) => Promise.resolve({ data: een ? lijst[0] ?? null : tabel === 'kantoor_opdrachten' ? lijst.map((x) => ({ ...x, bleef: ((x.bewijs as Rij | null)?.uitgevoerd as Rij | undefined)?.overgeslagen ?? null })) : lijst, error: null }).then(ok);
                return (kol: string, waarde: unknown) => {
                    if (k === 'in') { grootsteIn.n = Math.max(grootsteIn.n, (waarde as unknown[]).length); if (lijst.some((x) => kol in x)) lijst = lijst.filter((x) => (waarde as unknown[]).includes(x[kol])); }
                    if (k === 'eq' && tabel === 'kantoor_keuzes' && kol === 'id') lijst = lijst.filter((x) => x.id === waarde);
                    if (k === 'not') lijst = [];
                    if (k === 'maybeSingle') een = true;
                    return q;
                };
            } });
            return q;
        },
    };
    return { sb: sb as never, t, roepen, fout, grootsteIn, ja: (periode: string | null = 'nu') => { const x = t.kantoor_opdrachten.at(-1)!; x.taakstatus = 'goedgekeurd'; t.kantoor_keuzes.at(-1)!.echt_periode = periode; }, boek: () => { t.voorraad_invoer[0].status = 'geboekt'; for (const p of t.winkel_producten) p.inkoop_excl_cents = 200; } };
}
const leg = (n: ReturnType<typeof nep>, echt = true) => legSchapVoor(n.sb, 'org', 'd', 'inv', echt);
const stand = (n: ReturnType<typeof nep>) => n.t.kantoor_opdrachten.map((x) => `${x.object} v${x.versie} ${x.taakstatus}`);
beforeEach(() => { uitpakStand.mockResolvedValue('echt'); });

describe('legSchapVoor', () => {
    it('niets te vragen: geen taak', async () => {
        const n = nep({ product: { inkoop_excl_cents: 200 } });
        expect(await leg(n)).toBe(0);
        expect(n.roepen).toEqual([]);
    });
    it('één vraag, en dezelfde vraag niet nog eens, ook niet na het boeken', async () => {
        const n = nep();
        expect([await leg(n), await leg(n)]).toEqual([1, 1]);
        n.boek();
        expect(await leg(n)).toBe(1);
        expect(stand(n)).toEqual(['schap#1 v1 akkoord_nodig']);
        expect((n.t.kantoor_keuzes[0].voorstel as Schapvoorstel).regels[0].oud!.inkoop_cents).toBe(180);
    });
    it.each(['kantoor_taak_zet', 'kantoor_besluit_vraag'])('viel het weg bij %s, dan maakt de volgende keer het af', async (f) => {
        const n = nep();
        n.fout[f] = ['XX000'];
        await expect(leg(n)).rejects.toThrow('geweigerd');
        expect(await leg(n)).toBe(1);
        expect(stand(n)).toEqual(['schap#1 v1 akkoord_nodig']);
    });
    it('was een ander net eerder, dan leest hij opnieuw; blijft het misgaan, dan gooit hij', async () => {
        const n = nep();
        n.fout.kantoor_taak_zet = ['WV044'];
        expect(await leg(n)).toBe(1);
        const m = nep();
        m.fout.kantoor_taak_zet = Array(9).fill('WV044');
        await expect(leg(m)).rejects.toThrow('geweigerd');
        expect(m.fout.kantoor_taak_zet).toHaveLength(4);
    });
    it('een ja uit de tijd dat het kantoor meekeek telt niet voor een echte levering', async () => {
        const n = nep();
        await leg(n); n.ja(null);
        expect(await leg(n, false)).toBe(0);
        expect(await leg(n)).toBe(1);
        expect(stand(n)).toEqual(['schap#1 v1 verouderd', 'schap#1 v2 akkoord_nodig']);
    });
    it('teruggestuurd: een nieuwe ronde, en de oude blijft niet openstaan', async () => {
        const n = nep();
        await leg(n); n.t.kantoor_opdrachten[0].taakstatus = 'teruggestuurd';
        expect(await leg(n)).toBe(1);
        expect(stand(n)).toEqual(['schap#1 v1 verouderd', 'schap#2 v1 akkoord_nodig']);
    });
    it('wordt er geboekt terwijl hij leest, dan leest hij opnieuw en blijft de vraag met de oude inkoop staan', async () => {
        const n = nep(), { from } = n.sb as unknown as { from: (t: string) => unknown };
        await leg(n);
        let geboekt = false;
        const sb = { ...(n.sb as object), from: (t: string) => { if (t === 'winkel_producten' && !geboekt) { geboekt = true; n.boek(); } return from(t); } } as never;
        expect(await legSchapVoor(sb, 'org', 'd', 'inv', true)).toBe(1);
        expect(stand(n)).toEqual(['schap#1 v1 akkoord_nodig']);
    });
    it('hangt er een ander nieuw product aan de regel, dan zijn zijn keuzes weg en zegt de kaart dat', async () => {
        const n = nep(), zet = (naam: string, alcohol_pct: number) => Object.assign(n.t.voorraad_invoer_regels[0], { winkel_product_id: null, concept: { nieuw: true, naam, type: 'bier', alcohol_pct } });
        zet('Testmalt', 0); n.t.winkel_producten.length = 0;
        await leg(n);
        const s = (await leesSchap(n.sb, 'org'))[0], w = await wijzigSchap(n.sb, 'org', { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, statiegeld_cents: 0, btw_pct: 9, alcohol_pct: 0.3 }] });
        if (!w.ok || !w.kaart) throw new Error('niet bewaard');
        expect(w.kaart.waarschuwing).toBeNull();
        zet('Testtripel', 9);
        /* Hij tikt op de oude kaart nog een prijs in: die was voor het andere bier. */
        const m = structuredClone(n.t), oud = await wijzigSchap(n.sb, 'org', { besluitId: w.besluitId, versie: w.versie, wijzigingen: [{ regel: 1, prijs_cents: 295 }] });
        expect(oud).toMatchObject({ ok: true, veranderd: true, kaart: { waarschuwing: expect.stringContaining('Kijk na wat je daar eerder zelf invulde'), regels: [{ naam: 'Testtripel', btw: '21%', achttien_plus: true, gaat_mee: false }] } });
        expect((n.t.kantoor_keuzes.at(-1)!.voorstel as Schapvoorstel).regels[0]).toMatchObject({ alcohol_pct: 9, btw_pct: 21, statiegeld_cents: null });
        expect((n.t.kantoor_keuzes.at(-1)!.voorstel as Schapvoorstel).regels[0].zelf).toBeUndefined();
        /* En hetzelfde als hij niets tikt, ook na zijn ja. */
        for (const status of ['akkoord_nodig', 'goedgekeurd']) {
            Object.assign(n.t, structuredClone(m)); n.t.kantoor_opdrachten.at(-1)!.taakstatus = status; n.t.kantoor_keuzes.at(-1)!.echt_periode = 'nu';
            expect(await leg(n)).toBe(1);
            expect(n.t.kantoor_keuzes.at(-1)).toMatchObject({ waarschuwing: expect.stringContaining('Kijk na wat je daar eerder zelf invulde'), voorstel: { regels: [{ alcohol_pct: 9, btw_pct: 21, statiegeld_cents: null }] } });
        }
    });
    it('leest de namen in de winkel alleen als er een nieuw product bij zit', async () => {
        const n = nep(), { from } = n.sb as unknown as { from: (t: string) => unknown }, gelezen: string[] = [];
        const sb = { ...(n.sb as object), from: (t: string) => { gelezen.push(t); return from(t); } } as never, keren = () => gelezen.splice(0).filter((t) => t === 'winkel_producten').length;
        await legSchapVoor(sb, 'org', 'd', 'inv', true);
        expect(keren()).toBe(1);
        Object.assign(n.t.voorraad_invoer_regels[0], { winkel_product_id: null, concept: { nieuw: true, naam: 'Test p1' } });
        await legSchapVoor(sb, 'org', 'd', 'inv', true);
        expect((await leesSchap(n.sb, 'org'))[0].kaart.regels[0].let_op).toEqual(['Er is al een product met deze naam. Met dit ja komen er twee op de kassa. Klopt dat?']);
    });
    it('nee na het boeken blijft nee, ook als het product verandert', async () => {
        const n = nep();
        await leg(n); n.boek(); n.t.kantoor_opdrachten[0].taakstatus = 'afgewezen'; n.t.winkel_producten[0].statiegeld_cents = 25;
        expect(await leg(n)).toBe(0);
    });
    it('een grote levering vraagt nooit meer dan 100 nummers tegelijk op', async () => {
        const n = nep({ aantal: 230 });
        expect(await leg(n)).toBe(1);
        expect(n.grootsteIn.n).toBe(100);
        expect((n.t.kantoor_keuzes[0].voorstel as Schapvoorstel).regels).toHaveLength(230);
    });
});

describe('zetSchap', () => {
    it('schaduw, of nog niet geboekt: er wordt niets aangeroepen', async () => {
        const n = nep();
        await leg(n); n.ja(); n.roepen.length = 0;
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'niet_geboekt' });
        n.boek(); uitpakStand.mockResolvedValue('schaduw');
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'schaduw' });
        expect(n.roepen).toEqual([]);
    });
    it('zonder vraag en zonder ja doet hij niets, en begint hij ook geen vraag', async () => {
        const n = nep({ status: 'geboekt', product: { actief: false } });
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'klaar', gezet: 0, veranderd: false, vragen: 0 });
        expect(n.roepen).toEqual([]);
    });
    it.each(['WV051', 'WV054'])('%s: opnieuw vragen, niet nog eens zetten', async (code) => {
        const n = nep();
        await leg(n); n.boek(); n.ja(); n.fout.kantoor_schap_zet = [code]; n.roepen.length = 0;
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'klaar', gezet: 0, veranderd: true, vragen: 1 });
        expect(n.roepen).toEqual(['kantoor_schap_zet', 'kantoor_besluit_wijzig']);
        expect(n.t.kantoor_keuzes.at(-1)!.waarschuwing).toMatch(/^Er is iets veranderd nadat je ja zei/);
    });
    it('WV026, WV050 en WV020: het ja blijft liggen', async () => {
        const n = nep();
        await leg(n); n.boek(); n.ja(); n.fout.kantoor_schap_zet = ['WV026', 'WV050', 'WV020'];
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'schaduw' });
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'niet_geboekt' });
        expect(await zetSchap(n.sb, 'org', 'inv')).toMatchObject({ stand: 'wacht' });
        expect(stand(n)).toEqual(['schap#1 v1 goedgekeurd']);
    });
    it('een storing gooit, en blijft het ja terugkomen dan houdt hij op', async () => {
        const n = nep();
        await leg(n); n.boek(); n.ja(); n.fout.kantoor_schap_zet = ['XX000', ...Array(20).fill('WV046')];
        await expect(zetSchap(n.sb, 'org', 'inv')).rejects.toThrow('XX000');
        await expect(zetSchap(n.sb, 'org', 'inv')).rejects.toThrow('blijft terugkomen');
        expect(n.fout.kantoor_schap_zet.length).toBeGreaterThan(5);
    });
});

describe('kaart en wijzigen', () => {
    it('na een ronde die niets deed: wel zichtbaar, geen nieuwe vraag tot hij zelf iets invult', async () => {
        const n = nep({ product: { statiegeld_cents: 0, winkelprijs_incl_cents: null, actief: false } });
        n.t.winkel_artikel_slots.length = 0;
        await leg(n); n.boek(); n.ja();
        expect(await zetSchap(n.sb, 'org', 'inv')).toEqual({ stand: 'klaar', gezet: 0, veranderd: false, vragen: 0 });
        const [s] = await leesSchap(n.sb, 'org');
        expect(s).toMatchObject({ stand: 'wacht', kanJa: false, bleef: [{ regel: 1, waarom: ['het statiegeld'] }], afdelingen: [{ id: PLEK, naam: 'Bierwand' }] });
        const w = await wijzigSchap(n.sb, 'org', { besluitId: s.besluitId, versie: s.versie, wijzigingen: [{ regel: 1, statiegeld_cents: 0 }] });
        expect(w).toMatchObject({ ok: true, veranderd: false, kaart: { regels: [{ gaat_mee: true, statiegeld: 'geen' }] } });
        expect(stand(n)).toEqual(['schap#1 v1 uitgevoerd', 'schap#2 v1 akkoord_nodig']);
        expect((await leesSchap(n.sb, 'org'))[0]).toMatchObject({ stand: 'vraag', kanJa: true });
    });
    it('weigert wat niet kan, en bewaart dan niets', async () => {
        const n = nep();
        await leg(n);
        const k = n.t.kantoor_keuzes[0], wijzig = (w: Rij) => wijzigSchap(n.sb, 'org', { besluitId: k.id as string, versie: 1, wijzigingen: [{ regel: 1, ...w }] as never });
        for (const w of [{ prijs_cents: 0 }, { prijs_cents: 3.5 }, { btw_pct: 0 }, { statiegeld_cents: -1 }, { alcohol_pct: 100 }, { afdeling_id: 'x' }, { afdeling_id: '00000000-0000-4000-8000-000000000009' }, { naam: 'iets anders' }]) expect(await wijzig(w), JSON.stringify(w)).toEqual({ ok: false, reden: 'ongeldig' });
        expect(await wijzigSchap(n.sb, 'org', { besluitId: k.id as string, versie: 9, wijzigingen: [] })).toEqual({ ok: false, reden: 'veranderd' });
        /* Niets anders ingevuld: zelfde versie, dus daar kan het ja meteen op. */
        expect(await wijzig({ prijs_cents: 375 })).toMatchObject({ ok: true, besluitId: k.id, versie: 1, veranderd: false });
        expect(n.t.kantoor_keuzes).toHaveLength(1);
    });
    it('na een nee valt er niets meer te wijzigen', async () => {
        const n = nep();
        await leg(n); n.t.kantoor_opdrachten[0].taakstatus = 'afgewezen';
        expect(await wijzigSchap(n.sb, 'org', { besluitId: n.t.kantoor_keuzes[0].id as string, versie: 1, wijzigingen: [] })).toEqual({ ok: false, reden: 'al_beslist' });
        expect(await leesSchap(n.sb, 'org')).toEqual([]);
    });
});
