'use client';

import {useRef,useState} from 'react';
import {Printer} from 'lucide-react';
import Button from '@/components/Button';
import {schrijf} from '@/lib/kookboek/boek';
import {
    controleerEtiket, formaten, leesSjabloon, markeer, reeks, scanKlopt, sjabloon, vandaagNL,
    type EtiketArtikel, type EtiketTekst,
} from '@/lib/kookboek/etiket';
import {drukEtiketten} from '@/lib/kookboek/etiketAfdruk';
import s from './etiketten.module.css';

type Props={artikel:EtiketArtikel;partij:string;aantal:number;datum?:string;sjabloontekst?:EtiketTekst;bewaarKoppeling?:(tekst:EtiketTekst)=>Promise<string>};
type Keuze='proef'|'origineel'|'herdruk';
const schoon=(s:string)=>s.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean);

export default function Etiketten(props:Props){
    // Een andere partij of artikelkeuze krijgt een eigen proefdruk en akkoord.
    return <Paneel key={JSON.stringify([props.artikel,props.partij,props.datum])} {...props}/>;
}

function Paneel({artikel,partij,aantal,datum,sjabloontekst,bewaarKoppeling}:Props){
    const [tekst,zet]=useState<EtiketTekst>(()=>sjabloontekst??({
        ingredienten:artikel.ingredienten?.join(', ')??'',allergenen:artikel.allergenen?.join(', ')??'',
        bewaren:artikel.bewaren??'',bedrijf:'',aanvulling:'',
    }));
    const [leeg,geen]=useState(false);
    const [maat,formaat]=useState(0);
    const [soort,kies]=useState('');
    const [eigenDatum,vulDatum]=useState('');
    const [drukproef,controle]=useState('');
    const [scan,lees]=useState('');
    const [akkoord,bevestig]=useState(false);
    const [van,start]=useState('1'),[tot,einde]=useState(String(Math.min(250,aantal)));
    const [herdruk,herhaal]=useState(false);
    const [verzocht,registreer]=useState<number[]>([]);
    const [bericht,meld]=useState('');
    const [bezig,laad]=useState(false);
    const bestand=useRef<HTMLInputElement>(null);
    const allergenen=schoon(tekst.allergenen);
    const bron={...artikel,ingredienten:[tekst.ingredienten.trim()],
        allergenen:allergenen.length||leeg?allergenen:null,bewaren:tekst.bewaren.trim()};
    const invoer={artikel:bron,aantal,partij,bedrijf:tekst.bedrijf,datum:datum??eigenDatum,soort};
    const fout=controleerEtiket(invoer);
    const versie=JSON.stringify([invoer,tekst.aanvulling,maat]);
    const proef=drukproef===versie && !fout;
    const gelezen=proef && scanKlopt(artikel.ean,scan);
    const nummers=reeks(van,tot,aantal);
    const dubbel=!herdruk && nummers?.some(n=>verzocht.includes(n));
    const gereed=!bezig&&gelezen&&akkoord&&!!nummers&&!dubbel;

    function reset(){
        controle('');lees('');bevestig(false);meld('');
    }
    function veld(k:keyof EtiketTekst,waarde:string){
        reset();zet({...tekst,[k]:waarde});
        if(k==='allergenen')geen(false);
    }
    async function open(f:File){
        laad(true);
        try{
            const nieuw=f.size<=32000 && leesSjabloon(artikel,await f.text());
            if(!nieuw){meld('Kies een tekstbestand van dit artikel met dezelfde code en naam.');return;}
            if(!window.confirm('Huidige etikettekst vervangen? Controleer daarna de ingrediënten en allergenen opnieuw.'))return;
            reset();zet(nieuw);geen(false);
            meld('Tekst geopend. Vergelijk met de actuele grondstoffen en verpakking.');
        }catch{meld('Openen is mislukt. De huidige tekst is behouden.');}
        finally{laad(false);}
    }
    function druk(keuze:Keuze){
        if(bezig || fout || (keuze!=='proef'&&!gereed))return;
        const lijst=keuze==='proef'?[1]:nummers!;
        if(keuze!=='proef'&&!window.confirm((herdruk?'Herdruk':'Origineel')+' · '+lijst.length+(lijst.length===1?' etiket':' etiketten')+' voor partij '+partij+' aanvragen? Kies één exemplaar in het afdrukvenster.'))return;
        try{
            if(keuze==='proef')reset();
            drukEtiketten({invoer,formaat:formaten[maat],aanvulling:tekst.aanvulling,nummers:lijst,soort:keuze});
            if(keuze==='proef'){
                controle(versie);meld('Proefdruk aangevraagd. Scan het afgedrukte etiket en controleer de tekst.');
            }else{
                registreer(oud=>[...new Set([...oud,...lijst])]);
                bevestig(false);
                meld('Afdruk aangevraagd voor '+lijst.length+(lijst.length===1?' bakje':' bakjes')+'. Tel na het plakken de echte bakjes en herdrukken.');
            }
        }catch(e){meld(e instanceof Error?e.message:'Afdrukken is mislukt.');}
    }

    return <details className={s.paneel}>
        <summary>Verkoopetiketten · {aantal} × 450 g</summary>
        <p>Partij <b>{partij}</b> · {artikel.naam} · {artikel.ean}</p>
        <p>Neem de gecontroleerde productinformatie over. Lokale aanvullingen veranderen de winkelkaart niet.</p>
        {sjabloontekst&&<p>Van je eerdere koppeling. Controleer samenstelling en allergenen altijd opnieuw.</p>}
        <div className={s.knoppen}>
            {bewaarKoppeling&&<Button type="button" variant="ghost" disabled={bezig||!!fout} onClick={async()=>{
                laad(true);
                try{meld(await bewaarKoppeling(tekst));}finally{laad(false);}
            }}>Koppel artikel en bewaar tekst</Button>}
            <Button type="button" variant="ghost" disabled={bezig} onClick={()=>bestand.current?.click()}>Etikettekst openen</Button>
            <input ref={bestand} type="file" accept=".json" hidden aria-label="Etikettekstbestand" onChange={e=>{
                const f=e.target.files?.[0];e.target.value='';if(f)void open(f);
            }}/>
            <Button type="button" variant="ghost" disabled={bezig} onClick={()=>{
                schrijf('Etikettekst-'+artikel.ean+'.json',sjabloon(artikel,tekst));
                meld('Tekstbestand aangevraagd. De datum, proefdruk en goedkeuring gaan niet mee.');
            }}>Etikettekst bewaren</Button>
        </div>
        <fieldset disabled={bezig} className={s.velden}>
            <legend>1 · Controleer de tekst</legend>
            <label>Ingrediënten in etiketvolgorde
                <textarea rows={3} value={tekst.ingredienten} maxLength={2400} onChange={e=>veld('ingredienten',e.target.value)}/>
            </label>
            <label>Allergenen, gescheiden door komma’s
                <input value={tekst.allergenen} maxLength={600} onChange={e=>veld('allergenen',e.target.value)}/>
            </label>
            {!allergenen.length&&<label className={s.vink}>
                <input type="checkbox" checked={leeg} onChange={e=>{reset();geen(e.target.checked);}}/>
                Ik heb de grondstoffen gecontroleerd. Er zijn geen allergenen om te markeren.
            </label>}
            {tekst.ingredienten&&<p className={s.voorbeeld}>
                {markeer(bron.ingredienten,allergenen).teksten.map((x,j)=>x.vet?<strong key={j}>{x.tekst}</strong>:x.tekst)}
            </p>}
            <label>Bewaaradvies<input value={tekst.bewaren} maxLength={450} onChange={e=>veld('bewaren',e.target.value)}/></label>
            <label>Bedrijfsnaam en volledig adres<input value={tekst.bedrijf} maxLength={250} onChange={e=>veld('bedrijf',e.target.value)}/></label>
            <label>Overige vermeldingen, zoals voeding, herkomst en bereiding
                <textarea rows={3} value={tekst.aanvulling} maxLength={2000} onChange={e=>veld('aanvulling',e.target.value)}/>
            </label>
            <div className={s.duo}>
                <label>Datumaanduiding<select value={soort} onChange={e=>{reset();kies(e.target.value);}}>
                    <option value="">Kies de aanduiding</option><option>Te gebruiken tot</option><option>Ten minste houdbaar tot</option>
                </select></label>
                <label>Gecontroleerde datum<input type="date" min={vandaagNL()} value={invoer.datum} readOnly={datum!==undefined}
                    onChange={e=>{reset();vulDatum(e.target.value);}}/></label>
            </div>
            <label>Etiketmaat<select value={maat} onChange={e=>{reset();formaat(Number(e.target.value));}}>
                {formaten.map((f,i)=><option key={i} value={i}>{f.naam}</option>)}
            </select></label>
            <p>Kies in het afdrukvenster dezelfde papiermaat, 100% schaal, geen marges en geen kop- of voettekst.</p>
            {fout&&<p role="status">{fout}</p>}
            <Button type="button" disabled={!!fout} icon={<Printer size={16}/>} onClick={()=>druk('proef')}>Proefetiket afdrukken</Button>
        </fieldset>
        {proef&&<fieldset className={s.velden} disabled={bezig}>
            <legend>2 · Scan de proefdruk</legend>
            <label>Scan de afgedrukte streepjescode<input autoComplete="off" inputMode="numeric" maxLength={14}
                value={scan} onChange={e=>{lees(e.target.value);bevestig(false);meld('');}}
                onKeyDown={e=>{if(e.key==='Enter')e.preventDefault();}}/></label>
            {scan&&<p role="status">{gelezen?'Scan komt overeen met het winkelartikel.':'De scan komt niet overeen. Controleer het artikel en de afdruk.'}</p>}
            {gelezen&&<>
                <div className={s.knoppen}>
                    <Button type="button" variant="ghost" aria-pressed={!herdruk} onClick={()=>{herhaal(false);bevestig(false);}}>Originelen</Button>
                    <Button type="button" variant="ghost" aria-pressed={herdruk} onClick={()=>{herhaal(true);bevestig(false);}}>Herdruk</Button>
                </div>
                <div className={s.duo}>
                    <label>Van baknummer<input inputMode="numeric" maxLength={6} value={van} onChange={e=>{start(e.target.value);bevestig(false);}}/></label>
                    <label>Tot en met baknummer<input inputMode="numeric" maxLength={6} value={tot} onChange={e=>{einde(e.target.value);bevestig(false);}}/></label>
                </div>
                {!nummers&&<p>Kies maximaal 250 opeenvolgende nummers binnen deze partij.</p>}
                {dubbel&&<p>Al aangevraagd in dit scherm. Controleer je afdruk en kies zo nodig Herdruk.</p>}
                <label className={s.vink}><input type="checkbox" checked={akkoord} onChange={e=>bevestig(e.target.checked)}/>
                    Ik heb de afdruk en deze partij gecontroleerd, inclusief netto 450 g per bak, datum, allergenen en alle productvermeldingen.
                </label>
                <Button type="button" disabled={!gereed} icon={<Printer size={16}/>} onClick={()=>druk(herdruk?'herdruk':'origineel')}>
                    {herdruk?'Herdruk':'Afdrukken'} · {nummers?.length??0} {nummers?.length===1?'etiket':'etiketten'}
                </Button>
            </>}
        </fieldset>}
        {bericht&&<p role="status" className={s.bericht}>{bericht}</p>}
        <p>De browser telt geen bakken en boekt geen voorraad. Eerdere afdrukaanvragen zijn alleen in dit geopende paneel bekend.</p>
    </details>;
}
