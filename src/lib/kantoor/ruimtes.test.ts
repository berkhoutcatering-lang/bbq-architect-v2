import { describe, expect, it } from 'vitest';
import { navSections } from '@/lib/navigation';
import { KAMERS } from './hotel/register';
import { KAMERTEGELS, RUIMTES, ruimte, schermenVan, waarBenIk } from './ruimtes';

const ALLES = { verborgen: [], isPlatformAdmin: true };

describe('de kamers', () => {
    it('elk scherm uit de navigatie staat in precies één kamer, en er staat geen scherm in dat niet bestaat', () => {
        const kamers = RUIMTES.flatMap((r) => r.schermen);
        const nav = navSections.flatMap((s) => s.children.map((c) => c.href));
        expect([...kamers].sort()).toEqual([...nav].sort());
    });
    it('elke agentenkamer hoort bij precies één kamer', () => {
        expect(RUIMTES.flatMap((r) => r.agents).sort()).toEqual(KAMERS.map((k) => k.slug).sort());
    });
    it('tien tegels; het penthouse is de voordeur zelf', () => {
        expect(KAMERTEGELS).toHaveLength(10);
        expect(KAMERTEGELS.some((r) => r.id === 'penthouse')).toBe(false);
    });
});

describe('schermenVan', () => {
    it('toont de schermen in de volgorde van de kamer', () => {
        expect(schermenVan(ruimte('factuur')!, ALLES).map((t) => t.label)).toEqual(['Bonnen', 'Bonnenkistje', 'Leveranciers', 'Inkoopprijzen']);
    });
    it('laat weg wat uit staat: het scherm zelf of zijn hele onderdeel', () => {
        const hrefs = (verborgen: string[]) => schermenVan(ruimte('cijfers')!, { verborgen, isPlatformAdmin: false }).map((t) => t.href);
        expect(hrefs(['/facturen'])).not.toContain('/facturen');
        expect(hrefs(['geld'])).toEqual(['/verkoop/toonbank', '/administratie/rittenregistratie']);
    });
    it('instellingen kan nooit weg, platformbeheer alleen voor de beheerder', () => {
        const hrefs = schermenVan(ruimte('onderhoud')!, { verborgen: ['/instellingen', 'systeem'], isPlatformAdmin: false }).map((t) => t.href);
        expect(hrefs).toContain('/instellingen');
        expect(hrefs).not.toContain('/admin');
    });
});

describe('waarBenIk', () => {
    const waar = (p: string) => { const w = waarBenIk(p); return w && [w.ruimte.id, w.scherm?.href ?? null]; };
    it('vindt de kamer bij een scherm, ook dieper', () => {
        expect(waar('/bonnen')).toEqual(['factuur', '/bonnen']);
        expect(waar('/voorraad/winkel/codes')).toEqual(['bestellen', '/voorraad/winkel']);
        expect(waar('/voorraad/partijen/12')).toEqual(['ontvangst', '/voorraad/partijen']);
        expect(waar('/instellingen/onderdelen')).toEqual(['onderhoud', '/instellingen']);
    });
    it('geeft een pagina zonder eigen tabblad een kamer', () => {
        expect(waar('/klantgesprek')).toEqual(['planning', null]);
        expect(waar('/marges')).toEqual(['keuken', null]);
    });
    it('kent de kamerpagina en de planning', () => {
        expect(waar('/kantoor/ruimte/cijfers')).toEqual(['cijfers', null]);
        expect(waar('/kantoor/planning')).toEqual(['planning', null]);
        expect(waar('/kantoor/ruimte/bestaatniet')).toBeNull();
    });
    it('is niets in de hal en op de pagina’s van het kantoor zelf', () => {
        for (const p of ['/', '/kantoor', '/kantoor/besluiten', '/mailbox', '/vandaag']) expect(waar(p)).toBeNull();
    });
});
