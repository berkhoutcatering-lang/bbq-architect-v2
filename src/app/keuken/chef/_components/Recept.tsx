import type { ReactNode } from 'react';
import { leesReden, opschalen, perFase } from '@/lib/chef/recepten';
import { gram } from '@/lib/chef/tonen';
import { ONTBREEKT, type Stap, type Versieregel } from '@/lib/chef/types';

/** Het recept per fase, met gram per kilo en desgewenst omgerekend naar een ander gewicht. */
export function ReceptTabel({ regels, basis, naar = null, onRegel }: { regels: Versieregel[]; basis: number | null; naar?: number | null; onRegel?: (r: Versieregel) => void }) {
    const deel = perFase(regels), ongelezen = regels.filter((r) => !r.etiket_gelezen).length;
    return <>
        <table className="ch-tabel ch-recept">
            <thead><tr><th>Wat</th><th className="ch-getal">Per kilo</th><th className="ch-getal">{naar && naar !== basis ? `Voor ${kilo(naar)}` : basis ? `Voor ${kilo(basis)}` : 'Hoeveel'}</th></tr></thead>
            {deel.map((d, i) => <tbody key={d.fase ?? i}>
                {d.fase && <tr className="ch-fase"><th colSpan={3} scope="rowgroup">{d.fase}</th></tr>}
                {d.regels.map((r) => {
                    const s = opschalen(r, basis, naar);
                    const naam: ReactNode = <>{r.naam}{r.functie && <span className="ch-stil ch-taak">{r.functie}</span>}</>;
                    return <tr key={r.id}><td>{onRegel ? <button type="button" className="ch-regel" onClick={() => onRegel(r)}>{naam}</button> : naam}</td>
                        <td className="ch-getal ch-stil">{s.perKilo === null ? '—' : gram(s.perKilo)}</td>
                        <td className="ch-getal">{s.gram !== null ? gram(s.gram) : s.vast !== null ? <>{gram(s.vast)}<span className="ch-stil ch-taak">bij {kilo(basis)}, zelf bepalen</span></> : r.ontbreekt ? ONTBREEKT[r.ontbreekt] : '—'}</td></tr>;
                })}
            </tbody>)}
        </table>
        {ongelezen > 0 && <p className="ch-stil">{ongelezen === regels.length ? 'Van geen enkel ingrediënt is het etiket al gelezen.' : `Van ${ongelezen} van de ${regels.length} ingrediënten is het etiket nog niet gelezen.`}</p>}
    </>;
}
export const kilo = (g: number | null) => (g === null ? '—' : g < 1000 ? gram(g) : `${(g / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 3 })} kg`);

export function Werkwijze({ stappen }: { stappen: Stap[] }) {
    if (stappen.length === 0) return null;
    return <ol className="ch-stappen">{stappen.map((s, i) => <li key={i}>{s.tekst}
        {(s.apparaat || s.stand) && <div className="ch-stil">{[s.apparaat, s.stand].filter(Boolean).join(' · ')}</div>}
        {s.klaar_als && <div><b>Klaar als:</b> {s.klaar_als}</div>}</li>)}</ol>;
}

export function Toelichting({ reden }: { reden: string | null }) {
    const { notities } = leesReden(reden);
    if (notities.length === 0) return null;
    return <dl className="ch-notities">{notities.map((n, i) => <div key={i}><dt>{n.kop}</dt><dd>{n.tekst}</dd></div>)}</dl>;
}
