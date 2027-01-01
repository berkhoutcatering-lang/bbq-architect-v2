'use client';
import { useState, useEffect, useRef } from 'react';
import { useOrg } from '@/lib/OrgContext';
import { useAuth } from '@/lib/AuthContext';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { datum } from '@/lib/kantoor/pakketten/pakket';
import { formatEur } from '@/lib/format';
import { reserveringen, type Reservering } from './actions';
import s from './afhalen.module.css';

export default function Afhalen(){
    const {orgId}=useOrg(), {user}=useAuth();
    return <Werkblad>
        <WerkbladKop titel="Weekpakketten afhalen" terug={{href:'/kantoor/werkdag',label:'Mijn werkdag'}}
            zin="Controleer de reservering. Reken af met de bestaande bestelling op de kassa."/>
        {orgId&&user?<Lijst key={orgId+user.id} org={orgId} gebruiker={user.id}/>:<p>Kies eerst je eigen winkel en account.</p>}
    </Werkblad>;
}
function Lijst({org,gebruiker}:{org:string;gebruiker:string}){
    const [data,zet]=useState<Reservering[]>([]);
    const [fout,meld]=useState(''),[vraag,zoek]=useState(''),[archief,toon]=useState(false),[bezig,wacht]=useState(false);
    const slot=useRef(false);
    async function haal(nummer:string|null){
        if(slot.current)return;
        if(nummer&&!window.confirm('Bestelling '+nummer+' annuleren en alle onderdelen vrijgeven? Controleer eerst of de kassa gesynchroniseerd is. Informeer de klant zelf.'))return;
        slot.current=true;wacht(true);meld('');
        try{
            const r=await reserveringen({org,gebruiker,nummer});
            if(!r)throw Error();
            zet(r);
        }catch{zet([]);meld('Uitkomst onbekend. Controleer je beheerdersrechten en de kassa, en lees de lijst opnieuw.');}
        finally{slot.current=false;wacht(false);}
    }
    useEffect(()=>{void haal(null);},[]);
    const open=data.filter(r=>r.status==='Te ontvangen');
    const lijst=data.filter(r=>(archief||r.status==='Te ontvangen')&&[r.naam,r.code,r.dag,r.titel].join(' ').toLowerCase().includes(vraag.trim().toLowerCase()));
    return <div className={s.plank}>
        <a href="/kantoor/week/pakketten">Pakket samenstellen →</a>
        <h2>Pakketten · {open.reduce((n,r)=>n+r.aantal,0)} · Open bestellingen · {open.length}</h2>
        <p>Elke reservering staat al in de kassa. Kies daar bij afhalen het ordernummer, controleer de naam en betaal met één bon. Een losse verkoop laat de reservering open. Ververs na het afrekenen.</p>
        <div className={s.zoek}>
            <label>Naam, pakket, datum of code<input type="search" value={vraag} onChange={e=>zoek(e.target.value)}/></label>
            <label><input type="checkbox" checked={archief} onChange={e=>toon(e.target.checked)}/> Ook verwerkt vanaf vorige week</label>
            <Button type="button" disabled={bezig} onClick={()=>haal(null)}>Verversen</Button>
        </div>
        {fout?<p role="alert">{fout}</p>:bezig?<p role="status">Lijst ophalen…</p>:!lijst.length?<p>Geen passende reserveringen.</p>:lijst.map(r=>
          <article key={r.code}><strong>{datum(r.dag)} · {r.van}–{r.tot}</strong>
            <h3>{r.aantal} × {r.titel} · {formatEur(r.bedrag/100)}</h3>
            <p>{r.code} · {r.naam} · {r.status}</p>
            <details><summary>Inpakken en contact</summary>
                <ul>{r.inhoud.map((x,j)=><li key={j}>{r.aantal*x.hoeveelheid} {x.eenheid} {x.naam}</li>)}</ul>
                <p>Voor alle pakketten van deze bestelling samen.</p>
                {r.status==='Te ontvangen'&&<><p><a href={'tel:'+r.telefoon}>{r.telefoon}</a></p>
                <Button type="button" variant="ghost" disabled={bezig} onClick={()=>haal(r.code)}>Bestelling annuleren</Button></>}
            </details>
          </article>)}
    </div>;
}
