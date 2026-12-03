'use client';
import type { Weergave } from '@/lib/souschef/weergave';
import { useSouschef } from '../_lib/useSouschef';
import Berichten from './Berichten';
import Invoer from './Invoer';
import Strook, { type StrookGetallen } from './Strook';
import s from './souschef.module.css';

const VOORBEELDEN = [
    'Wat is de omzet vandaag?',
    'Receptuur pulled pork',
    'Wat moet er morgen gesneden worden?',
    'Herinner me vanavond aan de bestelling bij Veerbeek',
];

export default function Souschef({ datum, groet, strook, begin }: { datum: string; groet: string; strook: StrookGetallen; begin: Weergave[] }) {
    const { berichten, bezig, stuur } = useSouschef({ berichten: begin });
    const vraag = (t: string) => { void stuur(t); };

    const leeg = (
        <div className={s.leeg}>
            <div className={s.groet}>{groet}.</div>
            <div className={s.groetSub}>
                Vandaag {strook.ophalen === 1 ? 'haalt 1 klant' : `halen ${strook.ophalen} klanten`} op en {strook.teDoen === 1 ? 'staat er 1 ding' : `staan er ${strook.teDoen} dingen`} te doen.
                Vraag alles: omzet, recepten, bestellingen, de agenda. Of stuur een foto van een briefje.
            </div>
            <div className={s.voorbeelden}>
                {VOORBEELDEN.map((v) => <button key={v} type="button" className={s.voorbeeld} onClick={() => vraag(v)}>{v}</button>)}
            </div>
        </div>
    );

    return (
        <div className={s.app}>
            <div className={s.kop}>
                <div className={s.logo}>H</div>
                <div>
                    <div className={s.kopNaam}>Souschef</div>
                    <div className={s.kopSub}>Hop &amp; Bites</div>
                </div>
                <div className={s.kopDatum}>{datum}</div>
            </div>
            <Strook getallen={strook} onVraag={vraag} />
            <Berichten berichten={berichten} bezig={bezig} leeg={leeg} />
            <Invoer bezig={bezig} onStuur={(t, f) => { void stuur(t, f); }} />
        </div>
    );
}
