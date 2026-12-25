'use client';

import { useMemo, useState } from 'react';
import WerkruimteBalk from '@/components/werkruimte/WerkruimteBalk';
import { AppProvider } from '@/lib/AppContext';
import '@/styles/werkruimte.css';
import KantoorPc from '@/app/kantoor/_hotel/pc/KantoorPc';
import { PlanningBeeld } from '@/app/kantoor/planning/PlanningScherm';
import { mijnLijst } from '@/lib/kantoor/hotel/lijst';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { bereik, type Bereik, type PlanningKeuze, type PlanningRijen } from '@/lib/planning/planning';
import { bestelzin } from '@/lib/bestellingen/bestellijst';
import { ProefBestellijst, useProefBestellingen } from '../_bestellingen';
import type { Taak } from '@/lib/today/taken-samenvoegen';

/* Verzonnen gegevens: geen echte klanten of bedragen. */
const VANDAAG = '2026-12-21';
const NAMEN = ['Jansen', 'De Boer', 'Smit', 'Visser', 'Van der Heide-Oosterling', 'Mulder', 'Bakker', 'Dijk', 'Vos', 'Kok'];
const RIJEN: PlanningRijen = {
    afhaal: NAMEN.map((n, i) => ({ naam: i % 2 ? 'Gourmetschotel' : 'Rollade', aantal: i + 1, klaar_op: i < 3 ? VANDAAG : i < 5 ? '2026-12-22' : '2026-12-24', opgehaald_at: i === 0 ? '2026-12-21T09:00:00Z' : null, winkel_orders: { id: i + 1, nummer: `HB-${i}`, contact_naam: `Proefklant ${n}` } })),
    klussen: [{ id: 1, name: 'Kerstborrel proefbedrijf', date: '2026-12-22', guests: 60, location: 'Schoonoord', start_time: '18:00:00', client_naam: null }, { id: 2, name: 'Nieuwjaarsreceptie', date: '2027-01-08', guests: 120, location: 'Emmen', start_time: '16:00:00', client_naam: null }],
    afspraken: [{ id: 'a', title: 'Overleg proefbrouwer', date: VANDAAG, start_time: '10:30:00' }],
    notities: [{ id: 'n', tekst: 'Groothandel bestellen', herinner_at: '2026-12-21T16:00:00Z' }],
    vlees: [{ datum: VANDAAG, stuks: 74, gemaakt: 35 }, { datum: '2026-12-22', stuks: 90, gemaakt: 0 }],
};
const LEEG: PlanningRijen = { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] };
const TAKEN: Taak[] = [
    { id: '1', urgentie: 'nu', tijd: '', titel: 'Zet 2× Rollade apart voor Proefklant Jansen', detail: 'ophalen vandaag 14:00', actie: 'Zet apart', href: '/winkel', bron: 'winkel' },
    { id: '2', urgentie: 'vandaag', tijd: '', titel: '2 aanvragen en 1 offerte in de mail', detail: '', actie: 'Open mail', href: '/mailbox', bron: 'aandacht' },
    { id: '3', urgentie: 'vandaag', tijd: '17:00', titel: 'Groothandel bestellen', detail: '', actie: 'Afvinken', href: '', bron: 'notitie', opKlik: () => {} },
];

export default function Proef({ stand, leeg, planning }: { stand: HotelStand; leeg: boolean; planning: boolean }) {
    const [keuze, kies] = useState<PlanningKeuze>('dag');
    const [zelf, setZelf] = useState<Partial<Bereik>>({});
    const taken = useMemo(() => (leeg ? [] : mijnLijst(stand.taken, TAKEN)), [leeg, stand]);
    const b = bereik(keuze, VANDAAG, zelf);
    const plan = { rijen: leeg ? LEEG : RIJEN, mist: leeg ? ['bestellingen'] : [], bereik: b };
    const bestel = useProefBestellingen(VANDAAG, leeg);
    const scherm = planning ? <div data-kantoor><PlanningBeeld keuze={keuze} kies={kies} gekozen={b} zelf={zelf} kiesDagen={setZelf} stand={plan} vandaag={VANDAAG} /></div>
        : <KantoorPc stand={stand} mist={leeg ? ['facturen'] : []} voornaam="Mathijs" taken={taken} bestellingen={<ProefBestellijst vandaag={VANDAAG} vorm="donker" stand={bestel} />} bestelzin={bestelzin(bestel.lijst)} omzet={{ vandaag: 51_150, week: 184_000 }} vandaag={VANDAAG} uur={20} planning={plan} keuze={keuze} kies={kies} />;
    /* Met de echte balk erboven, zodat de hoogte klopt. */
    return <AppProvider><div className="wr-app"><WerkruimteBalk /><div className="wr-hoofd"><main className="wr-main">{scherm}</main></div></div></AppProvider>;
}
