'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { blijftStaan, keurInvoer, type NakijkInvoer } from '@/lib/bonnenNakijken';
import { leesDicht } from '@/lib/dal/afgesloten';
import { RGS_BY_CODE } from '@/lib/rgsCategories';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';

const bedrag = z.number().finite().min(-1_000_000).max(1_000_000).transform((n) => Math.round(n * 100) / 100);
const invoer = z.object({
    bonId: z.number().int().positive(),
    /** `updated_at` van de bon zoals hij op het scherm stond. */
    versie: z.string().max(60).nullable(),
    datum: z.string().max(10), totaal: bedrag, netto: bedrag, btw9: bedrag, btw21: bedrag,
    verlegd: z.enum(['buiten_eu', 'binnen_eu']).nullable(), rgs: z.string().max(20), zakelijkPct: z.number(),
});
type Uitslag = { ok: true } | { ok: false; fout: string };

function ververs() {
    for (const pad of ['/archief', '/financien', '/geld/boekhouder', '/geld/boekhouder/nakijken']) revalidatePath(pad);
}

/** Eén bon, met wat er op het scherm stond, in één keer bewaard en bevestigd. Een lijst tegelijk kan niet. */
export async function bevestigBon(ruw: unknown): Promise<Uitslag> {
    const gelezen = invoer.safeParse(ruw);
    if (!gelezen.success) return { ok: false, fout: 'Niet alles is goed ingevuld.' };
    const i = gelezen.data as NakijkInvoer & { bonId: number; versie: string | null };
    const { supabase, user, orgId, isAdmin } = await toonbankLid();
    if (!user || !orgId || !isAdmin) return { ok: false, fout: 'Alleen de eigenaar kan bonnen bevestigen.' };
    /* Vers gelezen: het kwartaal kan vastgezet zijn terwijl dit scherm openstond. */
    const [{ data: oud, error: leesFout }, dicht] = await Promise.all([supabase.from('bonnen').select('datum, voorbelasting_bevestigd').eq('id', i.bonId).eq('organization_id', orgId).maybeSingle(), leesDicht(supabase, orgId)]);
    if (leesFout || !dicht) return { ok: false, fout: 'Het is niet te zien welke maanden al dicht zijn. Er is niets bewaard; probeer het zo nog eens.' };
    /* Een andere datum mag een bon niet uit een periode halen waar hij al in meetelt. */
    const fout = (oud?.voorbelasting_bevestigd ? blijftStaan(oud.datum as string | null, dicht) : null) ?? keurInvoer(i, vandaagAmsterdam(new Date()), dicht);
    if (fout) return { ok: false, fout };

    let schrijf = supabase.from('bonnen').update({
        datum: i.datum, totaal_bedrag: i.totaal, netto_bedrag: i.netto, btw_laag_bedrag: i.btw9, btw_hoog_bedrag: i.btw21, btw_verlegd: i.verlegd,
        rgs_code: i.rgs, rgs_category_label: RGS_BY_CODE[i.rgs].label, ai_classify_status: 'verified', status: 'bevestigd', reconciliation_status: 'ok',
        classified_at: new Date().toISOString(), classified_by_user_id: user.id, voorbelasting_bevestigd: true, zakelijk_pct: i.zakelijkPct,
    }).eq('id', i.bonId).eq('organization_id', orgId).is('locked_at', null);
    /* Is de bon sinds het openen veranderd, dan heeft hij iets anders goedgekeurd dan er nu staat. */
    schrijf = i.versie === null ? schrijf.is('updated_at', null) : schrijf.eq('updated_at', i.versie);
    const { data, error } = await schrijf.select('id');
    if (error) return { ok: false, fout: `Bewaren lukte niet: ${error.message}` };
    if (!data?.length) return { ok: false, fout: 'Deze bon is intussen veranderd of zit in een afgesloten maand. Vernieuw de pagina.' };
    ververs();
    return { ok: true };
}

/** Toch niet: de bevestiging gaat eraf, wat er verbeterd is blijft staan. */
export async function trekIn(bonId: number): Promise<Uitslag> {
    const { supabase, user, orgId, isAdmin } = await toonbankLid();
    if (!user || !orgId || !isAdmin || !Number.isInteger(bonId)) return { ok: false, fout: 'Alleen de eigenaar kan dit terugdraaien.' };
    const [{ data: bon }, dicht] = await Promise.all([supabase.from('bonnen').select('datum').eq('id', bonId).eq('organization_id', orgId).maybeSingle(), leesDicht(supabase, orgId)]);
    if (!bon || !dicht) return { ok: false, fout: 'Deze bon is nu niet te lezen. Er is niets veranderd; probeer het zo nog eens.' };
    /* Anders wijken de cijfers af van de aangifte die al vaststaat, en kan hij de bon niet opnieuw bevestigen. */
    const nee = blijftStaan(bon.datum as string | null, dicht);
    if (nee) return { ok: false, fout: nee };
    const { data, error } = await supabase.from('bonnen').update({ voorbelasting_bevestigd: false }).eq('id', bonId).eq('organization_id', orgId).is('locked_at', null).select('id');
    if (error || !data?.length) return { ok: false, fout: error ? `Terugdraaien lukte niet: ${error.message}` : 'Deze bon zit in een afgesloten maand.' };
    ververs();
    return { ok: true };
}
