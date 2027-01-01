'use client';
import { useEffect, useRef, useState } from 'react';
import { formatEur } from '@/lib/format';
import { bereken, datum, euro, MAX_LEEFTIJD, type Pakket } from '@/lib/kantoor/pakketten/pakket';
import type { Webstand } from '@/lib/kantoor/pakketten/website';
import Button from '@/components/Button';
import { beheerWeekaanbod } from './actions';
import s from './pakket.module.css';

type Concept=NonNullable<ReturnType<typeof bereken>['concept']>;
type Website=NonNullable<Concept['web']>;
const vers=(gelezen:number)=>Date.now()>=gelezen && Date.now()-gelezen<MAX_LEEFTIJD;

export function Weekaanbod({org,gebruiker,p,gelezen,web,intro,geplaatst}:{
    org:string;gebruiker:string;p:Pakket;gelezen:number;web?:Website|null;intro?:string;geplaatst:(link:string)=>void;
}){
    const [stand,zetStand]=useState<Webstand|null>(null);
    const [bericht,meld]=useState('');
    const [bezig,laad]=useState(false);
    const [akkoord,vink]=useState(false);
    const slot=useRef(false);
    async function verwerk(actie:'bekijk'|'plaatsen'|'intrekken'){
        if(slot.current)return;
        if(actie!=='bekijk' && (!akkoord||!stand))return;
        if(actie==='plaatsen'&&(!web||!vers(gelezen))){meld('Ververs eerst je voorraad.');vink(false);return;}
        const vraag={org,gebruiker,actie,...(actie==='bekijk'?{}:{akkoord:true,versie:stand?.versie}),
            ...(actie==='plaatsen'?{online:stand?.online===true,opzet:JSON.stringify(p),gelezen,titel:web?.titel,tekst:stand?.online?intro:web?.tekst,van:web?.van,tot:web?.tot}:{})};
        slot.current=true;laad(true);meld('');vink(false);
        try{
            const r=await beheerWeekaanbod(vraag);
            if('fout' in r){zetStand(null);meld(r.fout);return;}
            zetStand(r.stand);meld(r.melding);
            if(actie==='plaatsen'||actie==='intrekken'||!r.stand.huidige)geplaatst(r.reserveren??'');
        }catch{zetStand(null);meld('Uitkomst onbekend. Controleer eerst het huidige weekaanbod.');}
        finally{slot.current=false;laad(false);}
    }
    const huidig=stand?.huidige;
    return <section aria-label="Website beheren">
        <h2>Weekpakket op de homepage</h2>
        <p>{stand?.online?'Online reserveren en betalen aan de toonbank. Maximaal tien per telefoonnummer.':'Controleer of online reserveren aanstaat voordat je het aanbod deelt.'} Intrekken verandert geen ingeplande mail of gedeeld bericht.</p>
        <Button type="button" disabled={bezig} variant="ghost" onClick={()=>verwerk('bekijk')}>Huidig weekaanbod ophalen</Button>
        {bericht&&<p role="status">{bericht}</p>}
        {huidig?<><strong>{huidig.titel}</strong><p>{huidig.tekst}</p>
            <small>{datum(huidig.van)} t/m {datum(huidig.tot)}</small>
            {huidig.eigen?<><label className={s.akkoord}><input type="checkbox" disabled={bezig} checked={akkoord} onChange={e=>vink(e.target.checked)}/>Ik wil dit weekpakket van de website halen.</label>
                <Button type="button" disabled={!akkoord||bezig} onClick={()=>verwerk('intrekken')}>Weekpakket intrekken</Button></>
                :<p>Deze plek is al in gebruik. Het bestaande aanbod blijft staan.</p>}</>
            :stand && web && <><strong>{web.titel}</strong><p>{stand.online?intro:web.tekst}</p>
                {stand.online&&<p>{formatEur(euro(p.prijs)/100)} per pakket · reserveer vóór {datum(p.sluit)} om {p.tijd} uur.
                    {p.afhalen.map((v,i)=><span key={i}><br/>{datum(v.dag)} · {v.van}–{v.tot} · maximaal {v.aantal} pakketten</span>)}</p>}
                <small>Van {datum(web.van)} t/m {datum(stand.online?p.sluit:web.tot)}. {stand.online?'Online tot de gekozen bestelsluiting.':'De actie stopt op de avond vóór de bestelsluiting.'}</small>
                <label className={s.akkoord}><input type="checkbox" checked={akkoord} disabled={bezig} onChange={e=>vink(e.target.checked)}/>Ik heb prijs, tekst, ingrediënten, allergenen en afhaalmomenten gecontroleerd en wil deze actie op de homepage zetten.</label>
                <Button type="button" disabled={!akkoord||bezig} onClick={()=>verwerk('plaatsen')}>Weekpakket op de website zetten</Button></>}
    </section>;
}

// Lokale kaart op 4:5. De browser maakt de foto plat zonder camera- of locatiegegevens.
async function kaart(canvas:HTMLCanvasElement,p:Pakket,foto:File|null) {
    const c=canvas.getContext('2d');
    if(!c)throw Error();
    c.fillStyle='#193b2e';c.fillRect(0,0,1080,1350);
    if(foto){
        if(!['image/jpeg','image/webp','image/png'].includes(foto.type)||foto.size>12000000)throw Error();
        const beeld=await createImageBitmap(foto);
        try{
            const k=Math.max(1080/beeld.width,550/beeld.height);
            c.save();c.beginPath();c.rect(0,0,1080,550);c.clip();
            c.drawImage(beeld,(1080-beeld.width*k)/2,(550-beeld.height*k)/2,beeld.width*k,beeld.height*k);c.restore();
        }finally{beeld.close();}
    }
    const boven=foto?630:132;
    c.fillStyle='#f8c783';c.font='bold 34px sans-serif';c.fillText('HOP & BITES    /    SCHOONOORD',74,boven);
    c.fillRect(74,boven+34,928,3);
    const titel=p.titel.trim().replace(/\s+/g,' ');
    let regels:string[]=[];
    for(let px=foto?78:106;px>=32;px-=2){
        c.font='bold '+px+'px Georgia, serif';
        regels=[''];
        for(const woord of titel.split(' ')){
            const i=regels.length-1;
            const nieuw=(regels[i]+' '+woord).trim();
            if(regels[i] && c.measureText(nieuw).width>926)regels.push(woord);
            else regels[i]=nieuw;
        }
        if(regels.length*px*1.1<=(foto?288:660) && regels.every(r=>c.measureText(r).width<=926))break;
    }
    const stap=Math.min(foto?88:120,(foto?284:658)/regels.length);
    c.fillStyle='#fff9ee';
    regels.forEach((r,j)=>c.fillText(r,74,boven+66+(j+1)*stap,928));
    c.fillStyle='#f8c783';c.font='bold 72px Georgia, serif';c.fillText(formatEur(euro(p.prijs)/100)+' per pakket',74,1110,928);
    c.fillRect(74,1153,928,3);
    c.fillStyle='#fff9ee';c.font='38px sans-serif';c.fillText('Reserveer vóór',74,1225);
    c.fillText(datum(p.sluit)+' om '+p.tijd+' uur',74,1280,928);
    return new Promise<Blob>((ok,fout)=>canvas.toBlob(b=>b?ok(b):fout(Error()),'image/png'));
}

export function SocialeKaart({p,post,gelezen}:{p:Pakket;post:string;gelezen:number}){
    const [foto,kies]=useState<File|null>(null);
    const [afbeelding,zet]=useState<File|null>(null);
    const [akkoord,vink]=useState(false);
    const [bericht,meld]=useState('');
    const canvas=useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        let open=true;
        const vel=document.createElement('canvas');
        vel.width=1080;vel.height=1350;
        kaart(vel,p,foto).then(blob=>{
            if(!open || !canvas.current)return;
            canvas.current.getContext('2d')?.drawImage(vel,0,0);
            zet(new File([blob],'Weekpakket-'+p.sluit+'.png',{type:'image/png'}));
        }).catch(()=>{if(open)meld('Kies een eigen JPEG, PNG of WebP tot 12 MB, of verwijder de foto.');});
        return ()=>{open=false;};
    },[p,foto]);
    function verander(f:File|null){
        if(foto===f)return;
        kies(f);vink(false);zet(null);meld('');
        canvas.current?.getContext('2d')?.clearRect(0,0,1080,1350);
    }
    async function delen(download:boolean){
        if(!akkoord || !afbeelding)return;
        if(!vers(gelezen)){meld('Ververs de voorraad en controleer de actie opnieuw.');vink(false);return;}
        if(download){
            const url=URL.createObjectURL(afbeelding);
            const a=document.createElement('a');a.href=url;a.download=afbeelding.name;a.click();
            setTimeout(()=>URL.revokeObjectURL(url),30000);return;
        }
        try{
            const data={files:[afbeelding],text:post};
            if(!navigator.share || !navigator.canShare?.(data))throw Error();
            await navigator.share(data);
            meld('Controleer in de gekozen app of de tekst is meegekomen en plaats daar het bericht.');
        }catch(e){meld(e instanceof Error&&e.name==='AbortError'?'Delen afgebroken.':'Download de kaart en kopieer de tekst naar de gewenste app.');}
    }
    return <div className={s.sociaal}>
        <label>Eigen foto toevoegen (optioneel)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{
            verander(e.target.files?.[0]??null);e.target.value='';
        }}/></label>
        {foto&&<Button type="button" variant="ghost" onClick={()=>verander(null)}>Foto verwijderen</Button>}
        <canvas aria-label="Voorbeeld winkelactie" width="1080" height="1350" ref={canvas} hidden={!afbeelding}/>
        <small>Kaart van 1080 × 1350 pixels. De foto blijft op dit apparaat tot je zelf deelt.</small>
        <label className={s.akkoord}><input type="checkbox" disabled={!afbeelding} checked={akkoord} onChange={e=>vink(e.target.checked)}/>Ik heb de kaart en de tekst gecontroleerd.</label>
        <div className={s.knoppen}>
            <Button type="button" disabled={!akkoord} onClick={()=>delen(false)}>Deel via een app</Button>
            <Button type="button" disabled={!akkoord} variant="ghost" onClick={()=>delen(true)}>Kaart downloaden</Button>
        </div>
        {bericht&&<p role="status">{bericht}</p>}
    </div>;
}
