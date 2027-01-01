'use client';

import { useState } from 'react';
import Button from '@/components/Button';
import { formatEur } from '@/lib/format';
import { lees, vergelijk, type DagWerk } from '@/lib/kantoor/week/ruimte';
import { langeDag } from '@/lib/kantoor/week/week';
import s from './werk.module.css';

const voorbeelden = [
    { naam: 'Navulling', waarden: ['14', '8', '10,50', '4', '6', '2', '5', '3'] },
    { naam: 'Cadeauplank', waarden: ['10', '8', '17', '8', '24', '4', '10', '4'] },
    { naam: 'Smokerbox', waarden: ['20', '16', '14,20', '4', '60', '3', '5', '2'] },
];
const koppen = ['Vrije sets', 'Verwachte verkoop', 'Bijdrage per set (€)', 'Vaste kosten (€)',
    'Maken vast (min)', 'Maken per set (min)', 'Inpakken vast (min)', 'Inpakken per set (min)'];

interface Props { dagen: DagWerk[]; onvolledig: boolean; los: number }

export default function WeekRuimte({ dagen, onvolledig, los }: Props) {
    const [velden, setVelden] = useState<Record<string, string>>({});
    const waarde = (id: string, basis = '') => velden[id] ?? basis;
    const zet = (id: string, tekst: string) => setVelden(v => ({ ...v, [id]: tekst }));
    const veld = (id: string, label: string, basis = '', geld = false) => (
        <label key={id} className={s.veld}>
            {label}
            <input inputMode={geld ? 'decimal' : 'numeric'} value={waarde(id, basis)}
                placeholder="…" onChange={e => zet(id, e.target.value)} />
        </label>
    );
    if (!dagen.length) return null;
    const maak = dagen.find(d => d.dag === velden.maak) ?? dagen[0];
    const pak = dagen.find(d => d.dag === velden.pak && d.dag >= maak.dag) ?? dagen[dagen.length - 1];
    const gekozen = maak === pak ? [maak] : [maak, pak];
    const tijd = (d: DagWerk) => {
        const totaal = lees(waarde(d.dag));
        const overig = lees(waarde('rest' + d.dag));
        return { dag: d.dag, vrij: totaal > 1440 || overig > 1440 ? NaN : totaal - d.bekend - overig };
    };
    const acties = voorbeelden.map(({ naam, waarden }, i) => {
        const [voorraad, vraag, stukCent, vastCent, m, mp, p, pp] =
            waarden.map((v, j) => lees(waarde(i + '-' + j, v), j === 2 || j === 3));
        return { naam, voorraad, vraag, stukCent, vastCent, maken: [m, mp] as [number, number], inpakken: [p, pp] as [number, number] };
    });
    const uit = vergelijk(acties, tijd(maak), tijd(pak), lees(waarde('uur', '24'), true), lees(waarde('min', '40'), true));
    const tekort = gekozen.find(d => tijd(d).vrij < 0);
    return (
        <details className={s.ruimte}>
            <summary>Past er nog een actie bij?</summary>
            {onvolledig ? <p role="status">De planning is onvolledig. Ververs eerst de week. Er is nog geen advies.</p> : <>
                <p>Rekenproef met je weekbord en drie voorbeeldacties. Pas voorraad, kosten en tijden aan. Niets wordt bewaard, gereserveerd of gepubliceerd.</p>
                <div>
                    <label className={s.veld}>Maken
                        <select value={maak.dag} onChange={e => zet('maak', e.target.value)}>
                            {dagen.map(d => <option key={d.dag} value={d.dag}>{langeDag(d.dag)}</option>)}
                        </select>
                    </label>
                    <label className={s.veld}>Inpakken
                        <select value={pak.dag} onChange={e => zet('pak', e.target.value)}>
                            {dagen.filter(d => d.dag >= maak.dag).map(d => <option key={d.dag} value={d.dag}>{langeDag(d.dag)}</option>)}
                        </select>
                    </label>
                </div>
                <p>Beschikbaar is de totale resterende werktijd vóór aftrek van het bord. Vul bij overig de tijd in voor regels zonder duur, winkel, proefkoken en uitloop. Vul 0 in als er niets bijkomt.</p>
                {los > 0 && <p><strong>Let op</strong> · {los} zonder dag. Neem die waar nodig mee bij overig.</p>}
                {gekozen.map(d => (
                    <section key={d.dag}>
                        <strong>{langeDag(d.dag)}</strong>
                        <p>{d.bekend} min bekend op het bord, inclusief voorstellen · {d.onbekend} zonder duur</p>
                        <div>
                            {veld(d.dag, 'Beschikbaar (min)')}
                            {veld('rest' + d.dag, 'Overig (min)')}
                        </div>
                    </section>
                ))}
                <div>{veld('uur', 'Arbeid per uur (€)', '24', true)}{veld('min', 'Minimaal over (€)', '40', true)}</div>
                <p>Bijdrage per set is de verkoopprijs excl. btw min alle directe stukkosten vóór extra arbeid. Zet vrije sets op 0 om een actie over te slaan.</p>
                {voorbeelden.map(({ naam, waarden }, i) => (
                    <details key={naam}>
                        <summary>{naam} aanpassen</summary>
                        <div>{waarden.map((v, j) => veld(i + '-' + j, koppen[j], v, j === 2 || j === 3))}</div>
                    </details>
                ))}
                <section role="status">
                    {tekort ? <strong>{langeDag(tekort.dag)} komt {-tijd(tekort).vrij} min tekort. Geen extra actie.</strong>
                        : !uit ? <p>Vul alle tijden en bedragen in. Gebruik hele minuten, maximaal 1440 per dag, een positief uurloon en minimaal één minuut per set per stap.</p>
                        : <>
                            <strong>{uit.beste ? `Proefkeuze · ${uit.beste.aantal} × ${uit.beste.naam} · ${formatEur(uit.beste.cent / 100)} na arbeid` : 'Geen actie past binnen de tijd en opbrengstgrens.'}</strong>
                            {uit.opties.map(o => (
                                <p key={o.naam}>{o.naam} · {o.aantal ? `${o.aantal} sets · ${formatEur(o.cent / 100)} · maken ${o.maakMin} min, inpakken ${o.pakMin} min` : 'geen sets'} · grens door {o.grens}</p>
                            ))}
                        </>}
                </section>
                <p>Vergelijk één actie tegelijk. Controleer zelf tijdvakken, apparatuur en voorraad. Bij een gewijzigd weekbord begint de proef opnieuw.</p>
                <Button type="button" variant="ghost" onClick={() => setVelden({})}>Invoer wissen</Button>
            </>}
        </details>
    );
}
