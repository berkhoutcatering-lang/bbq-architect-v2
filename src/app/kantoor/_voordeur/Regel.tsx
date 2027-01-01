/** Eén regel in een lijst van het kantoor: tijd, wat het is, en een link of een knop. */
import Link from 'next/link';
import { Check, ChevronRight } from 'lucide-react';
import Button from '@/components/Button';
import type { DagRij, HalTaak } from '@/lib/kantoor/voordeur';
import s from './voordeur.module.css';

export const taakRegel = (t: HalTaak): DagRij => ({ id: t.id, tijd: t.tijd, titel: t.titel, onder: t.onder, klaar: false, href: t.href, opKlik: t.opKlik, actie: t.actie });

export default function Regel({ r }: { r: DagRij }) {
    const tekst = <span className={s.regeltekst}><strong>{r.titel}</strong>{r.onder && <small>{r.onder}</small>}</span>;
    const tijd = r.tijd && <time>{r.tijd}</time>;
    return (
        <li className={s.regel} data-klaar={r.klaar || undefined}>
            {r.href && !r.opKlik ? <Link href={r.href}>{tijd}{tekst}{r.klaar ? <Check aria-label="klaar" /> : <ChevronRight aria-hidden />}</Link>
                : <div>{r.href ? <Link href={r.href} className={s.regellink}>{tijd}{tekst}</Link> : <>{tijd}{tekst}</>}{r.klaar && !r.opKlik && <Check aria-label="klaar" />}{r.opKlik && <Button variant="ghost" className={s.stil} onClick={r.opKlik} aria-label={`${r.actie}: ${r.titel}`}>{r.actie}</Button>}</div>}
        </li>
    );
}
