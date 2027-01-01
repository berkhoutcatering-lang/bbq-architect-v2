/**
 * Kleine Supabase in het geheugen, alleen voor tests van het kantoor.
 * Kent: select, eq, in, is, or (ilike), gte, order, limit, range, maybeSingle, insert, update,
 * delete en upsert met onConflict (+ ignoreDuplicates), zoals de database.
 */
type Rij = Record<string, unknown>;

export function nepSupabase(start: Record<string, Rij[]> = {}, uniek: Record<string, string[][]> = {}) {
    const db: Record<string, Rij[]> = Object.fromEntries(Object.entries(start).map(([k, v]) => [k, v.map((r) => ({ ...r }))]));
    let teller = 0;
    const rijen = (t: string) => (db[t] ??= []);
    const botst = (t: string, r: Rij, sleutels: string[]) => rijen(t).find((x) => sleutels.every((s) => x[s] === r[s]));

    /** Ook 'plan->>stap' en 'inhoud->product->>id', zoals de database. */
    const waarde = (r: Rij, k: string) => k.split(/->>?/).reduce<unknown>((w, veld) => (w as Rij | undefined)?.[veld], r);

    function from(tabel: string) {
        const filters: ((r: Rij) => boolean)[] = [];
        let soort: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
        let invoer: Rij[] = [];
        let wijziging: Rij = {};
        let opties: { onConflict?: string; ignoreDuplicates?: boolean } = {};
        let max = Infinity;
        let vanaf = 0;
        let volgorde: { kol: string; op: boolean } | null = null;
        let enkel = false;
        let terug = false;
        let kolommen: string[] | null = null;

        const uitvoeren = (): { data: unknown; error: { message: string } | null } => {
            if (soort === 'insert' || soort === 'upsert') {
                const gedaan: Rij[] = [];
                for (const r0 of invoer) {
                    const r = { id: r0.id ?? `id${++teller}`, created_at: r0.created_at ?? new Date(Date.UTC(2026, 11, 1) + teller * 1000).toISOString(), ...r0 };
                    const sleutelsets = [...(uniek[tabel] ?? []), ...(opties.onConflict ? [opties.onConflict.split(',')] : [])];
                    const bestaand = sleutelsets.map((s) => botst(tabel, r, s)).find(Boolean);
                    if (bestaand) {
                        if (soort === 'insert') return { data: null, error: { message: 'duplicate key value violates unique constraint' } };
                        if (opties.ignoreDuplicates) continue;
                        Object.assign(bestaand, r0);
                        gedaan.push(bestaand);
                        continue;
                    }
                    rijen(tabel).push(r);
                    gedaan.push(r);
                }
                return { data: !terug ? null : enkel ? { ...gedaan[0] } : gedaan.map((x) => ({ ...x })), error: null };
            }
            let set = rijen(tabel).filter((r) => filters.every((f) => f(r)));
            if (soort === 'update') { set.forEach((r) => Object.assign(r, wijziging)); return { data: terug ? set.map((x) => ({ ...x })) : null, error: null }; }
            if (soort === 'delete') { db[tabel] = rijen(tabel).filter((r) => !set.includes(r)); return { data: null, error: null }; }
            if (volgorde) { const { kol, op } = volgorde; set = [...set].sort((a, b) => String(a[kol]).localeCompare(String(b[kol])) * (op ? 1 : -1)); }
            set = set.slice(vanaf, vanaf + max).map((r) => (kolommen ? Object.fromEntries(kolommen.map((k) => [k, r[k] ?? null])) : { ...r }));
            return { data: enkel ? (set[0] ?? null) : set, error: null };
        };

        const q: Record<string, unknown> = {
            /* Alleen de gevraagde kolommen, zoals de database: een vergeten kolom valt anders in geen enkele test op. */
            select: (k?: string) => { if (soort !== 'select') terug = true; else if (k && !/[*(:>]/.test(k)) kolommen = k.split(',').map((x) => x.trim()); return q; },
            eq: (k: string, v: unknown) => { filters.push((r) => waarde(r, k) === v); return q; },
            in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(waarde(r, k))); return q; },
            neq: (k: string, v: unknown) => { filters.push((r) => r[k] !== v); return q; },
            is: (k: string, v: unknown) => { filters.push((r) => (waarde(r, k) ?? null) === v); return q; },
            ilike: (k: string, v: string) => { filters.push((r) => String(r[k] ?? '').toLowerCase().includes(v.replace(/%/g, '').toLowerCase())); return q; },
            /* Alleen kolom.ilike.%woord%, gescheiden door komma's. */
            or: (v: string) => { const w = v.split(',').map((x) => /^(\w+)\.ilike\.%(.*)%$/.exec(x)!); filters.push((r) => w.some(([, k, t]) => String(r[k] ?? '').toLowerCase().includes(t.toLowerCase()))); return q; },
            gte: (k: string, v: string) => { filters.push((r) => String(r[k]) >= v); return q; },
            not: () => q,
            /* Alleen { veld: [waarden] }, zoals `uitslag @> {"taken": ["x"]}`. */
            contains: (k: string, v: Record<string, unknown[]>) => { filters.push((r) => Object.entries(v).every(([veld, w]) => { const lijst = (waarde(r, k) as Rij | null)?.[veld]; return Array.isArray(lijst) && w.every((x) => lijst.includes(x)); })); return q; },
            order: (kol: string, o?: { ascending?: boolean }) => { volgorde = { kol, op: o?.ascending !== false }; return q; },
            limit: (n: number) => { max = n; return q; },
            range: (van: number, tot: number) => { vanaf = van; max = tot - van + 1; return q; },
            maybeSingle: () => { enkel = true; return q; },
            single: () => { enkel = true; return q; },
            insert: (r: Rij | Rij[]) => { soort = 'insert'; invoer = Array.isArray(r) ? r : [r]; return q; },
            upsert: (r: Rij | Rij[], o: typeof opties = {}) => { soort = 'upsert'; invoer = Array.isArray(r) ? r : [r]; opties = o; return q; },
            update: (w: Rij) => { soort = 'update'; wijziging = w; return q; },
            delete: () => { soort = 'delete'; return q; },
            then: (ok: (v: unknown) => unknown, nok?: (e: unknown) => unknown) => Promise.resolve().then(uitvoeren).then(ok, nok),
        };
        return q;
    }
    return { client: { from, rpc: async () => ({ data: [], error: null }) } as never, db };
}
