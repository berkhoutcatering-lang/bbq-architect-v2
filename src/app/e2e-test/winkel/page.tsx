/**
 * Test-only render-page voor het winkeloverzicht in blokken.
 *
 * Het echte scherm leest uit de database achter een login. Hier staat hetzelfde
 * overzicht met vaste nepcijfers, om uiterlijk en telefoonbreedte na te lopen.
 * Geen auth, geen database. Gated achter NEXT_PUBLIC_E2E=1: zonder die env een 404.
 *
 * ?stand=vol (standaard) | rustig (niets te doen, geen verkoop)
 */
import { notFound } from 'next/navigation';
import OverzichtClient from '@/app/winkel/_components/OverzichtClient';
import type { AfdelingTegel } from '@/lib/winkel/afdelingen';

export const dynamic = 'force-dynamic';

const afd = (id: string, naam: string, producten: number, omzet: number, vorige: number, trend: AfdelingTegel['trend'], over = 0, bijna = 0): AfdelingTegel =>
    ({ afdeling: { id, code: id, naam, volgorde: Number(id) }, producten, omzet7_cents: omzet, omzetVorige7_cents: vorige, verkocht7: Math.round(omzet / 450), trend, over, bijna });

const TEGELS: AfdelingTegel[] = [
    afd('1', 'Vlees', 42, 148_250, 121_000, 'op', 0, 2),
    afd('2', 'Kazen', 31, 86_400, 90_100, 'neer', 1, 0),
    afd('3', 'Bier', 58, 52_300, 52_300, 'gelijk'),
    afd('4', 'Nootjes', 12, 0, 0, null),
];

export default async function WinkelProefPagina({ searchParams }: { searchParams: Promise<{ stand?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const rustig = (await searchParams).stand === 'rustig';
    return (
        <div style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <OverzichtClient
                webshop={{ cents: 86_970, aantal: 9 }}
                toonbank={rustig ? { cents: 0, aantal: 0 } : { cents: 321_501, aantal: 111 }}
                tegels={rustig ? TEGELS.map((t) => ({ ...t, over: 0, bijna: 0, omzet7_cents: 0, omzetVorige7_cents: 0, trend: null })) : TEGELS}
                heeftWinkel
                plekkenOntbreken={false}
                zonderPlek={rustig ? 0 : 3}
                nietGeteld={rustig ? 0 : 14}
                zonderCode={rustig ? 0 : 5}
                nietsGeteld={false}
                urgent={rustig ? { over: 0, bijna: 0 } : { over: 1, bijna: 2 }}
                thtProducten={{ over: 0, bijna: 0 }}
                pakketOmzet7_cents={rustig ? 0 : 34_500}
                heeftVerkoop={!rustig}
            />
        </div>
    );
}
