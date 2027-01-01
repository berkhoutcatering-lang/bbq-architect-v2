/** Prijsscanner: elke ochtend de links lezen die een week oud zijn. Software, geen AI, dus gratis. Verandert nooit een eigen prijs. */
import { NextResponse } from 'next/server';
import { metLogboek } from '@/lib/cron/logboek';
import { prijsRonde } from '@/lib/prijsscan/server';
import { createServiceSupabase } from '@/lib/supabase-server';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';

export const runtime = 'nodejs';
export const maxDuration = 300;

async function run(req: Request) {
    const geheim = process.env.CRON_SECRET;
    if (!geheim || req.headers.get('authorization') !== `Bearer ${geheim}`) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    const r = await prijsRonde(createServiceSupabase(), vandaagAmsterdam(new Date()));
    /* Eén winkel die niet meewerkt is geen storing. Lukt er geen enkele, dan wel. */
    return NextResponse.json({ ok: r.gelezen > 0 || r.nietGelukt.length === 0, ...r, ...(r.gelezen === 0 && r.nietGelukt.length ? { error: `Geen enkele prijs gelezen: ${r.nietGelukt[0].reden}` } : {}) });
}

export const GET = metLogboek('prijzen-lezen', run);
