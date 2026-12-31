/**
 * Een database in het geheugen die zich gedraagt als de echte lees-API: hooguit
 * 1000 rijen per vraag, hoeveel je er ook vraagt. Alleen voor tests.
 */
type Rij = Record<string, unknown>;
const GRENS = 1000;

export function nepDatabase(tabellen: Record<string, Rij[]>, o: { fout?: readonly string[]; rpc?: Rij[] } = {}) {
    const vragen: string[] = [];
    const waarde = (r: Rij, k: string) => k.split(/->>?/).reduce<unknown>((w, veld) => (w as Rij | null | undefined)?.[veld], r) ?? null;
    const from = (tabel: string) => {
        const filters: ((r: Rij) => boolean)[] = [], volgorde: { kol: string; op: boolean }[] = [];
        let max = GRENS, vanaf = 0, enkel = false, kolommen = '*', wijziging: Rij | null = null, wissen = false, invoer: Rij[] | null = null, telt = false;
        const bron = () => (tabellen[tabel] ??= []);
        const doe = () => {
            vragen.push(tabel);
            if (o.fout?.includes(tabel)) return { data: null, count: null, error: { message: `${tabel} stuk` } };
            if (invoer) {
                const erbij = invoer.filter((r) => !bron().some((x) => x.sleutel === r.sleutel));
                bron().push(...erbij.map((r, i) => ({ id: `nieuw${bron().length + i}`, created_at: '2026-12-31T05:40:00Z', uitleg: null, ...r })));
                return { data: enkel ? (erbij[0] ?? null) : erbij, count: null, error: null };
            }
            let set = bron().filter((r) => filters.every((f) => f(r)));
            if (wissen) { tabellen[tabel] = bron().filter((r) => !set.includes(r)); return { data: null, count: null, error: null }; }
            if (wijziging) { set.forEach((r) => Object.assign(r, wijziging)); return { data: null, count: null, error: null }; }
            for (const { kol, op } of [...volgorde].reverse()) set = [...set].sort((a, b) => (String(a[kol] ?? '') < String(b[kol] ?? '') ? -1 : String(a[kol] ?? '') > String(b[kol] ?? '') ? 1 : 0) * (op ? 1 : -1));
            const count = telt ? set.length : null;
            set = set.slice(vanaf, vanaf + Math.min(max, GRENS)).map((r) => ({ ...r, ...Object.fromEntries([...kolommen.matchAll(/(\w+):(\w+->>\w+)/g)].map((m) => [m[1], waarde(r, m[2])])) }));
            return { data: enkel ? (set[0] ?? null) : set, count, error: null };
        };
        const q: Record<string, unknown> = {
            select: (k = '*', opt?: { count?: string }) => { kolommen = k; telt = !!opt?.count; return q; },
            eq: (k: string, v: unknown) => { filters.push((r) => k.includes('.') || waarde(r, k) === v); return q; },
            in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(waarde(r, k))); return q; },
            not: (k: string, op: string, v: string) => { if (op === 'in') { const weg = v.slice(1, -1).split(',').map((x) => x.replace(/"/g, '')); filters.push((r) => !weg.includes(String(waarde(r, k)))); } return q; },
            is: (k: string, v: unknown) => { filters.push((r) => waarde(r, k) === v); return q; },
            or: () => q,
            gte: (k: string, v: string) => { filters.push((r) => k.includes('.') || String(r[k]) >= v); return q; },
            lte: (k: string, v: string) => { filters.push((r) => k.includes('.') || String(r[k]) <= v); return q; },
            contains: (k: string, v: Record<string, unknown[]>) => { filters.push((r) => Object.entries(v).every(([veld, w]) => { const lijst = (waarde(r, k) as Rij | null)?.[veld]; return Array.isArray(lijst) && w.every((x) => lijst.includes(x)); })); return q; },
            order: (kol: string, opt?: { ascending?: boolean }) => { volgorde.push({ kol, op: opt?.ascending !== false }); return q; },
            limit: (n: number) => { max = n; return q; },
            range: (a: number, b: number) => { vanaf = a; max = b - a + 1; return q; },
            maybeSingle: () => { enkel = true; return q; },
            update: (w: Rij) => { wijziging = w; return q; },
            upsert: (r: Rij | Rij[]) => { invoer = Array.isArray(r) ? r : [r]; return q; },
            insert: (r: Rij) => { invoer = [{ sleutel: `n${bron().length}`, ...r }]; return q; },
            single: () => { enkel = true; return q; },
            delete: () => { wissen = true; return q; },
            then: (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve().then(doe).then(ok, nok),
        };
        return q;
    };
    return { svc: { from, rpc: async () => (o.fout?.includes('rpc') ? { data: null, error: { message: 'rpc stuk' } } : { data: o.rpc ?? [], error: null }) } as never, tabellen, vragen };
}
