'use server';

/** Toonbank → Nog af te sluiten. Alleen de beheerder; de databasefuncties controleren dat zelf ook. */
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { BON_FOUT, bonUitkomst, type BonUitkomst, type Kandidaat } from '@/lib/winkel/bonKoppelen';
import { toonbankLid } from '../_lib/lid';

type Uitkomst<T> = { data: T } | { error: string };
const bestelling = z.object({ order: z.number().int().positive() });

async function beheerder() {
    const { supabase, orgId, isAdmin } = await toonbankLid();
    return orgId && isAdmin ? { db: supabase, org: orgId } : null;
}

/** Kassabonnen die bij deze bestelling kunnen horen. Kiezen doet de beheerder zelf. */
export async function zoekKassabonnen(input: unknown): Promise<Uitkomst<Kandidaat[]>> {
    try {
        const p = bestelling.extend({ zoek: z.string().trim().max(20).default('') }).parse(input), lid = await beheerder();
        if (!lid) return { error: BON_FOUT.recht };
        const { data, error } = await lid.db.rpc('winkel_bon_kandidaten', { p_org: lid.org, p_order_id: p.order, p_zoek: p.zoek || null });
        if (error) return { error: error.code === 'PGRST202' ? BON_FOUT.nietAan : BON_FOUT.laden };
        return { data: data as Kandidaat[] };
    } catch { return { error: BON_FOUT.laden }; }
}

async function boek(vraag: PromiseLike<{ data: unknown; error: { code?: string } | null }>): Promise<Uitkomst<string>> {
    const { data, error } = await vraag;
    if (error) return { error: error.code === '42501' ? BON_FOUT.recht : error.code === 'PGRST202' ? BON_FOUT.nietAan : BON_FOUT.onzeker };
    for (const pad of ['/verkoop/toonbank/afsluiten', '/verkoop/webshop', '/verkoop/kerst']) revalidatePath(pad);
    const r = bonUitkomst(data as BonUitkomst);
    return r.ok ? { data: r.tekst } : { error: r.tekst };
}

/** Sluit de bestelling af met een bestaande kassabon. Boekt geen omzet, betaling of voorraad. */
export async function koppelKassabon(input: unknown): Promise<Uitkomst<string>> {
    try {
        const p = bestelling.extend({ bon: z.uuid() }).parse(input), lid = await beheerder();
        return lid ? await boek(lid.db.rpc('winkel_bon_koppelen', { p_org: lid.org, p_order_id: p.order, p_bon_id: p.bon })) : { error: BON_FOUT.recht };
    } catch { return { error: BON_FOUT.onzeker }; }
}

export async function maakKassabonLos(input: unknown): Promise<Uitkomst<string>> {
    try {
        const p = bestelling.parse(input), lid = await beheerder();
        return lid ? await boek(lid.db.rpc('winkel_bon_ontkoppelen', { p_org: lid.org, p_order_id: p.order })) : { error: BON_FOUT.recht };
    } catch { return { error: BON_FOUT.onzeker }; }
}
