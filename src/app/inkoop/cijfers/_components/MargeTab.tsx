'use client';

import { useState } from 'react';
import { Cijfer, Cijfers, FilterChips, Label, Leeg, Lijst, Rij, Werkbalk } from '@/components/werkblad/Werkblad';
import type { Marges } from '@/lib/inkoop/overzicht';
import { bedrag, pct, perTekst } from './tekst';

/** Huisregel uit het besluitenboek: samen rond 40% marge na btw. Per product mag het afwijken. */
const DOEL = 0.4;
/** Zo ver eronder is geen afronding meer. */
const LAAG = 0.35;
type Filter = 'alle' | 'laag';

export default function MargeTab({ marges, naarPrijzen }: { marges: Marges; naarPrijzen: () => void }) {
    const [filter, setFilter] = useState<Filter>('alle');
    const [zoek, setZoek] = useState('');
    const q = zoek.trim().toLowerCase();
    const laag = marges.rijen.filter((r) => r.marge < LAAG);
    const rijen = (filter === 'laag' ? laag : marges.rijen).filter((r) => !q || r.naam.toLowerCase().includes(q));
    const midden = marges.rijen.length ? marges.rijen[Math.floor(marges.rijen.length / 2)].marge : null;
    return (
        <>
            <Cijfers>
                <Cijfer kop="Middelste marge" waarde={midden === null ? null : pct(midden)} sub={`je richt op ${pct(DOEL)}, zonder btw`} />
                <Cijfer kop={`Onder ${pct(LAAG)}`} waarde={laag.length} sub={`van ${marges.rijen.length} producten`} let={laag.length > 0} aan={filter === 'laag'} onClick={() => setFilter(filter === 'laag' ? 'alle' : 'laag')} />
                <Cijfer kop="Inkoop onbekend" waarde={marges.zonderInkoop} sub="deze tellen niet mee" onClick={naarPrijzen} />
                <Cijfer kop="Geen verkoopprijs" waarde={marges.zonderVerkoop} sub="wel een inkoopprijs" />
            </Cijfers>
            <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek product">
                <FilterChips<Filter> label="Welke producten" actief={filter} onKies={setFilter} opties={[{ id: 'alle', label: 'Alle', aantal: marges.rijen.length }, { id: 'laag', label: `Onder ${pct(LAAG)}`, aantal: laag.length }]} />
            </Werkbalk>
            <Lijst kop="Laagste marge eerst">
                {rijen.length === 0 ? <Leeg titel={q ? 'Niets gevonden' : 'Nog geen producten met inkoop- en verkoopprijs'} /> : rijen.map((r) => (
                    <Rij key={r.id} titel={r.naam} sub={<span className="block whitespace-normal">Inkoop {bedrag(r.inkoop)}, verkoop {bedrag(r.verkoop)} met btw, {perTekst(r.eenheid, r.prijsPer)}</span>}
                        rechts={<Label toon={r.marge < 0 ? 'fout' : r.marge < LAAG ? 'let' : 'goed'}>{pct(r.marge)}</Label>} />
                ))}
            </Lijst>
        </>
    );
}
