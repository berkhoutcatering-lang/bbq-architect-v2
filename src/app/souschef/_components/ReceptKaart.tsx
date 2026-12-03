'use client';
import { useState } from 'react';
import type { ReceptKaart as Recept } from '@/lib/souschef/kaarten';
import { mijnSchermen, zetOpScherm } from '../acties';
import s from './souschef.module.css';
import Button from '@/components/Button';

/** Een recept in de chat: ingrediënten en stappen, en met één tik op het keukenscherm. */
export default function ReceptKaart({ recept }: { recept: Recept }) {
    const [open, setOpen] = useState(true);
    const [bezig, setBezig] = useState(false);
    const [melding, setMelding] = useState<string | null>(null);
    const [keuze, setKeuze] = useState<{ id: string; naam: string }[] | null>(null);

    async function opScherm(schermId?: string) {
        setBezig(true);
        setMelding(null);
        const uit = await zetOpScherm({ stand: { weergave: 'recept', verwijzing: { id: recept.id, bron: recept.bron } }, ...(schermId ? { schermId } : {}) });
        setBezig(false);
        if (uit.ok === false) {
            if (uit.fout.startsWith('Welk scherm?')) { setKeuze(await mijnSchermen()); return; }
            setMelding(uit.fout);
            return;
        }
        setKeuze(null);
        setMelding(`Staat op ${uit.scherm}.`);
    }

    return (
        <div className={s.kaart}>
            <div className={s.kaartTitel}>{recept.naam}</div>
            {recept.ondertitel && <div className={s.kaartSub}>{recept.ondertitel}</div>}
            {open && (
                <>
                    {recept.ingredienten.length > 0 && (
                        <>
                            <div className={s.kaartKop}>Ingrediënten</div>
                            <ul className={s.lijst}>{recept.ingredienten.map((x, i) => <li key={i}>{x}</li>)}</ul>
                        </>
                    )}
                    <div className={s.kaartKop}>Stappen</div>
                    {recept.stappen.length > 0
                        ? <ol className={s.stappen}>{recept.stappen.map((x) => <li key={x.nr} value={x.nr}>{x.tekst}</li>)}</ol>
                        : <div className={s.melding}>Bij dit recept staan nog geen stappen.</div>}
                </>
            )}
            <div className={s.knoppen}>
                <Button variant="ghost" type="button" className={`${s.knop} ${s.knopHoofd}`} disabled={bezig} onClick={() => opScherm()}>{bezig ? 'Even…' : 'Op scherm'}</Button>
                <Button variant="ghost" type="button" className={s.knop} onClick={() => setOpen((o) => !o)}>{open ? 'Inklappen' : 'Uitklappen'}</Button>
            </div>
            {keuze && (
                <div className={s.knoppen}>
                    {keuze.map((k) => <Button variant="ghost" key={k.id} type="button" className={s.knop} disabled={bezig} onClick={() => opScherm(k.id)}>{k.naam}</Button>)}
                </div>
            )}
            {melding && <div className={s.melding}>{melding}</div>}
        </div>
    );
}
