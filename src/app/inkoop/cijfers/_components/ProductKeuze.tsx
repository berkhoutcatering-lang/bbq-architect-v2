'use client';

import { useId, useMemo, useRef, useState } from 'react';
import type { InkoopProduct } from '@/lib/inkoop/bonregels';
import { zoekProducten } from '@/lib/inkoop/zoekProduct';
import { bedrag } from './tekst';

/** Een product zoeken en kiezen. Typen, pijltjes en Enter, of aantikken. De prijs erbij houdt gelijke namen uit elkaar. */
export default function ProductKeuze({ producten, gekozen = '', label, onKies }: { producten: InkoopProduct[]; gekozen?: string; label: string; onKies: (id: string) => void }) {
    const id = useId();
    const lijst = useRef<HTMLUListElement>(null);
    const [tekst, setTekst] = useState('');
    const [open, setOpen] = useState(false);
    const [plek, setPlek] = useState(0);
    const huidig = producten.find((p) => p.id === gekozen);
    const { rijen, meer } = useMemo(() => (open ? zoekProducten(producten, tekst) : { rijen: [], meer: 0 }), [open, producten, tekst]);

    const dicht = () => { setOpen(false); setTekst(''); };
    const kies = (p: InkoopProduct | undefined) => { if (!p) return; dicht(); onKies(p.id); };
    const naar = (n: number) => { setPlek(n); lijst.current?.children[n]?.scrollIntoView({ block: 'nearest' }); };

    return (
        <div className="ik-zoek">
            <input className="kf-input" type="text" role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={open} aria-controls={id} aria-activedescendant={open && rijen[plek] ? `${id}-${plek}` : undefined}
                autoComplete="off" placeholder={open && huidig ? huidig.naam : 'Zoek product'} value={open ? tekst : huidig?.naam ?? ''}
                onFocus={() => { setOpen(true); setPlek(0); }} onClick={() => setOpen(true)} onBlur={dicht}
                onChange={(e) => { setTekst(e.target.value); setOpen(true); setPlek(0); }}
                onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') { e.preventDefault(); if (open) naar(Math.min(rijen.length - 1, plek + 1)); else setOpen(true); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); naar(Math.max(0, plek - 1)); }
                    else if (e.key === 'Enter' && open) { e.preventDefault(); kies(rijen[plek]); }
                    else if (e.key === 'Escape' && open) { e.stopPropagation(); dicht(); }
                }} />
            {open && (
                /* Vasthouden op muis-omlaag: anders sluit het veld voordat je keuze aankomt. */
                <ul ref={lijst} id={id} role="listbox" aria-label={label} onMouseDown={(e) => e.preventDefault()}>
                    {rijen.map((p, i) => (
                        <li key={p.id} id={`${id}-${i}`} role="option" aria-selected={i === plek} onClick={() => kies(p)}>
                            <span>{p.naam}</span>
                            <span>{p.winkelprijs_incl_cents ? bedrag(p.winkelprijs_incl_cents) : 'geen prijs'}</span>
                        </li>
                    ))}
                    {(rijen.length === 0 || meer > 0) && <li className="ik-zoek-voet" role="presentation">{rijen.length === 0 ? 'Geen product gevonden' : `Nog ${meer}. Typ verder om te zoeken.`}</li>}
                </ul>
            )}
        </div>
    );
}
