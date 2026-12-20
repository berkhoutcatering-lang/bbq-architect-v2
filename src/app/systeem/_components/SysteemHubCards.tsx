'use client';

/**
 * SysteemHubCards — de hub-card-grid van Systeem. Client component voor hover-states.
 * Pure presentation; geen data-fetching.
 */

import Link from 'next/link';
import { Settings, Users, Globe, HelpCircle, Building2, ArrowRight, ToggleRight, Activity } from 'lucide-react';
import { useOrg } from '@/lib/OrgContext';
import { useIsPlatformAdmin } from '@/lib/useOnderdelen';

const HUB_CARDS = [
    {
        href: '/systeem/onderhoud',
        icon: Activity,
        title: 'Onderhoud',
        desc: 'Draaien alle geplande taken, werken de koppelingen, en wat kost de AI per ketting?',
        cta: 'Open onderhoud',
        alleenBedrijfsAdmin: true,
    },
    {
        href: '/instellingen',
        icon: Settings,
        title: 'Instellingen',
        desc: 'Systeemconfiguratie, voorkeuren en koppelingen met externe diensten.',
        cta: 'Open instellingen',
    },
    {
        href: '/gebruikers',
        icon: Users,
        title: 'Gebruikers',
        desc: 'Team-leden, rollen en uitnodigingen — wie mag wat.',
        cta: 'Open gebruikers',
    },
    {
        href: '/website',
        icon: Globe,
        title: 'Website',
        desc: 'Beheer je publieke website, content en lead-formulieren.',
        cta: 'Open website',
    },
    {
        href: '/hulp',
        icon: HelpCircle,
        title: 'Help Center',
        desc: 'Artikelen, FAQ en support tickets — voor jou en je team.',
        cta: 'Open hulp',
    },
    {
        href: '/admin',
        icon: Building2,
        title: 'Platform Beheer',
        desc: 'Organisaties en klanten beheren (alleen voor admins).',
        cta: 'Open admin',
        alleenPlatform: true,
    },
    {
        href: '/instellingen/onderdelen',
        icon: ToggleRight,
        title: 'Onderdelen',
        desc: 'Zet onderdelen die je bedrijf niet gebruikt uit. Er gaat niets verloren.',
        cta: 'Onderdelen kiezen',
        alleenBedrijfsAdmin: true,
    },
];

export default function SysteemHubCards() {
    const { isAdmin } = useOrg();
    const isPlatformAdmin = useIsPlatformAdmin();
    /* Platform Beheer stond hier voor iedereen ("alleen voor admins" stond er
       alleen bij in tekst); Onderdelen alleen voor de Admin-rol van het bedrijf. */
    const kaarten = HUB_CARDS.filter(function (c) {
        if ('alleenPlatform' in c && c.alleenPlatform) return isPlatformAdmin;
        if ('alleenBedrijfsAdmin' in c && c.alleenBedrijfsAdmin) return isAdmin;
        return true;
    });
    return (
        <div
            style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 16,
                marginTop: 16,
            }}
        >
            {kaarten.map((card) => {
                const Icon = card.icon;
                return (
                    <Link
                        key={card.href}
                        href={card.href}
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 12,
                            padding: 20,
                            borderRadius: 'var(--radius-lg)',
                            border: '1px solid var(--border)',
                            background: 'var(--card)',
                            textDecoration: 'none',
                            color: 'var(--text)',
                            transition: 'border-color 120ms ease, transform 120ms ease',
                            minHeight: 160,
                        }}
                        className="hub-card"
                    >
                        <div
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                width: 40,
                                height: 40,
                                borderRadius: 'var(--radius-md)',
                                background: 'var(--brand-tint)',
                                color: 'var(--brand)',
                            }}
                        >
                            <Icon size={20} />
                        </div>
                        <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>{card.title}</div>
                            <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.4 }}>{card.desc}</div>
                        </div>
                        <div
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: 13,
                                fontWeight: 600,
                                color: 'var(--brand)',
                            }}
                        >
                            {card.cta}
                            <ArrowRight size={14} />
                        </div>
                    </Link>
                );
            })}
        </div>
    );
}
