'use client';
/* VoorbelastingLijst: de bonnen van één kwartaal waarvan de btw nog niet meetelt.
   Alleen een overzicht. Bevestigen gaat per bon, met de foto of pdf ernaast, op
   /geld/boekhouder/nakijken. Een knop die alles tegelijk bevestigt is er met opzet
   niet: dan zegt niemand meer dat de bon echt en zakelijk is. */

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Leeg, Lijst, Rij } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { NAKIJK_SCHERM } from '@/lib/kantoor/cijfers/btw';

interface BonRij { id: number; datum: string | null; naam: string | null; totaal: number; btw: number; vergrendeld: boolean }

const datumNL = (d: string | null) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }) : 'Zonder datum');

export default function VoorbelastingLijst({ year, quarter, onSluit }: { year: number; quarter: number; onSluit: () => void }) {
    const [stand, setStand] = useState<{ rijen: BonRij[] } | { fout: string } | null>(null);
    useEffect(() => {
        let weg = false;
        fetch(`/api/boekhouder/voorbelasting?year=${year}&quarter=${quarter}`, { credentials: 'include' })
            .then(async (r) => {
                const j = await r.json().catch(() => ({}));
                if (!weg) setStand(r.ok ? { rijen: [...(j.wachtend ?? []), ...(j.zonder_btw ?? [])] } : { fout: j.error || 'De bonnen konden niet gelezen worden.' });
            })
            .catch(() => { if (!weg) setStand({ fout: 'De bonnen konden niet gelezen worden.' }); });
        return () => { weg = true; };
    }, [year, quarter]);

    const rijen = stand && 'rijen' in stand ? stand.rijen : [];
    const open = rijen.filter((b) => !b.vergrendeld), opSlot = rijen.length - open.length;
    return (
        <div style={{ marginTop: 20 }}>
            <Lijst kop={`Nog na te kijken, kwartaal ${quarter} van ${year}`} rechts={<button type="button" onClick={onSluit} className="wb-rond" aria-label="Sluiten"><X size={16} aria-hidden /></button>}
                voet={open.length > 0 ? <Link href={`${NAKIJK_SCHERM}?k=${year}-${quarter}`} className="btn btn-brand" style={{ minHeight: 44 }}>Kijk ze één voor één na</Link> : undefined}>
                {!stand ? <Leeg titel="Laden…" /> : 'fout' in stand ? <Leeg titel="Dat lukte niet" tekst={stand.fout} />
                    : !open.length && <Leeg titel={opSlot ? 'Niets meer dat je nu kunt nakijken' : 'Alle bonnen van dit kwartaal zijn nagekeken'} />}
                {open.map((b) => <Rij key={b.id} titel={b.naam || `Bon ${b.id}`} sub={`${datumNL(b.datum)} · ${b.btw ? `${formatEur(b.btw)} btw` : 'geen btw op de bon'}`} rechts={formatEur(b.totaal)} href={`${NAKIJK_SCHERM}?bon=${b.id}`} />)}
                {opSlot > 0 && <Leeg titel={`${opSlot} ${opSlot === 1 ? 'bon zit' : 'bonnen zitten'} in een afgesloten maand`} tekst="Heropen die maand hierboven om ze te kunnen nakijken. Dat kan zolang het kwartaal niet is vastgezet." />}
            </Lijst>
        </div>
    );
}
