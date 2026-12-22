'use client';

/**
 * Lade: KvK, btw-nummer en IBAN van één leverancier. Hieraan herkent het
 * kantoor straks van wie een factuur komt; nooit aan de naam.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import '@/styles/menu-hub.css';
import Button from '@/components/Button';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import type { NummerFouten } from '@/lib/kantoor/leverancier';
import { bewaarNummers, leesNummers } from '../nummers';

export interface Velden { kvk: string; btw: string; iban: string }
interface Props { leverancierId: number; naam: string; onClose: () => void; onBewaard: () => void;
    /** Alleen voor de testpagina: vaste nummers en een nagespeelde opslag. */
    begin?: Velden; opslaan?: typeof bewaarNummers }

const VELDEN: { id: keyof Velden; label: string; hulp: string }[] = [
    { id: 'kvk', label: 'KvK-nummer', hulp: '8 cijfers. Buitenlandse leverancier: leeg laten.' },
    { id: 'btw', label: 'Btw-nummer', hulp: 'Neem het over zoals het op de factuur staat.' },
    { id: 'iban', label: 'Rekeningnummer (IBAN)', hulp: 'Neem het over van een factuur die je vertrouwt, nooit uit een mail over een nieuw nummer.' },
];

export default function NummersLade({ leverancierId, naam, onClose, onBewaard, begin, opslaan = bewaarNummers }: Props) {
    const [v, setV] = useState<Velden | null>(begin ?? null);
    const [fouten, setFouten] = useState<NummerFouten>({});
    const [vraag, setVraag] = useState<{ oud: string; nieuw: string } | null>(null);
    const [melding, setMelding] = useState<string | null>(null);
    const [bezig, setBezig] = useState(false);

    useEffect(() => {
        if (begin) return;
        let weg = false;
        leesNummers(leverancierId)
            .then((r) => { if (weg) return; if ('error' in r) setMelding(r.error); else setV({ kvk: r.data.kvk, btw: r.data.btw, iban: r.data.iban }); })
            .catch(() => { if (!weg) setMelding('Ik kan de gegevens nu niet lezen. Probeer het zo nog eens.'); });
        return () => { weg = true; };
    }, [leverancierId, begin]);

    async function bewaar(ibanVan?: string) {
        if (!v) return;
        setBezig(true); setMelding(null); setFouten({}); setVraag(null);
        const r = await opslaan({ id: leverancierId, ...v, ibanVan }).catch(() => ({ error: 'Geen verbinding. Kijk zo of het bewaard is.' }));
        setBezig(false);
        if ('data' in r) { onBewaard(); return; }
        if ('fouten' in r) setFouten(r.fouten);
        else if ('vraag' in r) setVraag(r.vraag);
        else setMelding(r.error);
    }

    return (
        <Drawer title={naam} onClose={onClose} width={460}
            footer={v && !vraag ? <Button form="nummers" type="submit" loading={bezig} style={{ width: '100%', minHeight: 48, justifyContent: 'center' }}>Bewaar</Button> : undefined}>
            <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--muted)' }}>Hieraan herkent het kantoor een factuur van deze leverancier. Eén nummer is genoeg, meer is zekerder.</p>
            {melding && <div role="alert" className="kf-banner" style={{ marginBottom: 14, display: 'flex', gap: 8 }}><AlertTriangle size={16} style={{ marginTop: 2, flex: '0 0 16px' }} /><span style={{ fontSize: 14 }}>{melding}</span></div>}
            {!v && !melding && <p style={{ color: 'var(--muted)' }}>Gegevens laden</p>}
            {v && (
                <form id="nummers" onSubmit={(e) => { e.preventDefault(); void bewaar(); }} style={{ display: 'grid', gap: 18 }}>
                    {VELDEN.map((f) => (
                        <div key={f.id}>
                            <label htmlFor={`nr-${f.id}`} style={{ display: 'block', fontWeight: 600, fontSize: 14, marginBottom: 6 }}>{f.label}</label>
                            <input id={`nr-${f.id}`} className="kf-input" value={v[f.id]} disabled={bezig || vraag !== null} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                                aria-invalid={Boolean(fouten[f.id])} aria-describedby={`nr-${f.id}-hulp`} inputMode={f.id === 'kvk' ? 'numeric' : undefined}
                                onChange={(e) => setV({ ...v, [f.id]: e.target.value })} style={{ width: '100%', minHeight: 46, fontSize: 16 }} />
                            <div id={`nr-${f.id}-hulp`} role={fouten[f.id] ? 'alert' : undefined} style={{ fontSize: 13, marginTop: 5, color: fouten[f.id] ? 'var(--danger, var(--warning))' : 'var(--muted)' }}>{fouten[f.id] ?? f.hulp}</div>
                        </div>
                    ))}
                </form>
            )}
            {vraag && (
                <div role="alert" className="kf-banner" style={{ marginTop: 18, display: 'block' }}>
                    <strong style={{ display: 'block', marginBottom: 6 }}>{vraag.nieuw ? 'Dit is een ander rekeningnummer' : 'Je haalt het rekeningnummer weg'}</strong>
                    <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>Nu: {vraag.oud}</div>
                    {vraag.nieuw && <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>Wordt: {vraag.nieuw}</div>}
                    {vraag.nieuw && <p style={{ fontSize: 14, margin: '8px 0 0' }}>Bel de leverancier op een nummer dat je al kende. Een nieuw rekeningnummer per mail is een bekende truc.</p>}
                    <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                        <Button type="button" variant="ghost" onClick={() => setVraag(null)}>Terug</Button>
                        <Button type="button" loading={bezig} onClick={() => void bewaar(vraag.oud)}>{vraag.nieuw ? 'Klopt, bewaar het nieuwe' : 'Klopt, haal weg'}</Button>
                    </div>
                </div>
            )}
        </Drawer>
    );
}
