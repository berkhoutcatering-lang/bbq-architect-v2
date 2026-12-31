'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Clock3, PackageCheck, RefreshCw } from 'lucide-react';
import Button from '@/components/Button';
import { formatEur } from '@/lib/format';
import { datum, euro, maat, nieuw, type Pakket } from '@/lib/kantoor/pakketten/pakket';
import { bewaarPlan, buffer, dagruimte, mogelijkheden, openPlan, vergelijk, type ActieBron, type Plan } from '@/lib/kantoor/pakketten/advies';
import s from './pakket.module.css';
import a from './actie.module.css';

type Props = {
    bron: ActieBron;
    nu: Date;
    eigen: Pakket;
    plan: Plan;
    wijzig: (plan: Plan) => void;
    gebruik: (pakket: Pakket) => void;
    vernieuw: () => void;
    opslaan: (naam: string, tekst: string) => void;
};

function invoer(naam: string, waarde: string, zet: (v:string) => void, geld = false) {
    return <label>{naam}<input inputMode={geld ? 'decimal' : 'numeric'} value={waarde} maxLength={7}
        placeholder="…" onChange={e => zet(e.target.value)} /></label>;
}

export default function ActieKiezer({ bron, nu, eigen, plan, wijzig, gebruik, vernieuw, opslaan }: Props) {
    const [melding, meld] = useState('');
    const [eigenMee, kiesEigen] = useState(false);
    const bestand = useRef<HTMLInputElement>(null);
    const bestandNr = useRef(0);
    useEffect(() => () => { bestandNr.current++; }, []);
    const reeks = nieuw(bron.vandaag);
    const uit = vergelijk(bron,plan,nu,eigenMee ? eigen : undefined);
    const { beste, opties } = uit;
    const keer = (n: number) => formatEur(n / 100);
    const ids = new Set(opties.flatMap(o => o.p.regels.map(r => r.id)));
    const onbekend = bron.producten.filter(p => ids.has(p.id) && !buffer(bron,plan,p.id)).length;
    // De buffer van een weggevallen extraatje moet ook weer omlaag kunnen.
    for (const p of mogelijkheden(bron,eigenMee ? eigen : undefined)) for (const r of p.regels) ids.add(r.id);
    const gebruikt = bron.producten.filter(p => ids.has(p.id));
    const vul = (deel: Partial<Plan>) => { bestandNr.current++; wijzig({ ...plan,...deel }); };
    const berekend = opties.filter(o => !o.mist);
    function overnemen(sleutel: string) {
        const actueel = vergelijk(bron,plan,new Date(),eigenMee ? eigen : undefined);
        const actie = actueel.opties.find(o => o.sleutel === sleutel)?.keuze;
        if (!actie) { meld('De berekening is verlopen. Ververs eerst de bronnen.'); return; }
        gebruik(actie.pakket);
    }
    async function openen(file: File) {
        const nr = ++bestandNr.current;
        try {
            const gekozen = file.size < 60000 && openPlan(await file.text(), opties);
            if (nr !== bestandNr.current) return;
            if (!gekozen) { meld('Kies een bestand met rekenregels uit dit scherm.'); return; }
            if (!window.confirm('Rekenregels overnemen? De tijden per dag, afzet en eigen buffers worden opnieuw ingevuld.')) return;
            wijzig(gekozen);
            meld('Herkenbare pakketten met dezelfde samenstelling en prijsgrondslag · ' + Object.keys(gekozen.normen).length +
                '. Controleer de bedragen en vul de beschikbaarheid en afzet opnieuw in.');
        } catch { if (nr === bestandNr.current) meld('Dit bestand kon niet worden geopend.'); }
    }
    const vernieuwing = <Button type="button" variant="ghost" onClick={vernieuw} icon={<RefreshCw size={15} />}>Bronnen verversen</Button>;
    if (uit.verlopen) return <div className={a.leeg} role="status">De gegevens zijn verlopen. Ververs ze voor een nieuw voorstel. {vernieuwing}</div>;
    return <div className={s.blad + ' ' + a.werk}>
        <div className={a.kop}>
            <div><strong>Welke actie past er nog bij?</strong>
                <p>{datum(reeks.afhalen[0].dag)} en {datum(reeks.afhalen[1].dag)} · momentopname van {new Date(bron.gelezen).toLocaleTimeString('nl-NL',{ timeZone:'Europe/Amsterdam' })}</p>
            </div>
            {vernieuwing}
        </div>
        <div className={s.links}>
            <section className={a.uitkomst} aria-label="Actievoorstel">
                <span className={a.boven}>{beste ? 'Mijn voorstel' : 'De keuze van de week'}</span>
                {beste ? <>
                    <h2>{beste.aantal} × {beste.pakket.titel}</h2>
                    <div className={a.cijfers}>
                        <div><b>{keer(beste.cent)}</b><small>bijdrage na arbeid</small></div>
                        <div><b>{beste.minuten} min</b><small>extra werk</small></div>
                    </div>
                    <div className={a.strook} aria-hidden="true"><div style={{width:(100 * beste.verdeling[0] / beste.aantal) + '%'}} /></div>
                    <div className={a.verdeling}><strong>Vrijdag · {beste.verdeling[0]}</strong><strong>Zaterdag · {beste.verdeling[1]}</strong></div>
                    <p>Grens door {beste.grens}. Van {opties.length} opties voldoen er {uit.aantal} met de huidige invoer.</p>
                    <Button type="button" icon={<ArrowRight size={17} />} onClick={() => overnemen(beste.sleutel)}>Maak de vier concepten</Button>
                </> : <>
                    <h2>{opties.length === 0 ? 'Nog geen combinatie gevonden' : berekend.length === opties.length ? 'Houd de keuken vrij' : 'Nog geen keuze'}</h2>
                    <p>{!opties.length ? 'De vaste combinaties passen niet bij de bekende voorraad. Maak of open een eigen pakket en neem het hier mee.' :
                        !bron.taken ? 'De keukenplanning kon niet worden gelezen. Ververs de bronnen.' :
                        onbekend ? 'Vul de ontbrekende winkelbuffers in. Zonder betrouwbare telling blijft een actie dicht.' :
                        berekend.length < opties.length ? 'Vul de weekruimte en de cijfers van minstens één actie in. Je ziet per pakket wat er nog mist.' :
                        'Geen van de ingevulde acties haalt nu je ondergrens binnen de beschikbare tijd en voorraad.'}</p>
                </>}
                <small>Alleen een interne raming voor voorverkoop. Kies één actie. Er wordt niets geboekt, gepubliceerd of verzonden.</small>
            </section>
            <section>
                <h2>Beschikbare tijd</h2>
                <p>Reken met wat je per dag vóór afhalen kunt maken en inpakken. Vul bij overig ook winkelwerk, Speedy, losse klussen, taken zonder duur en je eigen kooktijd in.</p>
                {reeks.afhalen.map((v,i) => {
                    const d = plan.dagen[i], taak = bron.taken?.[i], ruimte = dagruimte(d,bron,i);
                    function zet(deel: Partial<typeof d>) { vul({ dagen:plan.dagen.map((x,j)=>j===i ? {...d,...deel} : x) }); }
                    return <div className={s.product} key={v.dag}>
                        <strong>{datum(v.dag)} · {v.van}–{v.tot}</strong>
                        <small>{taak ? taak.bekend + ' min open voorbereiding en bestelklussen · ' + taak.onbekend + ' zonder duur' : 'Keukentaken ontbreken'}</small>
                        <div className={a.drie}>
                            {invoer('Totaal (min)',d.tijd,tijd=>zet({tijd}))}
                            {invoer('Overig (min)',d.overig,overig=>zet({overig}))}
                            {invoer('Plekken',d.plekken,plekken=>zet({plekken}))}
                        </div>
                        <small className={a.regel}><Clock3 size={15}/>{ruimte ? ruimte.plekken ? ruimte.minuten + ' min voor de actie' : 'Geen afhalen op deze dag' :
                            taak?.onbekend && Number(d.overig) === 0 ? 'Neem taken zonder duur mee bij overig.' : 'Vul de tijd en het maximum aantal pakketten in.'}</small>
                    </div>;
                })}
                <small>Totaal is vóór aftrek van open taken en overig. Zet plekken op 0 om een dag over te slaan. Controleer zelf de tijden en apparatuur.</small>
            </section>
            <section>
                <h2>Wat moet het opleveren?</h2>
                <div className={s.twee}>
                    {invoer('Arbeid per uur (€)',plan.uur,uur=>vul({uur}),true)}
                    {invoer('Minimaal over (€)',plan.ondergrens,ondergrens=>vul({ondergrens}),true)}
                    {invoer('Vaste kosten (€)',plan.vast,vast=>vul({vast}),true)}
                    {invoer('Opstart per dag (min)',plan.opstart,opstart=>vul({opstart}))}
                </div>
                <p>Vaste kosten gelden één keer per actie. Opstarttijd telt voor elke gebruikte dag. Bij een gelijke bijdrage wint de kortste werktijd en daarna het grootste aandeel producten met positieve kassaverkoop.</p>
                <div className={s.knoppen}>
                    <Button type="button" variant="ghost" onClick={()=>opslaan('Rekenregels.json',bewaarPlan(plan,opties))}>Rekenregels bewaren</Button>
                    <input type="file" accept=".json" hidden ref={bestand} onChange={e=>{
                        const f = e.target.files?.[0]; e.target.value=''; if (f) void openen(f);
                    }} />
                    <Button type="button" variant="ghost" onClick={()=>bestand.current?.click()}>Rekenregels openen</Button>
                </div>
                <small>Bewaar tijden per pakket en bedragen op je eigen apparaat. Voorraad, winkelbuffers, afzet en beschikbare tijd per dag gaan niet mee.</small>
                {melding && <p role="status">{melding}</p>}
            </section>
        </div>
        <div className={s.rechts}>
            <section>
                <h2>Acties vergelijken</h2>
                <p>De losse schapprijzen geven een startprijs. Vul je eigen bijdrage per pakket in, exclusief btw en na directe kosten zoals verpakking. Arbeid gaat er nog af. Afzet is het aantal dat je verwacht te verkopen. Vul 0 in om over te slaan.</p>
                {eigen.titel.trim() && eigen.regels.length > 0 && <label className={a.eigen}><input type="checkbox" checked={eigenMee} onChange={e=>{ bestandNr.current++; kiesEigen(e.target.checked); }} />
                    Ook de inhoud van ‘{eigen.titel}’ vergelijken met de nieuwe dagen en buffers</label>}
                {opties.map(({p,norm,sleutel,winkel,voorraad,steun,reden,keuze})=>{
                    function zet(deel: Partial<typeof norm>) { vul({ normen:{...plan.normen,[sleutel]:{...norm,...deel}} }); }
                    return <div className={a.optie} key={sleutel} data-beste={beste?.sleutel === sleutel || undefined}>
                        <div className={s.kop}><strong>{p.titel}</strong>{beste?.sleutel === sleutel && <span className={a.label}>Voorstel</span>}</div>
                        <small>{p.regels.map(r=>(r.eenheid==='gram' ? r.per+' g ' : r.per+' × ')+(r.klantnaam || gebruikt.find(x=>x.id===r.id)?.naam || 'onbekend')).join(' · ')}</small>
                        <small>{winkel == null ? 'Geen volledige schapprijs' : 'Los in de winkel ' + keer(winkel)} · {voorraad ?? '—'} uit voorraad na buffer</small>
                        <small>{steun == null ? 'Geen kassameting' : steun + ' van ' + p.regels.length + ' producten netto los verkocht in 28 dagen'}</small>
                        <div className={s.twee}>
                            {invoer('Prijs incl. btw (€)',norm.prijs,prijs=>zet({prijs,bijdrage:''}),true)}
                            {invoer('Bijdrage per stuk (€)',norm.bijdrage,bijdrage=>zet({bijdrage}),true)}
                            {invoer('Minuten per pakket',norm.per,per=>zet({per}))}
                            {invoer('Afzet (pakketten)',norm.vraag,vraag=>zet({vraag}))}
                        </div>
                        {keuze ? <>
                            <b>{keuze.aantal} pakketten · {keer(keuze.cent)} over · {keuze.minuten} min</b>
                            <small>{keuze.aantal} × {keer(euro(norm.bijdrage))} − {keer(Math.round(keuze.minuten*euro(plan.uur)/60))} arbeid − {keer(euro(plan.vast))} vaste kosten</small>
                            {beste?.sleutel !== sleutel && <Button type="button" variant="ghost" onClick={()=>overnemen(sleutel)}>Kies {p.titel}</Button>}
                        </> : <p>{reden}</p>}
                    </div>;
                })}
                <small>Alle voorstellen verwerken dezelfde vrije voorraad. De kassa telt losse verkoopeenheden na tegenbonnen. Open bedragen en nog niet gesynchroniseerde verkopen ontbreken. Dit voorspelt geen pakketverkoop.</small>
            </section>
            {gebruikt.length > 0 && <section>
                <div className={s.kop}><h2>Voor de winkel apart</h2><PackageCheck size={20}/></div>
                <p>Reserveringen zijn al afgetrokken. De buffer begint met één gemiddelde week aan afboekingen uit kassa en webshop. Pas hem aan voor de hele periode tot afhalen. Een extraatje valt weg zodra het de actie beperkt. Controleer dan de prijs en bijdrage opnieuw. Vul 0 in als er niets apart hoeft.</p>
                {bron.buffers == null && <p role="alert">Het voorraadlogboek kon niet worden gelezen. Vul de buffers zelf in.</p>}
                {gebruikt.map(x=><div key={x.id} className={a.buffer}>
                    <div><strong>{x.naam}</strong>
                        <small>{x.vrij == null ? 'Telling ontbreekt' : maat(x.vrij,x.eenheid)+' vrij'} · {bron.kassa ? (bron.kassa[x.id] ?? 0)+' via kassa' : 'kassa onbekend'}</small>
                        <small>{bron.buffers?.[x.id] ? 'Per week '+maat(bron.buffers[x.id],x.eenheid) : 'Geen weekcijfer'}</small>
                    </div>
                    {invoer(x.eenheid === 'gram' ? 'Apart (g)' : 'Apart (st.)',buffer(bron,plan,x.id),waarde=>vul({ buffers:{...plan.buffers,[x.id]:waarde} }))}
                </div>)}
                <small>Bruto afboekingen vanaf de eerste verkoop binnen de laatste 28 dagen, met minimaal zeven dagen historie. Retouren zijn niet verrekend. Rond feestdagen kan dit afwijken.</small>
                <Button type="button" variant="ghost" onClick={()=>vul({buffers:{}})}>Gebruik de weekcijfers</Button>
            </section>}
            {beste && <Button type="button" onClick={()=>overnemen(beste.sleutel)}>Maak concepten voor {beste.pakket.titel}</Button>}
        </div>
    </div>;
}
