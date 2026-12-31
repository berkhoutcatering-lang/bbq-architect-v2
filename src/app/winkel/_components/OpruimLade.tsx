'use client';

/** Alles over de datum in één keer schoon tellen (rechter-lade). Rekenen doet lib/winkel/opruimen.ts. */
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import { OPRUIM_NOTITIE, afTeBoeken, opruimRijen } from '@/lib/winkel/opruimen';
import { boekStukAf } from '../actions';
import type { Groep } from './DatumsClient';

const PER_KEER = 40;
const kort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });

export default function OpruimLade({ groepen, onClose }: { groepen: Groep[]; onClose: () => void }) {
    const router = useRouter();
    const toast = useToast();
    /* De lijst van het moment van openen: tijdens het boeken verandert hij niet onder je handen. */
    const [rijen] = useState(() => opruimRijen(groepen));
    const [ligt, setLigt] = useState<Record<string, string>>({});
    const [klaar, setKlaar] = useState<number | null>(null);
    const uit = useMemo(() => afTeBoeken(rijen, ligt), [rijen, ligt]);
    const leeg = rijen.filter((r) => !(ligt[r.product_id] ?? '').trim()).length;

    async function boek() {
        if (!confirm(`${uit.ids.length} ${uit.ids.length === 1 ? 'pakje' : 'pakjes'} afboeken? Dit kun je niet terugdraaien.`)) return;
        setKlaar(0);
        let gedaan = 0;
        try {
            for (let i = 0; i < uit.ids.length; i += PER_KEER) {
                const deel = uit.ids.slice(i, i + PER_KEER);
                const r = await boekStukAf({ stukIds: deel, wat: 'afgeschreven', notitie: OPRUIM_NOTITIE });
                if ('error' in r) { toast(`Na ${gedaan} pakjes ging het mis: ${r.error}`, 'error'); return; }
                gedaan += deel.length;
                setKlaar(gedaan);
            }
            toast(`${gedaan} ${gedaan === 1 ? 'pakje' : 'pakjes'} afgeboekt.`, 'success');
        } catch {
            toast(`Na ${gedaan} pakjes viel de verbinding weg. Open de lijst opnieuw voor de rest.`, 'error');
        } finally { setKlaar(null); router.refresh(); onClose(); }
    }

    return (
        <Drawer title="Oude pakjes schoon tellen" subtitle="Vul in hoeveel er echt nog ligt. De rest gaat eraf." width={560} onClose={onClose}
            footer={
                <>
                    <Button variant="ghost" disabled={klaar !== null} onClick={onClose}>Annuleren</Button>
                    <Button loading={klaar !== null} disabled={klaar !== null || uit.ids.length === 0 || uit.meer.length > 0} onClick={() => void boek()}>{klaar !== null ? `${klaar} van ${uit.ids.length}` : uit.ids.length === 1 ? 'Boek 1 pakje af' : `Boek ${uit.ids.length} pakjes af`}</Button>
                </>
            }>
            <div style={{ display: 'grid', gap: 12 }}>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: 'var(--muted)' }}>
                    Een leeg vakje slaat het product over. Wat er nog ligt blijft in de lijst staan: dat gooi je weg of stuur je naar de keuken.
                </p>
                {leeg > 0 && <Button variant="ghost" style={{ justifySelf: 'start' }} disabled={klaar !== null} onClick={() => setLigt((l) => ({ ...Object.fromEntries(rijen.map((r) => [r.product_id, '0'])), ...Object.fromEntries(Object.entries(l).filter(([, v]) => v.trim())) }))}>Van {leeg === rijen.length ? 'alles' : `de andere ${leeg}`} ligt er niets meer</Button>}
                <div>
                    {rijen.map((r) => {
                        const teVeel = uit.meer.includes(r.naam);
                        return (
                            <label key={r.product_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                                <span style={{ flex: 1, minWidth: 0 }}>
                                    <span style={{ display: 'block', fontSize: 14.5, fontWeight: 600 }}>{r.naam}</span>
                                    <span style={{ display: 'block', fontSize: 12.5, color: teVeel ? 'var(--status-danger-text)' : 'var(--muted)' }}>
                                        {teVeel ? `Er zijn er maar ${r.stukIds.length} bekend` : `${r.stukIds.length} over de datum, THT ${kort(r.oudste)}${r.nieuwste === r.oudste ? '' : ` t/m ${kort(r.nieuwste)}`}`}
                                    </span>
                                </span>
                                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>ligt er nog</span>
                                <input className="kf-input" inputMode="numeric" aria-label={`Hoeveel ${r.naam} ligt er nog`} value={ligt[r.product_id] ?? ''} disabled={klaar !== null} onChange={(e) => setLigt((l) => ({ ...l, [r.product_id]: e.target.value }))} style={{ width: 72, minHeight: 44, fontSize: 16, textAlign: 'center' }} />
                            </label>
                        );
                    })}
                </div>
            </div>
        </Drawer>
    );
}
