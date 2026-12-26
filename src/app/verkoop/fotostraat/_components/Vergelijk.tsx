'use client';

/** Voor en na over elkaar: schuif om te vergelijken, en kies welke het wordt. */
import { useState } from 'react';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import Button from '@/components/Button';
import { Melding } from '@/components/werkblad/Werkblad';
import type { Fotoregel, Keuze } from '@/lib/kantoor/fotostraat/gedeeld';

export default function Vergelijk({ foto, bezig, onKies, onSluit }: { foto: Fotoregel; bezig: Keuze | null; onKies: (k: Keuze) => void; onSluit: () => void }) {
    const [deel, setDeel] = useState(50);
    const [stuk, setStuk] = useState(false);
    const mist = stuk || !foto.voorUrl || !foto.naUrl;
    const knop = (k: Keuze, tekst: string, variant: 'brand' | 'ghost') => (
        <Button size="touch" variant={variant} loading={bezig === k} disabled={!!bezig || (mist && k !== 'geen')} onClick={() => onKies(k)}>{tekst}</Button>
    );
    return (
        <Drawer
            title={foto.product.naam}
            subtitle="Schuif over de foto om te vergelijken"
            onClose={onSluit}
            footer={<>{knop('na', 'Kies na', 'brand')}{knop('voor', 'Kies voor', 'ghost')}{knop('geen', 'Geen van beide', 'ghost')}</>}
        >
            {mist ? <Melding>De foto is niet te laden. Sluit dit venster en open het opnieuw.</Melding> : (
                <div className="fs-vergelijk" style={{ aspectRatio: `${foto.maat.b} / ${foto.maat.h}`, ['--deel' as string]: `${deel}%`, ['--breedte' as string]: foto.maat.b / foto.maat.h }}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- tijdelijke link uit de privé-opslag */}
                    <img src={foto.naUrl!} alt={`${foto.product.naam}, na de bewerking`} draggable={false} onError={() => setStuk(true)} />
                    {/* eslint-disable-next-line @next/next/no-img-element -- tijdelijke link uit de privé-opslag */}
                    <img className="fs-voor" src={foto.voorUrl!} alt={`${foto.product.naam}, zoals je hem maakte`} draggable={false} onError={() => setStuk(true)} />
                    <span className="fs-streep" aria-hidden="true" />
                    <span className="fs-tag" aria-hidden="true">Voor</span>
                    <span className="fs-tag fs-tag-na" aria-hidden="true">Na</span>
                    <input type="range" min={0} max={100} value={deel} onChange={(e) => setDeel(Number(e.target.value))} aria-label="Hoeveel je van de foto vóór de bewerking ziet" />
                </div>
            )}
            {foto.opmerkingen.map((o) => <p key={o} className="fs-uitleg">{o}</p>)}
        </Drawer>
    );
}
