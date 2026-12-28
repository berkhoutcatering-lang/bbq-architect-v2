/** Bonnen nakijken, het scherm: verandert een bon ergens anders, dan begint zijn kaart opnieuw. Alles verzonnen. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { nakijkBon, type BonRijRuw } from '@/lib/bonnenNakijken';

/* Vinkjes en de opgehaalde foto horen bij de kaart. React begint een kaart alleen opnieuw als zijn `key` verandert, en die is in de html niet te zien.
   Daarom kijkt deze test mee bij het maken van elk onderdeel. */
type Maak = (soort: unknown, props: Record<string, unknown>, key?: string, ...rest: unknown[]) => unknown;
const { gemaakt, kijkMee } = vi.hoisted(() => {
    const gemaakt: { props: Record<string, unknown>; key?: string }[] = [];
    return { gemaakt, kijkMee: (maak: Maak): Maak => (soort, props, key, ...rest) => { gemaakt.push({ props, key }); return maak(soort, props, key, ...rest); } };
});
vi.mock('react/jsx-dev-runtime', async (echt) => { const m = await echt<{ jsxDEV: Maak }>(); return { ...m, jsxDEV: kijkMee(m.jsxDEV) }; });
vi.mock('react/jsx-runtime', async (echt) => { const m = await echt<{ jsx: Maak; jsxs: Maak }>(); return { ...m, jsx: kijkMee(m.jsx), jsxs: kijkMee(m.jsxs) }; });
vi.mock('./actions', () => ({ bevestigBon: async () => ({ ok: true }), trekIn: async () => ({ ok: true }) }));
vi.mock('@/app/archief/actions', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }));

const { default: Nakijken } = await import('./Nakijken');

const bon = (o: Partial<BonRijRuw> = {}) => nakijkBon({
    id: 1, datum: '2026-10-05', winkel: 'Proefgroothandel', totaal_bedrag: 109, netto_bedrag: 100, btw_laag_bedrag: 9, btw_hoog_bedrag: 0, zakelijk_pct: 100, rgs_code: 'WKprIng',
    ai_classify_status: 'manual', leverancier_id: 1, file_path: null, locked_at: null, voorbelasting_bevestigd: false, updated_at: 'v1', ...o,
});
const kaart = (b: ReturnType<typeof bon>) => {
    gemaakt.length = 0;
    const html = renderToStaticMarkup(createElement(Nakijken, { bonnen: [b], vandaag: '2026-12-27', eigenNaam: null, kwartaal: null, beginBon: null }));
    const kaarten = gemaakt.filter((g) => g.props?.bon === b);
    expect([html.includes('Proefgroothandel'), kaarten.length]).toEqual([true, 1]);
    expect(kaarten[0].key).toBeTruthy();
    return kaarten[0].key;
};

describe('de kaart van een bon', () => {
    it('begint opnieuw als de bon ergens anders veranderde of als het een andere bon is, en anders niet', () => {
        expect(kaart(bon())).toBe(kaart(bon()));
        expect(kaart(bon({ updated_at: 'v2' }))).not.toBe(kaart(bon()));
        expect(kaart(bon({ id: 2 }))).not.toBe(kaart(bon()));
    });
});
