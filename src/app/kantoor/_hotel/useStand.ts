'use client';

/** De stand van het kantoor, voor het beginscherm en de kamers. Alleen lezen. */
import { useEffect, useState } from 'react';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { useBewaard } from '@/lib/useBewaard';

export interface StandAntwoord { stand: HotelStand; voornaam: string | null }

const zonderKlok = (a: StandAntwoord) => JSON.stringify({ ...a, stand: { ...a.stand, bijgewerkt: null } });
const zelfde = (a: StandAntwoord, b: StandAntwoord) => zonderKlok(a) === zonderKlok(b);

/** `vast`: niet verversen (voorbeeld). `begin`: alvast tonen tot de eerste verse stand er is. Elke twee minuten en bij terugkomen in het venster opnieuw: het kantoor loopt de hele dag door. */
export function useStand(vast?: HotelStand, begin?: HotelStand): { data: StandAntwoord | null; fout: boolean } {
    const { begin: vorige, vers, mislukt } = useBewaard<StandAntwoord>(vast || begin ? null : 'kantoor');
    const [data, setData] = useState<StandAntwoord | null>(vast ?? begin ? { stand: (vast ?? begin)!, voornaam: null } : vorige?.waarde ?? null);
    const [fout, setFout] = useState(false);
    useEffect(() => {
        if (vast) return;
        let levend = true;
        let laatst = 0;
        const laad = () => {
            /* Heen en weer klikken tussen vensters hoeft de database niet te voelen. */
            if (Date.now() - laatst < 30_000) return;
            laatst = Date.now();
            void fetch('/api/kantoor/stand').then(async (r) => {
                if (!r.ok) throw new Error(String(r.status));
                const d = (await r.json()) as StandAntwoord;
                if (!levend) return;
                /* Niets veranderd: hetzelfde object houden, dan lopen de poppetjes door. */
                setData((oud) => (oud && zelfde(oud, d) ? oud : d));
                setFout(false);
                vers(d);
            }).catch(() => { if (levend) { setFout(true); mislukt(); } });
        };
        laad();
        const t = window.setInterval(laad, 120_000);
        window.addEventListener('focus', laad);
        return () => { levend = false; window.clearInterval(t); window.removeEventListener('focus', laad); };
    }, [vast, vers, mislukt]);
    return { data, fout };
}
