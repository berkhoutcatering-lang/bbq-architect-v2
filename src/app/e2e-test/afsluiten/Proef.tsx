'use client';

import { useState } from 'react';
import Afsluiten from '@/app/verkoop/toonbank/afsluiten/Afsluiten';
import type { Gekoppeld } from '@/app/verkoop/toonbank/afsluiten/laden';
import { bonUitkomst, type Kandidaat } from '@/lib/winkel/bonKoppelen';
import type { AfTeSluiten } from '@/lib/winkel/nogAfTeSluiten';

const bon = (n: number, uur: string, omzet: number, regels: [string, number][]): Kandidaat => ({
    bon_id: 'bon-' + n, bonnummer: 'T1-00000' + n, bedrijfsdag: '2026-12-24', gebeurd_at: `2026-12-24T${uur}:00Z`, betaald: n === 2 ? 'contant' : 'pin',
    omzet_cents: omzet, ruimte_cents: omzet, zelfde: regels.some((r) => r[1] === 9400), regels: regels.map(([naam, bedrag_cents]) => ({ naam, aantal: 1, bedrag_cents })),
});
const BONNEN = [bon(1, '09:12', 9400, [['Vlees', 9400]]), bon(2, '13:40', 11350, [['Vlees', 9400], ['Rode wijn', 1950]]), bon(3, '11:05', 18200, [['Kaas', 8200], ['Vlees', 10000]])];
const START: AfTeSluiten[] = [
    { id: 1, nummer: 'HB-TEST-1', naam: 'Familie Proef', dag: '2026-12-24', wat: 'Gourmetschotel, 2× Rode wijn', openCents: 9400, stand: 'koppelen' },
    { id: 2, nummer: 'HB-TEST-2', naam: 'Proefklant Twee', dag: '2026-12-24', wat: 'Rollade', openCents: 0, stand: 'prijs' },
    { id: 3, nummer: 'HB-TEST-3', naam: 'Proefklant Drie', dag: '2026-12-24', wat: 'Kerstbox', openCents: 4750, stand: 'deels' },
];

export default function Proef() {
    const [open, zetOpen] = useState(START);
    const [gekoppeld, zetGekoppeld] = useState<Gekoppeld[]>([]);
    const [keer, tel] = useState(0);
    return (
        <main style={{ padding: 16 }}>
            <Afsluiten open={open} gekoppeld={gekoppeld} isAdmin klaar={() => {}} acties={{
                zoek: async (_, n) => ({ data: n ? BONNEN.filter((b) => b.bonnummer.includes(n)) : BONNEN }),
                koppel: async (id, bonId) => {
                    tel((k) => k + 1);
                    await new Promise((r) => setTimeout(r, 300));
                    const o = START.find((x) => x.id === id)!, b = BONNEN.find((x) => x.bon_id === bonId)!;
                    zetOpen((l) => l.filter((x) => x.id !== id));
                    zetGekoppeld([{ id, nummer: o.nummer, naam: o.naam, cents: o.openCents, bon: { nummer: b.bonnummer, dag: b.bedrijfsdag, natellen: ['Rode wijn'] } }]);
                    return { data: bonUitkomst({ uitkomst: 'gekoppeld', nummer: o.nummer, bonnummer: b.bonnummer, na_te_tellen: ['Rode wijn'] }).tekst };
                },
                los: async () => { zetOpen(START); zetGekoppeld([]); return { data: bonUitkomst({ uitkomst: 'ontkoppeld', nummer: 'HB-TEST-1' }).tekst }; },
            }} />
            <p>Keer gekoppeld: {keer}</p>
        </main>
    );
}
