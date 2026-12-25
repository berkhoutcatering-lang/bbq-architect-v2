'use client';

/** De kaart op de voordeur: de vier stappen van de week, met wat er nog open staat. */
import Link from 'next/link';
import { Check, ChevronRight } from 'lucide-react';
import { formatEur } from '@/lib/format';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import s from '../_voordeur/voordeur.module.css';
import { weekzin } from './WeekBeeld';

export default function WeekKaart({ week, fout }: { week: Pick<WeekStand, 'vandaag' | 'stappen' | 'mist' | 'rapport'> | null; fout: boolean }) {
    const open = week?.stappen.filter((x) => x.open).length ?? 0;
    return (
        <section className={`${s.lijstje} ${s.weekkaart}`} aria-labelledby="hal-week">
            <h2 id="hal-week">De week klaarzetten{open > 0 && <b>{open}</b>}</h2>
            {!week ? <p className={s.leeg}>{fout ? 'De week kon niet gelezen worden.' : 'Laden…'}</p> : <>
                <p className={s.weekzin}>{week.mist.length ? `Niet te lezen: ${week.mist.join(', ')}.` : weekzin(week.vandaag, open)}</p>
                <ul>
                    {week.stappen.map((x) => (
                        <li key={x.id} className={s.regel} data-klaar={(!x.open && !x.onbekend) || undefined}>
                            <Link href={`/kantoor/week#${x.id}`}><span className={s.regeltekst}><strong>{x.titel}</strong><small>{x.zin}</small></span>{x.open || x.onbekend ? <ChevronRight aria-hidden /> : <Check aria-label="klaar" />}</Link>
                        </li>
                    ))}
                    {week.rapport && <li className={s.regel}><Link href="/kantoor/ruimte/cijfers"><span className={s.regeltekst}><strong>Weekrapport ligt klaar</strong><small>{formatEur(week.rapport.cents / 100)} omzet vorige week</small></span><ChevronRight aria-hidden /></Link></li>}
                </ul>
            </>}
            <Link href="/kantoor/week" className={s.verder}>Open de week<ChevronRight aria-hidden /></Link>
        </section>
    );
}
