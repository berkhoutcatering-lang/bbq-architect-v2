import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';

type Rij = Record<string, unknown>;
export const ORG = 'org-a', BIER = { id: 'bier-1', organization_id: ORG, naam: 'Blond', type: 'bier', actief: true, voorraad: 0, winkelprijs_incl_cents: 350 };

/** Een database en opslag in het geheugen, net genoeg voor deze module. */
export function nep(producten: Rij[] = [BIER]) {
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
                const rij = { id: `rij-${tabellen[tabel]!.length + 1}`, created_at: '2026-12-26T12:00:00Z', updated_at: '2026-12-26T12:00:00Z', ...n };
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
export const foto = (b = 1200, h = 1500) => sharp({ create: { width: b, height: h, channels: 3, background: { r: 90, g: 80, b: 70 } } }).jpeg().toBuffer();
