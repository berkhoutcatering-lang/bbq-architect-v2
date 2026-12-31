'use client';

/** Alles wat mag wachten tot zondag, elke dag te bekijken. Alleen beeld. */
import { NIET_VOOR_JOU } from '@/lib/kantoor/gebouw';
import { Melding, Werkblad, WerkbladKop, Lijst, Rij, Leeg } from '@/components/werkblad/Werkblad';
import type { HalTaak, Randsoort } from '@/lib/kantoor/voordeur';
import s from './ruimte.module.css';

const SOORTEN: Randsoort[] = ['Aanvragen', 'Btw', 'Facturen', 'Vragen van het kantoor'];

export default function Randzaken({ rand, mist, medewerker }: { rand: HalTaak[] | null; mist: string[]; medewerker?: boolean }) {
    return (
        <Werkblad maat="smal">
            <WerkbladKop plek="Kantoor" titel="Randzaken" aantal={rand?.length} zin="Dit mag wachten tot zondag of maandag. Haast hoeft niet." />
            {mist.length > 0 && <Melding>Niet te lezen: {mist.join(', ')}. Er kan dus iets ontbreken.</Melding>}
            {rand === null && <p role="status">Laden…</p>}
            {rand?.length === 0 && <Leeg titel={mist.length || medewerker ? 'Niets gevonden' : 'Er ligt niets'} tekst={medewerker ? NIET_VOOR_JOU : mist.length ? undefined : 'Alles is gedaan.'} />}
            <div className={s.stapel}>{SOORTEN.map((soort) => {
                const hier = rand?.filter((t) => t.rand === soort) ?? [];
                return hier.length > 0 && (
                    <Lijst key={soort} kop={soort} rechts={hier.length}>
                        {hier.map((t) => <Rij key={t.id} titel={t.titel} sub={[t.waar, t.onder].filter(Boolean).join(' · ')} href={t.href ?? undefined} pijl />)}
                    </Lijst>
                );
            })}</div>
        </Werkblad>
    );
}
