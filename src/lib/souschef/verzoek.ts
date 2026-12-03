// Wat de telefoon stuurt → één gebruikersbericht voor Claude, met de tijd vooraan.
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { nuTekst } from './prompt';

const VerzoekSchema = z.object({
    tekst: z.string().max(4000).default(''),
    foto: z.object({
        mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        data: z.string().min(1),
    }).optional(),
});

/** base64 van ~5 MB. De telefoon verkleint vooraf tot 1600 px, dus dit is ruim. */
const MAX_FOTO = 7_000_000;

export function leesVerzoek(body: unknown, nu: Date): { ok: true; bericht: Anthropic.MessageParam } | { ok: false; fout: string } {
    const p = VerzoekSchema.safeParse(body ?? {});
    if (!p.success) return { ok: false, fout: 'Dit bericht kan ik niet lezen.' };
    const tekst = p.data.tekst.trim();
    const foto = p.data.foto;
    if (!tekst && !foto) return { ok: false, fout: 'Typ iets of stuur een foto.' };
    if (foto && foto.data.length > MAX_FOTO) return { ok: false, fout: 'De foto is te groot.' };
    const content: Anthropic.ContentBlockParam[] = [{ type: 'text', text: nuTekst(nu) }];
    if (foto) content.push({ type: 'image', source: { type: 'base64', media_type: foto.mediaType, data: foto.data } });
    content.push({ type: 'text', text: tekst || 'Lees deze foto. Is het een bestelling, zet hem dan klaar als kaartje.' });
    return { ok: true, bericht: { role: 'user', content } };
}
