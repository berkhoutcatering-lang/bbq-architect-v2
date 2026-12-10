'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChefHat, ChevronRight, Mail } from 'lucide-react';
import Button from '@/components/Button';
import type { MailTelling } from '@/lib/today/vandaagCijfers';

/**
 * De blokken van Vandaag, in de stijl van het mailscherm: witte blokken met een
 * olijfgroene gloed op de grijze achtergrond. Alleen themakleuren, geen vaste codes.
 */

export function Blok({ kop, rechts, breed, children, className = '' }: { kop?: string; rechts?: ReactNode; breed: 3 | 4 | 6 | 8 | 12; children: ReactNode; className?: string }) {
    return (
        <section className={`vd-blok vd-${breed} ${className}`}>
            {kop && (
                <div className="vd-blokkop">
                    <span>{kop}</span>
                    {rechts}
                </div>
            )}
            {children}
        </section>
    );
}

/** Eén cijfer. Zonder waarde een streepje: liever leeg dan een verzonnen nul. Zonder href geen link. */
export function StatBlok({ kop, waarde, sub, href, let: letOp }: { kop: string; waarde: string | null; sub: string; href?: string; let?: boolean }) {
    const binnen = (
        <>
            <div className="vd-blokkop"><span>{kop}</span>{href && <ChevronRight size={14} aria-hidden="true" />}</div>
            <div className={`vd-getal${letOp ? ' vd-let' : ''}`}>{waarde ?? '—'}</div>
            <div className="vd-sub">{sub}</div>
        </>
    );
    if (!href) return <div className="vd-blok vd-3">{binnen}</div>;
    return (
        <Link href={href} className="vd-blok vd-3 vd-stat" aria-label={`${kop}: ${waarde ?? 'onbekend'}. ${sub}`}>
            {binnen}
        </Link>
    );
}

export function MailBlok({ mail, geladen }: { mail: MailTelling | null; geladen: boolean }) {
    return (
        <Blok kop="Mail" breed={4} rechts={<Mail size={14} aria-hidden="true" />}>
            {mail ? (
                <>
                    <div className="vd-getal">{mail.totaal}</div>
                    <div className="vd-sub">{mail.totaal === 1 ? 'mail vraagt om jou' : 'mails vragen om jou'}</div>
                    <div className="vd-chips">
                        {mail.mappen.map((m) => (
                            <Link key={m.map} href="/mailbox" className="vd-chip">
                                {m.naam} <b>{m.aantal}</b>
                            </Link>
                        ))}
                    </div>
                </>
            ) : (
                <div className="vd-sub">{geladen ? 'De mail kon niet geladen worden.' : 'Mail laden…'}</div>
            )}
            <Link href="/mailbox" className="btn btn-brand vd-knop">Naar de mail</Link>
        </Blok>
    );
}

const DAG_KORT = ['ZO', 'MA', 'DI', 'WO', 'DO', 'VR', 'ZA'];
const MAAND_KORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

export interface Klus { id: number | string; naam: string; datum: string; dagenWeg: number; gasten: number; plek: string | null; klant: string | null }

export function KlusBlok({ klus, onNieuw }: { klus: Klus | null; onNieuw: () => void }) {
    if (!klus) {
        return (
            <Blok kop="Volgende klus" breed={6}>
                <div className="vd-sub">Geen klus gepland.</div>
                <Button variant="ghost" onClick={onNieuw} className="vd-knop">Nieuw event</Button>
            </Blok>
        );
    }
    const d = new Date(klus.datum + 'T12:00:00');
    const wanneer = klus.dagenWeg === 0 ? 'vandaag' : klus.dagenWeg === 1 ? 'morgen' : `over ${klus.dagenWeg} dagen`;
    const regel = [klus.klant, klus.gasten > 0 ? `${klus.gasten} gasten` : null, klus.plek].filter(Boolean).join(' · ');
    return (
        <Blok kop={`Volgende klus · ${wanneer}`} breed={6}>
            <Link href={`/events/${klus.id}`} className="vd-klus">
                <span className="vd-datumtegel" aria-hidden="true">
                    <small>{DAG_KORT[d.getDay()]}</small>
                    <b>{d.getDate()}</b>
                    <small>{MAAND_KORT[d.getMonth()]}</small>
                </span>
                <span className="vd-klus-tekst">
                    <b>{klus.naam}</b>
                    {regel && <span className="vd-sub">{regel}</span>}
                </span>
                <ChevronRight size={16} aria-hidden="true" />
            </Link>
        </Blok>
    );
}

export function SouschefBlok() {
    return (
        <Blok kop="Souschef" breed={6} rechts={<ChefHat size={14} aria-hidden="true" />}>
            <div className="vd-sub vd-groot">Vraag iets, laat een bon of recept uitlezen, of zet een bestelling klaar.</div>
            <Link href="/souschef" className="btn btn-ghost vd-knop">Vraag de souschef</Link>
        </Blok>
    );
}
