'use client';

/** Ingrediënten waarvan niemand weet hoeveel er ligt. De app gokt geen aantal: tel ze, of vul zelf in wat je bestelt. */
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { Lijst } from '@/components/werkblad/Werkblad';
import type { KeukenZonderAantal } from '@/lib/dal/bestelvoorstel';
import { zetEigenAantalAction } from '../actions';

interface Props { regels: KeukenZonderAantal[]; leveranciers: { id: number; naam: string }[]; vakje: string | null }

function Regel({ r, leverancier, vakje }: { r: KeukenZonderAantal; leverancier: string; vakje: string | null }) {
    const router = useRouter(), toast = useToast();
    const [tekst, setTekst] = useState('');
    const [bezig, start] = useTransition();
    const aantal = Number(tekst.trim().replace(',', '.'));
    const zet = () => start(async () => {
        const uit = await zetEigenAantalAction({ inventory_id: r.inventory_id, aantal, vakje });
        if (uit.ok === false) toast(uit.error, 'error');
        router.refresh();
    });
    return (
        <form className="flex flex-wrap items-center gap-3" style={{ padding: '14px 18px', borderTop: '1px solid var(--border)' }} onSubmit={(e) => { e.preventDefault(); if (aantal > 0) zet(); }}>
            <div style={{ flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' }}>
                <div style={{ fontSize: 15, fontWeight: 600 }}>{r.naam}</div>
                <div style={{ fontSize: 14, color: 'var(--muted)', lineHeight: 1.45 }}>{r.uitleg} {leverancier}</div>
            </div>
            <label className="flex items-center gap-2" style={{ fontSize: 14, color: 'var(--muted)' }}>
                <input className="kf-input" style={{ width: 92, minHeight: 44, fontSize: 16 }} inputMode="decimal" value={tekst} onChange={(e) => setTekst(e.target.value)} aria-label={`Hoeveel ${r.unit} ${r.naam} bestel je?`} />
                {r.unit}
            </label>
            <Button type="submit" variant="ghost" loading={bezig} disabled={!(aantal > 0)} style={{ minHeight: 44 }}>Op de lijst</Button>
        </form>
    );
}

export default function ZonderAantal({ regels, leveranciers, vakje }: Props) {
    const naam = (id: number | null) => leveranciers.find((l) => l.id === id)?.naam;
    return (
        <div id="zonder-aantal" style={{ scrollMarginTop: 80, marginTop: 16 }}>
            <Lijst kop="Hier staat geen aantal bij" rechts={regels.length} voet={<Link href="/voorraad/nulmeting" className="btn btn-ghost" style={{ minHeight: 44 }}>Keuken tellen</Link>}>
                {regels.map((r) => <Regel key={r.inventory_id} r={r} leverancier={naam(r.leverancier_id) ? `Leverancier: ${naam(r.leverancier_id)}.` : 'Nog geen leverancier gekozen.'} vakje={vakje} />)}
            </Lijst>
        </div>
    );
}
