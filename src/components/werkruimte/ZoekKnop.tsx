'use client';

/** Opent het zoekvenster. Met tekst op de gewone balk, alleen het vergrootglas op de voordeur. */
import { Search } from 'lucide-react';
import { openZoekvenster } from './events';

export default function ZoekKnop({ children }: { children?: React.ReactNode }) {
    return <button type="button" className="wr-zoek" onClick={openZoekvenster} aria-label="Zoeken"><Search size={children ? 16 : 18} aria-hidden="true" />{children}</button>;
}
