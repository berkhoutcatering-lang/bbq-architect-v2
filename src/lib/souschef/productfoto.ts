// Een foto uit het gesprek bij een product in de winkel zetten: de rekenregels.
// Puur: geen database, geen beeldbewerking (die staat in productfotoServer.ts).
import type Anthropic from '@anthropic-ai/sdk';
import type { FotoOpslag } from '@/lib/winkel/productsoorten';
import type { ProductfotoVelden, ProductInfo } from './gereedschap';
import type { Uitslag } from './uitvoeren';

/** De breedtes van de website (zelfde als het beeldregister en de foto-knop bij Webshop). */
const BREEDTES = [640, 960, 1024];
/** Smaller dan dit is op de kassa en de site niet om aan te zien. */
const MIN_BREEDTE = 320;

/**
 * De maten waarin de foto bewaard wordt: eigen verhouding (er wordt niets
 * afgesneden) en nooit groter dan de foto zelf. Leeg = te klein om te gebruiken.
 */
export function fotoMaten(breedte: number, hoogte: number): { w: number; h: number }[] {
    if (!(breedte >= MIN_BREEDTE) || !(hoogte > 0)) return [];
    const passend = BREEDTES.filter((w) => w <= breedte);
    return (passend.length ? passend : [breedte]).map((w) => ({ w, h: Math.round(w * hoogte / breedte) }));
}

/** Waar de bestanden in de bucket winkel-fotos komen: {org}/{adres-of-naam}-{tijd}, daarachter -{breedte}.webp. */
export function fotoBasis(orgId: string, slug: string | null, naam: string, tijd: number): string {
    const kaal = (slug || naam).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
    return `${orgId}/${kaal || 'product'}-${tijd}`;
}

const fotos = (berichten: Anthropic.MessageParam[]): Anthropic.ImageBlockParam[] =>
    berichten.flatMap((m) => (m.role === 'user' && Array.isArray(m.content) ? m.content.filter((b): b is Anthropic.ImageBlockParam => b.type === 'image') : []));

/** Hoeveel foto's Mathijs in dit gesprek stuurde. */
export function telFotos(berichten: Anthropic.MessageParam[]): number {
    return fotos(berichten).length;
}

/** De zoveelste foto van het gesprek (vanaf 1), zoals hij naar Claude ging. */
export function fotoUitGesprek(berichten: Anthropic.MessageParam[], nr: number): { mediaType: string; data: string } | null {
    const b = fotos(berichten)[nr - 1];
    return b && b.source.type === 'base64' ? { mediaType: b.source.media_type, data: b.source.data } : null;
}

/** Wat er nodig is om de foto neer te zetten; in tests een nep, in de app de database en de opslag. */
export interface PlaatsDeps {
    orgId: string;
    nu(): number;
    product(id: string): Promise<ProductInfo | null>;
    /** De foto uit het gesprek, base64. */
    foto(gesprekId: string, nr: number): Promise<{ data: string } | null>;
    versies(bron: Buffer): Promise<{ w: number; h: number; data: Buffer }[]>;
    /** true = bewaard. */
    upload(pad: string, data: Buffer): Promise<boolean>;
    /** De bestaande deur van de winkel: zet de foto bij het product en seint de website als het product daar staat. */
    zetFoto(productId: string, foto: FotoOpslag): Promise<{ ok: true; sein: 'verstuurd' | 'geen-hook' | 'mislukt' | null } | { ok: false; fout: string }>;
}

/** Na Ja: eerst alle maten bewaren, dan pas het product bijwerken. Mislukt er iets, dan houdt het product zijn oude foto. */
export async function plaatsProductfoto(v: ProductfotoVelden, d: PlaatsDeps): Promise<Uitslag> {
    const product = await d.product(v.product_id);
    if (!product) return { ok: false, fout: 'Dit product bestaat niet meer.' };
    const foto = await d.foto(v.gesprek_id, v.foto_nr);
    if (!foto) return { ok: false, fout: 'De foto staat nog niet in het gesprek. Wacht tot het antwoord klaar is en tik dan nog een keer op Ja.' };
    const versies = await d.versies(Buffer.from(foto.data, 'base64'));
    if (versies.length === 0) return { ok: false, fout: 'Deze foto is te klein of niet te lezen. Stuur een scherpere foto.' };
    const basis = fotoBasis(d.orgId, product.slug, product.naam, d.nu());
    for (const x of versies) {
        if (!(await d.upload(`${basis}-${x.w}.webp`, x.data))) return { ok: false, fout: 'De foto opslaan lukte niet. Probeer het opnieuw.' };
    }
    const grootste = versies[versies.length - 1]!;
    const uit = await d.zetFoto(product.id, { basis, breedte: grootste.w, hoogte: grootste.h, maten: versies.map((x) => ({ w: x.w, h: x.h })), formaten: ['webp'] });
    if (uit.ok === false) return { ok: false, fout: uit.fout };
    const site = uit.sein === 'verstuurd' ? ' De website wordt bijgewerkt; dat duurt een paar minuten.'
        : uit.sein === 'mislukt' ? ' De website kon ik niet seinen; daar staat de oude foto nog.' : '';
    return { ok: true, tekst: `De foto staat bij ${product.naam}.${site}` };
}
