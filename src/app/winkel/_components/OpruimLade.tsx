'use client';

/** Alles over de datum in één keer schoon tellen (rechter-lade). Rekenen doet lib/winkel/opruimen.ts. */
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import { afTeBoeken, opruimRijen, schoonZin } from '@/lib/winkel/opruimen';
import { telPakjesSchoon, type SchoonGeteld } from '../actions';
import type { Groep } from './DatumsClient';

const kort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', timeZone: 'Europe/Amsterdam' });

export default function OpruimLade({ groepen, onClose }: { groepen: Groep[]; onClose: () => void }) {
    const router = useRouter();
    const toast = useToast();
    /* De lijst van het moment van openen: tijdens het boeken verandert hij niet onder je handen. */
    const [rijen] = useState(() => opruimRijen(groepen));
    const [ligt, setLigt] = useState<Record<string, string>>({});
    const [klaar, setKlaar] = useState<SchoonGeteld | null>(null);
    const [bezig, setBezig] = useState(false);
    const uit = useMemo(() => afTeBoeken(rijen, ligt), [rijen, ligt]);
    const leeg = rijen.filter((r) => !(ligt[r.product_id] ?? '').trim()).length;

    async function boek() {
        if (!confirm(`${uit.ids.length} ${uit.ids.length === 1 ? 'pakje' : 'pakjes'} van de lijst halen? Dit kun je niet terugdraaien.`)) return;
        setBezig(true);
        try {
            const r = await telPakjesSchoon({ stukIds: uit.ids });
            if ('error' in r) { toast(r.error, 'error'); return; }
            setKlaar(r.data);
            router.refresh();
        } catch {
            toast('De verbinding viel weg. Open de lijst opnieuw om te zien of het gelukt is.', 'error');
            router.refresh();
            onClose();
        } finally { setBezig(false); }
    }

    if (klaar) return (
        <Drawer title="Schoon geteld" subtitle={schoonZin(klaar)} width={560} onClose={onClose} footer={<Button onClick={onClose}>Klaar</Button>}>
            {klaar.opnieuwTellen.length > 0 ? (
                <div style={{ display: 'grid', gap: 12 }}>
                    <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
                        Van {klaar.opnieuwTellen.length === 1 ? 'dit product' : 'deze producten'} houd je de voorraad bij. Dat getal is niet veranderd: tel ze opnieuw, dan klopt het weer.
                    </p>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.7 }}>{klaar.opnieuwTellen.map((p) => <li key={p.id}>{p.naam}</li>)}</ul>
                    <Link href="/voorraad/winkel/tellen" className="btn btn-brand" style={{ justifySelf: 'start', minHeight: 44 }}>Nu tellen</Link>
                </div>
            ) : <p style={{ margin: 0, fontSize: 14 }}>Je hoeft niets opnieuw te tellen.</p>}
        </Drawer>
    );

    return (
        <Drawer title="Oude pakjes schoon tellen" subtitle="Vul in hoeveel er echt nog ligt. De rest gaat eraf." width={560} onClose={onClose}
            footer={
                <>
                    <Button variant="ghost" disabled={bezig} onClick={onClose}>Annuleren</Button>
                    <Button loading={bezig} disabled={bezig || uit.ids.length === 0 || uit.meer.length > 0} onClick={() => void boek()}>{uit.ids.length === 1 ? 'Haal 1 pakje weg' : `Haal ${uit.ids.length} pakjes weg`}</Button>
                </>
            }>
            <div style={{ display: 'grid', gap: 12 }}>
                <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: 'var(--muted)' }}>
                    Een leeg vakje slaat het product over. Wat er nog ligt blijft in de lijst staan: dat gooi je daarna weg. Schoon tellen boekt geen derving, want niemand weet of een pakje verkocht of weggegooid is.
                </p>
                {leeg > 0 && <Button variant="ghost" style={{ justifySelf: 'start' }} disabled={bezig} onClick={() => setLigt((l) => ({ ...Object.fromEntries(rijen.map((r) => [r.product_id, '0'])), ...Object.fromEntries(Object.entries(l).filter(([, v]) => v.trim())) }))}>Van {leeg === rijen.length ? 'alles' : `de andere ${leeg}`} ligt er niets meer</Button>}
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
                                <input className="kf-input" inputMode="numeric" aria-label={`Hoeveel ${r.naam} ligt er nog`} value={ligt[r.product_id] ?? ''} disabled={bezig} onChange={(e) => setLigt((l) => ({ ...l, [r.product_id]: e.target.value }))} style={{ width: 72, minHeight: 44, fontSize: 16, textAlign: 'center' }} />
                            </label>
                        );
                    })}
                </div>
            </div>
        </Drawer>
    );
}
