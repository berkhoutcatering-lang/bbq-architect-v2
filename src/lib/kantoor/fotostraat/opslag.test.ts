import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fotoAntwoord } from './antwoord';
import { isHeic } from './gedeeld';
import { FotoFout, gebruikteRuimte, kiesFoto, laadFotos, laadProducten, startUpload, verwerkUpload } from './opslag';

type Rij = Record<string, unknown>;
const ORG = 'org-a', BIER = { id: 'bier-1', organization_id: ORG, naam: 'Blond', type: 'bier', actief: true, voorraad: 0, winkelprijs_incl_cents: 350 };

/** Een database en opslag in het geheugen, net genoeg voor deze module. */
function nep(producten: Rij[] = [BIER]) {
    const tabellen: Record<string, Rij[]> = { winkel_producten: producten, kantoor_concepten: [] };
    const bestanden = new Map<string, Buffer>(), schrijft: string[] = [], links: string[] = [];
    const vraag = (tabel: string) => {
        const eisen: [string, unknown][] = [];
        let nieuw: Rij | null = null, wijzig: Rij | null = null, van = 0, tot = Infinity;
        const doe = () => {
            if (nieuw) {
                schrijft.push(tabel);
                const n = nieuw;
                if (tabellen[tabel]!.some((r) => r.levering_sleutel === n.levering_sleutel && r.product_sleutel === n.product_sleutel)) return { data: null, error: { message: 'dubbel', code: '23505' } };
                const rij = { id: `rij-${tabellen[tabel]!.length + 1}`, created_at: '2026-12-26T12:00:00Z', ...n };
                tabellen[tabel]!.push(rij);
                return { data: [rij], error: null };
            }
            const raak = tabellen[tabel]!.filter((r) => eisen.every(([k, v]) => r[k] === v));
            if (wijzig) { schrijft.push(tabel); for (const r of raak) Object.assign(r, wijzig); }
            return { data: raak.slice(van, tot + 1).map((r) => ({ ...r, bytes: (r.inhoud as Rij | undefined)?.bytes })), error: null };
        };
        const een = async () => { const r = doe(); return { data: r.data?.[0] ?? null, error: r.error }; };
        const q: Rij = {
            select: () => q, order: () => q, limit: () => q, range: (a: number, b: number) => { van = a; tot = b; return q; },
            eq: (k: string, v: unknown) => { eisen.push([k, v]); return q; },
            insert: (r: Rij) => { nieuw = r; return q; }, update: (r: Rij) => { wijzig = r; return q; },
            maybeSingle: een, single: een, then: (ok: (v: unknown) => unknown) => Promise.resolve(doe()).then(ok),
        };
        return q;
    };
    const opslag = {
        createSignedUploadUrl: async (pad: string, o: { upsert: boolean }) => { links.push(`${pad} ${o.upsert}`); return { data: { token: 't', path: pad }, error: null }; },
        createSignedUrls: async (paden: string[]) => ({ data: paden.map((path) => ({ path, signedUrl: `https://nep/${path}` })), error: null }),
        download: async (pad: string) => (bestanden.has(pad) ? { data: new Blob([new Uint8Array(bestanden.get(pad)!)]), error: null } : { data: null, error: { message: 'weg' } }),
        upload: async (pad: string, data: Buffer) => { bestanden.set(pad, data); return { data: {}, error: null }; },
        list: async (map: string) => ({ data: [...bestanden].filter(([p]) => p.startsWith(map)).map(([name, d]) => ({ name, metadata: { size: d.length } })), error: null }),
    };
    const buckets = new Set<string>();
    const sb = { from: vraag, storage: { from: (b: string) => { buckets.add(b); return opslag; } } } as unknown as SupabaseClient;
    return { sb, tabellen, bestanden, schrijft, links, buckets };
}
const foto = (b = 1200, h = 1500) => sharp({ create: { width: b, height: h, channels: 3, background: { r: 90, g: 80, b: 70 } } }).jpeg().toBuffer();
async function klaar(n = nep(), heic = false) {
    const s = await startUpload(n.sb, ORG, { productId: BIER.id, heic }, new Date('2026-12-26T12:00:00Z'));
    n.bestanden.set(s.jpeg.pad, await foto());
    const v = { fotoId: s.fotoId, dag: s.dag, productId: BIER.id, heic };
    return { n, s, v, id: (await verwerkUpload(n.sb, ORG, v)).id };
}

describe('fotostraat: uploaden', () => {
    it('geeft een link in de eigen map, die een origineel nooit overschrijft', async () => {
        const n = nep(), s = await startUpload(n.sb, ORG, { productId: BIER.id, heic: true }, new Date('2026-12-26T23:30:00Z'));
        expect(s.dag).toBe('2026-12-27');
        expect(n.links).toEqual([`org-a/shoot/2026-12-27/${s.fotoId}/origineel.jpg false`, `org-a/shoot/2026-12-27/${s.fotoId}/origineel.heic false`]);
    });
    it('een product van een ander krijgt geen link', async () => {
        const n = nep([{ ...BIER, organization_id: 'org-b' }]);
        await expect(startUpload(n.sb, ORG, { productId: BIER.id, heic: false })).rejects.toThrow(FotoFout);
        expect(n.links).toEqual([]);
    });
    it('producten met voorraad staan boven hun dubbele zonder voorraad', async () => {
        const n = nep([BIER, { ...BIER, id: 'bier-2', voorraad: '12' }, { ...BIER, id: 'aap', naam: 'Aap' }]);
        expect((await laadProducten(n.sb, ORG)).map((p) => p.id)).toEqual(['bier-2', 'aap', 'bier-1']);
    });
    it('herkent HEIC aan soort of naam', () => {
        expect(isHeic({ name: 'x', type: 'image/heic' })).toBe(true);
        expect(isHeic({ name: 'IMG_1.HEIC', type: '' })).toBe(true);
        expect(isHeic({ name: 'x.jpg', type: 'image/jpeg' })).toBe(false);
    });
});

describe('fotostraat: bewerken en kiezen', () => {
    it('legt de foto klaar, lichter, en laat het origineel staan', async () => {
        const { n, s, id } = await klaar();
        const rij = n.tabellen.kantoor_concepten![0]!;
        expect(rij).toMatchObject({ id, soort: 'foto', status: 'concept', titel: 'Blond', levering_sleutel: 'shoot:org-a:2026-12-26', product_sleutel: `bier-1:${s.fotoId}` });
        expect(rij.inhoud).toMatchObject({ keuze: null, soort: 'drank', maat: { b: 1200, h: 1500 } });
        expect([...n.bestanden.keys()].map((p) => p.split('/').pop()).sort()).toEqual(['na-klein.jpg', 'na.jpg', 'origineel.jpg', 'voor-klein.jpg']);
        const licht = async (naam: string) => (await sharp(n.bestanden.get(`org-a/shoot/2026-12-26/${s.fotoId}/${naam}`)!).stats()).channels[1]!.mean;
        expect(await licht('na.jpg')).toBeGreaterThan(await licht('origineel.jpg'));
        expect(await gebruikteRuimte(n.sb, ORG)).toBe([...n.bestanden.values()].reduce((t, b) => t + b.length, 0));
        expect([...n.buckets]).toEqual(['kantoor-concepten']);
        expect(new Set(n.schrijft)).toEqual(new Set(['kantoor_concepten']));
    });
    it('nog eens bewerken maakt geen tweede foto', async () => {
        const { n, v, id } = await klaar();
        expect((await verwerkUpload(n.sb, ORG, v)).id).toBe(id);
        expect(n.tabellen.kantoor_concepten).toHaveLength(1);
    });
    it('meldt HEIC en een te kleine foto', async () => {
        const n = nep(), s = await startUpload(n.sb, ORG, { productId: BIER.id, heic: true });
        n.bestanden.set(s.jpeg.pad, await foto(800, 1000));
        await verwerkUpload(n.sb, ORG, { fotoId: s.fotoId, dag: s.dag, productId: BIER.id, heic: true });
        const [f] = await laadFotos(n.sb, ORG);
        expect(f!.opmerkingen).toHaveLength(2);
    });
    it('geen foto of geen echte foto geeft gewone taal en geen rij', async () => {
        const n = nep(), v = { fotoId: 'x', dag: '2026-12-26', productId: BIER.id, heic: false };
        await expect(verwerkUpload(n.sb, ORG, v)).rejects.toThrow('niet aangekomen');
        n.bestanden.set('org-a/shoot/2026-12-26/x/origineel.jpg', Buffer.from('geen foto'));
        await expect(verwerkUpload(n.sb, ORG, v)).rejects.toThrow('niet als foto te lezen');
        expect(n.tabellen.kantoor_concepten).toEqual([]);
    });
    it('kiezen wijst het goede bestand aan en is terug te draaien', async () => {
        const { n, id } = await klaar(), rij = n.tabellen.kantoor_concepten![0]!;
        await kiesFoto(n.sb, ORG, id, 'voor');
        expect(rij.status).toBe('goedgekeurd');
        expect(String(rij.bestand_pad)).toMatch(/origineel\.jpg$/);
        await kiesFoto(n.sb, ORG, id, 'na');
        expect(String(rij.bestand_pad)).toMatch(/na\.jpg$/);
        await kiesFoto(n.sb, ORG, id, 'geen');
        expect(rij).toMatchObject({ status: 'afgekeurd', inhoud: { keuze: null } });
        expect(n.bestanden.size).toBe(4);
    });
    it('een ander bedrijf ziet of kiest de foto niet', async () => {
        const { n, id } = await klaar();
        await expect(kiesFoto(n.sb, 'org-b', id, 'na')).rejects.toThrow('bestaat niet meer');
        expect(await laadFotos(n.sb, 'org-b')).toEqual([]);
    });
    it('een technische fout gaat niet naar het scherm', async () => {
        const r = await fotoAntwoord(async () => { throw new Error('geheime databasefout'); });
        expect(r.status).toBe(500);
        expect(JSON.stringify(await r.json())).not.toContain('geheime');
    });
});
