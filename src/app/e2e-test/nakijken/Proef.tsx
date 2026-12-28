'use client';

import { useState } from 'react';
import Nakijken, { type NakijkDaden } from '@/app/geld/boekhouder/nakijken/Nakijken';
import type { NakijkBon } from '@/lib/bonnenNakijken';

const basis: NakijkBon = {
    id: 1, datum: '2026-11-03', naam: 'Proefgroothandel', totaal: 109, netto: 100, btw9: 9, btw21: 0, verlegd: null, zakelijkPct: 100,
    rgs: null, rgsVoorstel: false, rgsOpen: true, gekoppeld: true, heeftBestand: true, opSlot: false, bevestigd: false, versie: 'v1',
};
const BONNEN: NakijkBon[] = [
    basis,
    { ...basis, id: 2, datum: '2026-11-10', naam: 'Proefverpakking', totaal: 140.2, netto: 140.2, btw9: 0, btw21: 29.44, rgs: 'WBedKostOv', rgsVoorstel: true, gekoppeld: false },
    { ...basis, id: 3, datum: '2026-12-15', naam: 'Proefsupermarkt', totaal: 3.24, netto: 2.97, btw9: 0.27, heeftBestand: false },
    { ...basis, id: 4, datum: null, naam: 'Pompstation Proef', totaal: 121, netto: 100, btw9: null, btw21: null },
    { ...basis, id: 5, datum: '2026-05-04', opSlot: true },
    { ...basis, id: 6, datum: '2026-11-04' },
    { ...basis, id: 7, datum: '2026-08-20', naam: 'Proefpomp', rgs: 'WPriv', rgsVoorstel: true },
    { ...basis, id: 8, bevestigd: true, rgs: 'WKprIng', rgsOpen: false, naam: 'Al nagekeken' },
];

export default function Proef({ stand, kwartaal, pdf, bon }: { stand: string; kwartaal: string | null; pdf: string; bon: number | null }) {
    const [daden] = useState<NakijkDaden>(() => ({
        papier: async (id) => ({ url: id === 6 ? 'data:application/pdf;base64,a2Fwb3Q=' : pdf, mime: null }),
        bevestig: async (i) => i.bonId === 2 ? { ok: false, fout: 'Deze bon is intussen veranderd of zit in een afgesloten maand. Vernieuw de pagina.' } : { ok: true },
        trekIn: async () => ({ ok: true }),
    }));
    return <Nakijken bonnen={stand === 'fout' ? null : stand === 'leeg' ? [] : BONNEN} vandaag="2026-12-27" eigenNaam="Proefzaak" kwartaal={kwartaal} beginBon={bon} dicht={{ maanden: [], kwartalen: ['2026-3'] }} daden={daden} />;
}
