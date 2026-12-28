// Kleine teksthulpjes voor mail: het citaat van een antwoord afknippen, het onderwerp van een antwoord.

const KNIP = [
    /^Op .{0,200}schreef .{0,200}:\s*$/m,
    /^On .{0,200}wrote:\s*$/m,
    /^-{2,}\s*(Oorspronkelijk bericht|Original Message|Doorgestuurd bericht|Forwarded message)\s*-{2,}\s*$/mi,
    /^(Van|From): .+\n(Verzonden|Sent|Datum|Date): /m,
];

/** Alleen wat de schrijver zelf typte: zonder het geciteerde bericht eronder. */
export function zonderCitaat(tekst: string): string {
    let t = tekst.replace(/\r\n/g, '\n');
    for (const r of KNIP) {
        const m = t.match(r);
        if (m && m.index != null) t = t.slice(0, m.index);
    }
    return t.split('\n').filter((regel) => !regel.trimStart().startsWith('>')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Gmail houdt een antwoord in hetzelfde gesprek als het onderwerp gelijk blijft. */
export function antwoordOnderwerp(origineel: string): string {
    const o = origineel.trim();
    if (!o) return 'Re: (geen onderwerp)';
    return /^(re|antw|aw|fw|fwd)\s*:/i.test(o) ? o : `Re: ${o}`;
}

/**
 * Staat er nog een plek in de tekst die de AI openliet, zoals [in te vullen: prijs per persoon]?
 * Zo'n mail mag de deur niet uit: BBQ Architect verzint geen prijzen, datums of allergenen.
 */
export function heeftOpenPlek(tekst: string): boolean {
    return /\[\s*(nog\s+)?(in\s+te\s+vullen|invullen)/i.test(tekst);
}

/** Er kwam geen duidelijk antwoord van Gmail: nog eens versturen kan dubbel zijn. */
export const WEET_NIET = 'We weten niet of de mail weg is. Kijk eerst in Gmail bij Verzonden. Staat hij daar, verstuur hem dan niet nog eens.';
