'use client';

import { Plus, Sparkles } from 'lucide-react';
import Button from '@/components/Button';
import { OmzetBlok, PlanningBlok, PrioBlok, SpeedyBlok, Tellers } from '@/components/dashboard/today/VandaagBlokken';
import SouschefChat from '@/components/dashboard/today/SouschefChat';
import { ProefBestellijst, useProefBestellingen } from '../_bestellingen';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { omzetOverzicht, planDagen, zonderAfhalen, type AfhaalRij, type KassaBon } from '@/lib/today/vandaagBlokken';
import { dagOverzicht } from '@/lib/speedy/rekenen';
import '@/styles/blokken.css';

/* Verzonnen gegevens: geen echte klanten of bedragen. */
const VANDAAG = '2026-12-11';
const BONNEN: KassaBon[] = [
    ['2026-12-11', 41_250], ['2026-12-11', 9_900], ['2026-12-10', 38_000], ['2026-12-09', 22_500], ['2026-12-08', 31_000],
    ['2026-12-07', 12_000], ['2026-12-05', 64_000], ['2026-12-04', 47_500], ['2026-12-02', 18_000],
].map(([dag, cents]) => ({ bedrijfsdag: String(dag), status: 'afgerond', soort: 'verkoop', omzet_incl_cents: Number(cents) }));

const regel = (dag: string, order: number, naam: string, wat: string, aantal = 1, opgehaald: string | null = null): AfhaalRij => ({
    naam: wat, aantal, klaar_op: dag, opgehaald_at: opgehaald, winkel_orders: { id: order, nummer: `HB-${order}`, contact_naam: naam },
});
const AFHAAL: AfhaalRij[] = [
    regel(VANDAAG, 1, 'Proefklant Jansen', 'Rollade', 2), regel(VANDAAG, 1, 'Proefklant Jansen', 'Paté'),
    regel(VANDAAG, 2, 'Proefklant De Boer', 'Spekblokjes', 1, '2026-12-11T09:00:00Z'),
    regel('2026-12-12', 3, 'Proefklant Smit', 'Kerstbox', 1),
    regel('2026-12-16', 4, 'Proefklant Visser', 'Gourmetschotel', 9),
];

const TAKEN: Taak[] = [
    { id: '1', urgentie: 'nu', tijd: '', titel: 'Zet 2× Rollade apart voor Proefklant Jansen', detail: 'Webshop · ophalen vandaag 14:00', actie: 'Zet apart', href: '#', bron: 'winkel' },
    { id: '2', urgentie: 'vandaag', tijd: '', titel: '2 aanvragen en 1 offerte in de mail', detail: '', actie: 'Open mail', href: '#', bron: 'aandacht' },
    { id: '3', urgentie: 'vandaag', tijd: '17:00', titel: 'Groothandel bestellen', detail: '', actie: 'Afvinken', href: '', bron: 'notitie', opKlik: () => {} },
];

/* Dagplan vlees: zelfde rekenfunctie als het echte scherm, met verzonnen stuks. */
const SPEEDY = dagOverzicht(
    [
        { id: 'a', datum: VANDAAG, product_id: 'p1', stuks: 30, gemaakt: 30 },
        { id: 'b', datum: VANDAAG, product_id: 'p2', stuks: 20, gemaakt: 5 },
        { id: 'c', datum: VANDAAG, product_id: 'p3', stuks: 24, gemaakt: 0 },
        { id: 'd', datum: '2026-12-12', product_id: 'p1', stuks: 50, gemaakt: 0 },
        { id: 'e', datum: '2026-12-12', product_id: 'p2', stuks: 40, gemaakt: 0 },
    ],
    new Map([
        ['p1', { naam: 'Gehaktbal klassiek', tak: 'basis' as const, grondstof_id: 'g1', gram_rauw: 100 }],
        ['p2', { naam: 'Kipdij ketjap', tak: 'basis' as const, grondstof_id: 'g2', gram_rauw: 105 }],
        ['p3', { naam: 'Kipdij gevuld met kaas, in spek', tak: 'plus' as const, grondstof_id: 'g2', gram_rauw: 105 }],
    ]),
    new Map([['g1', { naam: 'Metvlees 70/30' }], ['g2', { naam: 'Kipdij' }]]),
    VANDAAG, '2026-12-12',
);

export default function Proef() {
    const bestel = useProefBestellingen(VANDAAG);
    return (
        <div className="min-h-screen" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
            <main className="vd max-w-[1500px] mx-auto px-4 md:px-8 py-6 md:py-10">
                <div className="vd-kop">
                    <div>
                        <div className="vd-datum">Vandaag</div>
                        <h1 className="vd-titel">Vrijdag 11 december</h1>
                        <Tellers items={[
                            { naam: 'Mail', waarde: '43', href: '#' },
                            { naam: 'Bonnen te boeken', waarde: '7', href: '#' },
                            { naam: 'Open facturen', waarde: '€ 1.250', href: '#', let: true },
                        ]} />
                    </div>
                    <div className="vd-acties">
                        <Button icon={<Sparkles size={14} />}>Briefing</Button>
                        <Button variant="ghost" icon={<Plus size={14} />}>Nieuw event</Button>
                    </div>
                </div>
                <div className="vd-raster">
                    <div className="vd-links">
                        <div className="vd-blok"><ProefBestellijst vandaag={VANDAAG} vorm="licht" stand={bestel} /></div>
                        <OmzetBlok geladen omzet={omzetOverzicht(BONNEN, [], VANDAAG)} />
                        <div className="vd-twee">
                            <PrioBlok geladen taken={TAKEN} meer={2} />
                            <PlanningBlok geladen vandaag={VANDAAG} dagen={zonderAfhalen(planDagen(AFHAAL, [
                                { id: 1, name: 'Kerstborrel proefbedrijf', date: '2026-12-17', guests: 60, location: 'Schoonoord', start_time: '18:00:00', client_naam: 'Proefbedrijf' },
                            ], VANDAAG), VANDAAG)} />
                        </div>
                        <SpeedyBlok dag={SPEEDY} />
                    </div>
                    <div className="vd-rechts"><SouschefChat /></div>
                </div>
            </main>
        </div>
    );
}
