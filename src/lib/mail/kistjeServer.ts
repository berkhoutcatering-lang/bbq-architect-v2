// De buitenkant van kistje.ts: Gmail, de pdf-lezer, de kostenrem en de gewone bonnenlezer.
import 'server-only';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { controleerNoodrem, NoodremFout } from '@/lib/onderhoud/kosten';
import { extractPdfPageLines } from '@/lib/server/pdfTextLayer';
import { bonnenlezerVoor } from '@/lib/souschef/bonServer';
import { leesFeiten, vindMailBijlage } from './bericht';
import type { Gmail } from './gmailApi';
import type { Bestand, KistjeHulp } from './kistje';

const MAX_BYTES = 10_000_000;

/** De tekstlaag van een pdf; null als die er niet is (een scan). */
export async function pdfTekst(bytes: Buffer): Promise<string | null> {
    const p = await extractPdfPageLines(bytes);
    return p ? p.map((x) => x.lines.join('\n')).join('\n') : null;
}

export function maakKistjeHulp(svc: SupabaseClient, gmail: Gmail, o: { userId: string; orgId: string }): KistjeHulp {
    return {
        async bestanden(gmailId) {
            const bericht = await gmail.haalVol(gmailId);
            if (!bericht) return [];
            const uit: Bestand[] = [];
            for (const b of leesFeiten(bericht).bijlagen) {
                const vind = vindMailBijlage(bericht, b.deel);
                /* Een logo of een webpagina hoeft niet opgehaald te worden. */
                const nodig = vind && (vind.soort === 'application/pdf' || vind.soort.startsWith('image/'));
                const bytes = nodig ? await gmail.bijlage(gmailId, vind.sleutel) : null;
                uit.push({ naam: b.naam, soort: vind?.soort ?? b.soort, bytes: bytes && bytes.length <= MAX_BYTES ? bytes : null });
            }
            return uit;
        },
        tekst: pdfTekst,
        hash: (bytes) => createHash('sha256').update(bytes).digest('hex'),
        ...bonnenlezerVoor({ supabase: svc, orgId: o.orgId, userId: o.userId }),
        async magLezen() {
            if (!process.env.ANTHROPIC_API_KEY) return 'geen sleutel voor de AI';
            try { await controleerNoodrem(svc, 'mail-kistje'); return null; }
            catch (e) { if (e instanceof NoodremFout) return e.message; throw e; }
        },
    };
}
