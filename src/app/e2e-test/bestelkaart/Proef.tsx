'use client';
import { useState } from 'react';
import { UitMailBeeld } from '@/app/kantoor/planning/UitMail';
import { PlanningBeeld } from '@/app/kantoor/planning/PlanningScherm';
import VoorstelKaart from '@/app/souschef/_components/VoorstelKaart';
import s from '@/app/souschef/_components/souschef.module.css';
import type { MailBestelling } from '@/app/souschef/mailbestelling';
import { bereik } from '@/lib/planning/planning';
import { naarUitMail } from '@/lib/planning/uitMail';
import type { KaartWeergave } from '@/lib/souschef/weergave';

/** Wat er naar de server zou gaan, zichtbaar op het scherm; er wordt niets opgeslagen. */
export default function Proef({ vandaag, briefje, mails }: { vandaag: string; briefje: Extract<KaartWeergave, { soort: 'voorstel' }>; mails: MailBestelling[] }) {
    const [lijst, setLijst] = useState(mails);
    const [verstuurd, setVerstuurd] = useState<unknown>(null);
    const ja = async (i: unknown) => { setVerstuurd(i); return { ok: true as const, tekst: 'Proef: er is niets opgeslagen.' }; };
    const week = bereik('week', vandaag);
    return (
        <>
            <div id="briefje" className={s.ingebed} style={{ maxWidth: 420, margin: '0 auto', padding: 12 }}><VoorstelKaart kaart={briefje} bevestig={ja} /></div>
            <PlanningBeeld keuze="week" kies={() => {}} gekozen={week} zelf={{}} kiesDagen={() => {}} vandaag={vandaag}
                stand={{ bereik: week, mist: [], rijen: { afhaal: [], klussen: [], afspraken: [], notities: [], vlees: [], uitMail: lijst.map((m) => naarUitMail({ id: m.kaart.voorstelId, velden: m.kaart.velden })) } }}
                uitMail={<UitMailBeeld lijst={lijst} fout={null} bevestig={ja} klaar={() => {}} weg={(id) => setLijst((l) => l.filter((m) => m.kaart.voorstelId !== id))} />} />
            <pre id="verstuurd" hidden>{JSON.stringify(verstuurd)}</pre>
        </>
    );
}
