'use client';

/** Lade: eerst het product kiezen, dan een of meer foto's. */
import { useMemo, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import Button from '@/components/Button';
import { Lijst, Melding, Rij, Werkbalk } from '@/components/werkblad/Werkblad';
import type { Productkeuze } from '@/lib/kantoor/fotostraat/gedeeld';
import { stuurFoto } from './uploaden';

const TOON = 40;
const euro = (cents: number) => new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(cents / 100);
const zin = (p: Productkeuze) => [p.type, p.prijsCents === null ? 'geen prijs' : euro(p.prijsCents), p.voorraad === null ? 'voorraad onbekend' : `voorraad ${String(p.voorraad).replace('.', ',')}`].filter(Boolean).join(' · ');
const kaal = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function NieuweFoto({ producten, onSluit, onKlaar }: { producten: Productkeuze[]; onSluit: () => void; onKlaar: (ids: string[]) => void }) {
    const [zoek, setZoek] = useState('');
    const [product, setProduct] = useState<Productkeuze | null>(null);
    const [stap, setStap] = useState<string | null>(null);
    const [fouten, setFouten] = useState<string[]>([]);
    const kies = useRef<HTMLInputElement>(null);
    const gevonden = useMemo(() => {
        const woorden = kaal(zoek).split(/\s+/).filter(Boolean);
        return producten.filter((p) => woorden.every((w) => kaal(p.naam).includes(w)));
    }, [producten, zoek]);

    async function stuur(lijst: File[]) {
        if (!product || lijst.length === 0) return;
        const ids: string[] = [], mis: string[] = [];
        setFouten([]);
        for (const [i, f] of lijst.entries()) {
            const nr = lijst.length > 1 ? ` (${i + 1} van ${lijst.length})` : '';
            try { ids.push(await stuurFoto(f, product.id, (t) => setStap(`${t}${nr}`))); }
            catch (e) { mis.push(`${f.name}: ${e instanceof Error ? e.message : 'mislukt'}`); }
        }
        setStap(null);
        setFouten(mis);
        if (ids.length > 0) onKlaar(ids);
        if (mis.length === 0) onSluit();
    }

    return (
        <Drawer
            title={product ? product.naam : 'Van welk product is de foto?'}
            subtitle={product ? zin(product) : undefined}
            onClose={() => { if (!stap) onSluit(); }}
            footer={product ? (
                <>
                    <Button size="touch" icon={<ImagePlus size={16} />} loading={!!stap} onClick={() => kies.current?.click()}>{stap ?? 'Kies foto’s'}</Button>
                    <Button size="touch" variant="ghost" disabled={!!stap} onClick={() => setProduct(null)}>Ander product</Button>
                </>
            ) : undefined}
        >
            {fouten.map((f) => <Melding key={f}>{f}</Melding>)}
            {product ? (
                <>
                    <p className="fs-uitleg">Maak of kies foto’s van alleen dit product. Zorg dat het hele product erop staat, met wat ruimte eromheen.</p>
                    <p className="fs-uitleg" role="status">{stap ? 'Laat dit scherm open tot de foto klaar is.' : 'Je origineel blijft altijd bewaard.'}</p>
                    <input ref={kies} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple hidden
                        aria-label="Foto’s kiezen"
                        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void stuur(f); }} />
                </>
            ) : (
                <>
                    <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek een product…" />
                    <Lijst voet={gevonden.length > TOON ? `Eerste ${TOON} van ${gevonden.length}. Typ een deel van de naam.` : undefined}>
                        {gevonden.slice(0, TOON).map((p) => <Rij key={p.id} titel={p.naam} sub={zin(p)} onClick={() => setProduct(p)} />)}
                        {gevonden.length === 0 && <Rij titel="Niets gevonden" sub="Alleen producten die in de winkel staan zijn te kiezen." />}
                    </Lijst>
                </>
            )}
        </Drawer>
    );
}
