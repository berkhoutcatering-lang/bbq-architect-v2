'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { artikelenUit, naarProduct } from '@/lib/inkoop/bonregels';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { laadInkoop } from './_lib/laden';

const PAD = '/inkoop/cijfers';
type Uitslag<T> = { data: T; error?: undefined } | { data?: undefined; error: string };

const Regels = z.array(z.object({
    sleutel: z.string().min(1).max(600),
    productId: z.string().uuid(),
    /** Wat er op je scherm stond. Is het intussen anders, dan gebeurt er niets met deze regel. */
    cents: z.number().int().min(0),
    huidigCents: z.number().int().min(0).nullable(),
})).min(1).max(500);

/** Zet de inkoopprijs die jij aanvinkte bij het product. De server rekent hem zelf opnieuw uit de bon. */
export async function neemInkoopprijzenOver(input: unknown): Promise<Uitslag<{ gelukt: string[]; veranderd: number }>> {
    const parsed = Regels.safeParse(input);
    if (!parsed.success) return { error: 'Deze keuze is niet goed doorgekomen. Ververs het scherm.' };
    const { supabase, orgId, user } = await toonbankLid();
    if (!orgId || !user) return { error: 'Je bent niet ingelogd.' };
    const d = await laadInkoop(supabase, orgId);
    if (d.fout) return { error: 'De bonnen of producten waren nu niet te lezen. Er is niets veranderd.' };
    const artikelen = new Map(artikelenUit(d.bonnen, d.leveranciers).map((a) => [a.sleutel, a]));
    const producten = new Map(d.producten.map((p) => [p.id, p]));

    const gelukt: string[] = [];
    let veranderd = 0;
    for (const r of parsed.data) {
        const a = artikelen.get(r.sleutel), p = producten.get(r.productId);
        const uit = a && p ? naarProduct(a.momenten[0].prijs, p) : null;
        if (!a || !p || !uit || 'reden' in uit || uit.cents !== r.cents || p.inkoop_excl_cents !== r.huidigCents) { veranderd++; continue; }
        let q = supabase.from('winkel_producten').update({ inkoop_excl_cents: uit.cents }).eq('id', p.id).eq('organization_id', orgId);
        q = r.huidigCents === null ? q.is('inkoop_excl_cents', null) : q.eq('inkoop_excl_cents', r.huidigCents);
        const { data, error } = await q.select('id');
        if (error || !data?.length) { veranderd++; continue; }
        gelukt.push(p.id);
        if (d.onthouden) await onthoud(supabase, orgId, user.id, a.leverancierSleutel, a.regelSleutel, p.id);
    }
    revalidatePath(PAD);
    revalidatePath('/voorraad/winkel');
    return { data: { gelukt, veranderd } };
}

async function onthoud(sb: Awaited<ReturnType<typeof toonbankLid>>['supabase'], org: string, user: string, leverancier_sleutel: string, regel_sleutel: string, winkel_product_id: string | null) {
    return sb.from('winkel_inkoop_koppelingen').upsert(
        { organization_id: org, leverancier_sleutel, regel_sleutel, winkel_product_id, bevestigd_door: user, bevestigd_at: new Date().toISOString() },
        { onConflict: 'organization_id,leverancier_sleutel,regel_sleutel' },
    );
}

/** "Dit is geen winkelproduct": deze bonregel komt niet meer terug als voorstel. */
export async function geenWinkelproduct(input: unknown): Promise<Uitslag<{ ok: true }>> {
    const parsed = z.object({ sleutel: z.string().min(3).max(600) }).safeParse(input);
    if (!parsed.success) return { error: 'Deze keuze is niet goed doorgekomen. Ververs het scherm.' };
    const { supabase, orgId, user } = await toonbankLid();
    if (!orgId || !user) return { error: 'Je bent niet ingelogd.' };
    const i = parsed.data.sleutel.lastIndexOf('|');
    if (i < 1) return { error: 'Deze bonregel is niet bekend.' };
    const { error } = await onthoud(supabase, orgId, user.id, parsed.data.sleutel.slice(0, i), parsed.data.sleutel.slice(i + 1), null);
    if (error) return { error: 'Onthouden lukte niet. Er is niets veranderd.' };
    revalidatePath(PAD);
    return { data: { ok: true } };
}
