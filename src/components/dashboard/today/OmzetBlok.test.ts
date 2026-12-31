import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { omzetOverzicht } from '@/lib/today/vandaagBlokken';
import { OmzetBlok } from './VandaagBlokken';

describe('OmzetBlok', () => {
    const teken = (openKassadag?: Parameters<typeof OmzetBlok>[0]['openKassadag']) => renderToStaticMarkup(createElement(OmzetBlok, { omzet: omzetOverzicht([], [], '2027-01-02'), geladen: true, openKassadag }));
    it('zegt het als er nog een kassadag openstaat, ook over de jaargrens', () => {
        const html = teken({ dag: '2026-12-31', nu: '2027-01-02', teltMee: true });
        expect(html).toContain('De kassadag van donderdag 31 december staat nog open.');
        expect(html).toContain('Zo komt verkoop uit 2027 nog bij 2026.');
    });
    it('anders staat er niets over', () => { expect(teken(null)).not.toContain('kassadag'); expect(teken()).not.toContain('kassadag'); });
});
