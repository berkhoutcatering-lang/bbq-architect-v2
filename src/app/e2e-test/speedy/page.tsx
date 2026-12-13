/**
 * Test-only render-page voor het Speedy System.
 *
 * Het echte scherm leest uit de database achter een login. Hier staat de
 * startset met nep-id's en een dagplan voor vandaag (deels afgetikt), morgen
 * en dezelfde dag vorige week, om uiterlijk en
 * telefoonbreedte na te lopen. Geen auth, geen database (de knoppen doen
 * hier niets nuttigs). Gated achter NEXT_PUBLIC_E2E=1: zonder die env een 404.
 *
 * ?stand=vol (standaard) | leeg (nog geen startset)
 * ?tab=plan opent direct het dagplan
 */
import { notFound } from 'next/navigation';
import SpeedyClient from '@/app/winkel/speedy/_components/SpeedyClient';
import { START_BOUWSTENEN, START_GRONDSTOFFEN, START_PRODUCTEN } from '@/lib/speedy/startset';
import type { SpeedyData } from '@/lib/speedy/laden';
import { STANDAARD_REGELS } from '@/lib/speedy/rekenen';

export const dynamic = 'force-dynamic';

/** Amsterdamse datum (JJJJ-MM-DD) van nu plus een aantal dagen. */
function datumPlus(dagen: number): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(Date.now() + dagen * 86_400_000));
}

const nepId = (soort: string, i: number) => `00000000-0000-4000-8000-${soort}${String(i).padStart(12 - soort.length, '0')}`;

function nepData(): SpeedyData {
    /* Twee grondstoffen hangen aan de leverancierscatalogus: bij de kipdij is de prijs daar gestegen, de varkensnek staat gelijk. */
    const KOPPEL: Record<string, number> = { Kipdij: 101, 'Varkensnek zonder been': 102 };
    const grondstoffen = START_GRONDSTOFFEN.map((g, i) => ({ id: nepId('1', i), ...g, notitie: null, actief: true, supplier_product_id: KOPPEL[g.naam] ?? null }));
    const prijsVan = (naam: string) => grondstoffen.find((g) => g.naam === naam)?.prijs_per_kg_cents ?? 0;
    const leverancier: SpeedyData['leverancier'] = {
        101: { id: 101, naam: 'Kipdijfilet zonder vel, zak 2 kg', leverancier: 'Voorbeeld Groothandel', kiloprijs_cents: prijsVan('Kipdij') + 185, bijgewerkt: `${datumPlus(-1)}T08:00:00Z` },
        102: { id: 102, naam: 'Varkensnek zonder been, vacuüm', leverancier: 'Voorbeeld Groothandel', kiloprijs_cents: prijsVan('Varkensnek zonder been'), bijgewerkt: `${datumPlus(-1)}T08:00:00Z` },
    };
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
    const vandaag = datumPlus(0);
    const plan = [
        ...producten.slice(0, 12).map((p, i) => ({ id: nepId('4', i), datum: morgen, product_id: p.id, stuks: 10 + (i % 3) * 5, gemaakt: 0 })),
        /* Vandaag: één klaar, één half, de rest nog niet begonnen. */
        ...producten.slice(0, 5).map((p, i) => ({ id: nepId('7', i), datum: vandaag, product_id: p.id, stuks: 20 + i * 4, gemaakt: i === 0 ? 20 : i === 1 ? 10 : 0 })),
        /* Vorige week dezelfde dag als morgen: voor "Kopieer vorige week". */
        ...producten.slice(2, 8).map((p, i) => ({ id: nepId('8', i), datum: datumPlus(-6), product_id: p.id, stuks: 12 + i * 3, gemaakt: 12 + i * 3 })),
    ];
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
    return { grondstoffen, bouwstenen, producten, plan, artikelen, verkocht, verkochtVanaf: datumPlus(-6), regels: STANDAARD_REGELS, leverancier, ontbreekt: false };
}

export default async function SpeedyProefPagina({ searchParams }: { searchParams: Promise<{ stand?: string; tab?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { stand, tab } = await searchParams;
    const leeg = stand === 'leeg';
    const vandaag = datumPlus(0);
    const morgen = datumPlus(1);
    const data: SpeedyData = leeg ? { grondstoffen: [], bouwstenen: [], producten: [], plan: [], artikelen: [], verkocht: {}, verkochtVanaf: null, regels: STANDAARD_REGELS, leverancier: {}, ontbreekt: false } : nepData();
    return (
        <div style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <SpeedyClient data={data} vandaag={vandaag} morgen={morgen} startTab={tab} />
        </div>
    );
}
