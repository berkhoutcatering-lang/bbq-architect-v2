'use client';

import { useState, useRef, useEffect } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Download, FolderOpen, Search, Wheat, Plus, Scale } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useOrg } from '@/lib/OrgContext';
import Button from '@/components/Button';
import type { Bron, Kaart, Recept } from '@/lib/kookboek/bron';
import { openBoek, schrijf, proefkaart, type Blad, type Boek } from '@/lib/kookboek/boek';
import { leesBoek, leesRecept } from './actions';
import Werkkaart from './Werkkaart';
import Schrijven from './Schrijven';
import s from './boek.module.css';

const strijk=(q:string)=>q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const nummers=(v:number)=>String(v).padStart(2,'0');
const bronnen={eigen:'Mijn boek',gerechten:'Gerechten',chef:'Chef',archief:'Archief'};
type Plank=Bron|'eigen';
type Keuze={recept:Recept; blad?:Blad; snel:boolean};
export default function Kookboek(){
    const {user,loading}=useAuth();
    const {orgId,loading:wacht}=useOrg();
    if(loading || wacht) return <p>Keuken openen…</p>;
    if(!user || !orgId) return <p>Log in en kies een winkel om je boek te openen.</p>;
    return <Bibliotheek key={user.id+orgId} gebruiker={user.id} org={orgId} />;
}

export function Beeld({foto}:{foto:string}) {
    const [stuk,valtUit]=useState(false);
    if(stuk) return <span className={s.vlag}>Foto niet leesbaar</span>;
    return <img referrerPolicy="no-referrer" alt="" src={foto}
        onError={()=>valtUit(true)} loading="lazy" className={s.prent} />;
}

export function Bibliotheek({gebruiker,org,start}:{gebruiker?:string;org?:string;start?:Boek}) {
    const [boek,zetBoek]=useState<Boek>(start??{formaat:'HB-kookboek-1',bladen:[]});
    const [bron,kies]=useState<Plank>(start?'eigen':'gerechten');
    const [zoek,wijzig]=useState(''), [filter,groep]=useState('Alles');
    const [pagina,blader]=useState(1), [kaarten,zetKaarten]=useState<Kaart[]>([]), [totaal,tel]=useState(0);
    const [fout,meld]=useState(''), [bezig,laad]=useState(false);
    const [open,toon]=useState<Keuze|null>(null);
    const [nieuw,schrijfNieuw]=useState(false), [gewijzigd,markeer]=useState(false);
    const [vorig,zetVorig]=useState(0);
    const taak=useRef(0), bestand=useRef<HTMLInputElement>(null);
    const lokaal=bron==='eigen';
    const leeg=()=>{meld('');blader(1);groep('Alles');wijzig('');zetKaarten([]);tel(0);};
    useEffect(()=>{
        const nr=++taak.current;
        meld('');
        if(bron==='eigen') {laad(false);return;}
        laad(true);zetKaarten([]);tel(0);
        const t=setTimeout(async()=>{
            try{
                const r=await leesBoek(org,zoek.trim(),pagina,bron);
                if(nr!==taak.current)return;
                if('error' in r) meld(r.error);
                else if(r.gebruiker!==gebruiker||r.organisatie!==org) meld('Kies je winkel opnieuw.');
                else {zetKaarten(r.kaarten);tel(r.totaal);}
            } catch { if(nr===taak.current) meld('De recepten zijn nu niet bereikbaar.'); }
            finally { if(nr===taak.current) laad(false); }
        },zoek?250:0);
        return ()=>{clearTimeout(t); taak.current++;};
    },[org,gebruiker,bron,zoek,pagina]);
    useEffect(()=>{
        if(!gewijzigd) return;
        function voor(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true;}
        window.addEventListener('beforeunload',voor);
        return ()=>window.removeEventListener('beforeunload',voor);
    },[gewijzigd]);
    async function lees(id:string,snel=false) {
        zetVorig(window.scrollY);
        if(lokaal) {
            const b=boek.bladen.find(b=>b.id===id);
            if(b) toon({recept:proefkaart(b,false),blad:b,snel});
        } else {
            const nr=++taak.current;
            laad(true); meld('');
            try{
                const r=await leesRecept(org,id);
                if(nr!==taak.current)return;
                if('error' in r){meld(r.error);return;}
                if(r.gebruiker!==gebruiker||r.organisatie!==org||r.recept.id!==id){meld('Open het boek opnieuw.');return;}
                toon({recept:r.recept,snel});
            }catch{if(nr===taak.current)meld('Dit recept kon niet worden opgehaald.');}
            finally{if(nr===taak.current)laad(false);}
        }
        window.scrollTo(0,0);
    }
    const terug=()=>{toon(null); requestAnimationFrame(()=>window.scrollTo(0,vorig));};
    const bewaar=()=>{
        schrijf('Hop-Bites-mijn-kookboek.json',JSON.stringify(boek));markeer(false);
    };
    async function importeer(f:File) {
        const nr=++taak.current;
        laad(true);meld('');
        try {
            const data=f.size<=50000000 && openBoek(await f.text());
            if(nr!==taak.current) return;
            if(!data) {meld('Kies een geldig .json-bestand van Mijn boek. Je huidige boek blijft staan.');return;}
            if(boek.bladen.length && !window.confirm('Dit opent een ander boek in dit scherm. Bewaar eerst je wijzigingen als je ze wilt houden. Doorgaan?'))return;
            zetBoek(data);markeer(false);kies('eigen');leeg();toon(null);
        } catch {meld('Openen is mislukt. Je huidige boek blijft staan.');}
        finally{if(nr===taak.current)laad(false);}
    }
    const zoekterm=strijk(zoek.trim());
    const secties=['Alles',...new Set(boek.bladen.map(b=>b.gang)),'Pitmaster','Korte route'].filter((a,i,x)=>x.indexOf(a)===i);
    const selectie:Kaart[]=lokaal ? boek.bladen.filter(b=>
        (filter==='Alles'||b.gang===filter||(filter==='Pitmaster'&&b.team===filter)||(filter==='Korte route'&&b.gemak)) &&
        strijk([b.id,b.naam,b.beschrijving,b.familie,b.accent,...b.regels.map(x=>x.naam)].join(' ')).includes(zoekterm)
    ).map(b=>({...b,foto:b.foto||null})) : kaarten;
    const omslag=lokaal && !zoek && filter==='Alles' && boek.bladen.find(b=>b.id==='W05');
    function bewaarFoto(foto?:string){
        if(!open?.blad) return;
        const blad={...open.blad,foto};
        const volgend={...boek,bladen:boek.bladen.map(x=>x.id===blad.id?blad:x)};
        if(new Blob([JSON.stringify(volgend)]).size>48000000){window.alert('Dit boek is te groot. Gebruik een kleinere foto.');return;}
        zetBoek(volgend);markeer(true);toon({...open,blad});
    }
    const toevoegen=(b:Blad)=>{
        const volgend={...boek,bladen:[b,...boek.bladen]};
        if(new Blob([JSON.stringify(volgend)]).size>48000000){window.alert('Dit boek is te groot. Gebruik een kleinere foto.');return;}
        zetBoek(volgend); markeer(true);schrijfNieuw(false);leeg();kies('eigen');zetVorig(0);
        toon({recept:proefkaart(b,false),blad:b,snel:false});window.scrollTo(0,0);
    };
    return <div className={s.boek}>
        <header className={s.balk}>
            <div className={s.merk}><Wheat size={26} strokeWidth={1.6}/><div>Hop &amp; Bites<small>Schoonoord · Drenthe</small></div></div>
            <nav aria-label="Boek" className={s.acties}>
                {open||nieuw ? <Button type="button" variant="ghost" icon={<ArrowLeft size={17}/>}
                    onClick={()=>nieuw?schrijfNieuw(false):terug()}>Inhoud</Button> : <>
                    {!start && <a href="/gerechten">Gerechten</a>}
                    <Button type="button" variant="ghost" icon={<FolderOpen size={16}/>} disabled={bezig}
                        onClick={()=>bestand.current?.click()}>Boek openen</Button>
                    <input type="file" accept=".json" aria-label="Boekbestand" hidden ref={bestand}
                        onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importeer(f);}} />
                </>}
                {!!boek.bladen.length && !nieuw && (lokaal||gewijzigd) &&
                    <Button type="button" variant="ghost" icon={<Download size={16}/>} onClick={bewaar}>Boek bewaren</Button>}
                {!open && !nieuw && <Button type="button" icon={<Plus size={16}/>} disabled={bezig}
                    onClick={()=>{schrijfNieuw(true);window.scrollTo(0,0);}}>Nieuw recept</Button>}
            </nav>
        </header>
        {gewijzigd && <p className={s.waarschuwing}>Kies Boek bewaren om je wijzigingen en eigen foto’s als bestand te houden.</p>}
        {nieuw ? <Schrijven toevoegen={toevoegen}/> : open ?
            <Werkkaart key={open.recept.id} recept={open.recept} blad={open.blad} snel={open.snel}
                bewaarFoto={bewaarFoto} terug={terug} /> : <>
            {!start && <div className={s.tabs}>{(Object.keys(bronnen) as Plank[]).map(b=>
                <Button type="button" variant="ghost" key={b} aria-pressed={bron===b}
                    onClick={()=>{if(bron!==b){leeg();kies(b);}}}>{bronnen[b]}</Button>)}</div>}
            {omslag && <section className={s.omslag}>
                <div className={s.covertekst}><div className={s.vlag}>Het keukenboek &nbsp; / &nbsp; Deel I</div>
                <h1>{omslag.naam.split(' met ')[0]} <em>{omslag.naam.includes(' en ')?'met '+omslag.naam.split(' en ').at(-1):omslag.naam.split(' met ')[1]}</em></h1>
                <p>{omslag.beschrijving}</p>
                <div className={s.acties}>
                    <Button type="button" onClick={()=>lees(omslag.id,true)} icon={<Scale size={18}/>}>20 naar 21,3 kg</Button>
                    <Button type="button" variant="ghost" onClick={()=>lees(omslag.id)}>Lees het recept</Button>
                </div>
                <small>W05 &nbsp; · &nbsp; {omslag.familie} &nbsp; / &nbsp; Proefrecept</small></div>
                {omslag.foto ? <div className={s.coverfoto}><Beeld foto={omslag.foto}/></div> :
                <div className={s.portie}>
                    <div className={s.vlag}>Per bak &nbsp; / &nbsp; na bereiding</div>
                    <div className={s.gewicht}>450 <em>gram</em></div>
                    <div className={s.verdeling} aria-hidden="true">{omslag.vulling.map(([naam,g],i)=>
                        <span key={i} style={{flex:g}} title={naam}/>)}</div>
                    {omslag.vulling.map(([naam,g],i)=><div className={s.component} key={i}>
                        <span>{naam}</span><b>{g} g</b></div>)}
                </div>}
            </section>}
            <section className={s.inhoud}>
                <div className={s.boven}>
                    <div><div className={s.vlag}>Receptenregister &nbsp; / &nbsp; {nummers(lokaal?selectie.length:totaal)}</div>
                        <h2>{lokaal?'Mijn keukenboek':bronnen[bron]}</h2></div>
                    <label className={s.zoek}><Search size={18}/><input aria-label="Zoek in recepten" type="search"
                        placeholder={lokaal?'Zoek op naam of ingrediënt':'Zoek op naam'} value={zoek} maxLength={70}
                        onChange={e=>{blader(1);wijzig(e.target.value);}}/></label>
                </div>
                {lokaal && !!boek.bladen.length && <div className={s.tabs}>{secties.map(k=>
                    <Button type="button" variant="ghost" key={k} aria-pressed={k===filter} onClick={()=>groep(k)}>{k}</Button>)}</div>}
                {fout && <p role="alert" className={s.waarschuwing}>{fout}</p>}
                {bezig ? <p role="status">Recepten ophalen…</p> : !selectie.length && !fout ?
                    <p className={s.infoblok}>{lokaal && !boek.bladen.length ? 'Maak je eerste recept of open het .json-bestand uit je offline keukenboek. Je boek blijft op dit apparaat.' : 'Geen recepten gevonden. Probeer een andere zoekterm of rubriek.'}</p> :
                    <div className={s.grid}>{selectie.map((k,j)=><Button type="button" variant="ghost" className={s.kaart} key={k.id} onClick={()=>lees(k.id)}>
                        {k.foto&&<span className={s.fotolijst}><Beeld foto={k.foto}/></span>}
                        <span className={s.kaarttekst}><span className={s.vlag}>{/^W\d\d$/.test(k.id)?k.id:nummers((pagina-1)*24+j+1)} &nbsp; / &nbsp; {k.gang||'Recept'}</span>
                            <strong>{k.naam}</strong>
                            {'accent' in k && typeof k.accent==='string' && k.accent && <em className={s.accent}>{k.accent}</em>}
                            <span className={s.lees}><BookOpen size={16}/> Werkkaart <ArrowRight size={15}/></span></span>
                    </Button>)}</div>}
                {!lokaal && (pagina>1 || totaal>24) && <div className={s.acties}>
                    <Button type="button" variant="ghost" disabled={pagina===1||bezig} onClick={()=>blader(pagina-1)}>Vorige</Button>
                    <span>Blad {pagina}</span><Button type="button" variant="ghost" disabled={pagina*24>=totaal||bezig} onClick={()=>blader(pagina+1)}>Volgende</Button>
                </div>}
            </section>
            <footer className={s.voet}>{lokaal?'Mijn boek blijft lokaal. Bewaar wijzigingen als bestand.':'De winkelrecepten worden alleen gelezen. Kies Mijn boek om een eigen bestand te openen.'}</footer>
        </>}
    </div>;
}
