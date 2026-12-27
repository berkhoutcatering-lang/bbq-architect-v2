'use client';

import { getal } from '@/lib/chef/rekenen';
import { Vink } from './deel';

export interface Weging { waarde: string; eenheid: 'g' | 'kg'; bak: boolean; tarra: string }
export const legeWeging = (bak = false): Weging => ({ waarde: '', eenheid: 'g', bak, tarra: '' });
/** Een gewicht, met of zonder bak. Met bak en zonder leeg bakgewicht blijft netto onbekend. */
export default function WeegVeld({ label, hulp, waarde: w, onZet }: { label: string; hulp?: string; waarde: Weging; onZet: (w: Weging) => void }) {
    const n = getal(w.waarde), t = getal(w.tarra);
    return (
        <div className="ch-weeg ch-breed">
            <label className="ch-veld"><span>{label}</span><input className="kf-input" inputMode="decimal" autoComplete="off" value={w.waarde} onChange={(e) => onZet({ ...w, waarde: e.target.value })} />{hulp && <small>{hulp}</small>}</label>
            <button type="button" className="ch-keuze" onClick={() => onZet({ ...w, eenheid: w.eenheid === 'g' ? 'kg' : 'g' })} aria-label={`Eenheid: ${w.eenheid === 'g' ? 'gram' : 'kilo'}. Tik om te wisselen.`}>{w.eenheid}</button>
            <div className="ch-weeg-extra">
                <Vink label="Met bak gewogen" aan={w.bak} onZet={(bak) => onZet({ ...w, bak })} />
                {w.bak && <label>Lege bak, gram <input className="kf-input" inputMode="decimal" autoComplete="off" value={w.tarra} onChange={(e) => onZet({ ...w, tarra: e.target.value })} /></label>}
                {w.bak && n !== null && (t === null ? <span>Zonder leeg bakgewicht blijft het gewicht van het eten onbekend.</span> : <span>Eten: {(n * (w.eenheid === 'kg' ? 1000 : 1) - t).toLocaleString('nl-NL')} g</span>)}
            </div>
        </div>
    );
}
export const alsInvoer = (w: Weging) => ({ waarde: w.waarde, eenheid: w.eenheid, bruto_netto: w.bak ? ('bruto' as const) : ('netto' as const), tarra: w.bak ? w.tarra : null });
