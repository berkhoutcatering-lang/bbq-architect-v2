/**
 * Wat de app over zichzelf bijhoudt: foutmeldingen en looproutes. Zuiver.
 *
 * Bron voor de Verbeteraar (agentenkantoor, kamer Ideeën). Zoektekst gaat nooit
 * mee. Uit foutmeldingen halen we weg wat aan een klant kan hangen; een losse
 * naam in een vrije zin is met patronen niet te herkennen.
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

/** Aangehaalde tekst kan van een klant zijn; de naam van een tabel, kolom of regel is dat niet en wijst juist de fout aan. */
function citaat(heel: string, voor: string | undefined, inhoud: string, na: string | undefined): string {
    const naam = /^[a-z][a-z0-9_]*$/.test(inhoud) && (inhoud.includes('_') || voor || na);
    return naam ? heel : `${voor ?? ''}"(tekst)"${na ?? ''}`;
}

/** Haalt mailadressen, sleutels, zoektekst, aangehaalde tekst en telefoonnummers uit een foutmelding. */
export function schoneTekst(tekst: string, max: number): string {
    return tekst
        .slice(0, max * 2) /* eerst kort: de patronen hieronder zijn traag op heel lange tekst */
        .replace(/(\b(?:column|relation|table|constraint|of) )?"([^"\n]*)"( column)?/g, citaat)
        .replace(/[?#][^\s"'<>()]*=[^\s"'<>()]*/g, (m) => /:\d+:\d+$/.exec(m)?.[0] ?? '')
        .replace(/[^\s@<>"'()]+@[^\s@<>"'():/]+\.[a-z]{2,}/gi, '(mailadres)') /* geen : of / na de @: Safari en Firefox schrijven functie@https://... */
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'ID')
        .replace(/\/([\w-]{16,})(?![\w-]|\.\w)/g, (m, deel: string) => (isSleutel(deel) ? '/ID' : m))
        .replace(/(?<!\w)\+?(?!\d{4}-\d\d-\d\d(?!\d))\d[\d -]{7,}\d\b/g, '(nummer)')
        .replace(/\b0\d{1,3}\.\d{6,8}\b/g, '(nummer)')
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
    /* Het foutnummer van Next: de enige link met de Vercel-logs. Buiten het schoonmaken om, dus alleen in deze vorm. */
    const digest = typeof b.digest === 'string' && /^[\w@;-]{1,64}$/.test(b.digest) ? ` [${b.digest}]` : '';
    const pad = tekst(b.page);
    return {
        message: schoneTekst(message, MAX_BERICHT) + digest,
        stack: stack && schoneTekst(stack, MAX_STACK),
        url: pad ? schoonPad(pad) + (test ? '?test=1' : '') : test ? '?test=1' : null,
        user_agent: userAgent?.slice(0, 300) ?? null,
    };
}

/** Telt dit als test? Alles buiten de echte app, en wat de browser zelf als test meldt. */
export function isTest(gemeld: unknown, omgeving: { VERCEL_ENV?: string; NODE_ENV?: string } = process.env): boolean {
    return gemeld === true || omgeving.NODE_ENV === 'development' || (Boolean(omgeving.VERCEL_ENV) && omgeving.VERCEL_ENV !== 'production');
}
