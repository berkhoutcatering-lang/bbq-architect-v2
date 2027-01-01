/// <reference types="react/canary" />
'use client';

/**
 * Binnenlopen: de cel in het gebouw en de tekening in de kamer heten hetzelfde,
 * dus de browser laat de een uitgroeien tot de ander. Met de terugknop, zonder
 * steun in de browser of met "minder beweging" opent het scherm gewoon meteen.
 * De snelheid staat in werkruimte.css.
 */
import { ViewTransition, type ReactNode } from 'react';
import type { RuimteId } from '@/lib/kantoor/ruimtes';

export default function Overgang({ kamer, children }: { kamer: RuimteId; children: ReactNode }) {
    /* Buiten Next (in een test) bestaat dit onderdeel van React niet. */
    if (!ViewTransition) return children;
    return <ViewTransition name={`kamer-${kamer}`} default="none" share="binnenlopen">{children}</ViewTransition>;
}
