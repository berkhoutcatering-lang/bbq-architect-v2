import 'server-only';
import { FotoFout } from './opslag';

/** Eigen fouten gaan in gewone taal naar het scherm; de rest alleen naar het logboek. */
export async function fotoAntwoord(doe: () => Promise<unknown>): Promise<Response> {
    try {
        return Response.json(await doe(), { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (e) {
        if (e instanceof FotoFout) return Response.json({ error: e.message }, { status: e.status });
        console.error('[fotostraat]', e instanceof Error ? e.message : e);
        return Response.json({ error: 'Dit lukte niet. Probeer het zo nog eens.' }, { status: 500 });
    }
}
