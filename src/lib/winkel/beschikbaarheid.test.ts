/**
 * GET /api/public-winkel/{slug}/beschikbaarheid (haalBeschikbaarheid), tegen
 * de geheugen-opslag. Voorraad aan, V3: de website krijgt per artikel dat
 * actief én publiek is alleen een stand — 'op_voorraad' | 'bijna_op' | 'op' |
 * null — en nooit een aantal. De Vier Naober met een minimum van 2: 6 geteld →
 * op voorraad; order van 4 → bijna op; nog 2 verkocht → op.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MYPOS_TEST } from '@/lib/mypos/ipc';
import { maakGeheugenStore, type GeheugenStore } from './geheugenStore';
import { _resetControleKlok, haalBeschikbaarheid, plaatsOrder, type Beschikbaarheid, type KassaContext } from './kassa';
import type { Artikel, Product, Slot } from './rekenen';

const product = (id: string, naam: string, voorraad: number | null, drempel: number | null = null): Omit<Product, 'voorraad_bezet'> =>
    ({ id, naam, type: 'bier', eenheid: 'stuk', prijs_per: 1, winkelprijs_incl_cents: 345, inkoop_excl_cents: null, btw_pct: 21, alcohol: true, voorraad, actief: true, ...(drempel == null ? {} : { drempel }) });
const slot = (id: string, artikelId: string, hoeveelheid: number, p: string): Slot =>
    ({ id, artikel_id: artikelId, volgorde: 1, slot_type: 'bier', naam: id, hoeveelheid, eenheid: 'stuk', per: 'stuk', standaard_product_id: p, wisselbaar: false, alternatieven: [] });
const basis: Omit<Artikel, 'id' | 'slug' | 'naam'> = {
    eenheid: 'per stuk', telt: 'stuks', prijs_cents: 345, btw_pct: 21, minimum: 1, maximum: null,
    verzendbaar: false, gekoeld: false, moment_soort: 'geen', moment_groep: null, afhaalmoment_tekst: null,
    capaciteit_soort: 'aantal', doos_klein_max: null, doos_groot: null, voorraad: null, actief: true, publiek: true, alcohol: true,
};
const artikelen: Artikel[] = [
    { ...basis, id: 'a-naober', slug: 'roeg-naober', naam: 'Naober' },
    /* Twee Naober per verpakking: uit 6 vrij zijn er 3 te maken. */
    { ...basis, id: 'a-duo', slug: 'naober-duo', naam: 'Naober duo', prijs_cents: 690 },
    /* Niet publiek (geheim menu) en niet actief: nooit in de lijst. */
    { ...basis, id: 'a-geheim', slug: 'geheim', naam: 'Geheim', publiek: false },
    { ...basis, id: 'a-uit', slug: 'uit', naam: 'Uit', actief: false },
    /* Geen slots, geen quotum: op bestelling gemaakt. */
    { ...basis, id: 'a-vrij', slug: 'borrelplank', naam: 'Borrelplank', alcohol: false },
];
const slots = [slot('s1', 'a-naober', 1, 'p-naober'), slot('s2', 'a-duo', 2, 'p-naober'), slot('s3', 'a-geheim', 1, 'p-naober'), slot('s4', 'a-uit', 1, 'p-naober')];
const tenant = { orgId: 'org-e2e', slug: 'e2e-hop-en-bites', bedrijfsnaam: 'E2E Hop & Bites', email: null, telefoon: null, brandColor: null, ondertitel: null };
const instellingen = { verzendkosten_cents: null, gratis_verzenden_vanaf_cents: null, verzendkosten_btw_pct: 21, reservering_minuten: 30, offerte_geldig_minuten: 15, kassa_open: true, site_url: 'http://localhost:3001', reservering_bedrag_cents: null, qr_basis_url: null };

let nu: Date;
let store: GeheugenStore;
let ctx: KassaContext;
/** Standaard een eigen minimum van 2 Naober; null = het voorstel (genoeg voor 5 pakketten). */
function maak(drempel: number | null = 2) {
    nu = new Date('2027-03-04T12:00:00Z');
    store = maakGeheugenStore({ tenant, artikelen, momenten: [], instellingen, nu, producten: [product('p-naober', 'Naober', 6, drempel)], slots });
    ctx = { store, mypos: MYPOS_TEST, appUrl: 'http://localhost:3000', mail: async () => ({ success: true }), nu: () => nu };
}
beforeEach(() => {
    maak();
    _resetControleKlok();
});

const bestel = (sleutel: string, aantal: number) => plaatsOrder(ctx, 'e2e-hop-en-bites', {
    mand: { versie: 1, regels: [{ slug: 'roeg-naober', aantal, moment: null }] }, leverwijze: 'afhalen', momentId: null,
    contact: { naam: 'Jansen', email: 'jansen@voorbeeld.nl', telefoon: '' }, adres: null, opmerking: '', sleutel,
    terugUrl: '/bestelling', verwachtTotaalCenten: aantal * 345,
});
async function betaal(sleutel: string, aantal: number) {
    expect((await bestel(sleutel, aantal)).status).toBe(200);
    const o = store.orders.at(-1)!;
    expect(await store.bevestigBetaling(o.id, { trnref: `t-${o.id}`, centen: aantal * 345, methode: null })).toBe('betaald');
    return o;
}
async function haal(): Promise<Beschikbaarheid> {
    const uit = await haalBeschikbaarheid(ctx, 'e2e-hop-en-bites');
    expect(uit.status).toBe(200);
    return uit.body as Beschikbaarheid;
}

describe('beschikbaarheid voor de website (Voorraad aan, V3)', () => {
    it('alleen actief én publiek; niet bijgehouden = null; nooit een aantal', async () => {
        const b = await haal();
        expect(b.ok).toBe(true);
        expect(b.artikelen).toEqual([
            { slug: 'borrelplank', stand: null },
            { slug: 'naober-duo', stand: 'op_voorraad' },
            { slug: 'roeg-naober', stand: 'op_voorraad' },
        ]);
        expect(JSON.stringify(b)).not.toMatch(/geheim|"uit"|p-naober|Jansen|"nog"|"vrij"\s*:/);
        expect(JSON.stringify(b.artikelen)).not.toMatch(/\d/);
    });

    it('de Vier Naober: een betaalde order van 4 → bijna op; nog 2 erbij → op', async () => {
        await betaal('vier-naober', 4);
        let b = await haal();
        expect(b.artikelen.find((a) => a.slug === 'roeg-naober')).toEqual({ slug: 'roeg-naober', stand: 'bijna_op' });
        expect(b.artikelen.find((a) => a.slug === 'naober-duo')).toEqual({ slug: 'naober-duo', stand: 'bijna_op' });
        await betaal('laatste-twee', 2);
        b = await haal();
        expect(b.artikelen.find((a) => a.slug === 'roeg-naober')).toEqual({ slug: 'roeg-naober', stand: 'op' });
        expect(b.artikelen.find((a) => a.slug === 'naober-duo')).toEqual({ slug: 'naober-duo', stand: 'op' });
    });

    it('zonder eigen minimum geldt het voorstel (genoeg voor 5 pakketten): 6 Naober is dan bijna op', async () => {
        maak(null);
        expect((await haal()).artikelen.find((a) => a.slug === 'roeg-naober')?.stand).toBe('bijna_op');
    });

    it('versie en vrij_verloopt_at: een lopende reservering zegt wanneer opnieuw vragen; verlopen = weer op voorraad', async () => {
        const voor = await haal();
        expect(voor.versie).toBe(0);
        expect(voor.vrij_verloopt_at).toBeNull();
        expect((await bestel('sleutel-wacht', 4)).status).toBe(200);
        const tijdens = await haal();
        expect(tijdens.versie).toBe(1);
        expect(tijdens.vrij_verloopt_at).toBe(store.orders[0]!.reservering_tot);
        expect(tijdens.artikelen.find((a) => a.slug === 'roeg-naober')?.stand).toBe('bijna_op');
        /* Niemand schrijft iets, de versie blijft gelijk — maar na vrij_verloopt_at is het weer op voorraad. */
        nu = new Date(new Date(tijdens.vrij_verloopt_at!).getTime() + 1000);
        store.zetNu(nu);
        const na = await haal();
        expect(na.versie).toBe(1);
        expect(na.vrij_verloopt_at).toBeNull();
        expect(na.artikelen.find((a) => a.slug === 'roeg-naober')).toEqual({ slug: 'roeg-naober', stand: 'op_voorraad' });
    });

    it('voorraad uit scans: Naober per pakje (niet geteld) — geen pakje meer is op, één pakje is op voorraad', async () => {
        const metPakjes = (status: string) => maakGeheugenStore({ tenant, artikelen, momenten: [], instellingen, nu, producten: [product('p-naober', 'Naober', null)], slots, pakjes: [{ winkel_product_id: 'p-naober', status }] });
        store = metPakjes('verkocht');
        ctx = { ...ctx, store };
        expect((await haal()).artikelen.find((a) => a.slug === 'roeg-naober')).toEqual({ slug: 'roeg-naober', stand: 'op' });
        store = metPakjes('op_voorraad');
        ctx = { ...ctx, store };
        expect((await haal()).artikelen.find((a) => a.slug === 'roeg-naober')).toEqual({ slug: 'roeg-naober', stand: 'op_voorraad' });
    });

    it('slug van de website: de site krijgt haar eigen slug terug, ook voor een artikel dat niet publiek is', async () => {
        const kassa = { ...basis, id: 'a-kassa', slug: 'naober-7795', naam: 'Naober kassa', publiek: false, website_slug: 'naober-site' };
        store = maakGeheugenStore({ tenant, artikelen: [...artikelen, kassa], momenten: [], instellingen, nu, producten: [product('p-naober', 'Naober', 6, 2)], slots: [...slots, slot('s9', 'a-kassa', 1, 'p-naober')] });
        ctx = { ...ctx, store };
        const b = await haal();
        expect(b.artikelen.find((a) => a.slug === 'naober-site')).toEqual({ slug: 'naober-site', stand: 'op_voorraad' });
        expect(b.artikelen.some((a) => a.slug === 'naober-7795')).toBe(false);
    });

    it('per 4 op de site: met 6 Naober vrij is er één pakje van 4 te maken; met 3 is het op', async () => {
        const per4 = { ...basis, id: 'a-vier', slug: 'naober-vier', naam: 'Naober per 4', website_factor: 4 };
        const maakMet = (n: number) => maakGeheugenStore({ tenant, artikelen: [per4], momenten: [], instellingen, nu, producten: [product('p-naober', 'Naober', n, 0)], slots: [slot('s8', 'a-vier', 1, 'p-naober')] });
        store = maakMet(6); ctx = { ...ctx, store };
        expect((await haal()).artikelen).toEqual([{ slug: 'naober-vier', stand: 'op_voorraad' }]);
        store = maakMet(3); ctx = { ...ctx, store };
        expect((await haal()).artikelen).toEqual([{ slug: 'naober-vier', stand: 'op' }]);
    });

    it('Kerst-Box en geschenkpakketten krijgen geen stand (eigen weg), ook als ze "op" zouden zijn', async () => {
        const pakket = { ...basis, id: 'a-pakket', slug: 'bierpakket-35', naam: 'Bierpakket', moment_groep: 'geschenkpakket' };
        const box = { ...basis, id: 'a-box', slug: 'kerst-box', naam: 'Kerst-Box', moment_groep: 'kerst-box' };
        store = maakGeheugenStore({ tenant, artikelen: [...artikelen, pakket, box], momenten: [], instellingen, nu, producten: [product('p-naober', 'Naober', 0, 2)], slots: [...slots, slot('s11', 'a-pakket', 1, 'p-naober'), slot('s12', 'a-box', 1, 'p-naober')] });
        ctx = { ...ctx, store };
        const slugs = (await haal()).artikelen.map((a) => a.slug);
        expect(slugs).not.toContain('bierpakket-35');
        expect(slugs).not.toContain('kerst-box');
        expect(slugs).toContain('roeg-naober');
    });

    it('onbekende winkel → 404; een storing → 503 (de website verkoopt dan gewoon)', async () => {
        expect((await haalBeschikbaarheid(ctx, 'bestaat-niet')).status).toBe(404);
        const kapot: KassaContext = { ...ctx, store: { ...store, laadBeschikbaarheid: async () => { throw new Error('db weg'); } } };
        const uit = await haalBeschikbaarheid(kapot, 'e2e-hop-en-bites');
        expect(uit.status).toBe(503);
        expect(uit.body).toMatchObject({ ok: false, soort: 'niet-beschikbaar' });
    });

    it('de opslag rekent per artikel hetzelfde als winkel_vrij_artikelen, en geeft de producten en minima mee', async () => {
        expect((await bestel('sleutel-artikel', 4)).status).toBe(200);
        const b = await store.laadBeschikbaarheid('org-e2e');
        expect(b?.artikelen.find((a) => a.artikel_id === 'a-naober')).toEqual({ artikel_id: 'a-naober', slug: 'roeg-naober', vrij: 2, beperkend_product_id: 'p-naober', bijgehouden: true });
        expect(b?.producten.find((p) => p.product_id === 'p-naober')).toMatchObject({ vrij: 2, bijgehouden: true });
        expect(b?.drempels).toEqual({ 'p-naober': 2 });
        expect(b?.pakjes).toEqual([]);
        expect(await store.laadBeschikbaarheid('andere-org')).toBeNull();
    });
});
