/**
 * Test-only render-page voor het Speedy System.
 *
 * Het echte scherm leest uit de database achter een login. Hier staat de
 * startset met nep-id's en een dagplan voor morgen, om uiterlijk en
 * telefoonbreedte na te lopen. Geen auth, geen database (de knoppen doen
 * hier niets nuttigs). Gated achter NEXT_PUBLIC_E2E=1: zonder die env een 404.
 *
 * ?stand=vol (standaard) | leeg (nog geen startset)
 */
import { notFound } from 'next/navigation';
import SpeedyClient from '@/app/winkel/speedy/_components/SpeedyClient';
import { START_BOUWSTENEN, START_GRONDSTOFFEN, START_PRODUCTEN } from '@/lib/speedy/startset';
import type { SpeedyData } from '@/lib/speedy/laden';

export const dynamic = 'force-dynamic';

/** Amsterdamse datum (JJJJ-MM-DD) van nu plus een aantal dagen. */
function datumPlus(dagen: number): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(Date.now() + dagen * 86_400_000));
}

const nepId = (soort: string, i: number) => `00000000-0000-4000-8000-${soort}${String(i).padStart(12 - soort.length, '0')}`;

function nepData(): SpeedyData {
    const grondstoffen = START_GRONDSTOFFEN.map((g, i) => ({ id: nepId('1', i), ...g, notitie: null, actief: true }));
    const bouwstenen = START_BOUWSTENEN.map((b, i) => ({ id: nepId('2', i), ...b, notitie: b.notitie ?? null, actief: true }));
    const gId = new Map(grondstoffen.map((g) => [g.naam, g.id]));
    const bId = new Map(bouwstenen.map((b) => [b.naam, b.id]));
    const producten = START_PRODUCTEN.map((p, i) => ({
        id: nepId('3', i), naam: p.naam, tak: p.tak, status: (i % 5 === 4 ? 'test' : 'actief') as 'test' | 'actief',
        grondstof_id: gId.get(p.grondstof) ?? null, gram_rauw: p.gram_rauw, verpakking_cents: 5, prijs_incl_cents: p.prijs_incl_cents,
        btw_pct: 9, seconden_per_stuk: p.seconden, thuis_bereiden: p.thuis, notitie: null, bron: 'zelf' as const,
        artikel_id: i % 5 === 4 || i % 3 === 0 ? null : nepId('5', i),
        bouwstenen: p.bouwstenen.map((n) => ({ bouwsteen_id: bId.get(n)!, aantal: 1 })),
    }));
    const morgen = datumPlus(1);
    const plan = producten.slice(0, 12).map((p, i) => ({ id: nepId('4', i), datum: morgen, product_id: p.id, stuks: 10 + (i % 3) * 5, gemaakt: 0 }));
    /* De Toonbank: gekoppelde artikelen (één met een andere prijs), twee vrije, en wat er verkocht is. */
    const gekoppeld = producten.filter((p) => p.artikel_id).map((p, i) => ({
        id: p.artikel_id!, naam: p.naam, prijs_cents: i === 1 ? p.prijs_incl_cents + 20 : p.prijs_incl_cents, actief: true, opToonbank: true,
    }));
    const artikelen = [
        ...gekoppeld,
        { id: nepId('6', 1), naam: 'Katenvlinders, 4 stuks', prijs_cents: 900, actief: true, opToonbank: true },
        { id: nepId('6', 2), naam: 'Rundersaucijs', prijs_cents: 250, actief: true, opToonbank: false },
    ];
    const verkocht = Object.fromEntries(gekoppeld.map((a, i) => [a.id, (i * 7) % 23]));
    return { grondstoffen, bouwstenen, producten, plan, artikelen, verkocht, verkochtVanaf: datumPlus(-6), ontbreekt: false };
}

export default async function SpeedyProefPagina({ searchParams }: { searchParams: Promise<{ stand?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const leeg = (await searchParams).stand === 'leeg';
    const vandaag = datumPlus(0);
    const morgen = datumPlus(1);
    const data = leeg ? { grondstoffen: [], bouwstenen: [], producten: [], plan: [], artikelen: [], verkocht: {}, verkochtVanaf: null, ontbreekt: false } : nepData();
    return (
        <div style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <SpeedyClient data={data} vandaag={vandaag} morgen={morgen} />
        </div>
    );
}
