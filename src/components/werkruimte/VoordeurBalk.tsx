'use client';

/**
 * De vaste balk als de nieuwe binnenkomst aan staat: altijd links de weg terug
 * naar het kantoor en rechts dezelfde vier deuren. Eronder de kamer waar je
 * bent, met de schermen van die kamer. In de hal zelf staat hij er niet; daar
 * staan de deuren groot op het scherm.
 */
import { useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import ActiveResourcePill from '@/components/ActiveResourcePill';
import { DEURICOON } from '@/components/kantoor/deuricoon';
import { useApp } from '@/lib/AppContext';
import { ruimteHref, schermenVan, waarBenIk } from '@/lib/kantoor/ruimtes';
import { useDeuren } from '@/lib/kantoor/useVoordeur';
import { useOnderdelen } from '@/lib/useOnderdelen';
import GebruikerMenu from './GebruikerMenu';
import ZoekKnop from './ZoekKnop';

const Changelog = dynamic(() => import('@/components/Changelog'), { ssr: false });

/** `pad` alleen voor het proefscherm; anders het adres waar je bent. */
export default function VoordeurBalk({ pad }: { pad?: string }) {
    const adres = usePathname();
    const pathname = pad ?? adres;
    const { opties } = useOnderdelen();
    const { badges } = useApp();
    const deuren = useDeuren();
    const plek = waarBenIk(pathname);
    const tabsRef = useRef<HTMLElement>(null);
    /* Een uitgezet scherm blijft zichtbaar zolang je er via een directe link op staat. */
    const schermen = plek ? schermenVan(plek.ruimte, opties) : [];
    const tabs = plek?.scherm && !schermen.includes(plek.scherm) ? [...schermen, plek.scherm] : schermen;

    /* Actieve scherm in beeld schuiven, zonder de pagina mee te laten schuiven. */
    useEffect(() => {
        const nav = tabsRef.current;
        const actief = nav?.querySelector<HTMLElement>('[aria-current="page"]');
        if (nav && actief) nav.scrollLeft = actief.offsetLeft - nav.offsetLeft - (nav.clientWidth - actief.clientWidth) / 2;
    }, [pathname, tabs.length]);

    return (
        <header role="banner" className="vb-balk">
            <div className="vb-rij">
                <Link href="/" className="vb-terug"><ArrowLeft size={18} aria-hidden="true" />Kantoor</Link>
                <nav className="vb-deuren" aria-label="Vaste deuren">
                    {deuren.map((d) => {
                        const Icoon = DEURICOON[d.id];
                        const hier = pathname === d.href || pathname?.startsWith(`${d.href}/`);
                        return (
                            <Link key={d.id} href={d.href} className="vb-deur" aria-current={hier ? 'page' : undefined} aria-label={d.naam} title={d.naam} {...(d.nieuwTabblad ? { target: '_blank', rel: 'noopener' } : {})}>
                                <Icoon size={20} aria-hidden="true" /><span>{d.naam}</span>
                            </Link>
                        );
                    })}
                </nav>
                <div className="wr-acties">
                    <ActiveResourcePill />
                    <ZoekKnop />
                    <span className="wr-nieuws"><Changelog /></span>
                    <GebruikerMenu />
                </div>
            </div>
            {plek && (
                <div className="vb-rij vb-kamer">
                    {plek.ruimte.id !== 'penthouse' && <Link href={ruimteHref(plek.ruimte.id)} className="vb-naam" aria-current={pathname === ruimteHref(plek.ruimte.id) ? 'page' : undefined}>{plek.ruimte.naam}</Link>}
                    <nav ref={tabsRef} className="wr-tabs" aria-label={`Schermen van ${plek.ruimte.naam}`}>
                        {tabs.map((t) => (
                            <Link key={t.href} href={t.href} className="wr-tab" aria-current={plek.scherm?.href === t.href ? 'page' : undefined} title={t.description}>
                                {t.label}{badges[t.href] ? <span className="wr-badge" aria-label={`${badges[t.href]} vragen aandacht`}>{badges[t.href]}</span> : null}
                            </Link>
                        ))}
                    </nav>
                </div>
            )}
        </header>
    );
}
