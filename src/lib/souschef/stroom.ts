// De stroom van /api/souschef in stukken knippen: "data: {json}\n\n" per gebeurtenis.
import type { SouschefGebeurtenis } from './kaarten';

export function knipStroom(buffer: string): { gebeurtenissen: SouschefGebeurtenis[]; rest: string } {
    const delen = buffer.split('\n\n');
    const rest = delen.pop() ?? '';
    const gebeurtenissen: SouschefGebeurtenis[] = [];
    for (const deel of delen) {
        const regel = deel.split('\n').find((r) => r.startsWith('data: '));
        if (!regel) continue;
        try { gebeurtenissen.push(JSON.parse(regel.slice(6)) as SouschefGebeurtenis); } catch { /* half of kapot: overslaan */ }
    }
    return { gebeurtenissen, rest };
}
