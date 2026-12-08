'use client';

import { Plus } from 'lucide-react';
import Button from '@/components/Button';
import TakenLijst from '@/components/dashboard/today/TakenLijst';
import { KlusBlok, MailBlok, SouschefBlok, StatBlok } from '@/components/dashboard/today/Blokken';
import type { Taak } from '@/lib/today/taken-samenvoegen';

const TAKEN: Taak[] = [
    { id: '1', urgentie: 'nu', tijd: '09:00', titel: 'Kerstpakket Jansen klaarzetten', detail: 'Ophalen vandaag 14:00', actie: 'Naar bestelling', href: '#', bron: 'winkel' },
    { id: '2', urgentie: 'vandaag', tijd: '', titel: '3 producten onder minimum', detail: 'Rundergehakt, Brie, Walnoten — tellen of bijwerken.', actie: 'Bekijk', href: '#', bron: 'aandacht' },
    { id: '3', urgentie: 'deze-week', tijd: '', titel: 'Offerte De Vries opvolgen', detail: '', actie: 'Bekijk', href: '#', bron: 'dagbriefing' },
];

export default function Proef() {
    return (
        <div className="min-h-screen" style={{ background: 'var(--bg)', color: 'var(--text)' }}>
            <main className="vd max-w-[1500px] mx-auto px-4 md:px-8 py-6 md:py-10">
                <div className="vd-kop">
                    <div>
                        <div className="vd-datum">dinsdag 8 december</div>
                        <h1 className="vd-titel">Goedenavond, Mathijs</h1>
                        <p className="vd-zin">3 dingen vragen vandaag om jou.</p>
                    </div>
                    <div className="vd-acties">
                        <Button variant="ghost"><Plus size={14} /> Nieuw event</Button>
                    </div>
                </div>
                <div className="vd-raster">
                    <div className="vd-8 vd-zuil"><TakenLijst taken={TAKEN} /></div>
                    <MailBlok geladen mail={{ totaal: 43, mappen: [
                        { map: 'aanvragen', naam: 'Aanvragen', aantal: 2 }, { map: 'offertes', naam: 'Offertes', aantal: 1 },
                        { map: 'facturen', naam: 'Facturen betalen', aantal: 26 }, { map: 'vragen', naam: 'Vragen', aantal: 14 },
                    ] }} />
                    <StatBlok kop="Webshop · 30 dagen" waarde="€ 870" sub="9 bestellingen betaald" href="#" />
                    <StatBlok kop="Toonbank · 7 dagen" waarde="€ 3.215" sub="212 bonnen" href="#" />
                    <StatBlok kop="Bonnen te boeken" waarde="7" sub="Wacht op verwerking" href="#" let />
                    <StatBlok kop="Open facturen" waarde={null} sub="Nog niet geladen" href="#" />
                    <KlusBlok klus={{ id: 1, naam: 'Kerstborrel Bouwbedrijf', datum: '2026-12-17', dagenWeg: 9, gasten: 60, plek: 'Schoonoord', klant: 'Bouwbedrijf Smit' }} onNieuw={() => {}} />
                    <SouschefBlok />
                </div>
            </main>
        </div>
    );
}
