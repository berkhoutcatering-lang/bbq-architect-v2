'use client';

/** Het kantoor op de pc met de echte gegevens. Alleen lezen, behalve een notitie afvinken (dat kon al op Vandaag). */
import { useEffect, useMemo, useState } from 'react';
import { mijnLijst } from '@/lib/kantoor/hotel/lijst';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { bereik, type PlanningKeuze } from '@/lib/planning/planning';
import { usePlanning } from '@/lib/planning/usePlanning';
import { useMijnTaken } from '@/lib/today/useMijnTaken';
import { useVandaag } from '@/lib/today/useVandaag';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';
import KantoorPc from './KantoorPc';

interface Antwoord { stand: HotelStand; voornaam: string | null }

/** Elke twee minuten en bij terugkomen in het venster opnieuw: het kantoor loopt de hele dag door. */
function useStand(vast: HotelStand | undefined): { data: Antwoord | null; fout: boolean } {
    const [data, setData] = useState<Antwoord | null>(vast ? { stand: vast, voornaam: null } : null);
    const [fout, setFout] = useState(false);
    useEffect(() => {
        if (vast) return;
        let levend = true;
        const laad = () => {
            void fetch('/api/kantoor/stand').then(async (r) => {
                if (!r.ok) throw new Error(String(r.status));
                const d = (await r.json()) as Antwoord;
                if (levend) { setData(d); setFout(false); }
            }).catch(() => { if (levend) setFout(true); });
        };
        laad();
        const t = window.setInterval(laad, 120_000);
        window.addEventListener('focus', laad);
        return () => { levend = false; window.clearInterval(t); window.removeEventListener('focus', laad); };
    }, [vast]);
    return { data, fout };
}

const uurNu = (nu: Date) => Number(new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: 'numeric', hour12: false }).format(nu));

/** `voorbeeld`: verzonnen stand uit ?voorbeeld=1; dan ook geen echte taken ernaast. */
export default function KantoorPcLive({ voorbeeld }: { voorbeeld?: HotelStand }) {
    const v = useVandaag();
    const { taken, nu } = useMijnTaken(v, 100);
    const { data, fout } = useStand(voorbeeld);
    const [keuze, setKeuze] = useState<PlanningKeuze>('dag');
    const vandaag = amsterdamDag(nu);
    const planning = usePlanning(bereik(keuze, vandaag));
    const klaar = v.geladen && (data !== null || fout);
    const lijst = useMemo(() => (klaar ? mijnLijst(data?.stand.taken ?? [], voorbeeld ? [] : taken) : null), [klaar, data, taken, voorbeeld]);

    return (
        <KantoorPc
            stand={data?.stand ?? null} fout={fout} voornaam={data?.voornaam ?? null} taken={lijst} voorbeeld={Boolean(voorbeeld)}
            omzet={v.omzet ? { vandaag: v.omzet.vandaag.cents, week: v.omzet.week.cents } : null}
            vandaag={vandaag} uur={uurNu(nu)} planning={planning} keuze={keuze} kies={setKeuze}
        />
    );
}
