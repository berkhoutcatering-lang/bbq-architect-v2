'use client';

import Overzicht from '@/app/verkoop/kerst/_components/Overzicht';
import Bestellingen from '@/app/verkoop/kerst/_components/Bestellingen';
import Inhoud from '@/app/verkoop/kerst/_components/Inhoud';
import type { ArtikelRij, KerstOrderRij, KerstRegelRij } from '@/app/verkoop/kerst/_components/types';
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

const regel = (id: number, slug: string, aantal: number, dagIso: string, x: Partial<KerstRegelRij> = {}): KerstRegelRij => ({
    id, slug, naam: slug, aantal, klaar_op: dagIso, eenheden: aantal, opgehaald_at: null, klaargezet_at: null, event_id: null, alcohol: slug.includes('proeverij') || slug.includes('cremant'), ...x,
});
const order = (id: number, naam: string, regels: KerstRegelRij[], x: Partial<KerstOrderRij> = {}): KerstOrderRij => ({
    id, nummer: `HB-2026-00${id}`, status: 'betaald', contact_naam: naam, contact_email: `${naam.split(' ')[0].toLowerCase()}@voorbeeld.nl`, contact_telefoon: '06 12345678', opmerking: null,
    totaal_cents: 9400, rest_cents: 9400, rest_betaald_at: null, rest_betaalmethode: null, betaalwijze: 'balie', mail_status: 'verstuurd', mail_fout: null,
    plaatsing_status: 'geplaatst', plaatsing_fout: null, created_at: '2026-12-01T10:00:00Z', lead_id: null, aantal_onzeker: false, navraag_verstuurd_at: null,
    herinnering_verstuurd_at: null, geannuleerd_at: null, leeftijd_geweigerd_at: null, winkel_order_regels: regels, ...x,
});
const ORDERS: KerstOrderRij[] = [
    order(41, 'Anna de Vries', [regel(1, 'kerst-box', 4, '2026-12-24')], { opmerking: 'Graag zonder noten.' }),
    order(42, 'Bram Pietersen', [regel(2, 'kerst-box', 6, '2026-12-24'), regel(3, 'kerst-bierproeverij', 2, '2026-12-24')], { aantal_onzeker: true, totaal_cents: 16_900, rest_cents: 16_900 }),
    order(43, 'Carla Smit', [regel(4, 'kerst-box', 2, '2026-12-25', { opgehaald_at: '2026-12-25T10:00:00Z' })], { rest_cents: 0, rest_betaald_at: '2026-12-25T10:00:00Z', rest_betaalmethode: 'pin', totaal_cents: 4700 }),
    order(44, 'Dirk Bakker', [regel(5, 'kerst-box', 3, '2026-12-26')], { status: 'geannuleerd', geannuleerd_at: '2026-12-05T10:00:00Z' }),
];
const artikel = (slug: string, naam: string, prijs: number | null, actief = true): ArtikelRij => ({ id: slug, slug, naam, eenheid: 'stuk', prijs_cents: prijs, actief, minimum: 2 });
const ARTIKELEN: ArtikelRij[] = [
    artikel('kerst-box', 'Kerst-Box', 2350), artikel('kerst-box-vegetarisch', 'Kerst-Box vegetarisch', 2350),
    artikel('kerst-cremant', 'Crémant', 1650), artikel('kerst-champagne', 'Champagne', null), artikel('kerst-bierproeverij', 'Bierproeverij', 750), artikel('kerst-wijnproeverij', 'Wijnproeverij', 4500),
];

export default function Proef({ tab = 'overzicht' }: { tab?: string }) {
    return (
        <div className="ws-root kr-root vd" style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <div className="vd-kop" style={{ marginBottom: 0 }}>
                <div>
                    <div className="vd-datum">Verkoop · Kerst-Box 2026</div>
                    <h1 className="vd-titel">Kerst</h1>
                    <p className="vd-zin">Hoeveel personen, hoeveel vegetarisch en hoeveel er gemaakt moet worden, per afhaaldag.</p>
                </div>
            </div>
            {tab === 'bestellingen' && <Bestellingen orders={ORDERS} dagen={DAGEN.map((d) => d.dag)} herlaad={async () => {}} melding={() => {}} />}
            {tab === 'inhoud' && <Inhoud onderdelen={ONDERDELEN} artikelen={ARTIKELEN} herlaad={async () => {}} melding={() => {}} />}
            {tab === 'overzicht' && <Overzicht
                totalen={{ dagen: DAGEN, totaal: TOTAAL }}
                onderdelen={ONDERDELEN}
                momenten={[{ id: 'm', datum: '2026-12-24', capaciteit: 12, actief: true, bestellen_tot: null }]}
                leads={[{ id: 77, naam: 'Familie Jansen', email: 'jansen@voorbeeld.nl', telefoon: null, event_datum: '2026-12-24', gasten: 6, bericht: null, omzet_fout: 'Afhaaldag zat vol', created_at: '2026-12-09T10:00:00Z' }]}
                vegaApart
                herlaad={async () => {}}
                melding={() => {}}
                naarInhoud={() => {}}
            />}
        </div>
    );
}
