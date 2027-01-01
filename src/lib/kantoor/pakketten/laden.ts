import type { SupabaseClient } from '@supabase/supabase-js';
import type { Bron, Product } from './pakket';

type Artikel = { id: string; naam: string; eenheid: string; winkelprijs_incl_cents: number | null; prijs_per: number | null };
type Stand = { product_id: string; eenheid: string; vrij: string | null; bijgehouden: boolean };

/** Lees NUMERIC als tekst. Bij 0,999… g is nul hele gram te verdelen. */
export function heleEenheden(s: string | null) {
    if (typeof s !== 'string' || !/^-?\d+(\.\d+)?$/.test(s)) return null;
    const [deel, rest] = s.split('.');
    const heel = Number(deel) - (s.startsWith('-') && rest && /[1-9]/.test(rest) ? 1 : 0);
    return Number.isSafeInteger(heel) ? heel : null;
}

type Blad<T> = { data: T[] | T | null; count: number | null; error: unknown };
async function lees<T>(haal: (van: number, tot: number) => PromiseLike<Blad<T>>) {
    const regels: T[] = [];
    let totaal: number | undefined;
    do {
        const { data, error, count } = await haal(regels.length, regels.length + 499);
        if (error || !Array.isArray(data) || count == null || (totaal !== undefined && totaal !== count)
            || (!data.length && count > 0) || regels.length + data.length > count) throw Error('Onvolledige voorraad');
        totaal = count;
        regels.push(...data);
    } while (regels.length < totaal);
    return regels;
}

/** Alleen de actieve, alcoholvrije producten. De RPC trekt lopende reserveringen al af. */
export async function laadBron(sb: SupabaseClient, orgId: string): Promise<Bron> {
    const gelezen = Date.now();
    const [producten, stand] = await Promise.all([
        lees<Artikel>((van, tot) => sb.from('winkel_producten').select('id, naam, eenheid, winkelprijs_incl_cents, prijs_per', { count: 'exact' })
            .eq('organization_id', orgId).eq('actief', true).eq('alcohol', false).order('id').range(van, tot)),
        lees<Stand>((van, tot) => sb.rpc('winkel_vrij_producten', { p_org: orgId }, { count: 'exact' })
            .select('product_id, eenheid, vrij::text, bijgehouden').order('product_id').range(van, tot)),
    ]);
    const perId = new Map(stand.map(r => [r.product_id, r]));
    if (stand.length !== perId.size || producten.length !== new Set(producten.map(p => p.id)).size)
        throw Error('Dubbele voorraadregels');
    const uit: Product[] = [];
    for (const p of producten) {
        const r = perId.get(p.id);
        if (!r || r.eenheid !== p.eenheid) throw Error('Voorraad en artikel verschillen');
        if ((p.eenheid === 'gram' || p.eenheid === 'stuk') && p.naam.trim())
            uit.push({ id: p.id, naam: p.naam, eenheid: p.eenheid, vrij: r.bijgehouden ? heleEenheden(r.vrij) : null,
                winkelCent: p.winkelprijs_incl_cents, prijsPer: p.prijs_per });
    }
    return { producten: uit.sort((a,b) => a.naam.localeCompare(b.naam, 'nl')), gelezen };
}
