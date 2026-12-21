/**
 * POST /api/onderhoud/nu — iets van het onderhoud nu draaien, in plaats van
 * op de geplande ochtend. Alleen voor Admin.
 *
 *   { wat: 'koppelingen' }   Koppelingwachter (gratis), met logregel
 *   { wat: 'onderhoud' }     Logboeklezer + meldingen + foutuitleg (max 3), met logregel
 *   { wat: 'proef-uitleg' }  Eén Foutuitleg op een vast proefgeval (de stille
 *                            mailtaak van 15 december). Kost een fractie van een
 *                            cent, geboekt op de ketting "onderhoud". Slaat niets op.
 */
import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { createServiceSupabase } from '@/lib/supabase-server';
import { metLogboek } from '@/lib/cron/logboek';
import { onderhoudGebruiker } from '@/lib/onderhoud/toegang';
import { controleerKoppelingen } from '@/lib/onderhoud/koppelingen';
import { draaiOnderhoud, kantoorOrg } from '@/lib/onderhoud/server';
import { legUit } from '@/lib/onderhoud/foutuitleg';

export const runtime = 'nodejs';
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const PROEF = {
    bolletje: { taak: 'mail-ophalen', wat: 'Mail ophalen en sorteren', kleur: 'rood' as const, reden: '3 of meer geplande runs gemist.', laatsteRun: '2026-12-15T04:30:03Z', laatsteGelukt: '2026-12-15T04:30:03Z', fout: null },
    regels: [{ gestart: '2026-12-15T04:30:03Z', gelukt: true, melding: null }, { gestart: '2026-12-14T04:30:02Z', gelukt: true, melding: null }],
};

export async function POST(req: NextRequest) {
    if (!(await onderhoudGebruiker())) return NextResponse.json({ error: 'Geen toegang' }, { status: 403 });
    const b = (await req.json().catch(() => null)) as { wat?: string } | null;
    const svc = createServiceSupabase();

    if (b?.wat === 'koppelingen') {
        return metLogboek('koppelingwachter', async () => {
            const koppelingen = await controleerKoppelingen(svc);
            return NextResponse.json({ ok: true, rood: koppelingen.filter((k) => k.kleur === 'rood').length, koppelingen });
        })(req);
    }
    if (b?.wat === 'onderhoud') {
        return metLogboek('onderhoud', async () => NextResponse.json(await draaiOnderhoud(svc)))(req);
    }
    if (b?.wat === 'proef-uitleg') {
        if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'ANTHROPIC_API_KEY ontbreekt' }, { status: 500 });
        const org = await kantoorOrg(svc);
        if (!org) return NextResponse.json({ error: 'Geen organisatie' }, { status: 500 });
        const uitleg = await legUit(svc, new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }), org, PROEF.bolletje, PROEF.regels);
        return NextResponse.json({ ok: true, uitleg });
    }
    return NextResponse.json({ error: 'Onbekend' }, { status: 400 });
}
