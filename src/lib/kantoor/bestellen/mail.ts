/** De bestelmail: een vaste tekst, precies de regels van de bestelling. Puur; Mathijs leest hem na en verstuurt hem zelf. */
export interface MailRegel { /** "1 krat (24)" of "3 kg". */ hoeveel: string; naam: string }
export interface Afzender { naam: string | null; bedrijf: string | null }

export const mailRegel = (r: MailRegel) => `- ${r.hoeveel} ${r.naam}`;

export function bestelMail(regels: readonly MailRegel[], van: Afzender): { onderwerp: string; tekst: string } {
    const wie = [van.naam, van.bedrijf].map((t) => t?.trim()).filter((t, i, a): t is string => Boolean(t) && a.indexOf(t) === i);
    return {
        onderwerp: van.bedrijf?.trim() ? `Bestelling ${van.bedrijf.trim()}` : 'Bestelling',
        tekst: ['Hallo,', '', 'Graag bestel ik:', ...regels.map(mailRegel), '', 'Laat je weten wanneer het komt, en of er iets niet te leveren is?', '', 'Met vriendelijke groet,', ...wie].join('\n'),
    };
}
