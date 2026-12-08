// Elke kleur die de schermen gebruiken moet met het thema meegaan. Bleef er een op het
// donkere standaardthema staan, dan kreeg je op een licht thema zwarte vlakken met donkere tekst.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { themeCssVars } from './themeTokens';
import { THEMES } from './themes';

const licht = THEMES.find((t) => t.mode === 'light')!;
const vars = new Map(themeCssVars(licht));
const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
const root = css.slice(css.indexOf(':root {'), css.indexOf('[data-theme-mode="light"]'));

/** Een donkergrijze vaste kleur: alle drie de kanalen laag. */
const isDonker = (hex: string) => [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) < 0x40);
/** De vaste waarde die globals.css voor deze variabele zet. */
const vast = (naam: string) => root.match(new RegExp(`^\\s*${naam}:\\s*([^;]+);`, 'm'))?.[1].trim();

/** Variabelen die in globals.css een vaste donkere kleur hebben en in schermen gebruikt worden. */
const MOETEN_MEE = [
    '--bg-subtle', '--surface', '--bg-card', '--bg-elevated', '--bg-deep', '--bg-primary',
    '--sidebar-bg', '--sidebar-border', '--color-text-secondary', '--muted-weak',
    '--brand-tint', '--brand-light', '--brand-hover',
];

describe('thema-kleuren', () => {
    it.each(MOETEN_MEE)('%s gaat mee met het thema', (naam) => {
        const waarde = vars.get(naam);
        expect(waarde, naam).toBeDefined();
        // Afgeleid van het thema, niet de vaste (donkere of amberkleurige) waarde uit globals.css.
        expect(waarde).not.toBe(vast(naam));
        expect(waarde).toMatch(new RegExp([licht.bg, licht.card, licht.text, licht.primary].join('|'), 'i'));
    });

    it('elke donkere basiskleur in globals.css wordt door het thema overschreven', () => {
        const donker = [...root.matchAll(/^\s*(--[a-z0-9-]+):\s*(#[0-9a-f]{6})\b/gim)].filter((m) => isDonker(m[2])).map((m) => m[1]);
        expect(donker.length).toBeGreaterThan(10);
        const missend = donker.filter((n) => !vars.has(n));
        expect(missend).toEqual([]);
    });

    it('de hoofdknop is op een licht thema olijfgroen met witte tekst, zoals in de mail', () => {
        // Op donker is .btn-brand wit (de tekstkleur als achtergrond). Op licht werd dat zwart met zwarte tekst.
        const regel = css.match(/\[data-theme-mode="light"\]\s+\.btn-brand\s*\{([^}]*)\}/)?.[1] ?? '';
        expect(regel).toMatch(/background:\s*var\(--brand\)/);
        expect(regel).toMatch(/color:\s*#fff/);
    });

    it('de offerteschermen (oud zwart-goud) volgen op een licht thema de themakleuren', () => {
        const regel = css.match(/\[data-theme-mode="light"\]\s+\.hopbites-theme\s*\{([^}]*)\}/)?.[1] ?? '';
        for (const naam of ['--hb-bg', '--hb-card', '--hb-text', '--hb-muted', '--hb-border', '--hb-gold']) {
            expect(regel, naam).toMatch(new RegExp(`${naam}:\\s*var\\(--`));
        }
        const knop = css.match(/\[data-theme-mode="light"\]\s+\.btn-gold\s*\{([^}]*)\}/)?.[1] ?? '';
        expect(knop).toMatch(/background:\s*var\(--brand\)/);
    });

    it('heeft het lichte slagerij-thema van het mailscherm', () => {
        const t = THEMES.find((x) => x.id === 'slagerij');
        expect(t).toMatchObject({ mode: 'light', bg: '#dedcd5', card: '#ffffff', primary: '#6b7a3f' });
    });
});
