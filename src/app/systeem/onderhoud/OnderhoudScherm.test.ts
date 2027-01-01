/** Wat niet te lezen is, staat er niet als "niets" of als nul. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/systeem/onderhoud' }));
import OnderhoudScherm from './OnderhoudScherm';

const html = (o: object) => renderToStaticMarkup(createElement(OnderhoudScherm, { cijfers: null, meldingen: [], bolletjes: [], koppelingen: [], koppelingenOp: null, kosten: { dagen: [], kettingen: [], rijen: [] }, ...o }));

describe('het onderhoudsscherm als een bron niet te lezen is', () => {
    it('zegt het per blok', () => {
        const t = html({ meldingen: null, bolletjes: null, koppelingen: null, kosten: null });
        expect(t).toContain('De meldingen zijn nu niet te lezen');
        expect(t).toContain('Het logboek is nu niet te lezen');
        expect(t).toContain('De koppelingen zijn nu niet te lezen');
        expect(t).toContain('De kosten zijn nu niet te lezen');
        for (const zin of ['Geen AI-kosten', 'Nog geen controle', 'nog niet gecontroleerd']) expect(t).not.toContain(zin);
    });
    it('en gewoon "niets" als het wel gelezen is', () => {
        expect(html({})).toContain('Geen AI-kosten');
        expect(html({})).not.toContain('niet te lezen');
    });
});
