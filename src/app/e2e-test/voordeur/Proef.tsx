'use client';

/* Verzonnen gegevens: geen echte klanten of bedragen. */
import { useMemo, useState } from 'react';
import '@/styles/werkruimte.css';
import type { Bubbel } from '@/app/souschef/_lib/useSouschef';
import GesprekBeeld from '@/app/kantoor/gesprek/GesprekBeeld';
import Randzaken from '@/app/kantoor/_voordeur/Randzaken';
import RuimteBeeld from '@/app/kantoor/_voordeur/RuimteBeeld';
import Schermlijst from '@/app/kantoor/_voordeur/Schermlijst';
import Voordeur from '@/app/kantoor/_voordeur/Voordeur';
import Vraagbalk from '@/components/kantoor/Vraagbalk';
import GebruikerMenu from '@/components/werkruimte/GebruikerMenu';
import VoordeurBalk from '@/components/werkruimte/VoordeurBalk';
import ZoekKnop from '@/components/werkruimte/ZoekKnop';
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { AppProvider } from '@/lib/AppContext';
import { soortDag } from '@/lib/kantoor/dagsoort';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { ruimte } from '@/lib/kantoor/ruimtes';
import type { Deur } from '@/lib/kantoor/useVoordeur';
import { HALVRAGEN } from '@/lib/kantoor/wieZoekt';
import { deurFeiten, halTaken } from '@/lib/kantoor/voordeur';
import { bereik, bouwPlanning, type PlanningRijen } from '@/lib/planning/planning';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { ProefBestellijst, useProefBestellingen } from '../_bestellingen';

const DAGEN: Record<string, [string, string]> = { werk: ['2027-01-05', '11:20'], zondag: ['2027-01-03', '14:15'], maandag: ['2027-01-04', '09:30'] };
const DEUREN: Deur[] = [
    { id: 'toonbank', naam: 'Toonbank', href: '/verkoop/toonbank', nieuwTabblad: false }, { id: 'planning', naam: 'Planning', href: '/kantoor/planning', nieuwTabblad: false },
    { id: 'kassa', naam: 'Kassa', href: '/toonbank', nieuwTabblad: false }, { id: 'mail', naam: 'Mail', href: '/mailbox', nieuwTabblad: false },
];
const rijen = (dag: string): PlanningRijen => ({
    afhaal: [], notities: [],
    klussen: [{ id: 1, name: 'Nieuwjaarsborrel proefbedrijf', date: dag, guests: 60, location: 'Schoonoord', start_time: '18:00:00', client_naam: null }],
    afspraken: [{ id: 'a', title: 'Procureur in de smoker', date: dag, start_time: '08:00:00' }],
    vlees: [{ datum: dag, stuks: 74, gemaakt: 35 }],
});
const zeg = (rol: Bubbel['rol'], tekst: string, zoekt?: string): Bubbel => ({ rol, tekst, foto: false, kaarten: [], ...(zoekt ? { zoekt } : {}) });
const GESPREK: Bubbel[] = [
    zeg('jij', 'Wie moet mij nog betalen?'), zeg('souschef', 'Twee klanten, samen € 345,00.\n\nProefklant Jansen: € 218,00, 5 dagen te laat.\nProefbedrijf Noord: € 127,00, uiterlijk 12 januari.', 'facturen'),
    zeg('jij', 'Wat is er duurder geworden?'), zeg('souschef', 'Eén product dat je gebruikt: Proefkaas ging van € 10,00 naar € 11,00. De prijslijst is van 9 september, dus de prijs kan nu anders zijn.', 'prijzen'),
];
const LEEG: PlanningRijen = { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] };
const deel = (cents: number, bonnen: number) => ({ cents, bonnen, onlineCents: 0 });
const OPTIES = { verborgen: [], isPlatformAdmin: false };

export default function Proef({ stand, dag, leeg, laden, scherm, kamer, pad }: { stand: HotelStand; dag: string; leeg: boolean; laden: boolean; scherm: string; kamer: string; pad?: string }) {
    const [vandaag, klok] = DAGEN[dag] ?? DAGEN.werk;
    const soort = soortDag(vandaag);
    const [af, setAf] = useState(false);
    const [gevraagd, setGevraagd] = useState('');
    const taken = useMemo<Taak[]>(() => leeg ? [] : [
        ...(soort === 'werk' ? [{ id: '1', urgentie: 'nu' as const, tijd: '', titel: 'Zet 2× Rollade apart voor Proefklant Jansen', detail: 'ophalen vandaag', actie: 'Zet apart', href: '/winkel', bron: 'winkel' as const }] : []),
        ...(af || soort !== 'werk' ? [] : [{ id: '3', urgentie: 'vandaag' as const, tijd: '15:00', titel: 'Vleesbestelling voor donderdag', detail: '', actie: 'Afvinken', href: '', bron: 'notitie' as const, opKlik: () => setAf(true) }]),
        { id: 'f', urgentie: 'nu', tijd: '', titel: '2 facturen te laat', detail: 'samen € 345,00', actie: 'Open', href: '/facturen', bron: 'aandacht' },
    ], [leeg, af, soort]);
    const { nu, rand } = useMemo(() => halTaken(leeg ? [] : stand.taken.filter((t) => soort === 'werk' || t.soort !== 'tellen'), taken), [leeg, stand, taken, soort]);
    const week = bereik('week', vandaag);
    const planning = laden ? null : bouwPlanning(leeg ? LEEG : rijen('2027-01-05'), week, true);
    const bestel = useProefBestellingen(vandaag, leeg, soort);
    const omzet = laden ? null : { vandaag: deel(soort === 'werk' ? 51_150 : 0, soort === 'werk' ? 12 : 0), gisteren: deel(0, 0), week: deel(0, 0), maand: deel(0, 0), dagen: [{ dag: '2027-01-02', cents: 128_450 }, { dag: vandaag, cents: 0 }] };
    const mist = leeg && dag === 'zondag' ? ['mail', 'het kantoor'] : [];

    const binnen = scherm === 'schermen' ? <Werkblad><WerkbladKop plek="Kantoor" titel="Alle schermen" zin="Per kamer. Wat je bij Onderdelen uitzet, staat hier niet." /><Schermlijst opties={OPTIES} /></Werkblad>
        : scherm === 'gesprek' ? <GesprekBeeld berichten={leeg ? [] : laden ? [...GESPREK, zeg('jij', 'Hoe staat de btw ervoor?'), zeg('souschef', '', 'btw')] : GESPREK} bezig={laden} stuur={setGevraagd} />
        : scherm === 'randzaken' ? <Randzaken rand={laden ? null : rand} mist={mist} />
        : scherm === 'kamer' ? <RuimteBeeld ruimte={ruimte(kamer)!} taken={laden ? null : [...nu, ...rand].filter((t) => t.ruimte === kamer)} mist={mist} opties={OPTIES} werkdag={soort === 'werk'} /> : null;

    return (
        <AppProvider>
            <div className="wr-app">
                {binnen && <VoordeurBalk pad={pad} />}
                <div className="wr-hoofd"><main id="main-content" className="wr-main mobile-safe-bottom">
                    {binnen ?? (
                        <Voordeur
                            vandaag={vandaag} klok={klok} voornaam="Mathijs" lijst={laden ? null : bestel.lijst} bestellingen={<ProefBestellijst vandaag={vandaag} vorm="donker" stand={bestel} />}
                            nu={laden ? null : nu} rand={laden ? null : rand} planning={planning} deuren={DEUREN} kamers={laden ? null : stand.kamers} opties={OPTIES} mist={mist}
                            feiten={deurFeiten({ soort, vandaag, omzet, planning, mail: laden ? null : { totaal: 3, mappen: [{ map: 'aanvragen', naam: 'Aanvragen', aantal: soort === 'werk' ? 2 : 0 }] } })}
                            vraag={{ voorbeelden: HALVRAGEN, stuur: setGevraagd }}
                            acties={<><ZoekKnop /><GebruikerMenu /></>}
                        />
                    )}
                </main></div>
                {binnen && scherm !== 'gesprek' && <div className="vb-dok"><Vraagbalk onStuur={setGevraagd} /></div>}
                <output hidden data-gevraagd>{gevraagd}</output>
            </div>
        </AppProvider>
    );
}
