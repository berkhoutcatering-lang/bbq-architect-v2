// Wat de telefoon stuurt → één gebruikersbericht voor Claude, met de tijd vooraan.
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { ZONDER_TEKST } from './kaarten';
import { nuTekst } from './prompt';

const VerzoekSchema = z.object({
    tekst: z.string().max(4000).default(''),
    foto: z.object({
        mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        data: z.string().min(1),
    }).optional(),
    pdf: z.object({ data: z.string().min(1), naam: z.string().max(255).optional() }).optional(),
});

/** base64 van ~5 MB. De telefoon verkleint vooraf tot 1600 px, dus dit is ruim. */
const MAX_FOTO = 7_000_000;
/** base64 van ~3,7 MB: meer past niet in één verzoek. */
const MAX_PDF = 5_000_000;

/** Alleen een foto of pdf, geen tekst: de souschef kijkt zelf wat het is. */
const KIJK = `${ZONDER_TEKST} Een kassabon of inkoopfactuur: bon_naar_kistje. Een bestelling van een klant: zet hem klaar als kaartje. Iets anders: zeg kort wat je ziet en vraag wat ik ermee wil.`;

export function leesVerzoek(body: unknown, nu: Date): { ok: true; bericht: Anthropic.MessageParam; bijlage: boolean; foto: boolean } | { ok: false; fout: string } {
    const p = VerzoekSchema.safeParse(body ?? {});
    if (!p.success) return { ok: false, fout: 'Dit bericht kan ik niet lezen.' };
    const tekst = p.data.tekst.trim();
    const { foto, pdf } = p.data;
    if (!tekst && !foto && !pdf) return { ok: false, fout: 'Typ iets of stuur een foto.' };
    if (foto && foto.data.length > MAX_FOTO) return { ok: false, fout: 'De foto is te groot.' };
    if (pdf && pdf.data.length > MAX_PDF) return { ok: false, fout: 'Deze pdf is te groot.' };
    const content: Anthropic.ContentBlockParam[] = [{ type: 'text', text: nuTekst(nu) }];
    if (foto) content.push({ type: 'image', source: { type: 'base64', media_type: foto.mediaType, data: foto.data } });
    if (pdf) content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf.data }, ...(pdf.naam ? { title: pdf.naam } : {}) });
    content.push({ type: 'text', text: tekst || KIJK });
    return { ok: true, bericht: { role: 'user', content }, bijlage: !!foto || !!pdf, foto: !!foto };
}
