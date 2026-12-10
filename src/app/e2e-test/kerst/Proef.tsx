'use client';

import Overzicht from '@/app/verkoop/kerst/_components/Overzicht';
import type { DagTotaal, KerstOnderdeel } from '@/lib/winkel/kerstTellen';

const dag = (d: string, x: Partial<DagTotaal> = {}): DagTotaal => ({
    dag: d, orders: 0, personen: 0, vega: 0, gewoon: 0, bier: 0, wijn: 0, cremant: 0, champagne: 0, dozen: 0,
    totaalCenten: 0, openCenten: 0, onzeker: 0, opgehaald: 0, ...x,
});

const DAGEN = [
    dag('2026-12-23'),
    dag('2026-12-24', { orders: 9, personen: 28, gewoon: 24, vega: 4, bier: 2, wijn: 1, dozen: 11, totaalCenten: 65_800, openCenten: 32_900, onzeker: 4 }),
    dag('2026-12-25', { orders: 3, personen: 7, gewoon: 7, dozen: 3, totaalCenten: 16_450, cremant: 1 }),
    dag('2026-12-26', { orders: 2, personen: 5, gewoon: 3, vega: 2, dozen: 2, totaalCenten: 11_750, opgehaald: 1 }),
];
const TOTAAL = DAGEN.reduce((t, d) => ({ ...t, orders: t.orders + d.orders, personen: t.personen + d.personen, gewoon: t.gewoon + d.gewoon, vega: t.vega + d.vega, bier: t.bier + d.bier, wijn: t.wijn + d.wijn, cremant: t.cremant + d.cremant, dozen: t.dozen + d.dozen, totaalCenten: t.totaalCenten + d.totaalCenten, openCenten: t.openCenten + d.openCenten, onzeker: t.onzeker + d.onzeker, opgehaald: t.opgehaald + d.opgehaald }), dag('totaal'));

const ONDERDELEN: KerstOnderdeel[] = [
    { id: '1', naam: 'Rundercarpaccio', soort: 'voorgerecht', eenheid: 'gram', per_persoon: 80, per_persoon_vega: null, volgorde: 1 },
    { id: '2', naam: 'Paté', soort: 'voorgerecht', eenheid: 'stuk', per_persoon: 1, per_persoon_vega: 0, volgorde: 2 },
    { id: '3', naam: 'Gevulde paprika', soort: 'vega', eenheid: 'stuk', per_persoon: 0, per_persoon_vega: 1, volgorde: 3 },
];

export default function Proef() {
    return (
        <div className="ws-root kr-root vd" style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <div className="vd-kop" style={{ marginBottom: 0 }}>
                <div>
                    <div className="vd-datum">Verkoop · Kerst-Box 2026</div>
                    <h1 className="vd-titel">Kerst</h1>
                    <p className="vd-zin">Hoeveel personen, hoeveel vegetarisch en hoeveel er gemaakt moet worden, per afhaaldag.</p>
                </div>
            </div>
            <Overzicht
                totalen={{ dagen: DAGEN, totaal: TOTAAL }}
                onderdelen={ONDERDELEN}
                momenten={[{ id: 'm', datum: '2026-12-24', capaciteit: 12, actief: true, bestellen_tot: null }]}
                leads={[{ id: 77, naam: 'Familie Jansen', email: 'jansen@voorbeeld.nl', telefoon: null, event_datum: '2026-12-24', gasten: 6, bericht: null, omzet_fout: 'Afhaaldag zat vol', created_at: '2026-12-09T10:00:00Z' }]}
                vegaApart
                herlaad={async () => {}}
                melding={() => {}}
                naarInhoud={() => {}}
            />
        </div>
    );
}
