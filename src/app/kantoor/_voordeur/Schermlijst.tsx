'use client';

/** Alle schermen per kamer, met één zoekveld. Zoekt op naam, op wat je er doet en op de kamer. */
import { useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { Leeg } from '@/components/werkblad/Werkblad';
import { RUIMTES, ruimteHref, schermenVan } from '@/lib/kantoor/ruimtes';
import type { NavChild, ZichtbaarheidOpties } from '@/lib/navigation';
import s from './ruimte.module.css';

export function Schermen({ schermen }: { schermen: NavChild[] }) {
    return (
        <ul className={s.schermen}>
            {schermen.map((t) => <li key={t.href}><Link href={t.href} className={s.scherm}>{t.icon}<span><strong>{t.label}</strong>{t.description && <small>{t.description}</small>}</span></Link></li>)}
        </ul>
    );
}

export default function Schermlijst({ opties }: { opties: ZichtbaarheidOpties }) {
    const [zoek, setZoek] = useState('');
    const z = zoek.trim().toLowerCase();
    const groepen = RUIMTES.map((r) => ({
        r, schermen: schermenVan(r, opties).filter((t) => !z || `${t.label} ${t.description ?? ''} ${r.naam}`.toLowerCase().includes(z)),
    })).filter((g) => g.schermen.length > 0);
    return (
        <div className={s.delen}>
            <label className={s.zoek}><Search size={18} aria-hidden /><input type="search" value={zoek} onChange={(e) => setZoek(e.target.value)} placeholder="Zoek een scherm" aria-label="Zoek een scherm" /></label>
            {groepen.map(({ r, schermen }) => (
                <section key={r.id} className={s.groep}>
                    <h2>{r.id === 'penthouse' ? r.naam : <Link href={ruimteHref(r.id)}>{r.naam}</Link>}</h2>
                    <Schermen schermen={schermen} />
                </section>
            ))}
            {!groepen.length && <Leeg titel="Geen scherm gevonden" tekst={`Er is geen scherm met “${zoek.trim()}”.`} />}
        </div>
    );
}
