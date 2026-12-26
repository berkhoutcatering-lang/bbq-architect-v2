/** Eén foto van de telefoon naar de opslag, en daarna laten bewerken. */
import { supabase } from '@/lib/supabase';
import { isHeic, MAX_BYTES, type Start } from '@/lib/kantoor/fotostraat/gedeeld';

export async function post<T>(url: string, body: unknown): Promise<T> {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? 'Dit lukte niet. Probeer het zo nog eens.');
    return j as T;
}

/** De server leest geen HEIC, dus de telefoon maakt er een JPEG van. Het HEIC-bestand gaat ook mee. */
async function naarJpeg(foto: File): Promise<Blob> {
    try {
        const heic2any = (await import('heic2any')).default;
        const uit = await heic2any({ blob: foto, toType: 'image/jpeg', quality: 0.95 });
        return Array.isArray(uit) ? uit[0]! : uit;
    } catch {
        throw new Error('Deze HEIC-foto is niet om te zetten. Zet op je iPhone bij Instellingen, Camera, Structuren “Meest compatibel” aan.');
    }
}

export async function stuurFoto(foto: File, productId: string, stap: (tekst: string) => void): Promise<string> {
    if (!supabase) throw new Error('Geen verbinding met de opslag.');
    if (foto.size > MAX_BYTES) throw new Error('Deze foto is groter dan 50 MB.');
    const heic = isHeic(foto);
    if (!heic && foto.type && !/^image\/(jpeg|png|webp)$/.test(foto.type)) throw new Error('Kies een foto (JPEG, PNG, WebP of HEIC).');
    if (heic) stap('Foto omzetten…');
    const jpeg = heic ? await naarJpeg(foto) : foto;
    stap('Foto versturen…');
    const s = await post<Start>('/api/kantoor/fotostraat', { productId, heic });
    const opslag = supabase.storage.from(s.bucket);
    const stuur = async (plek: { pad: string; token: string }, data: Blob, soort: string) => {
        const { error } = await opslag.uploadToSignedUrl(plek.pad, plek.token, data, { contentType: soort });
        if (error) throw new Error('Versturen lukte niet. Kijk of je verbinding hebt en probeer het opnieuw.');
    };
    await stuur(s.jpeg, jpeg, jpeg.type || 'image/jpeg');
    if (s.heic) await stuur(s.heic, foto, 'image/heic');
    stap('Foto bewerken…');
    return (await post<{ id: string }>('/api/kantoor/fotostraat/bewerk', { fotoId: s.fotoId, dag: s.dag, productId, heic })).id;
}
