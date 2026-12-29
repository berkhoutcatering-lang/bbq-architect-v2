/**
 * De ronde die een bier van de kassa naar de site brengt, op de testdatabase. Zonder AI en zonder internet: tekst en foto staan er al,
 * of missen met opzet. Draaien:  TESTDB_ENV=<pad>/ba.env npx vitest run src/lib/kantoor/publiceren/server.db.test.ts
 * Zonder TESTDB_ENV slaat hij zichzelf over. Eigen bedrijf, eigen gegevens. Deelt de schakelaar 'publiceren' met niets anders.
 */
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alsServer, eis, lokaal } from '@/app/kantoor/levering.test-helper';
import { haalCatalogus } from '@/lib/winkel/catalogus';
import { sleutel } from '../drankketen';
import { laadWachtend } from '../ochtendlijst';
import { leesMarkt } from './markt';
import { draaiPubliceren } from './server';

vi.mock('@/lib/supabase-server', () => ({ createServiceSupabase: () => alsServer() }));

type Rij = Record<string, unknown>;
const KAART = {
    plaats: 'Proefstad', land: 'Nederland', brouwerij: 'Een kleine brouwerij in Proefstad die sinds 2010 bier maakt.', oorsprong: 'Een blond bier zoals het in België al lang gemaakt wordt.',
    smaak: 'Goudgeel bier met de geur van brood. De smaak is zacht en een beetje zoet, met een droge afdronk.', gebrouwenMet: ['gerstemout', 'hop'], ibu: null,
    palet: { bitter: 2, zoet: 3, moutig: 3, fruitig: 2, zuur: 1, body: 3 },
};
const FOTO = (org: string) => ({ basis: `${org}/proef-1`, breedte: 1024, hoogte: 1536, maten: [{ w: 1024, h: 1536 }], formaten: ['webp'] });

describe.skipIf(!lokaal)('publiceren (testdatabase)', () => {
    const merk = `P${randomBytes(3).toString('hex')}`, slug = `publiceren-${merk.toLowerCase()}`;
    let sb: SupabaseClient, org = '', teller = 0;
    const zetStand = async (modus: 'echt' | 'schaduw') => { eis(await sb.from('kantoor_kettingsoorten').update({ modus }).eq('soort', 'publiceren').select()); };
    const zet = async (tabel: string, rij: object) => eis<{ id: string }>(await sb.from(tabel).insert({ organization_id: org, ...rij }).select('*').single());
    const product = async (id: string) => eis<Rij>(await sb.from('winkel_producten').select('*').eq('id', id).single());
    const site = async () => { const r = await haalCatalogus(slug, null, sb); return r.status === 200 ? r.body.producten.map((p) => p.slug) : []; };
    const keuring = async (id: string) => Object.fromEntries(eis<{ controle: string; goed: boolean; reden: string }[]>(await sb.from('kantoor_keuringen').select('controle, goed, reden').eq('product_id', id)).map((k) => [k.controle, k]));
    let seinen = 0;
    const ronde = () => draaiPubliceren(sb, { tijdOp: () => false, sein: async () => { seinen++; return 'verstuurd'; }, tekst: async () => ({ status: 'goed' }) });

    async function bier(over: Rij = {}, artikel: Rij | null = {}): Promise<{ id: string; adres: string; naam: string; artikelId: string }> {
        const naam = `Proef ${merk} ${'abcdefghijklmnopqrstuvwxyz'[teller++]} blond`, adres = `${slug}-${teller}`;
        const { id } = await zet('winkel_producten', {
            naam, type: 'bier', eenheid: 'stuk', slug: adres, winkelprijs_incl_cents: 350, inkoop_excl_cents: 160, btw_pct: 21, actief: true, alcohol: true, alcohol_pct: 6, statiegeld_cents: 15,
            allergenen: ['gluten'], pagina_status: 'concept', foto: FOTO(org), kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Blond', verpakking: { soort: 'blik', cl: 33 }, proefkaart: KAART }, ...over,
        });
        let artikelId = '';
        if (artikel) {
            artikelId = (await zet('winkel_artikelen', { slug: adres, naam, eenheid: 'per stuk', prijs_cents: 350, btw_pct: 21, alcohol: true, actief: true, publiek: false, kanalen: ['toonbank'], verkoop_per: 'stuk', ...artikel })).id;
            await zet('winkel_artikel_slots', { artikel_id: artikelId, volgorde: 1, slot_type: 'bier', naam, hoeveelheid: 1, eenheid: 'stuk', per: 'stuk', standaard_product_id: id });
        }
        return { id, adres, naam, artikelId };
    }

    beforeAll(async () => {
        vi.stubEnv('ANTHROPIC_API_KEY', '');
        sb = alsServer();
        org = eis<{ id: string }>(await sb.from('organizations').insert({ name: merk, slug }).select('id').single()).id;
    });
    beforeEach(async () => { seinen = 0; await zetStand('echt'); });
    afterAll(async () => {
        vi.unstubAllEnvs();
        if (!sb) return;
        await zetStand('schaduw');
        for (const t of ['kantoor_keuringen', 'winkel_prijsbronnen', 'studio_etiketten', 'kantoor_ketens', 'winkel_artikel_slots', 'winkel_artikelen', 'winkel_producten']) await sb.from(t).delete().eq('organization_id', org);
        await sb.from('organizations').delete().eq('id', org);
    });

    it('schaduw keurt alleen; echt zet een goed bier op de site en geeft één sein', async () => {
        const b = await bier(), voor = await product(b.id);
        await zetStand('schaduw');
        expect(await ronde()).toMatchObject({ stand: 'schaduw', live: [], sein: null });
        expect(await product(b.id)).toEqual(voor);
        expect((await keuring(b.id)).prijs).toMatchObject({ goed: true });
        expect(await site()).not.toContain(b.adres);

        await zetStand('echt');
        expect((await ronde()).live).toEqual([b.naam]);
        expect(seinen).toBe(1);
        expect(await site()).toContain(b.adres);
        expect((await product(b.id)).goedgekeurd).toMatchObject({ proefkaart: { door: 'kantoor' } });
        /* Nog een ronde doet niets meer. */
        expect((await ronde()).live).toEqual([]);
        expect(seinen).toBe(1);
    });

    it.each([
        ['zonder allergenen', { allergenen: null }, {}, 'allergenen'],
        ['zonder foto', { foto: null }, {}, 'foto'],
        ['met een andere prijs op de kassa', {}, { prijs_cents: 400 }, 'prijs'],
        ['met de verkeerde btw', { btw_pct: 9 }, { btw_pct: 9 }, 'btw'],
        ['met een verkeerd statiegeld', { statiegeld_cents: 0 }, {}, 'statiegeld'],
        ['in een Amerikaans blik', { kenmerken: { brouwerij: 'Proefbrouwerij', stijl: 'Blond', verpakking: { soort: 'blik', cl: 35.5 }, proefkaart: KAART } }, {}, 'verpakking'],
        ['zonder leeftijdsvraag op de kassa', {}, { alcohol: false }, 'leeftijd'],
        ['onder de inkoop', { inkoop_excl_cents: 500 }, {}, 'verlies'],
    ] as const)('%s komt een bier niet op de site', async (_, over, artikel, controle) => {
        const b = await bier(over, artikel);
        const u = await ronde();
        expect(u.live).toEqual([]);
        expect((await keuring(b.id))[controle].goed).toBe(false);
        expect(await site()).not.toContain(b.adres);
        await sb.from('winkel_producten').update({ actief: false }).eq('id', b.id);
    });

    it('wat Mathijs van de site haalde, zet het kantoor niet terug; een product op geen blijft liggen', async () => {
        const uit = await bier({ goedgekeurd: { uit: { door: 'mathijs', op: '2026-12-29T10:00:00Z' } } }), geen = await bier({ pagina_status: 'geen' });
        expect((await ronde()).live).toEqual([]);
        expect((await product(uit.id)).pagina_status).toBe('concept');
        expect((await product(geen.id)).pagina_status).toBe('geen');
        /* De site krijgt te horen wat met opzet uit is; van een product dat er nooit op stond zwijgt de catalogus. */
        const r = await haalCatalogus(slug, null, sb);
        expect(r.status === 200 && r.body.uit).toContain(uit.adres);
        expect(r.status === 200 && r.body.uit).not.toContain(geen.adres);
    });

    it('zonder barcode krijgt het bier een ster op de kassa, met barcode gaat de eigen ster er weer af', async () => {
        const ster = async (id: string) => eis<{ toonbank_favoriet: boolean }>(await sb.from('winkel_artikelen').select('toonbank_favoriet').eq('id', id).single()).toonbank_favoriet;
        const b = await bier({ allergenen: null });
        await ronde();
        expect(await ster(b.artikelId)).toBe(true);
        eis(await sb.from('winkel_producten').update({ ean: '8712345678906' }).eq('id', b.id).select('id'));
        await ronde();
        expect(await ster(b.artikelId)).toBe(false);
        await sb.from('winkel_producten').update({ actief: false }).eq('id', b.id);
    });

    it('heet het artikel op de kassa anders, dan krijgt het het adres van het product; een openbaar artikel blijft zoals het is', async () => {
        const adres = async (id: string) => eis<{ slug: string }>(await sb.from('winkel_artikelen').select('slug').eq('id', id).single()).slug;
        const a = await bier({}, { slug: `${slug}-anders-1` }), b = await bier({}, { slug: `${slug}-anders-2`, publiek: true });
        expect((await ronde()).live).toEqual([a.naam]);
        expect(await adres(a.artikelId)).toBe(a.adres);
        expect(await adres(b.artikelId)).toBe(`${slug}-anders-2`);
        expect((await keuring(b.id)).adres.goed).toBe(false);
        await sb.from('winkel_producten').update({ actief: false }).eq('id', b.id);
    });

    it('zet één vraag op de ochtendlijst en vraagt hetzelfde niet elke dag', async () => {
        const b = await bier({ allergenen: null });
        await ronde();
        const lijst = async () => (await laadWachtend(sb, org)).filter((k) => k.soort === 'publiceren');
        const [k] = await lijst();
        expect(k.titel).toContain('Alleen de foto van de achterkant mist');
        eis(await sb.from('kantoor_ketens').update({ status: 'klaar', updated_at: new Date().toISOString() }).eq('id', k.id).select('id'));
        await ronde();
        expect(await lijst()).toEqual([]);
        await draaiPubliceren(sb, { tijdOp: () => false, nu: new Date(Date.now() + 8 * 86_400_000), sein: async () => 'verstuurd', tekst: async () => ({ status: 'goed' }) });
        expect(await lijst()).toHaveLength(1);
        eis(await sb.from('winkel_producten').update({ allergenen: ['gluten'] }).eq('id', b.id).select('id'));
        expect((await ronde()).live).toEqual([b.naam]);
        expect(await lijst()).toEqual([]);
    });

    it('is de site niet bereikbaar of mag een woord niet, dan wacht het bier', async () => {
        const b = await bier();
        for (const t of [{ status: 'onbekend', reden: 'weg' }, { status: 'fout', fouten: [{ veld: 'smaak', woord: 'lokaal' }] }]) {
            const u = await draaiPubliceren(sb, { tijdOp: () => false, sein: async () => 'verstuurd', tekst: async () => t as never });
            expect(u.live).toEqual([]);
            expect((await keuring(b.id)).woordregels.goed).toBe(false);
        }
        expect((await ronde()).live).toEqual([b.naam]);
    });

    it('winkelprijzen: Mister Hop is de leidraad, een oude prijs telt niet', async () => {
        const naam = `Proef ${merk} markt`, zetPrijs = (winkel: string, prijs_cents: number, gezien_op?: string) => zet('winkel_prijsbronnen', { bier: sleutel(naam), winkel, url: `https://voorbeeld.nl/${winkel}/${prijs_cents}`, prijs_cents, ...(gezien_op ? { gezien_op } : {}) });
        await zetPrijs('Oud', 999, '2026-01-01');
        await zetPrijs('Een', 400);
        expect(await leesMarkt(sb, org, [naam])).toEqual({});
        await zetPrijs('Twee', 460);
        expect(await leesMarkt(sb, org, [naam])).toEqual({ [sleutel(naam)]: 430 });
        await zetPrijs('Mister Hop', 375);
        expect(await leesMarkt(sb, org, [naam])).toEqual({ [sleutel(naam)]: 375 });
    });
});
