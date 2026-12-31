'use client';

/** Meet bij echte bezoeken hoe snel een scherm er staat. Toont niets. */
import { useReportWebVitals } from 'next/web-vitals';
import { meldLaadtijd } from '@/lib/meten/melden';

export default function Laadtijd() {
    useReportWebVitals(meldLaadtijd);
    return null;
}
