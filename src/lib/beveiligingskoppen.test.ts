/**
 * De beveiligingskoppen die elke pagina meekrijgt. De app scant zelf
 * streepjescodes met de camera (uitpakken, voorraad) en luistert in "Vraag het
 * kantoor" met de microfoon. Verbiedt de site die twee voor zichzelf, dan kan
 * de knop in Chrome nooit werken, wat de gebruiker ook toestaat.
 */
import { describe, expect, it } from 'vitest';
import { securityHeaders } from '../../next.config.mjs';

const beleid = () => securityHeaders.find((k) => k.key === 'Permissions-Policy')?.value ?? '';

describe('Permissions-Policy', () => {
    it('laat camera en microfoon toe op de eigen pagina’s', () => {
        expect(beleid()).toContain('camera=(self)');
        expect(beleid()).toContain('microphone=(self)');
    });
    it('geeft ze niet aan ingesloten pagina’s van anderen, en locatie aan niemand', () => {
        expect(beleid()).not.toMatch(/(camera|microphone)=\([^)]*(\*|https?:)/);
        expect(beleid()).toContain('geolocation=()');
    });
});
