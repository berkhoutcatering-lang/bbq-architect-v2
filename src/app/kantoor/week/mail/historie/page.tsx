'use client';
import {useState} from 'react';
import {useAuth} from '@/lib/AuthContext';
import {useOrg} from '@/lib/OrgContext';
import {Werkblad,WerkbladKop} from '@/components/werkblad/Werkblad';
import Button from '@/components/Button';
import {kop,leesImport,type Proef} from '@/lib/mailvoorkeur/import';
import {bekijkOudeWebsite,controleerHistorie} from './actions';
import s from '../mail.module.css';

export default function Historie(){
    const {user}=useAuth();
    const {orgId}=useOrg();
    return <Werkblad>
        <WerkbladKop titel="Bestaande contacten" terug={{href:'/kantoor/week/mail',label:'Weekendmail'}}
            zin="Controleer oude afmeldingen en zet bestaande contacten apart. Dit verstuurt geen mail."/>
        {user&&orgId?<Controle key={orgId+user.id} org={orgId} gebruiker={user.id}/>:<p>Log in en kies je winkel.</p>}
    </Werkblad>;
}

function Controle({org,gebruiker}:{org:string;gebruiker:string}){
    const [tekst,vul]=useState(''),[akkoord,vink]=useState(false),[bezig,laad]=useState(false);
    const [proef,toon]=useState<Proef|null>(null),[melding,meld]=useState('');
    const [rapport,zet]=useState('');
    const csv=leesImport(tekst);
    async function inventaris(){
        laad(true);
        try{
            const r=await bekijkOudeWebsite({org,gebruiker});
            if(!r)throw Error();
            const m=r.afmeldopdrachten;
            zet(r.aanmeldingen.afhaalmoment+' aanmelddossiers, waarvan '+r.aanmeldingen.ookSpecials+' ook voor aanbiedingen. '+
                m.afhaalmoment+' afmeldingen voor afhalen, '+m.specials+' voor aanbiedingen en '+m.onduidelijk+' onduidelijk. '+
                Object.values(r.waarschuwingen).reduce((a,b)=>a+b,0)+' waarschuwingen. Controleer alle oude dossiers afzonderlijk.');
        }catch{zet('Geen volledige telling beschikbaar. Controleer je toegang en de grens van 500 openbare dossiers.');}
        finally{laad(false);}
    }
    function reset(){vul('');toon(null);vink(false);meld('');}
    async function lees(f:File){
        laad(true);reset();
        try{
            if(f.size>60000||!f.name.toLowerCase().endsWith('.csv'))throw Error();
            const t=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
            if(!t.trim())throw Error();
            vul(t);
        }catch{meld('Kies een gevuld CSV-bestand in UTF-8 tot 60 kB.');}
        finally{laad(false);}
    }
    async function voerUit(schrijf:boolean){
        if(bezig||!csv.regels||(schrijf&&(!proef||!akkoord)))return;
        if(schrijf&&!window.confirm('Afmeldingen, klachten en bezorgblokkades vastleggen en contacten apart zetten? Deze stap geeft niemand nieuwe toestemming.'))return;
        laad(true);meld('');
        try{
            const r=await controleerHistorie({org,gebruiker},tekst,schrijf?proef:null);
            if(!r)throw Error();
            if(r==='verwerkt'){reset();meld('Historie verwerkt. Geen nieuwe toestemming en geen verzonden mail.');}
            else{toon(r);vink(false);}
        }catch{toon(null);vink(false);meld('Geen bevestigde uitkomst. Controleer je toegang en het register. Lees dit bestand opnieuw voor een nieuwe controle.');}
        finally{laad(false);}
    }
    return <div className={s.blad} inert={bezig} aria-busy={bezig}>
        <section className={s.kaart}>
            <h2>Oude website</h2>
            <p>Alleen aantallen van zichtbare openbare formulieren in je eigen winkel. Deze controle verwerkt geen afmeldingen en geeft geen verzendrecht.</p>
            <Button type="button" variant="ghost" onClick={inventaris}>Tel oude formulieren</Button>
            {rapport&&<p role="status">{rapport}</p>}
        </section>
        <section className={s.kaart}>
            <h2>Afmeldingen eerst</h2>
            <p>Alleen voor de aangewezen beheerder. Gebruik één CSV met maximaal 100 regels. Verwerk alle oude blokkades vóór je een campagne plant. Pauzeer verzending tijdens deze controle.</p>
            <details><summary>Indeling en voorbeeld</summary>
                <p>Gebruik puntkomma’s of komma’s. Laatste twee velden alleen invullen voor afmeldingen. Geef de tijd met tijdzone en de oorspronkelijke SHA-256-hash van de afmeldcode op. Gebruik zonder_link uitsluitend als er nooit een link bestond. Voer geen leesbare afmeldcodes in.</p>
                <code>{kop}<br/>a@example.invalid;contact;specials;;<br/>b@example.invalid;afgemeld;afhaalmoment;2026-01-02T10:00:00Z;zonder_link<br/>c@example.invalid;klacht;alle;;<br/>d@example.invalid;harde_bounce;alle;;</code>
            </details>
            <label className={s.veld}>Kies een privébestand<input type="file" accept=".csv" onChange={e=>{
                const f=e.target.files?.[0];e.target.value='';if(f)void lees(f);
            }}/></label>
            {!!tekst&&csv.fout&&<p role="alert">{csv.fout}</p>}
            {csv.regels&&<>
                <p>{csv.regels.filter(r=>r.status==='afgemeld').length} afmeldingen · {csv.regels.filter(r=>r.doel==='alle').length} klachten of bezorgblokkades · {csv.regels.filter(r=>r.status==='contact').length} contactregels · {csv.overgeslagen} dubbel of tegengehouden.</p>
                <p>De eerste controle leest je bestand lokaal. De knop hieronder vergelijkt de regels met de winkel zonder ze al op te slaan.</p>
                <div className={s.knoppen}>
                    <Button type="button" onClick={()=>voerUit(false)}>Vergelijk met het register</Button>
                    <Button type="button" variant="ghost" onClick={reset}>Bestand sluiten</Button>
                </div>
            </>}
            {proef&&<>
                <p>{proef.som.aantal} regels gecontroleerd. {proef.som.bestaand} hebben een bekend adres en {proef.som.geblokkeerd} vallen al onder een blokkade. Controle vijf minuten geldig.</p>
                <label className={s.vink}><input type="checkbox" checked={akkoord} onChange={e=>vink(e.target.checked)}/>Ik heb bron, doel en afmeldingen gecontroleerd en wil deze regels verwerken.</label>
                <Button type="button" disabled={!akkoord} onClick={()=>voerUit(true)}>Historie verwerken</Button>
            </>}
            {melding&&<p role="status">{melding}</p>}
            <p>Historische contacten blijven apart. Alleen een eigen aanmelding via het actuele websiteformulier en de bijbehorende bevestiging kunnen een nieuwe toestemming geven. Een blokkade blijft gelden.</p>
        </section>
    </div>;
}
