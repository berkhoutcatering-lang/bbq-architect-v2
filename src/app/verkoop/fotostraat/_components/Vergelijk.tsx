'use client';

/** Voor en na over elkaar: schuif om te vergelijken, en kies welke het wordt. */
import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import Button from '@/components/Button';
import { Melding } from '@/components/werkblad/Werkblad';
import { MAX_POGINGEN, type Fotoregel, type Keuze } from '@/lib/kantoor/fotostraat/gedeeld';

const nl = new Intl.ListFormat('nl-NL', { type: 'conjunction' });

/** Wat de AI deed of kan doen. De knop kost geld, dus dat staat erbij. */
function Kijker({ foto, kijkt, dicht, onSlim }: { foto: Fotoregel; kijkt: boolean; dicht: boolean; onSlim: () => void }) {
    const { ai } = foto;
    if (ai?.goedgekeurd) return (
        <>
            <p className="fs-uitleg">Bewerkt met AI en nagekeken door de Beeldkeurder.{ai.oordeel && ` ${ai.oordeel}`}</p>
            <p className="fs-uitleg">{foto.geschikt.length > 0 ? `Past in: ${nl.format(foto.geschikt)}.` : 'Past nog niet in een post, story, vierkant of banner. Houd bij de volgende foto meer ruimte rond het product.'}</p>
            {ai.advies && <p className="fs-uitleg">Tip voor de volgende foto: {ai.advies}</p>}
        </>
    );
    return (
        <>
            {ai && !kijkt && (
                <Melding>
                    De AI-versie is er niet gekomen{ai.reden ? `: ${ai.reden.replace(/[.]$/, '')}` : ''}. Je ziet de voorzichtige versie.{ai.advies && ` Tip: ${ai.advies}`}
                </Melding>
            )}
            {(ai?.pogingen ?? 0) < MAX_POGINGEN && (
                <>
                    <Button size="touch" variant="ghost" icon={<Sparkles size={16} />} loading={kijkt} disabled={dicht} onClick={onSlim}>{kijkt ? 'De AI bekijkt je foto…' : ai ? 'Nog één keer proberen' : 'Beter bewerken met AI'}</Button>
                    <p className="fs-uitleg fs-onder" role="status">{kijkt ? 'Laat dit scherm open tot de foto klaar is.' : 'Kost ongeveer 2 tot 4 cent. De AI kiest het licht; de software bewerkt.'}</p>
                </>
            )}
        </>
    );
}

export default function Vergelijk({ foto, bezig, kijkt, onKies, onSlim, onSluit }: { foto: Fotoregel; bezig: Keuze | null; kijkt: boolean; onKies: (k: Keuze) => void; onSlim: () => void; onSluit: () => void }) {
    const [deel, setDeel] = useState(50);
    const [stuk, setStuk] = useState(false);
    const mist = stuk || !foto.voorUrl || !foto.naUrl;
    const knop = (k: Keuze, tekst: string, variant: 'brand' | 'ghost') => (
        <Button size="touch" variant={variant} loading={bezig === k} disabled={!!bezig || kijkt || (mist && k !== 'geen')} onClick={() => onKies(k)}>{tekst}</Button>
    );
    return (
        <Drawer
            title={foto.product.naam}
            subtitle="Schuif over de foto om te vergelijken"
            onClose={() => { if (!kijkt) onSluit(); }}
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
            <Kijker foto={foto} kijkt={kijkt} dicht={!!bezig || mist} onSlim={onSlim} />
            {foto.opmerkingen.map((o) => <p key={o} className="fs-uitleg">{o}</p>)}
        </Drawer>
    );
}
