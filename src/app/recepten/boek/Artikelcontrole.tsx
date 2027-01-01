'use client';
import {useEffect,useRef,useState} from 'react';
import {controleerEan} from '@/lib/winkel/ean';
import {useAuth} from '@/lib/AuthContext';
import Button from '@/components/Button';
import type {Winkelstuk} from '@/lib/kookboek/ontvangst';
import {leesWinkelstuk} from './actions';
import s from './inpaktafel.module.css';

export type Artikel=Winkelstuk;
export default function Artikelcontrole({winkel,kies,voorstel}:{winkel:string;voorstel?:string;kies:(artikel:Artikel|null,actief:boolean)=>void}){
    const {user}=useAuth();
    const [code,invoer]=useState(''),[bericht,meld]=useState('');
    const [bezig,laad]=useState(false),[kandidaat,toon]=useState<Artikel|null>(null);
    const vraag=useRef(0);
    const [ingang,invoerCode]=useState('');
    useEffect(()=>{
        const e=controleerEan(new URLSearchParams(location.search).get('ean'));
        if(e.ok)invoerCode(e.code);
    },[]);
    const bekend=ingang||voorstel;
    useEffect(()=>()=>{vraag.current++;},[winkel,user?.id]);
    function wis(waarde:string){
        vraag.current++;invoer(waarde);meld('');laad(false);toon(null);kies(null,!!waarde.trim());
    }
    async function zoek(scan=code){
        if(bezig || !user?.id)return;
        const id=++vraag.current;
        meld('');toon(null);kies(null,true);laad(true);
        try{
            const r=await leesWinkelstuk(winkel,scan);
            if(id!==vraag.current)return;
            if('error' in r){meld(r.error);return;}
            if(r.gebruiker!==user.id||r.organisatie!==winkel){meld('Open je winkel opnieuw.');return;}
            toon(r);
        }catch{if(id===vraag.current)meld('Winkelcontrole niet beschikbaar. Probeer opnieuw.');}
        finally{if(id===vraag.current)laad(false);}
    }
    return <div className={s.resultaat}>
        {bekend&&!code&&<Button type="button" disabled={bezig} variant="ghost" onClick={()=>{invoer(bekend);void zoek(bekend);}}>
            Controleer {ingang?'gekozen':'gekoppeld'} artikel · {bekend}
        </Button>}
        <form onSubmit={e=>{e.preventDefault();void zoek();}}>
            <label>Scan of typ de artikelcode<input inputMode="numeric" autoComplete="off" maxLength={32}
                value={code} onChange={e=>wis(e.target.value)} placeholder="EAN van één bak"/></label>
            <div className={s.acties}><Button type="submit" disabled={!code.trim()} loading={bezig}>Controleer artikel</Button>
                {code&&<Button type="button" variant="ghost" onClick={()=>wis('')}>Wis scan</Button>}</div>
        </form>
        {bericht&&<p role="alert">{bericht}</p>}
        {kandidaat&&<div role="status"><p><b>{kandidaat.naam}</b> · {kandidaat.viaSticker?'Ontvangst via sticker':'Handmatig tellen'}</p>
            <p>Hele winkel bij de scan · aanwezig {kandidaat.voorraad??'onbekend'} · gereserveerd {kandidaat.gereserveerd} · vrij {kandidaat.vrij??'onbekend'}</p>
            {kandidaat.artikel && kandidaat.prijs!==null?<p>Kassa gekoppeld · {(kandidaat.prijs/100).toLocaleString('nl-NL',{style:'currency',currency:'EUR'})} per stuk</p>:
                <p>Controleer de verkoopprijs en koppeling op de <a href="/voorraad/winkel/codes" rel="noopener noreferrer" target="_blank">codekaart</a>. Ontvangst en verkoopetiketten blijven uit.</p>}
            {kandidaat.beheer&&<p>Ontbreekt op de productkaart · {[
                !kandidaat.ingredienten?.some(x=>x.trim())&&'ingrediënten',
                !kandidaat.allergenen?.some(x=>x.trim())&&'allergenencontrole',
                !kandidaat.bewaren?.trim()&&'bewaaradvies'
            ].filter(Boolean).join(', ')||'geen van deze drie velden'}. Controleer het etiket per partij.</p>}
            <p className={s.uitleg}>Controleer dat dit artikel één bak van dit recept is. De winkelstand staat los van deze partij.</p>
            <Button type="button" onClick={()=>kies(kandidaat,true)}>Dit is mijn artikel</Button></div>}
    </div>;
}
