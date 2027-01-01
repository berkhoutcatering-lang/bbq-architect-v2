import { z } from 'zod';
import { createHash, timingSafeEqual } from 'node:crypto';

// Gelijk aan het zichtbare formulier met tekstversie 3. Een nieuwe tekst heeft een nieuwe versie nodig.
export function formuliertekst(specials: boolean) {
    return [
        '[1] Laat je e-mailadres achter. We mailen als er iets nieuws te bestellen is.',
        '[2] ' + (specials ? 'AANGEVINKT' : 'NIET aangevinkt') + ' — Stuur me ook af en toe een aanbieding.',
        '[3] We gebruiken je adres alleen hiervoor. Afmelden kan altijd.',
    ].join('\n');
}

export const doel = z.enum(['afhaalmoment','specials']);
export const adres = z.string().trim().min(3).max(200).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/)
    .refine(s => !/[\x00-\x1f\x7f]/.test(s)).transform(s => s.toLowerCase());
export const token = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);

export const ingang = z.discriminatedUnion('actie', [
    z.object({
        actie:z.literal('aanmelden'), email:adres, specials:z.boolean(),
        herkomst:z.string().max(120).regex(/^[^\x00-\x1f\x7f]*$/).transform(s => s.trim() || 'onbekend'),
        versie:z.literal(3), tekst:z.string().max(1000),
    }).strict(),
    z.object({actie:z.literal('afmelden'),token,doel}).strict(),
]).refine(x => x.actie === 'afmelden' || x.tekst === formuliertekst(x.specials));

// Alleen de server stelt het tempo in. Een ontbrekende instelling behoudt het oude tempo.
export function brievenPerMinuut() {
    const n=process.env.HB_MAIL_BRIEVEN_PER_MINUUT ?? '1';
    return /^[1-8]$/.test(n) ? Number(n) : 0;
}

export function tokenHash(waarde: string) {
    return createHash('sha256').update(waarde, 'utf8').digest('hex');
}

/** De brug bedient één ingestelde winkel. De website kan geen andere organisatie kiezen. */
export function instelling() {
    const sleutel = process.env.HB_MAIL_SLEUTEL ?? '';
    const org = process.env.HB_MAIL_ORGANISATIE_ID ?? '';
    if (process.env.HB_MAIL_BRUG !== 'aan' || !z.uuid().safeParse(org).success ||
        !/^[A-Za-z0-9_-]{40,128}$/.test(sleutel)) return null;
    return { org, sleutel };
}

export function winkel(auth: string | null) {
    const config = instelling();
    if (!config || !auth?.startsWith('Bearer ')) return null;
    const {org, sleutel} = config;
    const ontvangen = Buffer.from(auth.slice(7));
    const verwacht = Buffer.from(sleutel);
    if (ontvangen.length !== verwacht.length || !timingSafeEqual(ontvangen,verwacht)) return null;
    return org;
}
