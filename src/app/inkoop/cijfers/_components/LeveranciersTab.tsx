'use client';

import { useState } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { Cijfer, Cijfers, Label, Leeg, Lijst, Melding, Rij, Werkbalk } from '@/components/werkblad/Werkblad';
import type { Gegevens } from '../CijfersScherm';
import { bedrag, dag, maandnaam } from './tekst';

/** Op de bon staan euro's, hier rekenen we in centen. */
const geld = (euro: number) => bedrag(Math.round(euro * 100));

export default function LeveranciersTab({ eigenNaam, maanden, uitgaven, wijzigingen }: Pick<Gegevens, 'eigenNaam' | 'maanden' | 'uitgaven' | 'wijzigingen'>) {
    const [zoek, setZoek] = useState('');
    const q = zoek.trim().toLowerCase();
    const rijen = uitgaven.rijen.filter((r) => !q || r.naam.toLowerCase().includes(q));
    const top = Math.max(1, ...uitgaven.maandtotaal);
    const nu = uitgaven.maandtotaal.at(-1) ?? 0, vorig = uitgaven.maandtotaal.at(-2) ?? 0;
    const duurder = wijzigingen.filter((w) => !w.vreemd && w.pct > 0).length;
    return (
        <>
            <Cijfers>
                <Cijfer kop={`Uitgegeven in ${maandnaam(maanden.at(-1)!)}`} waarde={bedrag(nu)} sub="op bonnen, zonder btw" />
                <Cijfer kop={`In ${maandnaam(maanden.at(-2)!)}`} waarde={bedrag(vorig)} sub="op bonnen, zonder btw" />
                <Cijfer kop="Duurder geworden" waarde={duurder} sub={duurder === 1 ? 'artikel in drie maanden' : 'artikelen in drie maanden'} />
            </Cijfers>
            {(uitgaven.zonderBedrag > 0 || uitgaven.zonderDatum > 0) && (
                <Melding>{[uitgaven.zonderBedrag && `${uitgaven.zonderBedrag} ${uitgaven.zonderBedrag === 1 ? 'bon heeft' : 'bonnen hebben'} geen bedrag zonder btw`, uitgaven.zonderDatum && `${uitgaven.zonderDatum} ${uitgaven.zonderDatum === 1 ? 'bon heeft' : 'bonnen hebben'} geen datum`].filter(Boolean).join(' en ')}. Die tellen hier niet mee.</Melding>
            )}
            {uitgaven.nakijken.length > 0 && (
                <details style={{ marginBottom: 12 }}>
                    <summary style={{ minHeight: 44, padding: '12px 4px', cursor: 'pointer' }}>{uitgaven.nakijken.length === 1 ? 'Van 1 bon klopt het bedrag niet' : `Van ${uitgaven.nakijken.length} bonnen klopt het bedrag niet`}. Kijk ze na voor je op deze cijfers rekent.</summary>
                    <Lijst voet="Hier verandert niets vanzelf. Je past het bedrag aan op de bon.">
                        {uitgaven.nakijken.map((b) => (
                            <Rij key={b.bonId} href={`/archief?bon=${b.bonId}`} titel={b.naam}
                                sub={<span className="block whitespace-normal">{dag(b.datum)}: {b.wat === 'geen-netto' ? `geen bedrag zonder btw gelezen${b.totaal === null ? '' : `, totaal ${geld(b.totaal)}`}. Telt niet mee.` : `${geld(b.netto!)} en ${geld(b.btw!)} btw is samen niet ${geld(b.totaal!)}. Telt mee voor ${geld(b.netto!)}.`}</span>} />
                        ))}
                    </Lijst>
                </details>
            )}
            {eigenNaam > 0 && <Melding>Op {eigenNaam} {eigenNaam === 1 ? 'bon staat' : 'bonnen staat'} je eigen bedrijf als leverancier. Het bedrag telt mee onder “Leverancier onbekend”.</Melding>}
            <div className="ik-maanden" aria-label="Uitgaven per maand">
                {maanden.map((m, i) => (
                    <div key={m}>
                        <span className="ik-staafbak" aria-hidden="true">{uitgaven.maandtotaal[i] !== 0 && <span style={{ height: `${Math.max(2, (uitgaven.maandtotaal[i] / top) * 100)}%` }} />}</span>
                        <b>{uitgaven.maandtotaal[i] ? `€\u00a0${Math.round(uitgaven.maandtotaal[i] / 100).toLocaleString('nl-NL')}` : 'geen'}</b>
                        <span>{maandnaam(m)}</span>
                    </div>
                ))}
            </div>
            <Lijst kop="Prijzen die veranderden">
                {wijzigingen.length === 0 ? <Leeg titel="Geen prijsverschil gezien" tekst="Zodra je iets voor de tweede keer koopt en de prijs is anders, staat het hier." /> : wijzigingen.map((w) => (
                    <Rij key={w.sleutel} voor={w.pct > 0 ? <TrendingUp size={17} /> : <TrendingDown size={17} />} titel={w.naam}
                        sub={<span className="block whitespace-normal">{w.leverancier ?? 'Leverancier onbekend'}: van {bedrag(w.van)} ({dag(w.vanDatum)}) naar {bedrag(w.naar)} per {w.per === 'kg' ? 'kilo' : 'stuk'} ({dag(w.naarDatum)})</span>}
                        rechts={<Label toon={w.vreemd ? 'stil' : w.pct > 0 ? 'let' : 'goed'}>{w.vreemd ? 'Andere verpakking?' : `${w.pct > 0 ? '+' : '−'}${String(Math.abs(w.pct)).replace('.', ',')}%`}</Label>} />
                ))}
            </Lijst>
            <div style={{ height: 16 }} />
            <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek leverancier" />
            <Lijst kop="Per leverancier, laatste zes maanden">
                {rijen.length === 0 ? <Leeg titel="Niets gevonden" /> : rijen.map((r) => (
                    <Rij key={r.sleutel} titel={r.naam} sub={`${r.bonnen} ${r.bonnen === 1 ? 'bon' : 'bonnen'}${r.zonderBedrag ? `, ${r.zonderBedrag} zonder bedrag` : ''}`}
                        midden={<span className="tabular-nums">{r.maanden.at(-1) ? `${bedrag(r.maanden.at(-1)!)} in ${maandnaam(maanden.at(-1)!)}` : ''}</span>}
                        rechts={<span className="wb-bedrag">{r.bonnen === r.zonderBedrag ? 'onbekend' : bedrag(r.cents)}</span>} />
                ))}
            </Lijst>
        </>
    );
}
