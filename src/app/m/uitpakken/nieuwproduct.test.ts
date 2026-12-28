/** "Dit is een nieuw product" op het uitpakscherm: alleen de eigenaar ziet het. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock('./actions', () => ({}));
vi.mock('@/components/BarcodeScanner', () => ({ default: () => null }));

import Uitpakscherm, { type Kiezen, type UitpakRegel } from './[id]/Uitpakscherm';

const regel: UitpakRegel = { id: 'r', naam: 'Testmango', bron: 'Testmango BLIK 12x44CL', nieuw: false, foto: null, maat: '', gefactureerd: 12, opFactuur: 1, eenheid: 'Tray', inhoud: 12, dozen: null, telInhoud: null, los: null, kapot: 0, kapotFoto: null, gekoppeld: false, ontvangen: null, afwijking: null, notitie: null, barcode: null, afgetikt: false };
const kiezen = (o: Partial<Kiezen['regels'][string]> = {}): Kiezen => ({ soorten: [{ type: 'bier', naam: 'Bier' }], regels: { r: { naam: 'Testmango', type: null, alcoholPct: null, botst: null, ...o } } });
const scherm = (r: Partial<UitpakRegel>, k: Kiezen | null, eigenaar = true) => renderToStaticMarkup(createElement(Uitpakscherm, { invoerId: 'i', leverancier: 'Groothandel Test', datum: null, geboekt: false, schaduw: false, kantoor: true, magTellen: true, eigenaar, regels: [{ ...regel, ...r }], kiezen: k }));

it('de eigenaar kan zoeken of zeggen dat het nieuw is', () => {
    const h = scherm({}, kiezen());
    expect(h).toContain('Welk product is dit?'); expect(h).toContain('Dit is een nieuw product');
});
it('een teller ziet er niets van, ook niet als de gegevens er per ongeluk toch zijn', () => {
    const h = scherm({}, kiezen(), false);
    expect(h).not.toMatch(/Welk product is dit|nieuw product/);
});
it('zonder keuzes (al geboekt) is er geen knop', () => expect(scherm({}, null)).not.toContain('nieuw product'));
it('staat hij al als nieuw, dan is dat te lezen en te wijzigen', () => {
    const h = scherm({ nieuw: true }, kiezen({ type: 'bier', alcoholPct: 5.5 }));
    expect(h).toContain('Nieuw in de winkel: Testmango, Bier, 5,5%.'); expect(h).toContain('Wijzig het nieuwe product'); expect(h).toContain('Toch een product dat er al is');
    expect(scherm({ nieuw: true }, kiezen({ type: 'bier' }))).toContain('Nieuw in de winkel: Testmango, Bier.');
});
it('past het gekoppelde product niet bij de factuur, dan staat dat er', () => {
    expect(scherm({ gekoppeld: true }, kiezen({ botst: 'blik in plaats van fles' }))).toContain('op de factuur staat blik in plaats van fles');
});
it('na het boeken gaat de eigenaar in één tik naar Besluiten, een teller niet', () => {
    const klaar = (eigenaar: boolean) => renderToStaticMarkup(createElement(Uitpakscherm, { invoerId: 'i', leverancier: 'Groothandel Test', datum: null, geboekt: true, schaduw: false, kantoor: true, magTellen: true, eigenaar, regels: [regel], kiezen: null }));
    expect(klaar(true)).toContain('href="/kantoor/besluiten"'); expect(klaar(false)).not.toContain('besluiten');
});
