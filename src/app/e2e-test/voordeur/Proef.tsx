'use client';

/* Verzonnen gegevens: geen echte klanten of bedragen. */
import { useMemo, useState } from 'react';
import '@/styles/werkruimte.css';
import type { Bubbel } from '@/app/souschef/_lib/useSouschef';
import GesprekBeeld from '@/app/kantoor/gesprek/GesprekBeeld';
import KantoorScherm from '@/app/kantoor/_hotel/KantoorScherm';
import Randzaken from '@/app/kantoor/_voordeur/Randzaken';
import RuimteBeeld from '@/app/kantoor/_voordeur/RuimteBeeld';
import Bestelblad from '@/app/kantoor/_werk/Bestelblad';
import AanvraagBlad from '@/app/kantoor/_werk/AanvraagBlad';
import CijferBlad from '@/app/kantoor/_werk/CijferBlad';
import Boekenplank from '@/app/kantoor/_werk/Boekenplank';
import KamerBlad from '@/app/kantoor/_werk/KamerBlad';
import WeekBeeld from '@/app/kantoor/_werk/WeekBeeld';
import WeekKaart from '@/app/kantoor/_werk/WeekKaart';
import Schermlijst from '@/app/kantoor/_voordeur/Schermlijst';
import Voordeur from '@/app/kantoor/_voordeur/Voordeur';
import Vraagbalk from '@/components/kantoor/Vraagbalk';
import GebruikerMenu from '@/components/werkruimte/GebruikerMenu';
import VoordeurBalk from '@/components/werkruimte/VoordeurBalk';
import ZoekKnop from '@/components/werkruimte/ZoekKnop';
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { AppProvider } from '@/lib/AppContext';
import { eindeVanWeek, soortDag } from '@/lib/kantoor/dagsoort';
import { cellen } from '@/lib/kantoor/gebouw';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { ruimte } from '@/lib/kantoor/ruimtes';
import type { Deur } from '@/lib/kantoor/useVoordeur';
import { HALVRAGEN } from '@/lib/kantoor/wieZoekt';
import { bestellingenSamen, besteltaken, deurFeiten, halTaken, weekTelling } from '@/lib/kantoor/voordeur';
import { bereik, bouwPlanning, zonderDag, type PlanningRijen } from '@/lib/planning/planning';
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { ProefBestellijst, useProefBestellingen } from '../_bestellingen';
import { proefBlokken, proefKlant } from './kamers';
import { PROEFVOORSTEL, proefBlad, proefCijfers, proefWeek, proefWeekRijen } from './week';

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
const HERINNERING: HotelStand['taken'][number] = { id: 'herinnering-twee', kamer: 'factuur-prijs', soort: 'herinnering', titel: 'Betalingsherinnering van Proefbakkerij Zuid', onder: '€ 41,20 · mail van 20 december', href: '/mailbox?mail=twee' };
const zeg = (rol: Bubbel['rol'], tekst: string, zoekt?: string): Bubbel => ({ rol, tekst, foto: false, kaarten: [], ...(zoekt ? { zoekt } : {}) });
const GESPREK: Bubbel[] = [
    zeg('jij', 'Wie moet mij nog betalen?'), zeg('souschef', 'Twee klanten, samen € 345,00.\n\nProefklant Jansen: € 218,00, 5 dagen te laat.\nProefbedrijf Noord: € 127,00, uiterlijk 12 januari.', 'facturen'),
    zeg('jij', 'Wat is er duurder geworden?'), zeg('souschef', 'Eén product dat je gebruikt: Proefkaas ging van € 10,00 naar € 11,00. De prijslijst is van 9 september, dus de prijs kan nu anders zijn.', 'prijzen'),
];
const LEEG: PlanningRijen = { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [] };
const deel = (cents: number, bonnen: number) => ({ cents, bonnen, onlineCents: 0 });

export default function Proef({ stand, dag, leeg, laden, stuk, scherm, kamer, pad, uit }: { stand: HotelStand; dag: string; leeg: boolean; laden: boolean; /** Twee bronnen konden niet gelezen worden. */ stuk: boolean; scherm: string; kamer: string; pad?: string; /** Onderdelen die uit staan, met komma's ertussen. */ uit?: string }) {
    const OPTIES = useMemo(() => ({ verborgen: uit ? uit.split(',') : [], isPlatformAdmin: false }), [uit]);
    const [vandaag, klok] = DAGEN[dag] ?? DAGEN.werk;
    const soort = soortDag(vandaag);
    const [af, setAf] = useState(false);
    const [gevraagd, setGevraagd] = useState('');
    const taken = useMemo<Taak[]>(() => leeg ? [] : [
        ...(soort === 'werk' ? [{ id: '1', urgentie: 'nu' as const, tijd: '', titel: 'Zet 2× Rollade apart voor Proefklant Jansen', detail: 'ophalen vandaag', actie: 'Zet apart', href: '/winkel', bron: 'winkel' as const }] : []),
        ...(af || soort !== 'werk' ? [] : [{ id: '3', urgentie: 'vandaag' as const, tijd: '15:00', titel: 'Vleesbestelling voor donderdag', detail: '', actie: 'Afvinken', href: '', bron: 'notitie' as const, opKlik: () => setAf(true) }]),
        { id: 'f', urgentie: 'nu', tijd: '', titel: '2 facturen te laat', detail: 'samen € 345,00', actie: 'Open', href: '/facturen', bron: 'aandacht' },
    ], [leeg, af, soort]);
    const { nu, rand } = useMemo(() => halTaken(leeg ? [] : [...stand.taken, HERINNERING].filter((t) => soort === 'werk' || t.soort !== 'tellen'), taken), [leeg, stand, taken, soort]);
    const week = bereik('week', vandaag);
    const extra = proefWeekRijen(vandaag), basis = rijen('2027-01-05');
    const bron: PlanningRijen = leeg ? LEEG : { ...basis, ...extra, klussen: [...basis.klussen, ...(extra.klussen ?? [])] };
    const los = laden ? [] : zonderDag(bron, vandaag);
    const planning = laden ? null : bouwPlanning(bron, week, true);
    const rondes = besteltaken(planning?.find((d) => d.dag === vandaag), () => setGevraagd('ronde'));
    const klaargezet = laden ? null : proefWeek(vandaag, klok, leeg);
    const zeker = (wat: string) => async () => { setGevraagd(wat); await new Promise((r) => setTimeout(r, 300)); return leeg ? 'Dat lukte niet. Probeer het nog eens.' : null; };
    const bestel = useProefBestellingen(vandaag, leeg, soort);
    const omzet = laden ? null : { vandaag: deel(soort === 'werk' ? 51_150 : 0, soort === 'werk' ? 12 : 0), gisteren: deel(0, 0), week: deel(0, 0), maand: deel(0, 0), dagen: [{ dag: '2027-01-02', cents: 128_450 }, { dag: vandaag, cents: 0 }] };
    const gebouw = cellen({ soort, vandaag, nu: laden ? null : [...rondes, ...nu], rand: laden ? null : rand, kamers: laden ? null : stand.kamers, planning, aiVandaagEur: laden ? null : stand.kelder.vandaagEur }, OPTIES);
    const mist = leeg && dag === 'zondag' ? ['mail', 'het kantoor'] : stuk ? ['leveringen', 'de voorbereiding'] : [];

    const binnen = scherm === 'schermen' ? <Werkblad><WerkbladKop plek="Kantoor" titel="Alle schermen" zin="Per kamer. Wat je bij Onderdelen uitzet, staat hier niet." /><Schermlijst opties={OPTIES} /></Werkblad>
        : scherm === 'gesprek' ? <GesprekBeeld berichten={leeg ? [] : laden ? [...GESPREK, zeg('jij', 'Hoe staat de btw ervoor?'), zeg('souschef', '', 'btw')] : GESPREK} bezig={laden} stuur={setGevraagd} />
        : scherm === 'week' ? <WeekBeeld week={klaargezet} fout={false} planning={laden ? null : bouwPlanning(bron, { van: vandaag, tot: eindeVanWeek(vandaag) }, true)} los={los} mist={mist} vandaag={vandaag} acties={{ verdeel: async (k) => { const mis = await zeker('verdeel')(); setGevraagd(JSON.stringify(k)); return mis; }, bekijk: async () => { const mis = await zeker('bekijk')(); return mis ? { error: 'Bij deze opdracht staat nog geen menu.' } : { data: PROEFVOORSTEL }; }, bereidVoor: async (_id, gezien) => { const mis = await zeker('voorbereiding')(); setGevraagd(JSON.stringify(gezien)); return mis; }, opnieuw: zeker('opnieuw'), klusKlaar: zeker('klaar'), opLijst: zeker('lijst'), gevraagd: zeker('gevraagd') }} />
        : scherm === 'kantoor' ? <KantoorScherm cellen={gebouw} nu={laden ? null : [...rondes, ...nu]} rand={laden ? null : rand} werkdag={soort === 'werk'} mist={mist} />
        : scherm === 'randzaken' ? <Randzaken rand={laden ? null : rand} mist={mist} />
        : scherm === 'kamer' ? <RuimteBeeld ruimte={ruimte(kamer)!} taken={laden ? null : [...rondes.map((t) => ({ ...t, href: null })), ...nu, ...rand].filter((t) => t.ruimte === kamer)} kamers={laden ? null : stand.kamers} mist={mist} opties={OPTIES} werkdag={soort === 'werk'}>{kamer === 'bestellen' && <Bestelblad blad={laden ? null : proefBlad(vandaag, klok, leeg)} fout={false} vandaag={vandaag} bewaar={zeker('tijd')} />}{kamer === 'cijfers' && <CijferBlad cijfers={laden ? null : proefCijfers(vandaag, leeg)} fout={false} />}{kamer === 'klant' && <AanvraagBlad klant={laden ? null : proefKlant(vandaag, leeg)} fout={false} acties={{ zet: zeker('aanvraag'), offerte: () => {} }} />}{kamer === 'bibliotheek' && <Boekenplank />}{proefBlokken(kamer, vandaag, leeg) && <KamerBlad blokken={laden ? null : proefBlokken(kamer, vandaag, leeg)} />}</RuimteBeeld> : null;

    return (
        <AppProvider>
            <div className="wr-app">
                {binnen && <VoordeurBalk pad={pad} />}
                <div className="wr-hoofd"><main id="main-content" className="wr-main mobile-safe-bottom">
                    {binnen ?? (
                        <Voordeur
                            vandaag={vandaag} klok={klok} voornaam="Mathijs" nacht={laden || leeg ? null : stand.nacht} lijst={laden ? null : bestel.lijst} bestellingen={<ProefBestellijst vandaag={vandaag} vorm="donker" stand={bestel} />}
                            nu={laden ? null : [...rondes, ...nu]} totaal={bestellingenSamen([...rondes, ...nu]).length} rand={laden ? null : rand} planning={planning} deuren={DEUREN} cellen={gebouw} mist={mist}
                            feiten={deurFeiten({ soort, vandaag, omzet, planning, mail: laden ? null : { totaal: 3, mappen: [{ map: 'aanvragen', naam: 'Aanvragen', aantal: soort === 'werk' ? 2 : 0 }] } })}
                            telling={soort === 'maandag' && planning ? weekTelling(planning, los, stuk ? ['leveringen', 'de voorbereiding'] : [], vandaag) : null} week={<WeekKaart week={klaargezet} fout={false} />} klusKlaar={() => setGevraagd('klus')}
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
