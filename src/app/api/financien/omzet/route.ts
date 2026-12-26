/** De omzet van één jaar: kassa en webshop per maand, en het totaal met de facturen erbij. Geen AI. */
import { NextResponse } from 'next/server';
import { laadJaarVerkoop } from '@/lib/btwAangifteBronnen';
import { perFactuur } from '@/lib/factuurBijKassabon';
import { EERSTE_OMZETJAAR, LAATSTE_OMZETJAAR, jaaromzet, perMaand } from '@/lib/jaaromzet';
import { withTenantAuth } from '@/lib/withTenantAuth';

export const runtime = 'nodejs';

export const GET = withTenantAuth(async (req, { supabase, orgId }) => {
    const jaar = Number(req.nextUrl.searchParams.get('jaar'));
    if (!Number.isInteger(jaar) || jaar < EERSTE_OMZETJAAR || jaar > LAATSTE_OMZETJAAR) return NextResponse.json({ error: `jaar moet tussen ${EERSTE_OMZETJAAR} en ${LAATSTE_OMZETJAAR} liggen` }, { status: 400 });
    const { facturen, verkoop, fout } = await laadJaarVerkoop(supabase, orgId, jaar);
    if (fout) {
        console.error('[financien/omzet]', jaar, fout);
        return NextResponse.json({ error: 'De kassa was niet helemaal te lezen' }, { status: 503 });
    }
    return NextResponse.json({ jaar, verkoop: perMaand(verkoop), kassabonnen: perFactuur(facturen), omzet: jaaromzet(facturen, verkoop, jaar) }, { headers: { 'Cache-Control': 'private, no-store' } });
});
