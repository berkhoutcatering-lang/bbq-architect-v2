import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let adres = '';
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), useSearchParams: () => new URLSearchParams(adres), usePathname: () => '/inkoop/cijfers' }));
vi.mock('@/components/Toast', () => ({ useToast: () => () => {} }));
vi.mock('./actions', () => ({ neemInkoopprijzenOver: vi.fn(), geenWinkelproduct: vi.fn() }));
vi.mock('./webActions', () => ({ leesOpnieuw: vi.fn(), proefLink: vi.fn(), stopLink: vi.fn(), volgLink: vi.fn() }));
vi.mock('@/styles/menu-hub.css', () => ({}));
import CijfersScherm, { type Gegevens } from './CijfersScherm';

/* Alles verzonnen. */
const rij = { productId: 'p1', naam: 'Proefblond', eigenCents: 400, links: [], laag: 350, hoog: 350, verschil: 50, andereMaat: null };
const g: Gegevens = {
    voorstellen: [], zonder: [], klopt: 0, eigenNaam: 0, producten: [], onthouden: true, maanden: ['2026-11', '2026-12'], wijzigingen: [], marges: { rijen: [], zonderInkoop: 0, zonderVerkoop: 0, zonderBtw: 0 },
    uitgaven: { rijen: [], maandtotaal: [0, 0], zonderBedrag: 0, zonderDatum: 0, nakijken: [{ bonId: 3, datum: '2026-12-03', naam: 'Proefhandel', netto: 100, btw: 9, totaal: 120, wat: 'telt-niet-op' }] },
    web: { rijen: [rij], los: ['oude proefnaam'], kanStoppen: true },
};
const toon = (tab: string, gegevens: Gegevens | null = g) => { adres = tab ? `tab=${tab}` : ''; return renderToStaticMarkup(createElement(CijfersScherm, { gegevens })).replace(/\u00a0/g, ' '); };

describe('inkoopcijfers', () => {
    it('wisselt van tabblad met een knop, zonder de pagina opnieuw op te vragen', () => {
        const html = toon('');
        expect(html.match(/<button[^>]*role="tab"/g)).toHaveLength(4);
        expect(html).not.toContain('href="/inkoop/cijfers');
    });
    it('opent het tabblad uit de link', () => {
        expect(toon('web')).toContain('Proefblond');
        expect(toon('marge')).toContain('Middelste marge');
        expect(toon('onzin')).toContain('Nog leeg');
    });
    it('zegt boven of onder het midden, en nooit "duurder dan de rest"', () => {
        expect(toon('web')).toContain('Jij zit € 0,50 boven het midden');
        expect(toon('web')).toContain('oude proefnaam');
        expect(toon('web', { ...g, web: { ...g.web!, rijen: [{ ...rij, verschil: null, andereMaat: 'per 100 gram' }] } })).toContain('Niet te vergelijken: jouw prijs is per 100 gram');
    });
    it('mislukte webprijzen maken alleen dat tabblad stuk', () => {
        expect(toon('web', { ...g, web: null })).toContain('Opnieuw proberen');
        expect(toon('marge', { ...g, web: null })).toContain('Middelste marge');
    });
    it('noemt de bon die niet optelt, met een link', () => {
        const html = toon('leveranciers');
        expect(html).toContain('Van 1 bon klopt het bedrag niet');
        expect(html).toContain('href="/archief?bon=3"');
        expect(html).toContain('€ 100,00 en € 9,00 btw is samen niet € 120,00');
    });
    it('toont geen cijfers als de bonnen niet te lezen waren', () => expect(toon('', null)).toContain('Opnieuw proberen'));
});
