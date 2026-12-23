/**
 * Test-only: Toonbank → Ingetikt met verzonnen bonnen, zonder login of
 * database. Alleen met NEXT_PUBLIC_E2E=1, anders een 404.
 * ?stand=vol (standaard) | leeg | fout | geen-artikelen
 */
import { notFound } from 'next/navigation';
import IngetiktScherm from '@/app/verkoop/toonbank/ingetikt/IngetiktScherm';
import { geldigePeriode, telIngetikt, wekenTot, type KassaArtikelRij, type KassaRegelRij } from '@/lib/toonbank/ingetikt';

export const dynamic = 'force-dynamic';

const VANDAAG = '2026-01-14';
/** [prijs in centen, hoe vaak]; verzonnen. */
const PRIJZEN: [number, number][] = [[200, 14], [650, 11], [450, 9], [1250, 6], [325, 4], [900, 3], [1175, 2], [80, 1]];

function voorbeeldRegels(): KassaRegelRij[] {
    const dagen = ['2025-12-23', '2025-12-30', '2026-01-02', '2026-01-08', '2026-01-10', '2026-01-13'];
    const basis = { bonsoort: 'verkoop', status: 'afgerond', kanaal: 'winkel', soort: 'verkoop', aantal: 1, btw_pct: [9] };
    const uit: KassaRegelRij[] = PRIJZEN.flatMap(([cents, keer], p) => Array.from({ length: keer }, (_, i) => ({
        ...basis, bon_id: `o${p}-${i % 7}`, bedrijfsdag: dagen[(i + p) % dagen.length], naam: 'Open ingave', prijs_bron: 'open_prijs', artikel_id: null, stuk_cents: cents, bedrag_cents: cents,
    })));
    for (let i = 0; i < 32; i++) uit.push({ ...basis, bon_id: `s${i}`, bedrijfsdag: dagen[i % dagen.length], naam: 'Grillworst', prijs_bron: 'sticker', artikel_id: 'a', stuk_cents: 575, bedrag_cents: 575 });
    uit.push({ ...basis, bon_id: 'k', bedrijfsdag: '2026-01-10', naam: 'Kadobon 25 euro', prijs_bron: 'open_prijs', artikel_id: null, stuk_cents: 2500, bedrag_cents: 2500 });
    return uit;
}

const artikel = (naam: string, prijs_cents: number): KassaArtikelRij => ({ naam, prijs_cents, actief: true, kanalen: ['toonbank'], verkoop_per: 'stuk' });
const ARTIKELEN = [artikel('Mosterd met honing en dragon', 450), artikel('Borrelnoten gerookte paprika', 450), artikel('Zeezout', 450), artikel('Crackers', 450), artikel('Speciaalbier', 325)];

export default async function IngetiktProef({ searchParams }: { searchParams: Promise<{ stand?: string; periode?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    const periode = geldigePeriode(q.periode);
    const cijfers = q.stand === 'fout' ? null
        : telIngetikt(q.stand === 'leeg' ? [] : voorbeeldRegels(), q.stand === 'geen-artikelen' ? null : ARTIKELEN, wekenTot(VANDAAG, periode.weken), VANDAAG);
    return (
        <div style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <IngetiktScherm cijfers={cijfers} periode={periode.id} laatsteBon="2026-01-13T15:42:00Z" wachtend={q.stand === 'fout' ? null : q.stand === 'geen-artikelen' ? 2 : 0} teControleren={3} />
        </div>
    );
}
