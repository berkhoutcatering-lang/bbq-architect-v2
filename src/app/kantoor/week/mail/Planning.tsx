'use client';

import { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import Button from '@/components/Button';
import { doorschuiven, keurProefGoed, speelProef, tijdTekst, tijdstip, voorstelTijd, type Planning, type Uitkomst } from '@/lib/mailvoorkeur/planning';
import type { Brief, Proefpersoon, Ronde } from '@/lib/mailvoorkeur/proef';
import s from './mail.module.css';

type Props = {
    ronde:Ronde; brief:Brief; lijst:Proefpersoon[]; controle:string[] | null; bereikbaar:boolean;
};

export default function Tijdplan({ronde,brief,lijst,controle,bereikbaar}:Props) {
    const [moment, kies] = useState(()=>voorstelTijd(Date.now()));
    const [bevestiging, zetBevestiging] = useState('');
    const [plan, zetPlan] = useState<Planning | null>(null);
    const [uitkomst, toon] = useState<Uitkomst | null>(null);
    const [fout, meld] = useState('');
    const [dag, tijd] = moment.split('T');
    const op = tijdstip(moment);
    const maand = doorschuiven(moment,'maand');
    const week = doorschuiven(moment,'week');
    const goedkeuring = JSON.stringify([moment,brief,controle]);
    const akkoord = bevestiging === goedkeuring;
    const namen = (ids:string[])=>lijst.filter(p=>ids.includes(p.id)).map(p=>p.naam).join(' · ');
    const ingediend = plan !== null;
    const geweigerd = op === null || !controle?.length || !bereikbaar;

    function reset(nieuw:string) {
        zetPlan(null);
        toon(null);
        meld('');
        zetBevestiging('');
        kies(nieuw);
    }

    function goedkeuren() {
        const gekozen = keurProefGoed(ronde,brief,lijst,moment,Date.now(),controle,bereikbaar,akkoord);
        if (!gekozen) {
            meld('Controleer de lijst opnieuw en kies een tijdstip in de toekomst.');
            zetBevestiging('');
            return;
        }
        meld('');
        zetPlan(gekozen);
    }

    // Alleen de open oefenpagina heeft een klok. Er is geen achtergrondtaak of netwerkverzoek.
    useEffect(()=>{
        if (!plan || uitkomst) return;
        let klok:ReturnType<typeof setTimeout>;
        function tik() {
            if (!plan) return;
            const nu = Date.now();
            if (nu < plan.op) {
                klok = setTimeout(tik,Math.min(plan.op-nu,60000));
                return;
            }
            toon(speelProef(plan,ronde,brief,lijst,moment,nu,bereikbaar));
        }
        klok = setTimeout(tik,Math.max(0,Math.min(plan.op-Date.now(),60000)));
        return ()=>clearTimeout(klok);
    },[plan,uitkomst,ronde,brief,lijst,moment,bereikbaar]);

    return <section className={s.kaart}>
        <div className={s.kop}><CalendarClock size={21} aria-hidden="true" /><h2>3. Goedkeuren en plannen</h2></div>
        <div className={s.planning}>
            <div>
                <p>Gebruik de tijd in Schoonoord. De proef loopt zolang dit scherm open blijft. Je kunt ook meteen vooruitspoelen.</p>
                {!ingediend && <>
                    <div className={s.wanneer}>
                        <label className={s.veld}>Datum<input type="date" value={dag} onChange={e=>reset(e.target.value+'T'+tijd)} /></label>
                        <label className={s.veld}>Tijd<input type="time" value={tijd} onChange={e=>reset(dag+'T'+e.target.value)} /></label>
                    </div>
                    <div className={s.knoppen}>
                        <Button type="button" variant="ghost" onClick={()=>reset(voorstelTijd(Date.now()))}>Morgen om 09.00</Button>
                        <Button type="button" variant="ghost" disabled={!week} onClick={()=>week && reset(week)}>Week later</Button>
                        <Button type="button" variant="ghost" disabled={!maand} onClick={()=>maand && reset(maand)}>Maand later</Button>
                    </div>
                    <p>De tekst blijft staan. Controleer of de prijs en de uiterste besteldatum nog kloppen.</p>
                </>}
                <div className={s.order}>
                    <strong>{op === null ? 'Controleer je tijdstip' : tijdTekst(op)}</strong>
                    <p>{op === null ? 'Vul een geldige datum en tijd in. Vermijd het uur waarin de klok wordt verzet.' :
                        plan ? 'Proefakkoord · '+tijdTekst(plan.akkoordOp) :
                        !bereikbaar ? 'Los de storing op en controleer opnieuw.' :
                        controle?.length ? 'Bij akkoord · '+namen(controle) :
                        controle ? 'Niemand komt in aanmerking.' : 'Kies bij stap 2 eerst de laatste controle.'}</p>
                    {plan && <p>Bij akkoord · {namen(plan.gecontroleerd)}</p>}
                </div>
                {!plan ? <>
                    <label className={s.vink}>
                        <input type="checkbox" disabled={geweigerd} checked={akkoord}
                            onChange={e=>zetBevestiging(e.target.checked ? goedkeuring : '')} />
                        Ik keur de tekst, de selectie en het tijdstip goed voor deze proef.
                    </label>
                    <Button type="button" disabled={!akkoord || geweigerd} onClick={goedkeuren}>Proef inplannen</Button>
                    {fout && <p role="alert">{fout}</p>}
                </> : <>
                    {!uitkomst && <>
                        <p role="status">Proef ingepland. Laat Sam zich nu afmelden of simuleer een storing bij stap 2.</p>
                        <div className={s.knoppen}>
                            <Button type="button" onClick={()=>toon(speelProef(plan,ronde,brief,lijst,moment,Math.max(plan.op,Date.now()),bereikbaar))}>Speel verzendmoment af</Button>
                            <Button type="button" variant="ghost" onClick={()=>reset(moment)}>Planning intrekken</Button>
                        </div>
                    </>}
                    {uitkomst && <div role="status">
                        <div className={s.resultaat}>
                            <strong>{uitkomst.uitleg}</strong>
                            {uitkomst.staat==='gereed' && <>
                                <div>Op het verzendmoment geschikt · {uitkomst.ids.length} van {plan.gecontroleerd.length}</div>
                                <div>{namen(uitkomst.ids)}</div>
                            </>}
                            <div>Dit was een simulatie. Er is geen mail verzonden.</div>
                        </div>
                        <Button type="button" variant="ghost" onClick={()=>reset(moment)}>Nieuwe planning</Button>
                    </div>}
                </>}
                <p>Deze proef vervalt zodra je de tekst wijzigt, een bestand opent of de oefenlijst herstelt.</p>
            </div>
            <article className={s.voorbeeld}>
                <span>Voorbeeld · aanbiedingen</span>
                <h3>{brief.onderwerp}</h3>
                <div>{brief.tekst}</div>
                <p className={s.voet}>Je ontvangt deze mail omdat je koos voor aanbiedingen van Hop &amp; Bites.<br />
                    <strong>Afmelden voor aanbiedingen</strong> · voorbeeld</p>
            </article>
        </div>
    </section>;
}
