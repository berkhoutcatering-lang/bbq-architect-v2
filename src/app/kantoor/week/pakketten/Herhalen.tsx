'use client';
import {useEffect,useRef,useState} from 'react';
import {useOrg} from '@/lib/OrgContext';
import {useAuth} from '@/lib/AuthContext';
import {vandaagISO} from '@/lib/websiteBijsturing';
import {datum,type Pakket} from '@/lib/kantoor/pakketten/pakket';
import {volgende,ritmes,type Plan,type Actie} from '@/lib/werkdag/dag';
import {leesPlannen,werkBij} from '../../werkdag/actions';
import s from '../../werkdag/dag.module.css';

export default function Herhalen({pakket,laad}:{pakket:Pakket;laad:(p:Pakket)=>void}){
    const {orgId}=useOrg(),{user}=useAuth();
    const [lijst,zet]=useState<Plan[]|null>(null);
    const [open,toon]=useState(false),[fout,meld]=useState(''),[keuze,kies]=useState('');
    const [ritme,stel]=useState<Plan['ritme']>('los'),[bezig,laadStatus]=useState(false);
    const slot=useRef(false);
    const kok=user?.id;
    const actief=lijst?.find(p=>p.id===keuze);
    const nieuw=actief?volgende(actief,vandaagISO()):null;
    const [product,ontvang]=useState('');
    useEffect(()=>{
        const params=new URLSearchParams(location.search);
        const artikel=params.get('product'),id=params.get('plan');
        if(artikel&&/^[a-f0-9-]{36}$/i.test(artikel))ontvang(artikel);
        if(id&&/^[a-f0-9-]{36}$/i.test(id)){kies(id);toon(true);}
    },[]);
    useEffect(()=>{
        if(!open||!orgId||!kok)return;
        let loopt=true;
        leesPlannen({org:orgId,kok}).then(r=>{
            if(loopt){zet(r);if(!r)meld('Opzetten niet beschikbaar. Controleer de winkel en je rechten.');
                else {const p=r.find(x=>x.id===keuze);if(p)stel(p.ritme);}}
        }).catch(()=>{if(loopt)meld('Geen verbinding met de winkel.');});
        return ()=>{loopt=false;};
    },[open,kok,orgId,keuze]);
    async function bewaar(actie:Actie){
        if(slot.current)return;
        slot.current=true;laadStatus(true);meld('');
        try{
            const r=await werkBij({org:orgId,kok},actie);
            if(r){meld(r);return;}
            const opslaan=actie.actie!=='archief';
            const l=await leesPlannen({org:orgId,kok});
            zet(l);kies(opslaan?actie.id:'');meld(!l?'Opgeslagen. Heropen voor de nieuwste lijst.':opslaan?'Opzet bewaard. Publiceren en mailen vragen apart akkoord.':'Uit je lijst gehaald. Je website en geplande mail blijven ongewijzigd.');
        }catch{meld('Controleer je lijst voordat je opnieuw probeert.');}
        finally{slot.current=false;laadStatus(false);}
    }
    const kan=!!lijst&&!bezig&&!!pakket.titel.trim();
    return <div className={s.plannen}>
        {product&&!pakket.regels.some(r=>r.id===product)&&<p>
            <button type="button" disabled={pakket.regels.length>=20} onClick={()=>{
                laad({...pakket,regels:[...pakket.regels,{id:product,eenheid:'stuk',per:'1',apart:''}]});
            }}>Voeg de gekozen bak toe</button> Controleer naam en winkelbuffer hieronder.</p>}
        <button type="button" aria-expanded={open} onClick={()=>{toon(!open);meld('');}}>Mijn bewaarde pakketten</button>
        {open&&<div>
            <label>Opzet<select disabled={bezig} value={keuze} onChange={e=>{kies(e.target.value);meld('');}}>
                <option value="">Nieuwe opzet</option>{lijst?.map(p=><option key={p.id} value={p.id}>{p.pakket.titel} · {p.pakket.sluit}</option>)}
            </select></label>
            {actief&&<><button type="button" onClick={()=>laad(actief.pakket)}>Open bewaarde opzet</button>
            {nieuw&&<button type="button" onClick={()=>laad(nieuw)}>Herhaal voor {datum(nieuw.afhalen[0].dag)}</button>}</>}
            <label>Herinnering<select value={ritme} onChange={e=>stel(e.target.value as Plan['ritme'])}>
                {Object.entries(ritmes).map(([k,t])=><option key={k} value={k}>{t}</option>)}
            </select></label>
            <button type="button" disabled={!kan} onClick={()=>void bewaar({actie:'plan',id:crypto.randomUUID(),versie:0,ritme,pakket})}>Bewaar als nieuw</button>
            {actief&&<>
                <button type="button" disabled={!kan} onClick={()=>{if(window.confirm('De opzet van '+actief.pakket.titel+' vervangen door de huidige invoer?'))void bewaar({...actief,actie:'plan',ritme,pakket});}}>Vervang opzet</button>
                <button type="button" disabled={bezig} onClick={()=>{if(window.confirm('Deze opzet uit de lijst halen? De website en eventuele mailplanning blijven staan.'))void bewaar({actie:'archief',id:actief.id,versie:actief.versie});}}>Uit lijst halen</button></>}
            <p>Vul een titel in om een opzet te bewaren. Een herhaling schuift de data op. Vul daarna de capaciteit en aantallen opnieuw in. Controleer voorraad, prijs en tijden. De herinnering verschijnt in <a href="/kantoor/werkdag">Mijn werkdag</a>.</p>
            {fout&&<p role="status">{fout}</p>}
        </div>}
    </div>;
}
