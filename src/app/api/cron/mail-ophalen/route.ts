// Ochtend-cron: voor elke gebruiker met een Gmail-koppeling die mag mailen de nieuwe mail ophalen,
// sorteren en concepten klaarzetten. Is er dan nog tijd, dan ook oude facturen die nooit zijn binnengekomen (mail/oudeFacturen.ts). Facturen uitlezen gebeurt niet hier (de bonnenlezer wil een ingelogde gebruiker).
// Beveiliging: CRON_SECRET via Authorization header (Vercel cron-pattern).
import { NextResponse } from 'next/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { magMailen } from '@/lib/souschef/gmail';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { maakGmail } from '@/lib/mail/gmailApi';
import { mailRonde, naCron, type CronResultaat } from '@/lib/mail/ronde';
import { metLogboek } from '@/lib/cron/logboek';

export const runtime = 'nodejs';
export const maxDuration = 300;

async function verwerk(req: Request) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || req.headers.get('authorization') !== `Bearer ${geheim}`) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const start = Date.now();
    const svc = createServiceSupabase();
    const { data: koppelingen } = await svc.from('google_koppelingen').select('user_id, organization_id, scope');
    const resultaten: CronResultaat[] = [];
    for (const k of (koppelingen ?? []).filter((x) => magMailen(String(x.scope)))) {
        try {
            const t = await gmailToegang(svc, k.user_id as string, k.organization_id as string);
            if (t.ok === false) { resultaten.push({ ok: false, fout: t.reden }); continue; }
            /* Samen binnen de vijf minuten blijven. Wat niet af is, staat klaar voor de volgende ronde (morgen, of zodra hij Mail opent). */
            const maxMs = Math.max(20_000, 200_000 - (Date.now() - start));
            /* Het slot hooguit tot Vercel deze aanroep stopt. Loopt er al een ronde (hij heeft Mail open), dan doet deze niets: goed zo. */
            const slotMs = Math.max(60_000, 290_000 - (Date.now() - start));
            const uitslag = await mailRonde(svc, maakGmail(t.token), { userId: k.user_id as string, orgId: k.organization_id as string, maxConcepten: 15, maxMs, slotMs, leerlog: true, oudeFacturen: true });
            resultaten.push({ ok: true, ...('leerlog' in uitslag && uitslag.leerlog ? { leerlog: uitslag.leerlog } : {}), ...('oud' in uitslag && uitslag.oud ? { oud: uitslag.oud } : {}) });
        } catch (e) {
            const fout = e instanceof Error ? e.message : 'onbekend';
            console.error('[cron/mail-ophalen]', fout);
            resultaten.push({ ok: false, fout });
        }
    }
    return NextResponse.json(naCron(resultaten));
}

export const GET = metLogboek('mail-ophalen', verwerk);
