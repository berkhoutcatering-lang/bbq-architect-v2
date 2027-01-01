'use client';

/** Zolang de kamer opent staat de tekening er al. */
import { useParams } from 'next/navigation';
import { Werkblad } from '@/components/werkblad/Werkblad';
import { ruimte } from '@/lib/kantoor/ruimtes';
import Kamerkop from '@/app/kantoor/_voordeur/Kamerkop';

export default function KamerLaadt() {
    const r = ruimte(String(useParams().kamer));
    return <Werkblad>{r && <Kamerkop ruimte={r} />}<p role="status">Laden…</p></Werkblad>;
}
