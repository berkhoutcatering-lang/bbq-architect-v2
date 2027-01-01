'use client';
import { useState,useEffect,useRef } from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeft, Printer, Download, Check, Scale } from 'lucide-react';
import Button from '@/components/Button';
import { gewicht, dec, type Instelling } from '@/lib/kookboek/rekenkamer';
import { schrijf, type Blad } from '@/lib/kookboek/boek';
import { meetPartij, telPartij, legeTelling, weging, type Telling, type Maat } from '@/lib/kookboek/inpaktafel';
import type {Telstand} from '@/lib/kookboek/werkstand';
import {useAuth} from '@/lib/AuthContext';
import {leesKopie,leesKoppeling,komtOvereen,schrijfKopie,maakKoppeling,uitleg,winkelActief,stempel,type Koppeling} from '@/lib/kookboek/winkelkopie';
import type {EtiketTekst} from '@/lib/kookboek/etiket';
import {boekKeukenpartij} from './actions';
import Etiketten from './Etiketten';
import {partijcode,vandaagNL,type Ontvangst} from '@/lib/kookboek/ontvangst';
import Artikelcontrole, { type Artikel } from './Artikelcontrole';
import s from './inpaktafel.module.css';

type Props={kaart:Blad; terug:()=>void; toonVoorbeeld:boolean; plan:number; basis:string; inkoop:Instelling;
    gebruikt:number; rest:number; jus:string; zichtbaar:boolean; wijzig:(v:boolean)=>void; winkel?:string; hervat?:Telstand; bijwerken?:(stand:Telstand|null)=>void};
const titels:Record<keyof Telling,string>={
    gevuld:'Gevuld',apart:'Apart gehouden',gelabeld:'Met sticker geteld',herdruk:'Herdrukken',reserveringen:'Gereserveerd'
};
const volgorde=Object.keys(titels) as (keyof Telling)[];
const maattekst=(g:number,m:Maat)=>m==='g'?String(g):String(g/1000).replace('.',',');
const aantal=(n:number|null|undefined)=>n==null?'—':dec(n,0);
const proef:Telling={gevuld:'108',apart:'2',gelabeld:'106',herdruk:'1',reserveringen:'8'};
export default function Inpaktafel({kaart,terug,toonVoorbeeld,plan,basis,inkoop,gebruikt,rest,jus,zichtbaar,wijzig,hervat,bijwerken,winkel}:Props){
    const [demo,voorbeeld]=useState(toonVoorbeeld);
    const [vers,modus]=useState(hervat?.gemengd??!!kaart.scheppen.length);
    const delen=vers?kaart.scheppen:kaart.vulling;
    const [maat,zetMaat]=useState<Maat>(hervat?.maat??'kg');
    const [metingen,weeg]=useState<string[]>(()=>hervat?.metingen??(toonVoorbeeld?['12,42','21,28','9,52','6,72']:delen.map(()=>'')));
    const [telling,tel]=useState<Telling>(()=>hervat?.telling??(toonVoorbeeld?proef:legeTelling()));
    const [code,identificeer]=useState(hervat?.code??(toonVoorbeeld?'PROEF-05':''));
    const [datum,datumIn]=useState(hervat?.datum??'');
    const [basisAantal,beginstand]=useState('');
    const [oudste,vorigeDatum]=useState('');
    const [ontvangen,geregistreerd]=useState<Ontvangst|null>(null);
    const [bezig,verwerkt]=useState(false);
    const [fout,waarschuw]=useState('');
    const indiening=useRef(false);
    const [route,kies]=useState(toonVoorbeeld?'hand':'');
    const [afdruk,druk]=useState<number[]>([]);
    const [vanaf,eerste]=useState('');
    const [tot,laatste]=useState('');
    const [hervatting,toonHervatting]=useState(!!hervat);
    const oudeCode=useRef(code);
    const [artikel,koppel]=useState<Artikel|null>(null);
    const [scan,controleer]=useState(false);
    const [ronde,reset]=useState(0);
    const [gezien,vink]=useState(false);
    const [open,onthoud]=useState(false);
    const [bericht,meld]=useState('');
    const [opslaan,opgeslagen]=useState(false);
    const update=useRef(bijwerken);
    useEffect(()=>{update.current=bijwerken;},[bijwerken]);
    const bewerkt=useRef(false);
    useEffect(()=>{
        if(demo || !bewerkt.current)return;
        update.current?.(code || metingen.some(Boolean) || Object.values(telling).some(Boolean)
            ?{code,gemengd:vers,maat,metingen,telling,...(datum?{datum}:{})}:null);
    },[code,vers,maat,metingen,telling,demo,datum]);
    const uit=meetPartij(delen.map(([naam,g]):[string,number] => [naam,g]),metingen,maat);
    const controle=telPartij(uit?.max??0,telling);
    const geteld=!!uit && controle.fout===null;
    const volledig=geteld && !!code.trim() && route!=='' && (!scan||!!artikel);
    const klaar=volledig && gezien;
    const n=controle.nodig??0;
    const kok=useAuth()?.user?.id;
    const online=!demo&&winkelActief(winkel,kok);
    const [profiel,zetProfiel]=useState<Koppeling|null>(null);
    const [bekeken,klaarMetLezen]=useState(false);
    const [probleem,probleemMetKoppeling]=useState('');
    const [revisie,zetRevisie]=useState('');
    const vraagProfiel=online&&n>0;
    useEffect(()=>{
        if(!vraagProfiel||!winkel||!kok)return;
        let actief=true;
        klaarMetLezen(false);zetProfiel(null);probleemMetKoppeling('');
        Promise.all([leesKopie({org:winkel,kok,vak:'etiket/'+kaart.id}),stempel(kaart)]).then(([k,versie])=>{
            if(actief){zetRevisie(versie);zetProfiel(leesKoppeling(k));}
        }).catch(()=>{if(actief)probleemMetKoppeling('Geen toegang tot een actueel etiketsjabloon. Scan handmatig en controleer alle velden.');})
          .finally(()=>{if(actief)klaarMetLezen(true);});
        return ()=>{actief=false;};
    },[vraagProfiel,winkel,kok,kaart.id,kaart.regels,kaart.alternatief]);
    const passend=!!profiel&&!!artikel&&komtOvereen(profiel,artikel,kaart.naam,revisie);
    async function bewaarProfiel(tekst:EtiketTekst){
        if(!winkel||!kok||!artikel||!revisie||!bekeken||probleem)return 'Controleer je sessie en scan opnieuw.';
        if(!window.confirm('Koppel '+kaart.naam+' aan '+artikel.naam+' ('+artikel.ean+') en bewaar deze etikettekst voor je volgende partij? Een eerdere koppeling van dit recept wordt vervangen.'))return 'Koppeling niet gewijzigd.';
        try{
            const inhoud=maakKoppeling(kaart.naam,artikel,tekst,revisie);
            const versie=await schrijfKopie({org:winkel,kok,vak:'etiket/'+kaart.id},inhoud,profiel?.versie??0);
            zetProfiel(leesKoppeling({versie,inhoud}));
            return 'Artikel en etikettekst bewaard voor je volgende partij. De productkaart zelf blijft ongewijzigd.';
        }catch(e){return uitleg(e);}
    }
    const geldigArtikel=!!winkel&&!demo&&artikel?.beheer&&!!artikel.artikel&&!artikel.viaSticker;
    const geldigLot=partijcode.test(code.trim().toUpperCase());
    const eersteTelling=artikel?.voorraad===null;
    const vandaag=vandaagNL();
    const datumKlaar=datum>=vandaag;
    const kanOntvangen=klaar&&geldigArtikel&&geldigLot&&datumKlaar&&n>0&&!ontvangen&&
        (!eersteTelling||(/^\d{1,6}$/.test(basisAantal)&&(Number(basisAantal)===0||oudste>=vandaag)));
    async function registreer(){
        if(!kanOntvangen||!artikel||!winkel||!uit||indiening.current)return;
        const tekst=eersteTelling?'Beginvoorraad '+basisAantal+' stuks zonder de nieuwe partij. ':'';
        if(!window.confirm(tekst+'Partij '+code.trim().toUpperCase()+': '+n+' stuks '+artikel.naam+' bijboeken? Controleer dat deze partij nog niet op een andere manier is geboekt.'))return;
        indiening.current=true;verwerkt(true);waarschuw('');
        try{
            const r=await boekKeukenpartij({
                org:winkel,gebruiker:artikel.gebruiker,product:artikel.id,artikel:artikel.artikel,ean:artikel.ean,
                partij:code.trim(),recept:kaart.id,verwacht:artikel.voorraad,versie:artikel.versie,
                nulmeting:eersteTelling?basisAantal:null,oudste:eersteTelling&&Number(basisAantal)>0?oudste:null,datum,
                telling,maat,weging:delen.map(([,per],j)=>({per,waarde:metingen[j]})),akkoord:gezien,ontvangst:route,
            });
            if('error' in r){waarschuw(r.error);return;}
            geregistreerd(r);opgeslagen(false);onthoud(true);wijzig(true);
        }catch{waarschuw('Boeking niet bevestigd. Controleer het logboek. Gebruik bij opnieuw proberen dezelfde partijcode.');}
        finally{indiening.current=false;verwerkt(false);}
    }
    const beginNr=Number(vanaf||1),eindNr=Number(tot||n);
    const kanPrinten=code.trim() && n>0 && beginNr>0 && beginNr<=eindNr && eindNr<=n && eindNr-beginNr<250;
    function etiketten(){
        if(!kanPrinten)return;
        // Apart afdrukbeeld. Printen verandert geen telling of winkelstand.
        flushSync(()=>druk(Array.from({length:eindNr-beginNr+1},(_,j)=>beginNr+j)));
        try{window.print();}finally{druk([]);}
    }
    const titel=vers?'Na het mengen':kaart.scheppen.length?'Vóór het mengen':'Per onderdeel';
    const toets=(m:string)=>weging(m,maat);
    const onjuist=metingen.some(m=>m!==''&&toets(m)===null);
    const getal=metingen.filter(m=>toets(m)!==null).length;
    const verschil=uit?uit.max-plan:null;
    const eenheid=inkoop.maat==='porties'?'porties':inkoop.maat;
    const aanwezig=metingTekst();
    function metingTekst(){
        if(!uit)return 'Vul de nettogewichten in.';
        if(uit.max===plan)return 'De weging komt overeen met je raming.';
        if(uit.max>plan)return 'Meer dan geraamd. Controleer het recept en de portieverdeling.';
        return 'Voor '+plan+' bakken ontbreekt nog '+uit.regels.filter(x=>x.capaciteit<plan)
            .map(x=>gewicht(x.per*plan-x.gram)+' '+x.naam.toLowerCase()).join(' en ')+'.';
    }
    const routeTekst=route==='sticker'?'Ontvangst via sticker. Controleer de bestaande ontvangst en tel deze partij niet nog eens op.':
        route==='hand'?'Handmatige telling. Controleer het actuele voorraadboek vóór een eventuele boeking.':
        'Controleer eerst of de originele sticker al voorraad boekt.';
    function status(v:boolean){
        onthoud(v);wijzig(v);opgeslagen(!v);meld('');
    }
    function bewerk(){
        bewerkt.current=true;toonHervatting(false);status(true);vink(false);waarschuw('');
    }
    function ontkoppel(){
        koppel(null);controleer(false);reset(r=>r+1);kies('');beginstand('');vorigeDatum('');datumIn('');
    }
    function partij(waarde:string){
        if(code===waarde)return;
        const andere=oudeCode.current.trim() && waarde.trim()!==oudeCode.current.trim() &&
            (metingen.some(Boolean)||Object.values(telling).some(Boolean)||scan||route);
        if(andere){
            if(!window.confirm('Andere partijcode? De weging, telling en artikelcontrole worden gewist.'))return;
            oudeCode.current='';eerste('');laatste('');
            weeg(delen.map(()=>''));tel(legeTelling());ontkoppel();
        }
        bewerk();identificeer(waarde);
        if(andere)meld('Nieuwe partij. Weeg en tel opnieuw.');
    }
    function opnieuw(gemengd:boolean){
        if((open||(!demo&&(metingen.some(Boolean)||Object.values(telling).some(Boolean)))) && !window.confirm('Huidige weging en telling wissen en opnieuw beginnen?'))return;
        geregistreerd(null);waarschuw('');ontkoppel();oudeCode.current='';eerste('');laatste('');toonHervatting(false);bewerkt.current=true;voorbeeld(false);modus(gemengd);zetMaat('kg');
        weeg((gemengd?kaart.scheppen:kaart.vulling).map(()=>''));
        tel(legeTelling());vink(false);identificeer('');kies('');status(false);opgeslagen(false);
    }
    function meet(j:number,waarde:string){
        if(metingen[j]===waarde)return;
        bewerk();eerste('');laatste('');ontkoppel();kies(demo?'hand':'');weeg(metingen.map((m,i)=>j===i?waarde:m));
        if(Object.values(telling).some(Boolean)){
            tel(legeTelling());
            meld('De gewichten zijn gewijzigd. Tel de bakken, herdrukken en reserveringen opnieuw.');
        }
    }
    function aantalWijzigen(k:keyof Telling,v:string){
        bewerk();
        if(!demo && (k==="gevuld"||k==="apart") && (scan||route))ontkoppel();
        const vanaf=volgorde.indexOf(k);
        if(vanaf<2){eerste('');laatste('');}
        const t={...telling,[k]:v};
        if(vanaf<3){
            for(const later of volgorde.slice(vanaf+1))t[later]='';
        }
        tel(t);
    }
    useEffect(()=>{
        if(!open)return;
        const vlakVoor=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
        window.addEventListener('beforeunload',vlakVoor);
        return ()=>window.removeEventListener('beforeunload',vlakVoor);
    },[open]);
    function bewaar(){
        if(!uit||!klaar)return;
        const verslag={
            formaat:'HB-inpakproef-1',voorbeeld:demo,voorraad_geboekt:!!ontvangen,verkoopetiket:false,
            ontvangstbewijs:ontvangen,houdbaar:datum||null,
            winkel:winkel??null,artikel:artikel?{id:artikel.id,naam:artikel.naam}:null,
            recept:kaart.id,naam:kaart.naam,partij:code.trim(),vastgelegd_op:new Date().toISOString(),
            rekenbasis:{omschrijving:basis,uitvoering:jus||null,plan:inkoop.gepland,binnen:inkoop.werkelijk,eenheid,
                gebruikt,apart:rest,eenheid_verbruik:inkoop.maat==='porties'?'porties':'g',alleen_hele_porties:inkoop.hele},
            raming:plan,weging:titel,per_bak_g:450,gewogen_max:uit.max,
            onderdelen:uit.regels.map(x=>({naam:x.naam,gram_per_bak:x.per,gewogen_g:x.gram,
                over_na_geteld_aantal_g:x.gram-x.per*Number(telling.gevuld)})),
            telling:Object.fromEntries(volgorde.map(k=>[k,Number(telling[k])])),
            stickers_nodig:controle.nodig,vrij_in_partij:controle.vrij,ontvangst:routeTekst,
        };
        schrijf('Inpakproef-'+(demo?'voorbeeld-':'')+kaart.id+'-'+code.trim().replace(/[^a-zA-Z0-9_-]+/g,'-')+'.json',JSON.stringify(verslag,null,2));
        status(false);
    }
    return <section data-etiketten={afdruk.length>0} className={s.tafel} aria-label="Inpaktafel">
        <div className={s.kop}>
            <div>
                <span className={s.klein}>{kaart.id} &nbsp; / &nbsp; {demo?'Voorbeeld met fictieve metingen':winkel?'Eigen telling · Architect':'Eigen telling · lokaal'}</span>
                <h1>Inpaktafel</h1>
                <p>{kaart.naam}{jus?' · '+jus:''}</p>
            </div>
            <div className={s.acties}>
                <Button type="button" variant="ghost" disabled={bezig} onClick={terug} icon={<ArrowLeft size={17}/>}>Werkkaart</Button>
                <Button type="button" disabled={bezig} onClick={()=>opnieuw(!!kaart.scheppen.length)}>{demo?'Start eigen telling':'Nieuwe telling'}</Button>
            </div>
        </div>
        <div className={s.bord} aria-live={zichtbaar?'polite':'off'}>
            <div className={s.intro}>{basis} · {inkoop.gepland} → {inkoop.werkelijk} {eenheid}{rest>0?' · '+gewicht(rest)+' apart':''}</div>
            <div className={s.cijfers}>
                <div><small>Recept</small><strong>{aantal(plan)}</strong><span>bakken geraamd</span></div>
                <div><small>Na wegen</small><strong>{aantal(uit?.max)}</strong><span>{verschil===null?'nog niet bepaald':verschil===0?'volgens raming':aantal(Math.abs(verschil))+(verschil>0?' meer':' minder')+' dan geraamd'}</span></div>
                <div><small>Stickers nodig</small><strong>{aantal(controle.nodig)}</strong><span>zonder herdrukken</span></div>
                <div><small>{(controle.vrij??0)<0?'Tekort':'Vrij in partij'}</small><strong>{aantal(controle.vrij==null?null:Math.abs(controle.vrij))}</strong><span>{controle.vrij===null?'telling nog open':'na reserveringen'}</span></div>
            </div>
        </div>
        {demo&&<p className={s.demo}>Proefdag met verzonnen wegingen en tellingen. Kies <b>Start eigen telling</b> voor lege velden.</p>}
        <div className={s.kolommen}>

            <div className={s.deel} inert={bezig||!!ontvangen}>
                <div className={s.flex}><span className={s.klein}>01 &nbsp; / &nbsp; Opbrengst</span>
                    <Button type="button" variant="ghost" disabled={onjuist} onClick={()=>{
                        const n=maat==='g'?'kg':'g';
                        if(!demo&&metingen.some(Boolean))bewerkt.current=true;
                        weeg(metingen.map(m=>m===''?'':maattekst(toets(m)!,n)));zetMaat(n);
                    }}>Wegen in {maat==='kg'?'g':'kg'}</Button></div>
                <h2>Wat kwam uit de pan?</h2>
                <p>Weeg zonder pan of schaal. Reken met {plan} hele bakken van 450 g. Een lege regel blijft onbekend.</p>
                {!!kaart.scheppen.length&&<div className={s.acties}>
                    <Button type="button" variant="ghost" aria-pressed={!vers} onClick={()=>{if(vers)opnieuw(false);}}>Vóór mengen</Button>
                    <Button type="button" variant="ghost" aria-pressed={vers} onClick={()=>{if(!vers)opnieuw(true);}}>Na mengen</Button>
                </div>}
                {vers&&<p className={s.uitleg}>Weeg alleen de mengsels en losse delen hieronder. Controleer de verdeling ook in de eerste en laatste bak.</p>}
                <div className={s.weeglijst}>
                    {delen.map(([naam,g],i)=>{
                        const gew=toets(metingen[i]);
                        const n=gew===null?null:Math.floor(gew/g);
                        const laag=!!uit&&n===uit.max&&uit.max<plan;
                        const tekort=gew===null?null:plan*g-gew;
                        return <div key={i} className={s.rij}>
                            <div><strong>{naam}</strong><small>{g} g per bak · doel {gewicht(plan*g)}</small></div>
                            <div className={s.veld}>
                                <input aria-label={naam+' ('+maat+')'} inputMode="decimal" maxLength={14} placeholder="—" value={metingen[i]}
                                    aria-invalid={!!metingen[i]&&gew===null} onChange={e=>meet(i,e.target.value)}/>
                                <span>{maat}</span>
                            </div>
                            {(gew!==null||metingen[i])&&<div className={s.meter}>
                                <span className={s.baan}><span data-laag={laag} style={{width:Math.min(100,(gew??0)*100/(plan*g))+'%'}}/></span>
                                <span data-laag={laag}>{gew===null?'Ongeldige weging':aantal(n)+' bakken'+(tekort&&tekort>0?' · '+gewicht(tekort)+' tekort':'')}</span>
                            </div>}
                        </div>;
                    })}
                </div>
                <div className={s.resultaat}>
                    <div className={s.flex}><Scale size={19}/><strong>{uit?'Maximaal '+aantal(uit.max)+' hele bakken':getal+' van '+delen.length+' gewogen'}</strong></div>
                    <p>{onjuist?'Gebruik hele grammen of kilo’s met maximaal drie decimalen.':aanwezig}</p>
                    {uit&&<details><summary>Wat houd ik over?</summary>
                        {uit.regels.map((x,j)=><div className={s.flex} key={j}><span>{x.naam}</span><b>{gewicht(uit&&controle.nodig!==null?x.gram-x.per*Number(telling.gevuld):x.over)}</b></div>)}
                        <small>Na {aantal(controle.nodig!==null?Number(telling.gevuld):uit.max)} volle bakken. Dit is de berekende rest per onderdeel.</small>
                    </details>}
                </div>
            </div>
            <div className={s.deel}>
                <span className={s.klein}>02 &nbsp; / &nbsp; Inpakken</span>
                <h2>Tel de bakken</h2>
                <div inert={bezig||!!ontvangen}>
                <label className={s.code}>Partijcode
                    <input value={code} readOnly={demo} maxLength={48} placeholder="Eigen code, bijvoorbeeld A01"
                        onFocus={()=>{oudeCode.current=code;}} onBlur={()=>{oudeCode.current=code;}} onChange={e=>partij(e.target.value)}/></label>
                {hervatting&&<p className={s.uitleg}>Telling hervat. Controleer gewichten, partij en reserveringen opnieuw.</p>}
                {bericht&&<p role="status">{bericht}</p>}
                <p>Houd alles voor proeven, uitval of nacontrole apart. Een herdruk is geen extra bak.</p>
                {!uit||uit.max===0?<div className={s.resultaat}>{uit?'Nog geen volledige bak mogelijk.':'Maak eerst de weging compleet.'}</div>:<>
                    {controle.nodig!==null&&controle.nodig>0&&<p className={s.uitleg}>Voor deze partij heb je {aantal(controle.nodig)} originele stickers nodig.</p>}
                    <div className={s.tellers}>{volgorde.map((k,j)=><label key={k}>
                        {titels[k]}<input inputMode="numeric" maxLength={9} placeholder="—" value={telling[k]}
                        aria-invalid={!!telling[k]&&!/^\d{1,6}$/.test(telling[k])}
                        onChange={e=>aantalWijzigen(k,e.target.value)}
                        disabled={j>0&&(!/^\d{1,6}$/.test(telling.gevuld)||Number(telling.gevuld)<1||Number(telling.gevuld)>uit.max)||
                        j>=2&&controle.nodig===null||j>2&&controle.verschil!==0}/>
                    </label>)}</div>
                    <p className={s.uitleg}>Apart gehouden bakken krijgen geen sticker. Tel uitsluitend reserveringen die nog uit deze partij moeten komen. Vul 0 in als er geen zijn.</p>
                    <div className={s.sticker}>
                        <span className={s.klein}>Stickercontrole · intern</span>
                        <strong>{controle.nodig===null?'—':aantal(controle.nodig)} × 450 g</strong>
                        <span>{code||'Partij nog invullen'} &nbsp; · &nbsp; {kaart.id}</span>
                        <small>{telling.herdruk&&/^\d{1,6}$/.test(telling.herdruk)?telling.herdruk+(Number(telling.herdruk)===1?' herdruk apart geteld':' herdrukken apart geteld'):'Geen printopdracht'}</small>
                    </div>
                    {n>0&&<details className={s.serie}>
                        <summary>Interne bakstickers · {n} stuks</summary>
                        <p className={s.uitleg}>Voor gebruik in de keuken. Het vel bevat de partijcode en een volgnummer per bak. Dit zijn geen verkoopetiketten. Printen past je telling niet aan.</p>
                        {code.trim()?<>
                            <div className={s.nummers}>
                                <label>Eerste nummer<input inputMode="numeric" placeholder="1" value={vanaf} onChange={e=>{if(/^\d{0,6}$/.test(e.target.value))eerste(e.target.value);}}/></label>
                                <label>Laatste nummer<input inputMode="numeric" placeholder={String(n)} value={tot} onChange={e=>{if(/^\d{0,6}$/.test(e.target.value))laatste(e.target.value);}}/></label>
                            </div>
                            <Button type="button" disabled={!kanPrinten} variant="ghost" onClick={etiketten}>Print intern stickervel</Button>
                            {!kanPrinten&&<p role="alert">Kies maximaal 250 opeenvolgende nummers van 1 t/m {n}.</p>}
                        </>:<p>Vul eerst de partijcode in.</p>}
                    </details>}
                    <div role="status" className={s.resultaat}>

                        {controle.fout?<span>{controle.fout}</span>:<><strong><Check size={17}/> Telling klopt</strong>
                        <p>{aantal(Number(telling.gelabeld))} met sticker − {aantal(Number(telling.reserveringen))} gereserveerd = <b>{aantal(controle.vrij)} vrij in deze partij.</b></p></>}
                    </div>
                </>}
                <div className={s.controle}>
                    <span className={s.klein}>03 &nbsp; / &nbsp; Voorraadcontrole</span>
                    {winkel&&!demo&&n>0&&<Artikelcontrole voorstel={bekeken&&profiel?.naam===kaart.naam&&profiel.revisie===revisie?profiel.artikel.ean:undefined} key={ronde} winkel={winkel} kies={(a,actief)=>{
                        bewerk();beginstand('');vorigeDatum('');
                        if(!a)datumIn('');
                        koppel(a);controleer(actief);kies(a?a.viaSticker?'sticker':'hand':'');
                    }}/>}
                    {vraagProfiel&&probleem&&<p>{probleem}</p>}
                    {vraagProfiel&&bekeken&&profiel&&artikel&&!passend&&<p>Ander artikel of recept, of gewijzigde productgegevens. Controleer de tekst opnieuw. Het oude sjabloon blijft buiten deze partij.</p>}
                    {artikel&&<p>Gecontroleerd artikel · <b>{artikel.naam}</b></p>}
                    {artikel&&!artikel.beheer&&<p>Voor verkoopetiketten en ontvangst is een beheerder nodig.</p>}
                    {geldigArtikel&&artikel&&<>
                        {!geldigLot&&<p>Gebruik een unieke partijcode van maximaal 48 tekens met letters, cijfers, punt, streepje, onderstreping of schuine streep. Begin met een letter of cijfer.</p>}
                        <label>Gecontroleerde houdbaarheidsdatum
                            <input type="date" min={vandaag} value={datum} onChange={e=>{bewerk();datumIn(e.target.value);}}/></label>
                    </>}
                </div></div>
                {geldigArtikel&&artikel&&geldigLot&&datumKlaar&&(!online||bekeken)&&<Etiketten
                    sjabloontekst={passend?profiel?.tekst:undefined} bewaarKoppeling={online&&bekeken&&!probleem?bewaarProfiel:undefined}
                    key={JSON.stringify([artikel,code.trim(),n,datum])} artikel={artikel} datum={datum} partij={code.trim().toUpperCase()} aantal={n}/>}
                <div className={s.controle}>
                    <div inert={bezig||!!ontvangen}>
                    <label>Boekt de originele sticker al voorraad?
                        <select disabled={!geteld||scan} value={route} onChange={e=>{bewerk();kies(e.target.value);}}>
                            <option value="">Nog onbekend</option><option value="hand">Nee, handmatige telling</option><option value="sticker">Ja, via de sticker</option>
                        </select>
                    </label>
                    <p className={s.uitleg}>{routeTekst}</p>
                    {geteld&&!code.trim()&&<p>Vul een partijcode in.</p>}
                    {geldigArtikel&&eersteTelling&&<div className={s.resultaat}>
                        <strong>Eerste telling van dit artikel</strong>
                        <p>Tel alle eerder aanwezige bakken, ook gereserveerde. Laat deze nieuwe partij erbuiten. Vul 0 in als er nog niets lag.</p>
                        <label>Al aanwezig vóór deze partij<input inputMode="numeric" value={basisAantal} maxLength={6}
                         onChange={e=>{if(/^\d*$/.test(e.target.value)){bewerk();beginstand(e.target.value);if(!Number(e.target.value))vorigeDatum('');}}}/></label>
                        {Number(basisAantal)>0&&<label>Oudste houdbaarheidsdatum al aanwezige bakken
                            <input type="date" min={vandaag} value={oudste} onChange={e=>{bewerk();vorigeDatum(e.target.value);}}/></label>}
                    </div>}
                    <label className={s.bevestig}><input type="checkbox" disabled={!volledig} checked={gezien} onChange={e=>{status(true);vink(e.target.checked);}}/>
                        {demo?'Ik heb de proefuitkomst bekeken.':'Ik heb de partij, bakjes en reserveringen gecontroleerd.'}</label>
                    </div>
                    {geldigArtikel&&!ontvangen&&<div className={s.resultaat}>
                        <p>Je ontvangt {n} stuks. De kassa verwerkt winkelreserveringen apart. Het printen, scannen of tellen zelf boekt niets.</p>
                        <Button type="button" disabled={!kanOntvangen||bezig} loading={bezig} onClick={registreer}>Ontvang {n} stuks in winkelvoorraad</Button>
                        {fout&&<p role="alert">{fout}</p>}
                    </div>}
                    {ontvangen&&<div role="status" className={s.resultaat}>
                        <strong>{ontvangen.bestond?'Reeds geboekt · geen tweede ontvangst':'Ontvangst bevestigd'}</strong>
                        <p>{ontvangen.partij} · {ontvangen.aantal} stuks · logboek {ontvangen.mutatie}. Bewaar het telrapport.</p>
                        {artikel&&<a target="_blank" rel="noopener noreferrer" href={'/kantoor/week/pakketten?product='+encodeURIComponent(artikel.id)}>Stel met dit artikel een pakket samen</a>}
                    </div>}
                    <div className={s.acties}>
                        <Button type="button" disabled={!klaar||bezig} onClick={bewaar} icon={<Download size={15}/>}>Bewaar telrapport</Button>
                        <Button type="button" variant="ghost" disabled={!klaar||bezig} onClick={()=>window.print()} icon={<Printer size={15}/>}>Print telblad</Button>
                    </div>
                    {artikel&&klaar&&<div className={s.resultaat}>
                        <a target="_blank" rel="noopener noreferrer" href={'/voorraad/winkel?product='+encodeURIComponent(artikel.id)}>Open {artikel.naam} in de winkelvoorraad ↗</a>
                        {!ontvangen&&<p>{artikel.viaSticker?'Controleer de ontvangst. Boek deze partij niet opnieuw.':
                            artikel.voorraad===null?'Tel eerst de volledige winkelvoorraad van dit artikel.':
                            'Controleer het logboek. Het aantal vrij in deze partij is geen nieuwe winkelstand.'}</p>}
                    </div>}
                    {opslaan&&<p role="status">Download aangevraagd. Controleer je bestanden.</p>}
                </div>
            </div>
        </div>
        <p className={s.voet}>{winkel&&!demo?'Ontvangst gebeurt alleen via de aparte boekingsknop.':'In deze versie wordt geen voorraad geboekt en maak je alleen interne stickers.'} Werkdag bewaren neemt je eigen metingen en recepten mee. Het telrapport is voor je administratie.</p>
        {afdruk.length>0&&<div className={s.vellen}>
            {afdruk.map(nr=><div key={nr}>
                <span>Hop &amp; Bites · {demo?'FICTIEVE PROEF':'ALLEEN INTERN'}</span>
                <b>{kaart.naam}</b><span>{jus}</span>
                <strong>{code.trim()}</strong>
                <span>Bak {nr} / {n} · doel 450 g · {kaart.id}</span>
            </div>)}
        </div>}
        <div className={s.papier}>
            <p>{demo?'VOORBEELD MET FICTIEVE WAARDEN':'LOKALE TELLING'} · {code} · {titel}</p>
            {!klaar||!uit?<b>Onvolledige controle. Geen voorraadboeking.</b>:<>
                <h2>Gewogen na bereiding</h2>
                {uit.regels.map((r,j)=><div className={s.flex} key={j}><span>{r.naam} · {r.per} g per bak</span><strong>{gewicht(r.gram)}</strong></div>)}
                <h2>Inpakcontrole</h2>
                {artikel&&<p>Winkelartikel · {artikel.naam}</p>}
                {volgorde.map(k=><div className={s.flex} key={k}><span>{titels[k]}</span><b>{telling[k]}</b></div>)}
                <p>{routeTekst}</p><p>{ontvangen?'Ontvangst · '+ontvangen.aantal+' stuks · logboek '+ontvangen.mutatie:'Geen voorraad geboekt.'} Geen verkoopetiket.</p>
            </>}
        </div>
    </section>;
}
