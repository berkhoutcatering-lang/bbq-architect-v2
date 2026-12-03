// POST /api/souschef/bon — bonnetje vanaf de telefoon in het bonnenkistje.
// Geen eigen bonnenlezer: dezelfde uitlezing (/api/bonnen/extract) en hetzelfde
// bewaren (/api/bonnen/commit) als op /bonnen, in één keer op de server, zodat de
// bon er ook in komt als de telefoon halverwege dichtklapt.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { POST as leesBon } from '@/app/api/bonnen/extract/route';
import { POST as bewaarBon } from '@/app/api/bonnen/commit/route';
import { checkRateLimit } from '@/lib/rateLimit';
import { createServerSupabase } from '@/lib/supabase-server';
import { bonBerichten, bonZin, commitBody, naCommit, naExtract } from '@/lib/souschef/bon';
import { bewaarGesprek, zorgVoorGesprek } from '@/lib/souschef/gesprek';
import { amsterdamDatum } from '@/lib/souschef/tijd';

export const runtime = 'nodejs';
export const maxDuration = 120;

const Verzoek = z.object({
    bestand: z.string().max(14_000_000).regex(/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/),
    naam: z.string().max(255).optional(),
});

export async function POST(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Log opnieuw in.' }, { status: 401 });
    const { data: lid } = await sb.from('organization_members').select('organization_id')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    const orgId = lid?.organization_id as string | undefined;
    if (!orgId) return NextResponse.json({ error: 'Je bent geen lid van een organisatie.' }, { status: 403 });

    const rl = checkRateLimit(`souschef-bon:${user.id}`, 20);
    if (!rl.allowed) return NextResponse.json({ error: `Even rustig aan. Probeer het over ${rl.resetInSeconds}s opnieuw.` }, { status: 429 });

    const p = Verzoek.safeParse(await req.json().catch(() => null));
    if (!p.success) return NextResponse.json({ error: 'Stuur een foto (JPEG, PNG) of een PDF van de bon, kleiner dan 10 MB.' }, { status: 400 });
    const { bestand, naam } = p.data;
    const pdf = bestand.startsWith('data:application/pdf');

    const intern = (pad: string, body: unknown) => new NextRequest(new URL(pad, req.url), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });

    try {
        const r1 = await leesBon(intern('/api/bonnen/extract', { source_type: pdf ? 'pdf' : 'camera', file_data_url: bestand, filename: naam }));
        let stap = naExtract(r1.status, await r1.json().catch(() => null));
        if (stap.soort === 'lees') {
            const r2 = await bewaarBon(intern('/api/bonnen/commit', commitBody(stap.extract, { dataUrl: bestand, naam })));
            stap = naCommit(stap.extract, r2.status, await r2.json().catch(() => null));
        }
        if (stap.soort === 'fout') return NextResponse.json({ error: stap.fout }, { status: 422 });

        /* In het gesprek van vandaag, zodat het er morgenochtend nog staat en de souschef het weet. */
        const nu = new Date();
        try {
            const gesprek = await zorgVoorGesprek(sb, orgId, user.id, amsterdamDatum(nu));
            await bewaarGesprek(sb, gesprek.id, [...gesprek.berichten, ...bonBerichten(stap.kaart, nu)]);
        } catch (e) {
            console.error('[souschef/bon] gesprek', e); // de bon zelf staat wel in het kistje
        }
        return NextResponse.json({ kaart: stap.kaart, tekst: bonZin(stap.kaart) });
    } catch (e) {
        console.error('[souschef/bon]', e);
        return NextResponse.json({ error: 'Er ging iets mis met deze bon. Probeer het opnieuw.' }, { status: 500 });
    }
}
