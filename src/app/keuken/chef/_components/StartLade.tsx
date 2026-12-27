'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import SlideOverPanel from '@/components/SlideOverPanel';
import type { Versie } from '@/lib/chef/types';
import { bewaarMeting, startRun } from '../actions';
import { KiesVeld, nieuweSleutel, useBewaar, useKlok, Veld, Vink } from './deel';
import type { Keuze } from './ProductLade';
import WeegVeld, { alsInvoer, legeWeging } from './WeegVeld';

const vandaag = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date());

export default function StartLade({ versie, materieel, onSluit }: { versie: Versie; materieel: Keuze[]; onSluit: () => void }) {
    const router = useRouter();
    const { bewaar, bezig } = useBewaar();
    const klok = useKlok();
    const [sleutels] = useState(() => ({ run: nieuweSleutel(), rauw: nieuweSleutel() }));
    const [v, zet] = useState({ dag: vandaag(), materieel: '', apparaat: '', stand: '', positie: '', belading: '', partij: '', oefening: false });
    const [rauw, setRauw] = useState(legeWeging());
    const op = (k: keyof typeof v) => (e: { target: { value: string } }) => zet({ ...v, [k]: e.target.value });
    return (
        <SlideOverPanel isOpen onClose={onSluit} title="Start partij" subtitle={`Versie ${versie.nummer}`}>
            <form className="ch-form" onFocus={klok.raak} onSubmit={async (e) => {
                e.preventDefault();
                const naam = v.materieel ? materieel.find((m) => m.id === v.materieel)?.naam ?? null : v.apparaat;
                const uit = await bewaar(async () => {
                    const run = await startRun({ versie_id: versie.id, dag: v.dag, is_fictief: v.oefening, materieel_id: v.materieel ? Number(v.materieel) : null, apparaat: naam, stand: v.stand, positie: v.positie, belading: v.belading, grondstof_partij: v.partij, sleutel: sleutels.run });
                    if ('error' in run || !rauw.waarde.trim()) return run;
                    const m = await bewaarMeting({ run_id: run.data.id, moment: 'rauw_in', ...alsInvoer(rauw), seconden: klok.stop(), sleutel: sleutels.rauw });
                    return 'error' in m ? m : run;
                }, 'Partij gestart');
                if (uit) router.push(`/keuken/chef/partij/${uit.data.id}`);
            }}>
                <WeegVeld label="Rauw, klaar voor de oven" hulp="Mag ook straks." waarde={rauw} onZet={setRauw} />
                <Veld label="Partij van de slager" hulp="Nummer op de doos of het etiket." value={v.partij} onChange={op('partij')} />
                <Veld label="Dag" type="date" value={v.dag} onChange={op('dag')} required />
                <KiesVeld label="Apparaat" value={v.materieel} onChange={op('materieel')}><option value="">Staat er niet bij</option>{materieel.map((m) => <option key={m.id} value={m.id}>{m.naam}</option>)}</KiesVeld>
                {!v.materieel && <Veld label="Welk apparaat dan?" value={v.apparaat} onChange={op('apparaat')} />}
                <Veld label="Stand" value={v.stand} onChange={op('stand')} placeholder="temperatuur, programma" />
                <Veld label="Plek in het apparaat" value={v.positie} onChange={op('positie')} />
                <Veld breed label="Anders dan anders?" hulp="Dikte, hoe vol, iets wat afwijkt." value={v.belading} onChange={op('belading')} />
                <div className="ch-breed"><Vink label="Dit is een oefening" aan={v.oefening} onZet={(oefening) => zet({ ...v, oefening })} />{v.oefening && <p className="ch-stil">Een oefenpartij telt nergens mee.</p>}</div>
                <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Start</Button></div>
            </form>
        </SlideOverPanel>
    );
}
