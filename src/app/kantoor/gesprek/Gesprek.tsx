'use client';

/** Het gesprek met de echte gegevens: het gesprek van vandaag loopt door, een vraag van een ander scherm wordt hier gesteld. */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSouschef } from '@/app/souschef/_lib/useSouschef';
import { pakVraag } from '@/lib/kantoor/vraagdoos';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import type { Weergave } from '@/lib/souschef/weergave';
import GesprekBeeld from './GesprekBeeld';

export default function Gesprek({ dag, begin }: { dag: string; begin: Weergave[] }) {
    const { berichten, bezig, stuur } = useSouschef({ berichten: begin });
    const router = useRouter();

    /* Precies één keer; de doos is daarna leeg. */
    useEffect(() => {
        const v = pakVraag();
        if (v) void stuur(v.tekst, v.bijlagen);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    /* Na middernacht (scherm bleef open): een nieuwe dag is een nieuw gesprek. */
    useEffect(() => {
        const kijk = () => { if (document.visibilityState === 'visible' && amsterdamDatum(new Date()) !== dag) router.refresh(); };
        document.addEventListener('visibilitychange', kijk);
        return () => document.removeEventListener('visibilitychange', kijk);
    }, [dag, router]);

    return <GesprekBeeld berichten={berichten} bezig={bezig} stuur={(tekst, bijlagen) => { void stuur(tekst, bijlagen); }} />;
}
