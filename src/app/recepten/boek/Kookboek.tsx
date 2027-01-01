'use client';

import { useState, useRef, useEffect } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Download, FolderOpen, Search, Wheat, Plus, Scale } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useOrg } from '@/lib/OrgContext';
import Button from '@/components/Button';
import type { Bron, Kaart, Recept } from '@/lib/kookboek/bron';
import { openBoek, schrijf, proefkaart, type Blad, type Boek } from '@/lib/kookboek/boek';
import { apparaat, inpakken, uitpakken, type Handeling } from '@/lib/kookboek/apparaat';
import { leesKopie, schrijfKopie, uitleg, winkelActief } from '@/lib/kookboek/winkelkopie';
import { controleerEan } from '@/lib/winkel/ean';
import { leesBoek, leesRecept } from './actions';
import { leesWerkdag, pakWerkdag, type Werkstand } from '@/lib/kookboek/werkstand';
import Werkkaart from './Werkkaart';
import Schrijven from './Schrijven';
import s from './boek.module.css';

const strijk=(q:string)=>q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const nummers=(v:number)=>String(v).padStart(2,'0');
const bronnen={eigen:'Mijn boek',gerechten:'Gerechten',chef:'Chef',archief:'Archief'};
type Plank=Bron|'eigen';
type Keuze={recept:Recept; blad?:Blad; snel:boolean; proefdag?:boolean; hervat?:Werkstand};
export default function Kookboek(){
    const {user,loading}=useAuth();
    const {orgId,loading:wacht}=useOrg();
    if(loading || wacht) return <p>Keuken openen…</p>;
    if(!user || !orgId) return <p>Log in en kies een winkel om je boek te openen.</p>;
    return <Bibliotheek key={user.id+':'+orgId} gebruiker={user.id} org={orgId} />;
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
    const [bewerken,redigeer]=useState<Blad>();
    const [formulier,vuil]=useState(false);
    const [werk,bewaarWerk]=useState<Werkstand[]>([]);
    const [gewogen,werkGewijzigd]=useState(false);
    const [bericht,rapporteer]=useState('');
    const [opslag,schijf]=useState(false);
    const sessie=useRef(0);
    useEffect(()=>()=>{sessie.current++;},[org,gebruiker]);
    const [telblad,letOp]=useState(false);
    const [vorig,zetVorig]=useState(0);
    const taak=useRef(0), bestand=useRef<HTMLInputElement>(null);
    const lokaal=bron==='eigen';
    const [versie,onthoud]=useState(0);
    const [ingang,code]=useState('');
    const online=!start&&winkelActief(org,gebruiker);
    useEffect(()=>{
        if(!online)return;
        const params=new URLSearchParams(location.search);
        const c=controleerEan(params.get('ean'));
        if(c.ok)code(c.code);
        if(c.ok||params.get('eigen')==='1')kies('eigen');
    },[online]);
    async function winkelKopie(bewaar:boolean){
        if(!online||!org||!gebruiker||!lokaal||nieuw||opslag||bezig||(open&&!bewaar))return;
        const nummer=++sessie.current;
        const actief=()=>sessie.current===nummer;
        const vak={org,kok:gebruiker,vak:'boek'};
        schijf(true);meld('');rapporteer('');
        try{
            if(bewaar){
                const inhoud=inpakken({boek,werk},org,gebruiker);
                if(!inhoud){rapporteer('Controleer de telling en de grootte van het boek.');return;}
                if(!window.confirm('Wil je je recepten, eigen foto’s en open tellingen in je persoonlijke winkelkopie bewaren? Alleen jouw beheerdersaccount kan deze kopie openen. Je vervangt daarmee de laatst geopende versie.'))return;
                const v=await schrijfKopie(vak,inhoud,versie);
                if(!actief())return;
                onthoud(v);rapporteer('Winkelkopie opgeslagen · versie '+v+'. Open op het andere apparaat via Mijn boek → Winkelkopie openen.');
            }else{
                if(boek.bladen.length&&!window.confirm('Huidige invoer vervangen door de winkelkopie? Bewaar eerst je wijzigingen als bestand.'))return;
                const k=await leesKopie(vak);
                if(!actief())return;
                if(!k.versie){rapporteer('Nog geen winkelkopie. Open je persoonlijke boek en kies Bewaar in winkel.');return;}
                const dag=uitpakken(k.inhoud,org,gebruiker);
                if(!dag){rapporteer('De winkelkopie is onleesbaar of hoort bij een andere gebruiker. De huidige invoer blijft staan.');return;}
                zetBoek(dag.boek);bewaarWerk(dag.werk);letOp(false);leeg();toon(null);onthoud(k.versie);
                rapporteer('Winkelkopie geopend · versie '+k.versie+'. Controleer je partij en scan opnieuw.');
                window.scrollTo(0,0);
            }
            markeer(false);werkGewijzigd(false);
        }catch(e){if(actief())rapporteer(uitleg(e));}
        finally{if(actief())schijf(false);}
    }
    function origineel(blad:Blad){
        const bron=start?.bladen.find(b=>b.id===blad.id);
        return !!bron && JSON.stringify({...bron,foto:null})===JSON.stringify({...blad,foto:null});
    }
    function noteerStand(id:string,stand:Werkstand|null){
        bewaarWerk(lijst=>stand?[stand,...lijst.filter(v=>v.recept!==id)]:lijst.filter(v=>v.recept!==id));
        werkGewijzigd(true);rapporteer('');
    }
    function hervatten(w:Werkstand){
        const blad=boek.bladen.find(b=>b.id===w.recept);
        if(!blad)return;
        zetVorig(window.scrollY);
        toon({recept:proefkaart(blad,w.jus),blad,snel:false,hervat:w});
        window.scrollTo(0,0);
    }
    function werkdag(){
        const data=pakWerkdag(boek,werk,org??'',gebruiker??'');
        if(!data){window.alert('De werkdag kan niet worden bewaard. Controleer de invoer en de grootte van je boek.');return;}
        schrijf('Hop-Bites-werkdag-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json',data);
        markeer(false);werkGewijzigd(false);
        rapporteer('Download aangevraagd. Controleer je bestand. Hervat later via Boek openen en controleer de partij opnieuw.');
    }
    async function lokaleKopie(actie:Handeling){
        if(!org||!gebruiker||start||!lokaal||nieuw||opslag||bezig||(open&&actie!=='bewaar'))return;
        const nummer=++sessie.current;
        const actief=()=>sessie.current===nummer;
        schijf(true);meld('');rapporteer('');
        try{
            const r=await apparaat(actie,org,gebruiker,{boek,werk},actief);
            if(!actief())return;
            if(r.geopend){
                zetBoek(r.geopend.boek);bewaarWerk(r.geopend.werk);
                letOp(false);leeg();toon(null);window.scrollTo(0,0);
            }
            if(r.geopend||r.opgeslagen){markeer(false);werkGewijzigd(false);}
            rapporteer(r.bericht);
        }catch{
            if(actief())rapporteer('Lokale opslag mislukt. Controleer vrije ruimte, privacyinstellingen en andere tabbladen. Bewaar je werk als bestand.');
        }finally{if(actief())schijf(false);}
    }
    function stopSchrijven(){
        if(formulier&&!window.confirm('Je wijzigingen aan dit recept laten vervallen?'))return;
        schrijfNieuw(false);redigeer(undefined);vuil(false);
        requestAnimationFrame(()=>window.scrollTo(0,vorig));
    }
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
        if(!gewijzigd && !formulier && !(werk.length&&gewogen)) return;
        function voor(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true;}
        window.addEventListener('beforeunload',voor);
        return ()=>window.removeEventListener('beforeunload',voor);
    },[gewijzigd,formulier,gewogen,werk.length]);
    async function lees(id:string,snel=false,proefdag=false) {
        zetVorig(window.scrollY);rapporteer('');
        if(lokaal) {
            const b=boek.bladen.find(b=>b.id===id);
            const w=werk.find(w=>w.recept===id);
            if(w && !proefdag){hervatten(w);return;}
            if(b) toon({recept:proefkaart(b,false),blad:b,snel,proefdag});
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
    const terug=()=>{
        if(telblad && !werk.length && !window.confirm('De proefmetingen worden gewist. Toch terug naar de inhoud?'))return;
        letOp(false);toon(null); requestAnimationFrame(()=>window.scrollTo(0,vorig));};
    const bewaar=()=>{
        schrijf('Hop-Bites-mijn-kookboek.json',JSON.stringify(boek));markeer(false);
    };
    async function importeer(f:File) {
        const nr=++taak.current;
        laad(true);meld('');
        try {
            const raw=f.size<=50000000?await f.text():'';
            const dag=leesWerkdag(raw,org??'',gebruiker??'');
            const data=dag?.boek??openBoek(raw);
            if(nr!==taak.current) return;
            if(!data) {meld('Kies een geldig boek of een werkdag uit dezelfde winkel en hetzelfde account. Je huidige boek blijft staan.');return;}
            if(boek.bladen.length && !window.confirm('Dit opent een ander boek in dit scherm. Bewaar eerst je wijzigingen als je ze wilt houden. Doorgaan?'))return;
            bewaarWerk(dag?.werk??[]);werkGewijzigd(false);
            rapporteer(dag?'Werkdag geopend. Kies een telling om verder te gaan. Controleer de partij opnieuw.':'');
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
        if(bewerken && b.id!==bewerken.id)return;
        if(!bewerken && (boek.bladen.length>=500 || boek.bladen.some(k=>k.id===b.id))){
            window.alert('Geen ruimte voor dit recept of de code is al in gebruik.');return;
        }
        const volgend={...boek,bladen:bewerken?boek.bladen.map(x=>x.id===b.id?b:x):[b,...boek.bladen]};
        if(new Blob([JSON.stringify(volgend)]).size>48000000){window.alert('Dit boek is te groot. Gebruik een kleinere foto.');return;}
        if(!openBoek(JSON.stringify(volgend))){window.alert('Controleer de receptgegevens. Je oude boek is bewaard.');return;}
        if(werk.some(w=>w.recept===b.id)){
            if(!window.confirm('Het aanpassen van dit recept verwijdert de open telling bij dit recept. Doorgaan?'))return;
            noteerStand(b.id,null);
        }
        redigeer(undefined);vuil(false);rapporteer('');
        zetBoek(volgend); markeer(true);schrijfNieuw(false);leeg();kies('eigen');zetVorig(0);
        toon({recept:proefkaart(b,false),blad:b,snel:false});window.scrollTo(0,0);
    };
    return <div className={s.boek} inert={opslag} aria-busy={opslag}>
        <header className={s.balk}>
            <div className={s.merk}><Wheat size={26} strokeWidth={1.6}/><div>Hop &amp; Bites<small>Schoonoord · Drenthe</small></div></div>
            <nav aria-label="Boek" className={s.acties}>
                {open||nieuw ? <Button type="button" variant="ghost" icon={<ArrowLeft size={17}/>}
                    onClick={()=>nieuw?stopSchrijven():terug()}>Inhoud</Button> : <>
                    {!start && <a href="/gerechten">Gerechten</a>}
                    <Button type="button" variant="ghost" icon={<FolderOpen size={16}/>} disabled={bezig}
                        onClick={()=>bestand.current?.click()}>Boek openen</Button>
                    <input type="file" accept=".json" aria-label="Boekbestand" hidden ref={bestand}
                        onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importeer(f);}} />
                </>}
                {!nieuw&&!!werk.length&&lokaal&&<Button type="button" onClick={werkdag} icon={<Download size={16}/>}>Werkdag bewaren</Button>}
                {!!boek.bladen.length && !nieuw && (lokaal||gewijzigd) &&
                    <Button type="button" variant="ghost" icon={<Download size={16}/>} onClick={bewaar}>Boek bewaren</Button>}
                {!open && !nieuw && <Button type="button" icon={<Plus size={16}/>} disabled={bezig}
                    onClick={()=>{zetVorig(window.scrollY);schrijfNieuw(true);window.scrollTo(0,0);}}>Nieuw recept</Button>}
            </nav>
        </header>
        {online&&lokaal&&!nieuw&&<section className={s.winkelkopie} aria-label="Persoonlijke winkelkopie">
            <div className={s.acties}>
                <b>{opslag?'Even geduld…':versie?'Winkelkopie · v'+versie:'Mijn winkelkopie'}</b>
                {!open&&<Button type="button" disabled={bezig||opslag} variant="ghost" onClick={()=>winkelKopie(false)}>Winkelkopie openen</Button>}
                {!!boek.bladen.length&&<Button type="button" disabled={bezig||opslag} onClick={()=>winkelKopie(true)}>Bewaar in winkel</Button>}
            </div>
            <small>Voor je eigen beheerdersaccount, ook op een ander apparaat. Sla na wijzigingen zelf op. Download een reservekopie vóór het wisselen.</small>
            {!!ingang&&<p>Artikelcode {ingang} staat klaar bij de inpaktafel. Kies het juiste recept en controleer het artikel.</p>}
        </section>}
        {!start&&org&&gebruiker&&lokaal&&!nieuw&&<details className={s.fotokeuze}>
            <summary>Werkdag op dit apparaat</summary>
            <p>Alleen na jouw klik. Deze browser bewaart één kopie per winkel en account, ook na uitloggen. Gebruik een vertrouwd apparaat en maak daarnaast een download. Browsergegevens kunnen worden gewist.</p>
            <div className={s.acties}>
                <Button type="button" disabled={bezig||opslag||!boek.bladen.length} onClick={()=>lokaleKopie('bewaar')}>Op dit apparaat bewaren</Button>
                {!open&&<>
                    <Button type="button" variant="ghost" disabled={bezig||opslag} onClick={()=>lokaleKopie('open')}>Lokale kopie openen</Button>
                    <Button type="button" variant="ghost" disabled={bezig||opslag} onClick={()=>lokaleKopie('wis')}>Lokale kopie wissen</Button>
                </>}
            </div>
        </details>}
        {gewijzigd && <p className={s.waarschuwing}>Kies Boek bewaren om je wijzigingen en eigen foto’s als bestand te houden.</p>}
        {lokaal && !nieuw && bericht && <p className={s.melding} role="status">{bericht}</p>}
        {lokaal && !nieuw && werk.length>0 && gewogen && <p className={s.melding}>Kies <b>Werkdag bewaren</b> vóór het sluiten. Dit bewaart je boek en de invoer van de Inpaktafel in één bestand.</p>}
        {nieuw ? <Schrijven blad={bewerken} wijzig={vuil} toevoegen={toevoegen}/> : open ?
            <Werkkaart key={open.recept.id} recept={open.recept} blad={open.blad} snel={open.snel} proefdag={open.proefdag}
                hervat={open.hervat} winkel={org} gekoppeld={!!open.blad && origineel(open.blad)}
                updateWerk={stand=>noteerStand(open.recept.id,stand)}
                bewaarFoto={bewaarFoto} terug={terug} letOp={letOp} /> : <>
            {!start && <div className={s.tabs}>{(Object.keys(bronnen) as Plank[]).map(b=>
                <Button type="button" variant="ghost" key={b} aria-pressed={bron===b}
                    onClick={()=>{if(bron!==b){leeg();kies(b);}}}>{bronnen[b]}</Button>)}</div>}
            {lokaal && !!werk.length && <section className={s.dag}>
                <span className={s.vlag}>Inpaktafel · Verder met je telling</span>
                {werk.map(w=>{
                    const blad=boek.bladen.find(b=>b.id===w.recept)!;
                    return <div key={w.recept}><div><strong>{blad.naam}</strong><br/>
                        {w.tafel.code||'Nog geen partijcode'} · {w.tafel.metingen.filter(Boolean).length} van {w.tafel.metingen.length} ingevuld</div>
                        <Button type="button" onClick={()=>hervatten(w)}>Hervatten</Button>
                        <Button type="button" variant="ghost" onClick={()=>{
                            if(window.confirm('Telling uit je werkdag halen? Bewaar eerst je telrapport als je klaar bent.'))noteerStand(w.recept,null);
                        }}>Uit lijst</Button></div>;
                })}
            </section>}
            {omslag && <section className={s.omslag}>
                <div className={s.covertekst}><div className={s.vlag}>Het keukenboek &nbsp; / &nbsp; Inpaktafel</div>
                <h1>{omslag.naam.split(' met ')[0]}{omslag.naam.includes(' met ')&&<em>met {omslag.naam.split(' met ').slice(1).join(' met ')}</em>}</h1>
                <p>{omslag.beschrijving}</p>
                <div className={s.acties}>
                    {boek===start&&!werk.some(w=>w.recept===omslag.id)&&<Button type="button" onClick={()=>lees(omslag.id,true,true)}>Start proefdag</Button>}
                    {origineel(omslag)&&!werk.some(w=>w.recept===omslag.id)&&<Button type="button" variant="ghost" onClick={()=>lees(omslag.id,true)} icon={<Scale size={18}/>}>20 naar 21,3 kg</Button>}
                    <Button type="button" variant="ghost" onClick={()=>lees(omslag.id)}>{werk.some(w=>w.recept===omslag.id)?'Hervat telling':'Lees het recept'}</Button>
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
                    <p className={s.infoblok}>{lokaal && !boek.bladen.length ? 'Maak je eerste recept of open het .json-bestand uit je offline keukenboek. Het blijft lokaal tot je zelf voor de winkelkopie kiest.' : 'Geen recepten gevonden. Probeer een andere zoekterm of rubriek.'}</p> :
                    <div className={s.grid}>{selectie.map((k,j)=><div key={k.id} className={s.map}><Button type="button" variant="ghost" className={s.kaart} key={k.id} onClick={()=>lees(k.id)}>
                        {k.foto&&<span className={s.fotolijst}><Beeld foto={k.foto}/></span>}
                        <span className={s.kaarttekst}><span className={s.vlag}>{/^W\d\d$/.test(k.id)?k.id:nummers((pagina-1)*24+j+1)} &nbsp; / &nbsp; {k.gang||'Recept'}</span>
                            <strong>{k.naam}</strong>
                            {'accent' in k && typeof k.accent==='string' && k.accent && <em className={s.accent}>{k.accent}</em>}
                            <span className={s.lees}><BookOpen size={16}/> Werkkaart <ArrowRight size={15}/></span></span>
                    </Button>
                    {lokaal && <Button type="button" className={s.bewerk} variant="ghost" aria-label={'Bewerk '+k.naam}
                        onClick={()=>{zetVorig(window.scrollY);redigeer(boek.bladen.find(b=>b.id===k.id));schrijfNieuw(true);window.scrollTo(0,0);}}>Bewerken</Button>}
                    </div>)}</div>}
                {!lokaal && (pagina>1 || totaal>24) && <div className={s.acties}>
                    <Button type="button" variant="ghost" disabled={pagina===1||bezig} onClick={()=>blader(pagina-1)}>Vorige</Button>
                    <span>Blad {pagina}</span><Button type="button" variant="ghost" disabled={pagina*24>=totaal||bezig} onClick={()=>blader(pagina+1)}>Volgende</Button>
                </div>}
            </section>
            <footer className={s.voet}>{lokaal?'Bewaar je boek en eigen foto’s als bestand.':'De winkelrecepten worden alleen gelezen. Kies Mijn boek om een eigen bestand te openen.'}</footer>
        </>}
    </div>;
}
