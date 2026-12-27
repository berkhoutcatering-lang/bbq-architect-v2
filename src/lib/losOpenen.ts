const MAG = /^(?:image\/(?:png|jpe?g|webp|gif|heic)|application\/pdf)$/i;

/**
 * Oude bonnen hebben hun foto als data-link in de rij zelf. Zo'n link opent een browser niet in een nieuw tabblad; een blob-link wel.
 * Alleen foto's en pdf's: een blob-link draait onder ons eigen adres. Ruim hem op met `URL.revokeObjectURL`. `null` als het niet kan.
 */
export function blobLink(dataUrl: string): string | null {
    const komma = dataUrl.indexOf(','), kop = dataUrl.slice(5, komma).split(';');
    if (!dataUrl.startsWith('data:') || komma < 0 || !MAG.test(kop[0]) || !kop.includes('base64')) return null;
    try {
        return URL.createObjectURL(new Blob([Uint8Array.from(atob(dataUrl.slice(komma + 1)), (t) => t.charCodeAt(0))], { type: kop[0] }));
    } catch { return null; }
}
