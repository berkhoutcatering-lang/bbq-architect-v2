/**
 * Vandaag, de startpagina. De server haalt de cijfers al op en stuurt ze mee
 * met de HTML: dan staat het scherm er in één keer, zonder "Laden…" en zonder
 * verspringen.
 *
 * Duurt het ophalen langer dan TIJDSLIMIET_MS, of is de organisatie nog niet
 * bekend (eerste keer op dit toestel), dan laadt het scherm zelf, zoals vroeger.
 */
import { cookies } from 'next/headers';
import { createServerSupabase } from '@/lib/supabase-server';
import { leesOrgCookie, ORG_COOKIE } from '@/lib/opstartCache';
import { laadVandaagStart, type VandaagStart } from '@/lib/today/vandaagLaden';
import VandaagScherm from './_vandaag/VandaagScherm';

const TIJDSLIMIET_MS = 2500;

async function haalStart(): Promise<VandaagStart | null> {
    try {
        const sb = await createServerSupabase();
        const { data } = await sb.auth.getSession();
        const userId = data.session?.user?.id;
        if (!userId) return null;
        const org = leesOrgCookie((await cookies()).get(ORG_COOKIE)?.value, userId);
        if (!org) return null;
        let klok: ReturnType<typeof setTimeout> | undefined;
        const te_laat = new Promise<null>((r) => { klok = setTimeout(() => r(null), TIJDSLIMIET_MS); });
        const start = await Promise.race([laadVandaagStart(sb, org.orgId, new Date()), te_laat]);
        clearTimeout(klok);
        return start;
    } catch {
        return null;
    }
}

export default async function VandaagPagina() {
    return <VandaagScherm start={await haalStart()} />;
}
