'use client';

// Toont een pdf of plaatje uit een mail in het scherm. De bijlage wordt eerst opgehaald en dan lokaal getoond:
// de site verbiedt (bewust) dat pagina's in een kader geladen worden, dus een kader dat rechtstreeks naar de server wijst blijft leeg.
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface Props { naam: string; soort: string; haal: () => Promise<Blob | null> }

export default function BijlageKijker({ naam, soort, haal }: Props) {
    const [stand, setStand] = useState<{ url: string } | 'laden' | 'mislukt'>('laden');

    useEffect(() => {
        let weg = false;
        let url: string | null = null;
        void haal().then((blob) => {
            if (weg) return;
            if (!blob) { setStand('mislukt'); return; }
            url = URL.createObjectURL(blob);
            setStand({ url });
        }).catch(() => { if (!weg) setStand('mislukt'); });
        return () => { weg = true; if (url) URL.revokeObjectURL(url); };
    }, [haal]);

    if (stand === 'laden') return <div className="m-pdf m-leeg" role="status"><Loader2 size={20} className="m-draai" /><span>{naam} wordt geladen…</span></div>;
    if (stand === 'mislukt') return <div className="m-fout">{naam} kon niet geladen worden. Open de bijlage via de link hierboven.</div>;
    if (soort === 'application/pdf') return <iframe className="m-pdf" title={naam} src={stand.url} />;
    /* eslint-disable-next-line @next/next/no-img-element */
    return <img className="m-plaatje" alt={naam} src={stand.url} />;
}
