'use client';

/** Het gesprek: links de kamer die het uitzoekt, rechts de draad, onderaan de vraagbalk. Alleen beeld. */
import Image from 'next/image';
import Berichten from '@/app/souschef/_components/Berichten';
import souschef from '@/app/souschef/_components/souschef.module.css';
import type { Bijlage, Bubbel } from '@/app/souschef/_lib/useSouschef';
import Button from '@/components/Button';
import Vraagbalk from '@/components/kantoor/Vraagbalk';
import { ruimte } from '@/lib/kantoor/ruimtes';
import { VOORBEELDVRAGEN, wieZoekt } from '@/lib/kantoor/wieZoekt';
import s from './gesprek.module.css';

export default function GesprekBeeld({ berichten, bezig, stuur }: { berichten: Bubbel[]; bezig: boolean; stuur: (tekst: string, bijlagen?: Bijlage[]) => void }) {
    const nu = berichten.at(-1);
    const wie = wieZoekt(berichten.findLast((b) => b.zoekt)?.zoekt);
    const kamer = wie?.kamer ?? ruimte('penthouse')!;
    const stand = bezig ? `${wieZoekt(nu?.zoekt)?.zoekt ?? 'Denkt na'}…` : wie ? 'Gaf het laatste antwoord' : 'Wacht op je vraag';
    const gesteld = new Set(berichten.filter((b) => b.rol === 'jij').map((b) => b.tekst));
    const over = VOORBEELDVRAGEN.filter((v) => !gesteld.has(v));
    const probeer = (
        <div className={s.probeer}>
            {over.map((v) => <Button key={v} variant="ghost" type="button" className={s.vraag} disabled={bezig} onClick={() => stuur(v)}>{v}</Button>)}
        </div>
    );
    return (
        <div className={s.gesprek} data-gesprek>
            <h1 className="sr-only">Gesprek met het kantoor</h1>
            <aside className={s.zij}>
                <div className={s.decor}><Image key={kamer.id} src={`/beeld/voordeur/${kamer.id}.webp`} alt="" width={720} height={480} unoptimized priority /></div>
                <p><strong>{kamer.naam}</strong>{stand}</p>
                {over.length > 0 && <><h2>Probeer ook</h2>{probeer}</>}
            </aside>
            <div className={s.midden}>
                <div className={`${souschef.ingebed} ${souschef.inKantoor} ${s.draad}`} aria-live="polite" aria-busy={bezig}>
                    <Berichten kantoor berichten={berichten} bezig={bezig} leeg={<div className={souschef.souschef}>Vraag maar, of geef iets af: een bon, een briefje of een pdf.</div>} />
                    {over.length > 0 && !bezig && <div className={s.smal}>{probeer}</div>}
                </div>
                <div className="vb-dok"><Vraagbalk bezig={bezig} onStuur={stuur} /></div>
            </div>
        </div>
    );
}
