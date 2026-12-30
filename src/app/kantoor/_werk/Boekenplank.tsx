/** Jouw regels, per onderwerp een blok. De regels zelf staan in lib/kantoor/hotel/bibliotheek.ts. */
import { Lijst } from '@/components/werkblad/Werkblad';
import { BIBLIOTHEEK } from '@/lib/kantoor/hotel/bibliotheek';
import s from './werk.module.css';

export default function Boekenplank() {
    return (
        <div className={s.planken}>
            {BIBLIOTHEEK.map((p) => <Lijst key={p.titel} kop={p.titel}><ul className={s.regels}>{p.regels.map((r) => <li key={r}>{r}</li>)}</ul></Lijst>)}
        </div>
    );
}
