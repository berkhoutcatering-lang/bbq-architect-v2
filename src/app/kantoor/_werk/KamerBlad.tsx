'use client';

/** De blokken van een kamer. Alleen beeld. */
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Lijst, Rij } from '@/components/werkblad/Werkblad';
import type { Blok } from '@/lib/kantoor/kamerblad/blokken';
import s from './werk.module.css';

export default function KamerBlad({ blokken, fout }: { blokken: Blok[] | null; fout?: boolean }) {
    if (!blokken) return <p role="status">{fout ? 'Dit kon niet gelezen worden. Vernieuw de pagina om het nog eens te proberen.' : 'Laden…'}</p>;
    return (
        <div className={`${s.zijde} ${s.blokken}`}>
            {blokken.map((b) => (
                <Lijst key={b.kop} kop={b.kop} rechts={b.rechts}>
                    {b.rijen.map((r) => <Rij key={r.id} titel={r.titel} sub={r.sub} href={r.href} pijl={!!r.href} rechts={r.rechts && <span className={s.toon} data-toon={r.toon}>{r.rechts}</span>} />)}
                    {!b.rijen.length && b.leeg && <p className={s.klein}>{b.leeg}</p>}
                    {b.meer && <Link href={b.meer.href} className={s.verder}>{b.meer.tekst}<ChevronRight aria-hidden /></Link>}
                </Lijst>
            ))}
        </div>
    );
}
