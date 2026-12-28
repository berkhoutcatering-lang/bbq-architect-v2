/**
 * Een geschreven werkwijze opdelen in stappen: elke regel is een stap; staat alles op één regel, dan elke zin.
 * De zin blijft letterlijk staan, alleen het nummer of streepje ervoor gaat eraf. "10-12 uur roken" begint met een tijd
 * en niet met een nummer, en "ca. 20 minuten" is één zin.
 */
const NUMMER = /^\s*(?:\d+\s*(?:[.):](?!\d)|-(?!\s*\d))|[-•*–])\s*/;
const ZINSEINDE = /(?<=[.!?])(?<!\b(?:[Cc]a|[Cc]irca|[Oo]ng|[Mm]in|[Mm]ax|[Ee]vt|[Bb]ijv|[Rr]esp)\.(?=\s+\d))\s+(?=[A-Z0-9ÀÉÈËÏÖÜ])/;

/** Zonder het nummer of streepje ervoor. */
export const zonderNummer = (r: string) => r.replace(NUMMER, '').trim();

export function stappenUitTekst(tekst: string | null | undefined): string[] {
    const t = String(tekst ?? '').trim();
    if (!t) return [];
    const regels = t.split(/\r?\n/).map(zonderNummer).filter(Boolean);
    if (regels.length > 1) return regels;
    return (regels[0] ?? '').split(ZINSEINDE).map(zonderNummer).filter(Boolean);
}
