'use client';

/**
 * Vanuit de browser: een fout melden en tellen welke route je via de zoekbalk
 * neemt. Mislukt het melden, dan merkt niemand daar iets van.
 *
 * Testen met een gewone browser? Open één keer een scherm met ?test=1; tot je
 * het tabblad sluit telt alles als test.
 */
import { isTestbrowser, schoonPad } from './meten';

const MERK = 'ba-test';

export function isTestbezoek(): boolean {
    if (typeof window === 'undefined') return false;
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)) return true;
    try {
        if (new URLSearchParams(window.location.search).get('test') === '1') window.sessionStorage.setItem(MERK, '1');
        if (window.sessionStorage.getItem(MERK) === '1') return true;
    } catch { /* opslag geblokkeerd: dan alleen de browser zelf */ }
    return isTestbrowser(navigator.userAgent, navigator.webdriver === true);
}

function stuur(pad: string, inhoud: Record<string, unknown>): void {
    try {
        void fetch(pad, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
            body: JSON.stringify({ ...inhoud, test: isTestbezoek() }),
        }).catch(() => { /* stil */ });
    } catch { /* stil */ }
}

/** Dezelfde fout op hetzelfde scherm melden we één keer per bezoek: een lus mag het logboek niet vullen. */
const gemeld = new Set<string>();

export function meldFout(error: unknown): void {
    if (typeof window === 'undefined') return;
    try {
        const e = (error && typeof error === 'object' ? error : { message: error }) as { message?: unknown; stack?: unknown; digest?: unknown };
        const message = (typeof e.message === 'string' && e.message) || 'Onbekende fout';
        const stack = typeof e.stack === 'string' ? e.stack.slice(0, 8000) : undefined;
        const digest = typeof e.digest === 'string' ? e.digest : undefined;
        const page = window.location.pathname;
        const sleutel = `${page}|${message}|${digest ?? ''}`;
        if (gemeld.has(sleutel) || gemeld.size >= 20) return;
        gemeld.add(sleutel);
        stuur('/api/error-log', { message: message.slice(0, 2000), stack, digest, page });
    } catch { /* het foutscherm mag hier nooit op stuklopen */ }
}

/** Alleen het soort resultaat, nooit de titel: daar staat een klantnaam in. */
export type ZoekSoort = 'event' | 'offerte' | 'factuur' | 'recept' | 'gerecht' | 'voorraad' | 'klant' | 'pagina';

/** Zoekbalk: waar je begon en waar je uitkwam. Nooit wat je typte. */
export function telZoekroute(van: string, naar: string, soort: ZoekSoort): void {
    stuur('/api/activity', { action: 'zoekbalk', page: schoonPad(van), metadata: { naar: schoonPad(naar), soort } });
}

/** LCP (het scherm staat er) en INP (een tik krijgt antwoord). Testbezoeken tellen niet mee. */
export function meldLaadtijd(m: { name: string; value: number; rating?: string; navigationType?: string }): void {
    if ((m.name !== 'LCP' && m.name !== 'INP') || isTestbezoek()) return;
    stuur('/api/laadtijd', { naam: m.name, ms: m.value, oordeel: m.rating, soort: m.navigationType, pad: window.location.pathname });
}
