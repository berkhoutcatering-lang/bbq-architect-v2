/**
 * Test-only render-page voor Etiketten, met verzonnen producten. Geen auth,
 * geen database: bewaren geeft hier een melding. Gated achter NEXT_PUBLIC_E2E=1.
 *
 * ?stand=vol (standaard) | leeg (nog niets ingevuld) | uit (tabellen bestaan nog niet)
 * ?tab=ingekocht | zelf · ?product=p1 opent de lade
 */
import { notFound } from 'next/navigation';
import EtikettenClient from '@/app/winkel/etiketten/_components/EtikettenClient';
import type { Bouwsteen, EtiketData, EtiketProduct, Kaart } from '@/lib/etiket/gegevens';
import type { Onderdeel } from '@/lib/etiket/berekenen';

export const dynamic = 'force-dynamic';

const k = (id: string, naam: string, etiketnaam: string, over: Partial<Kaart> = {}): Kaart => ({
    id, naam, etiketnaam, ingredienten: null, bevat: [], kan_bevatten: [], bevestigd: true, bevestigd_at: '2027-01-01T09:00:00Z',
    leverancier: 'Voorbeeld Groothandel', artikelnummer: null, supplier_product_id: null, component_id: null, bron_soort: 'puur', bron_url: null, ...over,
});
const o = (naam: string, over: Partial<Onderdeel> = {}): Onderdeel => ({ naam, gram: null, kaart_id: null, component_id: null, ...over });
const p = (id: string, naam: string, over: Partial<EtiketProduct> = {}): EtiketProduct => ({ id, naam, opGewicht: true, ingredienten: [], allergenen: [], onderdelen: [], gezet: null, ...over });

const KAARTEN: Kaart[] = [
    k('k1', 'Varkensnek zonder been, vacuüm', 'varkensnek'),
    k('k2', 'Voorbeeld honing-mosterdsaus, emmer 2,5 kg', 'honing-mosterdsaus', { ingredienten: 'water, suiker, mosterdzaad, honing 4%, azijn, melkeiwit, zout', bevat: ['melk', 'mosterd'], bron_soort: 'productpagina', bron_url: 'https://voorbeeld.test/saus', artikelnummer: '100200' }),
    k('k3', 'Voorbeeld BBQ-saus smokey, fles 1 ltr', 'bbq-saus', { ingredienten: 'tomatenpuree, suiker, azijn, sojasaus (soja, tarwe), rookaroma', bevat: ['gluten', 'tarwe', 'soja'], kan_bevatten: ['selderij', 'mosterd'], bron_soort: 'verpakking', bevestigd: false, bevestigd_at: null }),
    k('k4', 'Zeezout fijn, zak 1 kg', 'zeezout'),
    k('k5', 'Paprikapoeder gerookt, bus 500 g', 'gerookt paprikapoeder'),
    k('k6', 'Mosterdpoeder, bus 400 g', 'mosterdpoeder', { bevat: ['mosterd'], bron_soort: 'verpakking' }),
    k('k7', 'Buikspek met zwoerd', 'buikspek'),
    k('k8', 'Boerensalade', 'boerensalade', { ingredienten: 'ei 40%, mayonaise (raapolie, eigeel, mosterd), zout', bevat: ['ei', 'mosterd'], bron_soort: 'leverancier' }),
];
const RUB: Onderdeel[] = [o('zeezout', { kaart_id: 'k4', gram: 200 }), o('gerookt paprikapoeder', { kaart_id: 'k5', gram: 150 }), o('mosterdpoeder', { kaart_id: 'k6', gram: 40 })];
const BOUWSTENEN: Bouwsteen[] = [
    { id: 1, naam: 'Huisrub', zelf: true, onderdelen: RUB, voorstel: [] },
    { id: 2, naam: 'Ranchsaus', zelf: true, onderdelen: [], voorstel: [{ naam: 'mayonaise', gram: 500 }, { naam: 'yoghurt', gram: 250 }, { naam: 'bieslook', gram: 20 }] },
    { id: 3, naam: 'Gebakken uien', zelf: false, onderdelen: [], voorstel: [] },
];
const SPEK = { ingredienten: ['buikspek', 'huisrub (zeezout, gerookt paprikapoeder, *mosterdpoeder*)'], allergenen: ['mosterd'] };
const PRODUCTEN: EtiketProduct[] = [
    p('p1', 'Procureur met honing-mosterdsaus', { allergenen: ['mosterd'], onderdelen: [o('varkensnek', { kaart_id: 'k1', gram: 900 }), o('honing-mosterdsaus', { kaart_id: 'k2', gram: 100 })] }),
    p('p2', 'Spareribs', { onderdelen: [o('varkensribben'), o('huisrub', { component_id: 1 }), o('bbq-saus', { kaart_id: 'k3' })] }),
    p('p3', 'Buikspek van de smoker', { ...SPEK, gezet: SPEK, onderdelen: [o('buikspek', { kaart_id: 'k7' }), o('huisrub', { component_id: 1 })] }),
    p('p4', 'Pulled pork', { onderdelen: [o('varkensnek', { kaart_id: 'k1' }), o('huisrub', { component_id: 1 })] }),
    p('p5', 'Oude kaas', { ingredienten: ['*melk*', 'zout', 'stremsel'], allergenen: ['melk'] }),
    p('p6', 'Gehaktballetjes'),
    p('p8', 'Boerensalade', { onderdelen: [o('boerensalade', { kaart_id: 'k8' })] }),
    p('p7', 'Mosterd, potje', { opGewicht: false }),
];

export default async function EtikettenTest({ searchParams }: { searchParams: Promise<{ stand?: string; tab?: string; product?: string }> }) {
    if (process.env.NEXT_PUBLIC_E2E !== '1') notFound();
    const { stand = 'vol', tab, product } = await searchParams;
    const data: EtiketData = stand === 'vol'
        ? { klaar: true, producten: PRODUCTEN, kaarten: KAARTEN, bouwstenen: BOUWSTENEN }
        : { klaar: stand !== 'uit', producten: PRODUCTEN.map((x) => ({ ...x, onderdelen: [], gezet: null })), kaarten: [], bouwstenen: BOUWSTENEN.map((b) => ({ ...b, onderdelen: [] })) };
    return <EtikettenClient data={data} openProductId={product ?? null} startTab={tab === 'ingekocht' || tab === 'zelf' ? tab : 'etiketten'} />;
}
