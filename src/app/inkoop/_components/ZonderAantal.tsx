'use client';

/** Ingrediënten waarvan niemand weet hoeveel er ligt. De app gokt geen aantal: tel ze, of vul zelf in wat je bestelt. */
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { Lijst } from '@/components/werkblad/Werkblad';
import type { KeukenZonderAantal } from '@/lib/dal/bestelvoorstel';
import { zetEigenAantallenAction } from '../actions';

interface Props { regels: KeukenZonderAantal[]; leveranciers: { id: number; naam: string }[]; vakje: string | null }

const getal = (t: string | undefined) => Number((t ?? '').trim().replace(',', '.'));

/** Vult alleen de lege vakken, en alleen in beeld: er staat pas iets op de lijst als hij daarna drukt. */
export function overalIngevuld(regels: KeukenZonderAantal[], tekst: Record<number, string>): Record<number, string> {
    return Object.fromEntries(regels.map((r) => [r.inventory_id, tekst[r.inventory_id]?.trim() ? tekst[r.inventory_id] : String(r.hooguit_nodig).replace('.', ',')]));
}

export default function ZonderAantal({ regels, leveranciers, vakje }: Props) {
    const router = useRouter(), toast = useToast();
    const [tekst, setTekst] = useState<Record<number, string>>({});
    /** Welke knop er loopt: een product, of alles tegelijk. */
    const [loopt, setLoopt] = useState<number | 'alles' | null>(null);
    const [bezig, start] = useTransition();
    const naam = (id: number | null) => leveranciers.find((l) => l.id === id)?.naam;
    const ingevuld = regels.filter((r) => getal(tekst[r.inventory_id]) > 0);

    const zet = (welke: KeukenZonderAantal[], knop: number | 'alles') => {
        setLoopt(knop);
        start(async () => {
            const uit = await zetEigenAantallenAction({ regels: welke.map((r) => ({ inventory_id: r.inventory_id, aantal: getal(tekst[r.inventory_id]) })), vakje })
                .catch(() => ({ ok: false as const, error: 'Dat lukte niet. Kijk of je internet hebt.' }));
            if (uit.ok === false) toast(uit.error, 'error');
            router.refresh();
        });
    };
    const vulIn = () => setTekst((t) => overalIngevuld(regels, t));

    return (
        <div id="zonder-aantal" style={{ scrollMarginTop: 80, marginTop: 16 }}>
            <Lijst kop="Hier staat geen aantal bij" rechts={regels.length} voet={<Link href="/voorraad/nulmeting" className="btn btn-ghost" style={{ minHeight: 44 }}>Keuken tellen</Link>}>
                {regels.length > 1 && (
                    <div className="flex flex-wrap items-center gap-3" style={{ padding: '14px 18px' }}>
                        <p style={{ flex: '1 1 220px', margin: 0, fontSize: 14, color: 'var(--muted)', lineHeight: 1.45 }}>
                            Je kunt overal invullen wat er in totaal nodig is. Wat er nog ligt, is daar niet af. Haal dat er zelf af voor je het op de lijst zet.
                        </p>
                        <Button variant="ghost" disabled={bezig} onClick={vulIn} style={{ minHeight: 44 }}>Vul overal in wat nodig is</Button>
                        <Button variant="ghost" loading={bezig && loopt === 'alles'} disabled={bezig || !ingevuld.length} onClick={() => zet(ingevuld, 'alles')} style={{ minHeight: 44 }}>Zet alles wat ingevuld is op de lijst</Button>
                    </div>
                )}
                {regels.map((r) => {
                    const id = r.inventory_id, mag = getal(tekst[id]) > 0 && !bezig;
                    return (
                        <form key={id} className="flex flex-wrap items-center gap-3" style={{ padding: '14px 18px', borderTop: '1px solid var(--border)' }} onSubmit={(e) => { e.preventDefault(); if (mag) zet([r], id); }}>
                            <div style={{ flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' }}>
                                <div style={{ fontSize: 15, fontWeight: 600 }}>{r.naam}</div>
                                <div style={{ fontSize: 14, color: 'var(--muted)', lineHeight: 1.45 }}>{r.uitleg} {naam(r.leverancier_id) ? `Leverancier: ${naam(r.leverancier_id)}.` : 'Nog geen leverancier gekozen.'}</div>
                            </div>
                            <label className="flex items-center gap-2" style={{ fontSize: 14, color: 'var(--muted)' }}>
                                <input className="kf-input" style={{ width: 92, minHeight: 44, fontSize: 16 }} inputMode="decimal" value={tekst[id] ?? ''} onChange={(e) => { const v = e.target.value; setTekst((t) => ({ ...t, [id]: v })); }} aria-label={`Hoeveel ${r.unit} ${r.naam} bestel je?`} />
                                {r.unit}
                            </label>
                            <Button type="submit" variant="ghost" loading={bezig && loopt === id} disabled={!mag} style={{ minHeight: 44 }}>Op de lijst</Button>
                        </form>
                    );
                })}
            </Lijst>
        </div>
    );
}
