'use client';
import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@/lib/AuthContext';
import {useOrg} from '@/lib/OrgContext';
import {datum,maat,plus} from '@/lib/kantoor/pakketten/pakket';
import {aandacht,behoefte,volgende,uitkomst,ritmes,taakvolgorde,type Dag,type Artikel,type Actie,type Ronde} from '@/lib/werkdag/dag';
import {leesDag,werkBij} from './actions';
import s from './dag.module.css';

const euro=(n:number|null)=>n===null?'—':(n/100).toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
const compact=(n:number,u:Artikel['eenheid'])=>maat(n,u);
const filters={ongeteld:'Nog tellen',tekort:'Tekort',datum:'Datum',bestel:'Bijbestellen',lijst:'Op de lijst',kaart:'Etikettekst',beeld:'Foto',alle:'Alles'};
type Filter=keyof typeof filters;
type Bewaar=(actie:Actie)=>Promise<boolean>;
const links=[
    ['Kookboek en inpakken','/recepten/boek?eigen=1'],['Weekplanning','/kantoor/week'],['Pakket samenstellen','/kantoor/week/pakketten'],
    ['Afhaallijst','/kantoor/week/afhalen'],['Mailkamer','/kantoor/week/mail'],['Bestellijst','/winkel/bestellijst'],
];
export default function Werkdag(){
    const {user,loading}=useAuth();
    const {orgId,loading:wacht}=useOrg();
    return <main className={s.dag}>
        <nav className={s.boven}><a href="/kantoor">← Kantoor</a><span>Hop &amp; Bites</span><a href="/kantoor/besluiten">Besluiten →</a></nav>
        {loading||wacht?<p>Winkel openen…</p>:!user||!orgId?<p>Meld je aan en kies een winkel.</p>:
            <Scherm key={user.id+orgId} kok={user.id} org={orgId}/>}
    </main>;
}
function Scherm({org,kok}:{org:string;kok:string}){
    const [stand,zet]=useState<Dag|null>(null),[melding,meld]=useState(''),[laden,bezig]=useState(true);
    const [oud,verouderd]=useState(false),[tijd,klok]=useState('');
    const nummer=useRef(0),slot=useRef(false);
    async function haal(bericht=''){
        const v=++nummer.current;
        bezig(true);meld('');
        try{
            const r=await leesDag({org,kok});
            if(nummer.current!==v)return;
            if('error' in r){meld(r.error);verouderd(true);return;}
            zet(r.dag);meld(bericht);verouderd(false);
            klok(new Date().toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam'}));
        }catch{if(nummer.current===v){verouderd(true);meld('Controleer de verbinding. Ververs eerst.');}}
        finally{if(nummer.current===v)bezig(false);}
    }
    useEffect(()=>{void haal();return ()=>{nummer.current++;};},[org,kok]);
    useEffect(()=>{
        if(!stand)return;
        const t=window.setTimeout(()=>verouderd(true),5*60*1000);
        return ()=>clearTimeout(t);
    },[stand]);
    const bewaar:Bewaar=async keuze=>{
        if(laden||slot.current||oud)return false;
        slot.current=true;bezig(true);meld('');
        try{
            const fout=await werkBij({org,kok},keuze);
            if(fout){meld(fout);verouderd(true);return false;}
            await haal(keuze.actie==='eerste'?'Eerste stand geboekt.':keuze.actie==='bestel'?'Op de bestellijst gezet. Er is niets verstuurd.':'Resultaat bewaard.');
            return true;
        }catch{meld('Controleer de stand vóór je opnieuw probeert.');verouderd(true);return false;}
        finally{slot.current=false;bezig(false);}
    };
    const taken=stand?taakvolgorde(stand):[];
    const spoed=taken.filter(t=>t.spoed),gewoon=taken.filter(t=>!t.spoed);
    const d=stand;
    const ontvangen=d?.recent.filter(x=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date(x.tijd))===d.dag).reduce((a,r)=>a+r.ontvangen,0)??0;
    return <>
        <header className={s.kop}><div><small>{d?datum(d.dag):'De makerij'}</small><h1>Mijn werkdag</h1></div>
        <button disabled={laden} onClick={()=>void haal()}>{laden?'Bijwerken…':'Ververs'+(tijd?' · '+tijd:'')}</button></header>
        <nav className={s.snel}>{links.map(([naam,pad])=><a key={pad} href={pad}>{naam}</a>)}</nav>
        {(melding||oud)&&<div role="status" className={s.status}>{melding} {oud&&<>Controleer de actuele stand. <button disabled={laden} onClick={()=>void haal()}>Nu verversen</button></>}</div>}
        {d&&<>
        <div className={s.raster}>
        <section className={s.eerst}><small>Eerst regelen</small>
            {!taken.length&&<p>Geen open signalen uit de gecontroleerde onderdelen. Bekijk je keukenplanning.</p>}
            {[...spoed,...gewoon.slice(0,3)].map(t=><a key={t.link} href={t.link} className={s.taak}>{t.titel}<span aria-hidden>→</span></a>)}
            {gewoon.length>3&&<details><summary>Later vandaag ({gewoon.length-3})</summary>
                {gewoon.slice(3).map(t=><a key={t.link} className={s.taak} href={t.link}>{t.titel} →</a>)}</details>}
        </section>
        <section><small>Winkel vandaag</small><h2>{euro(d.kassa.omzet)}</h2>
            <p>{d.kassa.bonnen} {d.kassa.bonnen===1?'verkoopbon':'verkoopbonnen'} · omzet inclusief tegenbonnen</p>
            <div className={s.rij}><a href="/verkoop/toonbank">Kassacontrole</a><a href="/kantoor/ruimte/cijfers">Weekrapport</a></div>
            <p>{ontvangen} {ontvangen===1?'bak':'bakken'} vandaag ontvangen uit de laatste 25 partijen.</p>
        </section>
        </div>
        <section><div className={s.rij}><h2>Afhalen</h2><a href="/kantoor/week/afhalen">Orders en afhaalcodes →</a></div>
        {d.orders===null?<p>Afhaalstaten niet beschikbaar.</p>:<>
            {d.orders.filter(r=>r.status==='Te ontvangen').map((r,i)=><div className={s.regel} key={i}>
                <b>{r.aantal} × {r.titel}</b><span>{datum(r.dag)} · {r.van}–{r.tot}</span><b>{euro(r.bedrag)}</b></div>)}
            {!d.orders.some(r=>r.status==='Te ontvangen')&&<p>Geen open reserveringen voor weekpakketten.</p>}
            <p>Afgelopen zeven dagen en vandaag · {d.orders.filter(r=>r.status==='Afgehaald'&&r.dag>=plus(d.dag,-7)&&r.dag<=d.dag).reduce((a,r)=>a+r.aantal,0)} opgehaald volgens de afhaallijst.</p>
        </>}</section>
        <Voorraad d={d} bewaar={bewaar} uit={laden||oud}/>
        <section><div className={s.rij}><h2>Partijen</h2><a href="/recepten/boek?eigen=1">Kookboek openen →</a></div>
        {d.recent.length===0?<p>Geen bevestigde keukenontvangsten gevonden.</p>:<details><summary>{d.recent.length===1?'Laatste ontvangst':'Laatste '+d.recent.length+' ontvangsten'}</summary>
            {d.recent.map(r=><div key={r.bewijs} className={s.regel}>
                <div><b>{r.partij} · {d.producten.find(v=>v.id===r.product)?.naam??r.recept}</b>
                <p>{maat(r.ontvangen,'stuk')} · houdbaarheidsdatum {r.houdbaar} · logboek {r.bewijs}</p></div>
                <a href={'/voorraad/winkel?product='+r.product}>Controleer artikel</a>
                <a href={'/kantoor/week/pakketten?product='+r.product}>Maak pakket</a></div>)}</details>}
        </section>
        <div className={s.raster}>
        <section><small>Aanbod en herhaling</small><h2>Winkelacties</h2>
            <p>{d.website?.dicht?'Sluiting ingesteld.':d.website?.titel&&d.website.tot&&d.website.tot>=d.dag?d.website.titel+' · '+d.website.van+' t/m '+d.website.tot:'Geen actueel of gepland aanbod opgeslagen.'}</p>
            <p>Instelling in Architect · {d.kanalen.online?'online reserveren':d.kanalen.site?'reserveren in de winkel':'websitekoppeling uit'}</p>
            {d.plannen.map(p=>{const nieuw=volgende(p,d.dag);return <a className={s.taak} key={p.id} href={'/kantoor/week/pakketten?plan='+p.id}>
                {p.pakket.titel} · {ritmes[p.ritme]}{nieuw?' · volgende afhaaldag '+datum(nieuw.afhalen[0].dag):''} →</a>;})}
            <a href="/kantoor/week/pakketten">Pakket, website en sociale kaart →</a>
        </section>
        <section><small>Nieuwsbrief</small><h2>{d.mail.wacht} in wachtrij</h2>
            <p>{d.mail.overgedragen} overgedragen in 7 dagen · {d.mail.onzeker} na te kijken</p>
            <p>Instelling · {d.kanalen.mail?'taak en planning aan':'verzending of planning uit'}</p>
            <a href="/kantoor/week/mail">Controleer de mailplanning →</a>
            <p><a href="/kantoor/week/mail/historie">Bestaande adressen controleren</a></p>
        </section></div>
        <Evaluatie d={d} bewaar={bewaar} uit={laden||oud}/>
        <nav className={s.snel}><a href="/kantoor/ruimte/ontvangst">Levering</a><a href="/kantoor/ruimte/factuur">Factuur en prijs</a>
            <a href="/kantoor/ruimte/keuken">Keuken</a><a href="/kantoor/ruimte/bierkenner">Bierkenner</a><a href="/kantoor/ruimte/etalage">Etalage en beeld</a>
            <a href="/kantoor/ruimte/klant">Klanten</a><a href="/kantoor/ruimte/onderhoud">Onderhoud</a><a href="/kantoor">Alle kamers</a></nav>
        </>}
    </>;
}
function Voorraad({d,bewaar,uit}:{d:Dag;bewaar:Bewaar;uit:boolean}){
    const [zoek,wijzig]=useState(''),[filter,kies]=useState<Filter>('ongeteld'),[max,meer]=useState(12);
    useEffect(()=>{
        function volg(){
            const k=location.hash.slice(1);
            if(Object.prototype.hasOwnProperty.call(filters,k)){
                kies(k as Filter);wijzig('');meer(12);document.getElementById('artikelen')?.scrollIntoView();
            }
        }
        volg();window.addEventListener('hashchange',volg);
        return ()=>window.removeEventListener('hashchange',volg);
    },[]);
    const sleutel=zoek.toLowerCase().trim();
    const regels=d.producten.filter(p=>(!sleutel||[p.naam,p.ean,p.leverancier].some(v=>v?.toLowerCase().includes(sleutel))) &&
        (filter==='alle'||aandacht(p,d.dag)[filter])).sort((a,b)=>filter==='datum'?(a.tht??'').localeCompare(b.tht??''):
        filter==='bestel'?(a.leverancier??'').localeCompare(b.leverancier??''):0);
    return <section id="artikelen"><div className={s.rij}><h2>Winkelvoorraad</h2><a href="/voorraad/winkel/codes">Codekaart →</a></div>
        <p>Fysiek tellen doe je één keer per artikel. Alle aanwezige stuks tellen mee, ook de reserveringen. Een nieuwe partij ontvang je apart vanuit het boek.</p>
        <div className={s.rij}>
            <label>Zoek of scan<input type="search" value={zoek} placeholder="Naam, leverancier of barcode" onChange={e=>{wijzig(e.target.value);kies('alle');meer(12);}}/></label>
            <label>Toon<select value={filter} onChange={e=>{kies(e.target.value as Filter);meer(12);}}>{Object.entries(filters).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
            <span>{regels.length} van {d.producten.length}</span>
        </div>
        {regels.slice(0,max).map(p=><Kaart key={p.id+p.versie} p={p} bewaar={bewaar} uit={uit}/>)}
        {regels.length>max&&<button onClick={()=>meer(max+20)}>Meer tonen</button>}
        <p><a href="/kantoor/ruimte/bestellen">Per leverancier nakijken en bestellen →</a></p>
    </section>;
}
function Kaart({p,bewaar,uit}:{p:Artikel;bewaar:Bewaar;uit:boolean}){
    const bestel=behoefte(p),eerste=p.voorraad===null;
    const [n,aantal]=useState(bestel?String(bestel):''),[tht,kies]=useState(''),[zonder,vink]=useState(false);
    const tel=(waarde:number)=>compact(waarde,p.eenheid);
    const geldig=/^\d{1,7}$/.test(n)&& (eerste?+n===0||!!tht||zonder:+n>0);
    async function slaOp(){
        if(!geldig||uit)return;
        const handeling=eerste?'als eerste voorraad registreren':'op de bestaande bestellijst zetten';
        if(!window.confirm(p.naam+' · '+tel(+n)+' '+handeling+'?'+(eerste?' Controleer of een nieuwe keukenpartij hier nog buiten valt.':' Dit verstuurt geen bestelling.')))return;
        const r={id:crypto.randomUUID(),product:p.id,stand:p.versie,aantal:+n,akkoord:true as const};
        await bewaar(eerste?{...r,actie:'eerste',datum:+n===0?null:tht||null,zonder:+n>0&&zonder}:{...r,actie:'bestel'});
    }
    return <details className={s.product}>
        <summary><b>{p.naam}</b><span>{eerste?'Nog tellen':p.vrij==null?'Vrij onbekend':tel(p.vrij)+' vrij'}</span></summary>
        <div className={s.rij}><span>{p.leverancier??'Geen leverancier'} · {p.ean??'Geen EAN'}</span><span>{p.tht?'Datum '+p.tht:'Geen datum'} · {p.sticker?'ontvangst via sticker':'controleer de ontvangstroute'}</span></div>
        <p>{eerste?'Beginstand ontbreekt':tel(p.voorraad!)+' aanwezig'} · {tel(p.bezet)} gereserveerd {p.opLijst!==null&&'· '+tel(p.opLijst)+' op de bestellijst'}</p>
        <p>Inkoop excl. {euro(p.kost)} · verkoop incl. {euro(p.prijs)} {p.per?'per '+tel(p.per):''}. {p.verkocht!==null?tel(p.verkocht)+' bruto afgeboekt voor verkoop in 28 volle dagen.':'Geen gemeten verkoopafboekingen in 28 volle dagen.'}</p>
        {eerste&&p.sticker!==false&&<p>{p.sticker?'Dit artikel komt binnen via de sticker. Gebruik de ontvangstroute op de artikelkaart.':'Controleer de ontvangstroute op de artikelkaart vóór de eerste telling.'}</p>}
        {(eerste&&p.sticker===false||bestel>0)&&<div className={s.rij}>
            <label>{eerste?'Geteld':'Besteladvies'} ({p.eenheid})<input inputMode="numeric" value={n} maxLength={7} onChange={e=>aantal(e.target.value)}/></label>
            {eerste&&+n>0&&<>
                <label>Oudste datum<input type="date" disabled={zonder} value={tht} onChange={e=>kies(e.target.value)}/></label>
                <label><input type="checkbox" checked={zonder} onChange={e=>{kies('');vink(e.target.checked);}}/> Geen datum van toepassing</label>
            </>}
            <button disabled={uit||!geldig} onClick={slaOp}>{eerste?'Bevestig telling':'Op bestellijst'}</button>
        </div>}
        <div className={s.rij}>
            <a href={'/voorraad/winkel?product='+p.id}>Artikelkaart</a>
            {p.ean&&p.eenheid==='stuk'&&p.alcohol===false&&<a href={'/recepten/boek?ean='+encodeURIComponent(p.ean)}>Open in keuken</a>}
            {p.alcohol===false&&p.eenheid==='stuk'&&!eerste&&<a href={'/kantoor/week/pakketten?product='+p.id}>Naar pakket</a>}
            {!p.foto&&<a href="/verkoop/fotostraat">Eigen foto toevoegen</a>}
        </div>
    </details>;
}
const velden=[['aantal','Verkocht'],['minuten','Werkminuten'],['afval','Over of uitval'],['opbrengst','Omzet excl. (€)'],['inkoop','Inkoop excl. (€)'],['extra','Overige kosten excl. (€)'],['uurtarief','Arbeid per uur (€)']] as const;
const bedrag=(t:string)=>/^\d{1,6}([.,]\d{1,2})?$/.test(t)?Math.round(100*Number(t.replace(',','.'))):NaN;
function Evaluatie({d,bewaar,uit}:{d:Dag;bewaar:Bewaar;uit:boolean}){
    const [naam,kies]=useState(''),[tekst,zet]=useState<Record<string,string>>({}),[notitie,noteer]=useState('');
    const code=useRef('');
    const getal=(k:string)=>/^\d{1,7}$/.test(tekst[k]??'')?Number(tekst[k]):NaN;
    const r:Ronde={naam,dag:d.dag,aantal:getal('aantal'),minuten:getal('minuten'),afval:getal('afval'),
        opbrengst:bedrag(tekst.opbrengst??''),inkoop:bedrag(tekst.inkoop??''),extra:bedrag(tekst.extra??''),uurtarief:bedrag(tekst.uurtarief??''),notitie};
    const klaar=naam.trim()&&r.aantal>0&&velden.every(([k])=>Number.isSafeInteger(r[k]));
    const klaarzetten=async()=>{
        if(!klaar||!window.confirm('Resultaat van '+naam+' bewaren? Dit wijzigt geen voorraad of boekhouding.'))return;
        code.current ||= crypto.randomUUID();
        if(await bewaar({actie:'ronde',id:code.current,ronde:r})){code.current='';zet({});noteer('');kies('');}
    };
    const vorig=d.rondes.find(x=>x.naam.toLowerCase()===naam.trim().toLowerCase());
    return <section><small>Vergelijk per tien verkochte stuks</small><h2>Wat leverde de ronde op?</h2>
        <details><summary>Ronde vastleggen</summary>
        <p>Vul de werkelijke aantallen en kosten van de hele ronde in, inclusief uitval. Dit is een interne berekening.</p>
        <label>Naam van de actie<input value={naam} maxLength={80} list="namen" onChange={e=>kies(e.target.value)}/></label>
        <datalist id="namen">{[...new Set([...d.plannen.map(p=>p.pakket.titel),...d.rondes.map(r=>r.naam)])].map(n=><option key={n}>{n}</option>)}</datalist>
        <div className={s.rij}>{velden.map(([k,t],i)=><label key={k}>{t}<input value={tekst[k]??''} inputMode={i<3?'numeric':'decimal'} onChange={e=>zet({...tekst,[k]:e.target.value})}/></label>)}</div>
        <label>Volgende keer<input maxLength={180} value={notitie} onChange={e=>noteer(e.target.value)}/></label>
        {klaar&&<p>Bijdrage na arbeid {euro(uitkomst(r).bijdrage)} · {uitkomst(r).perTien} min per tien
            {vorig&&' · vorige ronde '+uitkomst(vorig).perTien+' min per tien'}</p>}
        <button disabled={!klaar||uit} onClick={klaarzetten}>Bewaar resultaat</button></details>
        {d.rondes.slice(0,8).map((v,i)=><div key={i} className={s.regel}><div><b>{v.naam} · {v.dag}</b><p>{v.aantal} verkocht · {v.afval} over of uitval · {v.notitie}</p></div><b>{euro(uitkomst(v).bijdrage)} · {uitkomst(v).perTien} min per tien</b></div>)}
    </section>;
}
