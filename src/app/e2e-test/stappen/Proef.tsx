'use client';

/* Verzonnen recepten: niets hiervan is van een echte zaak. */
import { useState } from 'react';
import '@/styles/werkruimte.css';
import Stappen from '@/app/gerechten/stappen/Stappen';
import { AppProvider } from '@/lib/AppContext';
import { stappenVoorstel } from '@/lib/keukenplanner/tekstlezer';
import type { GerechtVoorstel, StappenStand } from '@/lib/keukenplanner/topTienLaden';

const RECEPTEN: [string, string][] = [
    ['Proefribben', '1. Vlies verwijderen\n2. Rook 3 uur op 110 graden\n3. 2 tot 3 uur ingepakt garen\n4. Aflakken'],
    ['Proefburger', 'Vorm de burgers. Grill de burgers 6 minuten. Laat 2 minuten rusten.'],
    ['Proefsalade met een behoorlijk lange naam voor op een telefoon', 'Snijd de komkommer. Meng de dressing 5 minuten. Garneer met kruiden.'],
    ['Proefbrisket', 'Kruid het vlees\nRook 12 uur\nLaat minimaal 1 uur rusten\nSnijd in plakken'],
    ['Proefsoep', 'Snipper de ui\nLaat 45 minuten sudderen\nPureer glad'],
    ['Proefkip', 'Marineer een nacht\nGrill op hoog vuur\nTot kern 75 °C'],
    ['Proefzalm', 'Pekel de zalm 4 uur\nDroog dep en laat drogen\nRook 90 minuten'],
    ['Proefbonen', 'Week de bonen 12 uur\nKook 1,5 uur'],
    ['Proefbrood', 'Kneed 10 minuten\nLaat 1 uur rijzen\nBak 25-30 minuten'],
    ['Proeftoetje', ''],
];
const GERECHTEN: GerechtVoorstel[] = RECEPTEN.map(([naam, bereidingswijze], i) => {
    const heeft = i === 4, stappen = heeft ? [] : stappenVoorstel({ naam, bereidingswijze, bouwstenen: i === 2 ? [{ naam: 'Proefdressing', stappen: ['Meng alles', 'Laat 30 minuten koelen'] }] : [] });
    return {
        id: `proef-${i + 1}`, naam, porties: i % 2 ? null : 10, status: heeft ? 'heeft' : stappen.length ? 'voorstel' : 'geen', aantal: heeft ? 3 : 0, stappen,
        verkoop: { winkel: i % 3 === 1 && i % 4 !== 3 ? 0 : 120 - i * 9, opdrachten: i % 4 === 3 ? { keer: 0, personen: 0, onbekend: 0 } : { keer: 3, personen: 260 - i * 20, onbekend: i === 0 ? 1 : 0 } },
    };
});
const NIETS = { artikelen: [], menunamen: [], zonderMenu: 0 };

export default function Proef({ leeg, fout, mist, open }: { leeg: boolean; fout: boolean; mist: boolean; open: string | null }) {
    const [klaar, setKlaar] = useState<ReadonlySet<string>>(new Set());
    const [bewaard, setBewaard] = useState('');
    const stand: StappenStand = {
        van: '2026-01-04', tot: '2027-01-04', mist: mist ? ['de opdrachten'] : [],
        gerechten: leeg ? [] : GERECHTEN.map((g) => (klaar.has(g.id) ? { ...g, status: 'heeft', aantal: g.stappen.length, stappen: [] } : g)),
        nietGekoppeld: leeg ? NIETS : { artikelen: [{ naam: 'Los proefartikel', aantal: 31 }, { naam: 'Proefpakket', aantal: 12 }], menunamen: [{ naam: 'Proefhapje', keer: 2 }], zonderMenu: 4 },
    };
    return (
        <AppProvider>
            <div className="wr-app"><div className="wr-hoofd"><main id="main-content" className="wr-main mobile-safe-bottom">
                <Stappen stand={fout ? null : stand} open={open} bewaar={async (input) => {
                    const { gerechtId, stappen } = input as { gerechtId: string; stappen: { actiefMin: number | null; passiefMin: number | null }[] };
                    setBewaard(JSON.stringify(input));
                    await new Promise((r) => setTimeout(r, 300));
                    if (gerechtId === 'proef-2') return { error: 'De bereiding is intussen veranderd. Ververs de pagina en kijk hem opnieuw na.' };
                    setKlaar((s) => new Set(s).add(gerechtId));
                    return { data: { stappen: stappen.length, zonderTijd: stappen.filter((x) => x.actiefMin === null && x.passiefMin === null).length, let: null } };
                }} />
            </main></div><output hidden data-bewaard>{bewaard}</output></div>
        </AppProvider>
    );
}
