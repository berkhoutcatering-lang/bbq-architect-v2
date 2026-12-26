/**
 * GET /api/cron/facturen-kistje — factuurmails vanzelf in het bonnenkistje klaarzetten.
 *
 * Mathijs kijkt ze daar na; pas dan telt een bon mee in de btw. De mail blijft open staan.
 * Zie src/lib/mail/kistje.ts. Schema: 05:10 UTC, na het mail-ophalen. Auth: CRON_SECRET header.
 */
import { NextResponse } from 'next/server';
import { metLogboek } from '@/lib/cron/logboek';
import { maakGmail } from '@/lib/mail/gmailApi';
import { draaiKistje, type KistjeUit } from '@/lib/mail/kistje';
import { maakKistjeHulp } from '@/lib/mail/kistjeServer';
import { magMailen } from '@/lib/souschef/gmail';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { createServiceSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const maxDuration = 300;
/** Daarna begint er geen nieuwe mail meer; één factuur lezen duurt hooguit anderhalve minuut. */
const TIJD_MS = 190_000;

async function verwerk(req: Request) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || req.headers.get('authorization') !== `Bearer ${geheim}`) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    /* De testversie deelt de live database. */
    if (process.env.VERCEL_ENV !== 'production') return NextResponse.json({ error: 'alleen op de echte site' }, { status: 403 });

    const start = Date.now();
    const svc = createServiceSupabase();
    const { data: koppelingen, error } = await svc.from('google_koppelingen').select('user_id, organization_id, scope');
    if (error) throw new Error(`Koppelingen lezen: ${error.message}`);
    const rondes: (KistjeUit | { overgeslagen: string })[] = [];
    let mislukt = 0;
    /* De reden gaat mee naar het logboek, zodat Onderhoud zegt wat er mis is. */
    const fouten: string[] = [];
    for (const k of (koppelingen ?? []).filter((x) => magMailen(String(x.scope)))) {
        const wie = { userId: k.user_id as string, orgId: k.organization_id as string };
        try {
            const t = await gmailToegang(svc, wie.userId, wie.orgId);
            if (t.ok === false) { mislukt++; fouten.push(`Gmail: ${t.reden.replace('_', ' ')}`); rondes.push({ overgeslagen: t.reden }); continue; }
            const uit = await draaiKistje(svc, maakKistjeHulp(svc, maakGmail(t.token), wie), { ...wie, tijdOp: () => Date.now() - start > TIJD_MS });
            mislukt += uit.fout;
            fouten.push(...uit.fouten);
            rondes.push(uit);
        } catch (e) {
            mislukt++;
            fouten.push(e instanceof Error ? e.message : 'onbekende fout');
            console.error('[cron/facturen-kistje]', e instanceof Error ? e.message : e);
            rondes.push({ overgeslagen: 'fout' });
        }
    }
    return NextResponse.json({ ok: mislukt === 0, mislukt, fouten, rondes });
}

export const GET = metLogboek('facturen-kistje', verwerk);
