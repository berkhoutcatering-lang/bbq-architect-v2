/**
 * Wat de app over zichzelf bijhoudt: foutmeldingen en looproutes. Zuiver.
 *
 * Bron voor de Verbeteraar (agentenkantoor, kamer Ideeën). Er gaat geen
 * klantinformatie mee: geen zoektekst, geen losse id's en geen mailadressen.
 */

export const MAX_BERICHT = 500;
export const MAX_STACK = 4000;

/** Een lange code: uuid, of een sleutel uit een link (minstens 16 tekens met een cijfer erin). */
const isSleutel = (deel: string) => /^\d+$/.test(deel) || (deel.length >= 16 && /\d/.test(deel) && /^[\w-]+$/.test(deel));

/** Alleen het scherm, zonder zoektekst en zonder id's: /events/12?x=1 wordt /events/ID. */
export function schoonPad(pad: string): string {
    const kaal = pad.split(/[?#]/)[0] || '/';
    return kaal.split('/').map((d) => (isSleutel(d) ? 'ID' : d)).join('/').slice(0, 200);
}

/** Haalt mailadressen, id's, links met zoektekst en lange nummers uit een foutmelding. */
export function schoneTekst(tekst: string, max: number): string {
    return tekst
        .replace(/[^\s@<>"'()]+@[^\s@<>"'()]+\.[a-z]{2,}/gi, '(mailadres)')
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'ID')
        .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s:)]*/g, '$1')
        .replace(/\+?\d[\d ]{7,}\d/g, '(nummer)')
        .slice(0, max);
}

/** Een browser die door Claude of een testprogramma wordt bestuurd. */
export function isTestbrowser(userAgent: string, webdriver: boolean): boolean {
    return webdriver || /\bClaude\/|HeadlessChrome|Playwright/i.test(userAgent);
}

export interface FoutRij { message: string; stack: string | null; url: string | null; user_agent: string | null }

/** De regel voor error_logs. Null als er geen melding is. Een test herken je aan "?test=1" achter het scherm. */
export function foutRij(body: unknown, userAgent: string | null, test: boolean): FoutRij | null {
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const tekst = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
    const message = tekst(b.message);
    if (!message) return null;
    const stack = tekst(b.stack);
    const pad = tekst(b.page);
    return {
        message: schoneTekst(message, MAX_BERICHT),
        stack: stack && schoneTekst(stack, MAX_STACK),
        url: pad ? schoonPad(pad) + (test ? '?test=1' : '') : test ? '?test=1' : null,
        user_agent: userAgent?.slice(0, 300) ?? null,
    };
}
