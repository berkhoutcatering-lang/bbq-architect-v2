/**
 * Test-only: Toonbank → Ingetikt met verzonnen bonnen, zonder login of
 * database. Alleen met NEXT_PUBLIC_E2E=1, anders een 404.
 * ?stand=vol (standaard) | meten-uit | leeg | fout | geen-artikelen
 */
import { notFound } from 'next/navigation';
import { telErvoor } from '@/lib/toonbank/ingetiktErvoor';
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

/** Verzonnen meetregels van stap K1. */
function voorbeeldMeten(): unknown[] {
    const basis = { app_versie: '0.1.0+proef', online: true, bon_id: null };
    const uit: unknown[] = [];
    const erbij = (soort: string, gegevens: object) => uit.push({ ...basis, soort, gegevens, meet_id: `5b000000-0000-4000-8000-${String(uit.length).padStart(12, '0')}`, moment: new Date(Date.UTC(2026, 0, 13, 9, uit.length)).toISOString() });
    const scan = (uitslag: string, code: string, keer: number) => { for (let i = 0; i < keer; i++) erbij('scan', { uitslag, bron: 'scanner', code, lengte: 13, duur_ms: 60, langste_pauze_ms: 8, verwerk_ms: 90, reden: null, rest_in_zoekveld: false, artikel_id: null }); };
    const zoek = (woord: string, keer: number) => { for (let i = 0; i < keer; i++) erbij('zoek', { woord, treffers: 0, uitslag: 'open_ingave', artikel_id: null, duur_ms: 4000 }); };
    const open = (ervoor: [string, string][], keer: number) => { for (let i = 0; i < keer; i++) erbij('open_ingave', { stuk_cents: 450, aantal: 1, duur_ms: 3000, catalogus_versie: 1, ervoor: ervoor.map(([soort, uitslag]) => ({ soort, uitslag, seconden_ervoor: 9, wat: null })) }); };
    scan('op_bon', '8712345678906', 34); scan('onbekend', '5410702001234', 7); scan('onbekend', '8710000000017', 3); scan('afgebroken', '87123', 4);
    zoek('jonker', 5); zoek('tank7', 3); zoek('hooibloem', 1);
    open([['scan', 'onbekend']], 11); open([['zoek', 'geen_treffer']], 9); open([['zoek', 'niet_gekozen']], 4); open([], 18);
    return uit;
}

export default async function IngetiktProef({ searchParams }: { searchParams: Promise<{ stand?: string; periode?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const q = await searchParams;
    const periode = geldigePeriode(q.periode);
    const cijfers = q.stand === 'fout' ? null
        : telIngetikt(q.stand === 'leeg' ? [] : voorbeeldRegels(), q.stand === 'geen-artikelen' ? null : ARTIKELEN, wekenTot(VANDAAG, periode.weken), VANDAAG);
    return (
        <div style={{ background: 'var(--bg)', color: 'var(--text)', minHeight: '100vh' }}>
            <IngetiktScherm cijfers={cijfers} periode={periode.id} laatsteBon="2026-01-13T15:42:00Z" wachtend={q.stand === 'fout' ? null : q.stand === 'geen-artikelen' ? 2 : 0} teControleren={3} scannen={{ zonderCode: 42, metCode: 61, nietOpKassa: 7 }} ervoor={{ aan: q.stand !== 'meten-uit', cijfers: q.stand === 'fout' ? null : telErvoor(q.stand === 'vol' || !q.stand ? voorbeeldMeten() : []) }} />
        </div>
    );
}
