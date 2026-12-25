'use client';

/** Randzaken per soort. Elke regel gaat naar het scherm waar je hem afhandelt; hier wordt niets beslist. */
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { HalTaak, Randsoort } from '@/lib/kantoor/voordeur';
import s from './voordeur.module.css';

const SOORTEN: Randsoort[] = ['Aanvragen', 'Btw', 'Facturen', 'Vragen van het kantoor'];

export default function Randlijst({ taken, hoogstens = 99, leeg }: { taken: readonly HalTaak[]; hoogstens?: number; leeg: string }) {
    if (!taken.length) return <p className={s.leeg}>{leeg}</p>;
    return SOORTEN.map((soort) => {
        const hier = taken.filter((t) => t.rand === soort);
        if (!hier.length) return null;
        const rest = hier.length - hoogstens;
        return (
            <div key={soort}>
                <h3>{soort}<span>{hier.length}</span></h3>
                <ul>
                    {hier.slice(0, hoogstens).map((t) => (
                        <li key={t.id} className={s.regel}>
                            <Link href={t.href ?? '/kantoor/randzaken'}><i className={s.plaat} data-plaat={t.plaatje} /><span className={s.regeltekst}><strong>{t.titel}</strong>{t.onder && <small>{t.onder}</small>}</span><ChevronRight aria-hidden /></Link>
                        </li>
                    ))}
                </ul>
                {rest > 0 && <Link href="/kantoor/randzaken" className={s.verder}>Nog {rest}<ChevronRight aria-hidden /></Link>}
            </div>
        );
    });
}
