'use client';
import { useState } from 'react';
import { ArrowLeft, Printer, Scale, Check, ChevronDown } from 'lucide-react';
import Button from '@/components/Button';
import type { Recept } from '@/lib/kookboek/bron';
import { chefPartij, grondslag, proefkaart, schrijf, type Blad } from '@/lib/kookboek/boek';
import { andereMaat, aantalTekst, begin, bereken, dec, EUR, getal, gewicht, isMassa, kosten, weegtekst, type Instelling } from '@/lib/kookboek/rekenkamer';
import { EigenFoto } from './Schrijven';
import { Beeld } from './Kookboek';
import s from './boek.module.css';

type Props={recept:Recept;blad?:Blad;snel:boolean;bewaarFoto:(foto?:string)=>void;terug:()=>void};
export default function Werkkaart(props:Props){
    const [jus,meng]=useState(false);
    const {blad}=props;
    return <Partij {...props} key={String(jus)} recept={blad?proefkaart(blad,jus):props.recept} jus={jus} meng={meng}/>;
}
function Partij({recept:r,blad:b,snel,bewaarFoto,terug,jus,meng}:Props&{jus:boolean;meng:(x:boolean)=>void}){
    const [lezen,laad]=useState(false),[fout,meld]=useState('');
    const data=grondslag(r,b);
    const proef=!!b && /^W\d\d$/.test(b.id);
    const chef=r.id.startsWith('chef:');
    const voorbeeld:Instelling={anker:'r:0',gepland:'20',werkelijk:'21,3',maat:'kg',hele:false};
    const [i,verander]=useState<Instelling>(()=>snel?voorbeeld:begin(data));
    const [af,vink]=useState<Set<string>>(new Set());
    const [prijzen,prijs]=useState<Record<string,string>>({});
    const [koken,focus]=useState(false);
    const [partij,code]=useState(''), [notitie,noteer]=useState(''), [volgende,verbeter]=useState('');
    const [tijd,duur]=useState(''), [goed,vul]=useState(''), [keuze,kies]=useState('');
    const x=bereken(data,i);
    const geldig=!r.blokkades.length && 'delen' in x && !!x.delen;
    const uit=geldig && 'delen' in x?x:null;
    const bedrag=geldig?kosten(data,i,prijzen):null;
    const batch=geldig?chefPartij(data,i,prijzen):null;
    const vel=jus && b?.alternatief || b;
    const anker=r.regels.find(v=>'r:'+v.id===i.anker);
    const omschrijving=anker?.naam || (i.anker==='porties'?'Porties':i.anker==='partij'?'Partijgewicht':'Kies een basis');
    const gramtekst=(tekst:string)=>uit&&proef ? weegtekst(tekst,uit.factor) : tekst;
    const porties=i.maat==='porties';
    const inGewicht=(n:number)=>porties?dec(n)+' porties':gewicht(n);
    const omschakel=(volgend:Instelling)=>{verander(volgend);vink(new Set());};
    function vinkAan(id:string){
        const nieuw=new Set(af);
        if(nieuw.has(id))nieuw.delete(id);else nieuw.add(id);
        vink(nieuw);
    }
    function log(){
        if(!uit)return;
        const plan=bereken(data,{...i,werkelijk:i.gepland,hele:false});
        const verslag={versie:'0.3',kaart:r.id,naam:r.naam,gepland:plan.hele,raming_werkelijk:uit.hele,receptversie:r.versie,portie_doel_g:proef?450:null,
            uitvoering:b?.alternatief?(jus?'vlees inclusief jus':'losse jus'):undefined,
            partij:partij||null,actief_incl_afwas_min:tijd?Number(tijd.replace(',','.')):null,
            goed_gevuld:goed?Number(goed):null,waarneming:notitie||null,keuze:keuze||null,aanpassing:volgende||null,
            basis:omschrijving,plan:i.gepland,werkelijk:i.werkelijk,eenheid:i.maat,
            regelcontrole:uit.controle,gewichten:uit.delen.map(y=>({naam:y.naam,nu:y.nu,eenheid:y.eenheid,controle:y.controle}))};
        schrijf('Keukenproef-'+r.id.replace(/[^\w-]/g,'-')+'.txt','HB-DIENST-3\n'+JSON.stringify(verslag,null,2));
    }
    return <article className={koken?s.koken:s.blad}>
        <div className={r.foto?s.titel:s.zonderFoto}>
            {r.foto&&<div className={s.mini}><Beeld key={r.foto.slice(-50)} foto={r.foto}/></div>}
            <div>
                <div className={s.vlag}>{proef?b.id+' · Proefrecept':chef?(r.versie?'Chef · versie '+r.versie:'Chef · nog geen versie'):r.gang||'Recept'} &nbsp; / &nbsp; {b?.familie||'Keuken'}</div>
                <h1>{r.naam}</h1>
                {r.beschrijving&&<p>{r.beschrijving}</p>}
                <div className={s.acties}>
                    <Button type="button" onClick={()=>focus(!koken)}>{koken?'Terug naar recept':'Kookstand'}</Button>
                    <Button type="button" variant="ghost" disabled={!geldig} icon={<Printer size={16}/>} onClick={()=>window.print()}>Print werkkaart</Button>
                </div>
                {b&&!koken&&<details className={s.fotokeuze}>
                    <summary>{r.foto?'Eigen foto aanpassen':'Eigen foto toevoegen'}</summary>
                    <EigenFoto lezen={lezen} laad={laad} meld={meld} beeld={bewaarFoto}/>
                    {r.foto&&<Button type="button" disabled={lezen} variant="ghost" onClick={()=>bewaarFoto()}>Foto weghalen</Button>}
                    {fout&&<p role="alert">{fout}</p>}
                </details>}
            </div>
        </div>
        {!r.blokkades.length && !!r.regels.length ? <section className={s.reken}>
            <div className={s.boven}><h2><Scale size={23}/> Reken­kamer</h2>
                <div className={s.acties}>
                    {proef&&r.id==='W05'&&<Button type="button" variant="ghost" onClick={()=>omschakel(voorbeeld)}>20 naar 21,3 kg</Button>}
                    <Button type="button" variant="ghost" onClick={()=>omschakel(begin(data))}>Terug naar basis</Button>
                </div>
            </div>
            {b?.alternatief&&<label>Hoe ontvang je de pulled pork?
                <select value={jus?'samen':'los'} onChange={e=>meng(e.target.value==='samen')}>
                    <option value="los">Vlees en jus apart</option><option value="samen">Vlees inclusief eigen jus</option>
                </select></label>}
            <div className={s.metingen}>
                <label>Rekenen op
                    <select value={i.anker} onChange={e=>omschakel(begin(data,e.target.value))}>
                        {!i.anker&&<option value="">Kies ingrediënt</option>}
                        {data.aantal&&<option value="porties">Aantal porties</option>}
                        {data.basisGram&&<option value="partij">Partij · {r.basis?.replace(/_/g,' ')||'receptbasis'}</option>}
                        {r.regels.filter(isMassa).map(y=><option key={y.id} value={'r:'+y.id}>{y.naam}</option>)}
                    </select>
                </label>
                <label>Gepland ({i.maat})<input inputMode="decimal" value={i.gepland} maxLength={16}
                    onChange={e=>omschakel({...i,gepland:e.target.value})}/></label>
                <label>{porties?'Gewenst':'Binnen'} ({i.maat})<input className={s.nu} inputMode="decimal"
                    value={i.werkelijk} maxLength={16} onFocus={e=>e.target.select()}
                    onChange={e=>omschakel({...i,werkelijk:e.target.value})}/></label>
                {!porties&&<Button type="button" variant="ghost" onClick={()=>omschakel(andereMaat(i))}>Naar {i.maat==='g'?'kg':'g'}</Button>}
            </div>
            <p>{omschrijving}{anker?.basis?' · '+anker.basis.replace(/_/g,' '):''}
                {!porties&&' · Weeg in de genoemde toestand, na eventueel bijsnijden. Vul decimalen zonder duizendtalscheiding in.'}</p>
            {!porties&&data.aantal&&<div className={s.acties}>
                <Button type="button" variant="ghost" aria-pressed={!i.hele} onClick={()=>omschakel({...i,hele:false})}>Alles gebruiken</Button>
                <Button type="button" variant="ghost" aria-pressed={i.hele} onClick={()=>omschakel({...i,hele:true})}>Hele porties</Button>
            </div>}
            {uit ? <div role="status">
                <div className={s.uitkomst}>
                    <div><small>{porties?'Gewenst':'Binnen'}</small><b>{i.werkelijk} {porties?'':i.maat}</b></div>
                    <div><small>Verschil met plan</small><b>{uit.verschil>0?'+':''}{dec((uit.verhoud-1)*100)}%</b></div>
                    <div><small>{porties?'Receptfactor':i.hele?'Afwegen':'Factor t.o.v. plan'}</small>
                        <b>{i.hele?inGewicht(uit.gebruikt):'× '+dec(porties?uit.factor:uit.verhoud,6)}</b></div>
                    {uit.hele!==null&&<div><small>Hele porties · raming</small><b>{dec(uit.hele)}{proef?' × 450 g':''}</b></div>}
                </div>
                {uit.afwegen!==null && uit.afwegen>0 && <p>{i.hele?'Apart houden · '+gewicht(uit.rest):
                    'De volledige partij is meegerekend. Voor alleen hele porties kun je '+gewicht(uit.afwegen)+' van het gekozen ingrediënt apart houden.'}</p>}
                {uit.controle&&<p className={s.melding}>Controle nodig. Sommige regels gaan per bak, ronde, stuk of proef. Bepaal die apart vóór het koken.</p>}
            </div> : <p role="alert" className={s.melding}>{x.fout}</p>}
        </section> : <section className={s.waarschuwing}>
            <strong>Alleen lezen</strong><p>{r.blokkades.join(' ')||'Er zijn geen volledige rekenregels bekend.'}</p>
            {r.regels.map(y=><div key={y.id}>{y.naam} · {y.hoeveelheid} {y.eenheid}</div>)}
        </section>}
        <div className={s.printkop}>{omschrijving} · gepland {i.gepland} {i.maat} · werkelijk {i.werkelijk} {i.maat}
            {uit&&' · gebruikt '+inGewicht(uit.gebruikt)}{uit?.controle?' · Handmatige controle nodig':''}</div>
        <div className={s.spread}>
            <section>
                <div className={s.vlag}>01 &nbsp; / &nbsp; Afwegen</div><h2>Ingrediënten</h2>
                {uit ? <>
                    <div className={s.weegkop}><span>Afgevinkt · {uit.delen.filter(y=>af.has(y.id)).length}/{uit.delen.length}</span><span>Gepland</span><strong>Nu</strong></div>
                    {uit.delen.map((y,j)=><label key={y.id} className={s.regel}>
                        <span><input type="checkbox" checked={af.has(y.id)} onChange={()=>vinkAan(y.id)} disabled={y.nu===null}/>
                            <span>{y.naam}{y.bereid&&<small>Bereide bouwsteen</small>}
                                {vel?.regels[j]?.tip&&<small>{gramtekst(vel.regels[j].tip)}</small>}
                                {y.controle&&<small className={s.nakijken}>{y.controle} · basis {y.hoeveelheid} {y.eenheid}</small>}</span>
                        </span>
                        <span>{y.plan===null?'—':aantalTekst(y.plan,y.eenheid)}</span>
                        <strong>{y.nu===null?'Bepalen':aantalTekst(y.nu,y.eenheid)}</strong>
                    </label>)}
                    <p className={s.hint}>Controleer de schaal van je weegschaal. Gewichten zijn afgerond op maximaal drie decimalen in gram.</p>
                </> : !r.blokkades.length&&<p>Vul eerst de rekenkamer in.</p>}
                {r.ingredienten&&<div className={s.tekst}><b>Oorspronkelijke tekst{r.porties?' · '+r.porties+' porties':''}</b><p>{r.ingredienten}</p></div>}
                {proef && uit && uit.aantal!==null&&<>
                    <h3>In de bak</h3>
                    <div className={s.weegkop}><span>Na bereiding</span><span>Per bak</span><strong>Partij</strong></div>
                    {b.vulling.map(([naam,g])=><div key={naam} className={s.regel}><span>{naam}</span><span>{gewicht(g)}</span><strong>{gewicht(g*uit.aantal!)}</strong></div>)}
                    <div className={s.regel}><span>Totaal beoogd</span><span>450 g</span><strong>{gewicht(450*uit.aantal)}</strong></div>
                    {!!b.scheppen.length&&<p>Na mengen per bak · {b.scheppen.map(([naam,g])=>gewicht(g)+' '+naam).join(' · ')}</p>}
                    <p className={s.hint}>Weeg de werkelijke opbrengst vóór het vullen. Een berekening boekt geen productie of voorraad.</p>
                </>}
            </section>
            <section>
                <div className={s.vlag}>02 &nbsp; / &nbsp; In de keuken</div><h2>Bereiding</h2>
                {!proef && <p className={s.waarschuwing}>De staptekst is de oorspronkelijke receptuur. Gebruik de weeglijst voor deze partij. Controleer de verdeling per stap.</p>}
                {(!proef||uit) && r.stappen.map((st,j)=><div className={s.stap} key={j}>
                    <span>{String(j+1).padStart(2,'0')}</span><div>
                        {st.deel&&<strong>{st.deel}</strong>}<p>{gramtekst(st.tekst)}</p>
                        <small>{[st.minuten!=null?st.minuten+' min actief':'',st.passief!=null?st.passief+' min passief':'',
                            st.temperatuur!=null?st.temperatuur+' °C':'',st.kern!=null?'Kern '+st.kern+' °C':''].filter(Boolean).join(' · ')}</small>
                    </div>
                </div>)}
                {r.bereidingswijze&&<p className={s.tekst}>{r.bereidingswijze}</p>}
                {!r.stappen.length&&!r.bereidingswijze&&<p>Er zijn nog geen bereidingsstappen.</p>}
                {proef && uit&&<div className={s.tip}><h3>Let bij deze proef op</h3><p>{gramtekst(vel!.opbrengst)}</p><p>{gramtekst(b.toets)}</p>
                    <details><summary>Werkwijze en aandachtspunten <ChevronDown size={16}/></summary><strong>Bij de oorspronkelijke proef voor vier bakken</strong><p>{b.werk}</p><p>{b.aandacht}</p><p>{b.thuis}</p></details>
                </div>}
                <p className={s.hint}>Tijd, temperatuur en belading afzonderlijk controleren. Dit is een werkkaart zonder productievrijgave.</p>
            </section>
        </div>
        {uit && <section className={s.extra}>
            <details>
                <summary>Ingrediëntkosten en rekenkamer <ChevronDown size={18}/></summary>
                <p>Vul de prijs per bruikbare kilo in, in de genoemde toestand. Verpakking en arbeid zijn apart. Een lege prijs blijft onbekend.</p>
                <div className={s.prijzen}>{uit.delen.map(y=><label key={y.id}>{y.naam}
                    {isMassa(y)?<input inputMode="decimal" placeholder="€ / kg" maxLength={14} value={prijzen[y.id]??''}
                        onChange={e=>prijs({...prijzen,[y.id]:e.target.value})}/> : <span>Handmatig</span>}
                </label>)}</div>
                {bedrag&&<p role="status"><strong>{bedrag.open?'Bekende regels':'Ingrediënten'} · {EUR(bedrag.bedrag)}</strong>
                    {bedrag.open?' · '+bedrag.open+' nog te controleren':bedrag.per!==null?' · '+EUR(bedrag.per)+' per portie':''}</p>}
                {batch ? <Button type="button" variant="ghost" onClick={()=>schrijf('Chef-partij.json',JSON.stringify(batch,null,2))}>Naar Chef · rekenbestand</Button> :
                    <p>Voor het Chef-rekenbestand zijn hele porties en unieke, lineaire gewichtsregels nodig. Controleer ook de ingevoerde prijzen.</p>}
            </details>
            <details>
                <summary>Proef vastleggen <ChevronDown size={18}/></summary>
                <div className={s.velden}>
                    <label>Partijcode<input value={partij} onChange={e=>code(e.target.value)}/></label>
                    <label>Actief incl. afwas (min)<input inputMode="decimal" value={tijd} onChange={e=>duur(e.target.value)}/></label>
                    <label>Goed gevuld (stuks)<input inputMode="numeric" value={goed} onChange={e=>vul(e.target.value)}/></label>
                </div>
                <label>Waarneming<textarea value={notitie} onChange={e=>noteer(e.target.value)}/></label>
                <label>Volgende keer<textarea value={volgende} onChange={e=>verbeter(e.target.value)}/></label>
                <label>Keuze<select value={keuze} onChange={e=>kies(e.target.value)}>
                    <option value="">Nog open</option><option>Opnieuw proeven</option><option>Behouden</option><option>Stoppen</option>
                </select></label>
                <Button type="button" icon={<Check size={17}/>} onClick={log}
                    disabled={!!(tijd&&!getal(tijd,true))||!!(goed&&!/^\d{1,7}$/.test(goed))}>Proefverslag bewaren</Button>
            </details>
            <p className={s.hint}>De weging, prijzen en proefnotities zijn tijdelijk. Download je verslag vóór je de werkkaart sluit.</p>
        </section>}
        <footer className={s.voet}><Button type="button" variant="ghost" icon={<ArrowLeft size={17}/>} onClick={terug}>Terug naar de inhoud</Button></footer>
    </article>;
}
