'use client';
import { useState } from 'react';
import { X, Plus, Camera } from 'lucide-react';
import Button from '@/components/Button';
import { bladSchema, type Blad } from '@/lib/kookboek/boek';
import s from './boek.module.css';

export function EigenFoto({lezen,laad,beeld,meld}:{lezen:boolean;laad:(v:boolean)=>void;beeld:(v:string)=>void;meld:(v:string)=>void}) {
    async function open(f:File) {
        laad(true);meld('');
        try{
            if(f.size>5500000||!/^image\/(png|jpeg|webp)$/.test(f.type))throw Error();
            const r=await new Promise<string>((ok,nee)=>{
                const lezer=new FileReader();
                lezer.onload=()=>ok(String(lezer.result));lezer.onerror=nee;lezer.readAsDataURL(f);
            });
            const img=new Image();img.src=r;await img.decode();
            beeld(r);
        }catch{meld('Kies een leesbare JPG, PNG of WebP van maximaal 5,5 MB.');}
        finally{laad(false);}
    }
    return <label><span><Camera size={16}/> Eigen foto · optioneel</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={lezen}
        onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void open(f);}}/></label>;
}
type Rij=Blad['regels'][number];
const leeg=():Rij=>({naam:'',hoeveelheid:'',eenheid:'g',tip:'',schaalregel:'lineair'});
export default function Schrijven({toevoegen}:{toevoegen:(b:Blad)=>void}){
    const [naam,titel]=useState(''), [gang,kies]=useState('Vlees'), [beschrijving,zin]=useState('');
    const [porties,aantal]=useState(''), [regels,zet]=useState<Rij[]>([leeg(),leeg()]);
    const [stappen,schrijf]=useState(''), [foto,beeld]=useState<string|undefined>();
    const [fout,meld]=useState(''), [lezen,laad]=useState(false);
    function verander(j:number,v:Partial<Rij>){zet(regels.map((r,n)=>n===j?{...r,...v}:r));}
    function voegToe(){
        const r=bladSchema.safeParse({id:'eigen-'+crypto.randomUUID(),naam,gang,beschrijving,accent:'',familie:'',team:'',gemak:false,
            porties:porties?Number(porties):null,regels:regels.filter(x=>x.naam.trim()||x.hoeveelheid),
            stappen:stappen.split('\n').map(x=>x.trim()).filter(Boolean),vulling:[],scheppen:[],werk:'',aandacht:'',thuis:'',toets:'',opbrengst:'',foto});
        if(!r.success||!r.data.regels.some(x=>x.schaalregel==='lineair'&&['g','kg'].includes(x.eenheid))&&!r.data.porties){
            meld('Vul de titel, rubriek en minstens één ingrediënt met een positieve hoeveelheid in. Zonder porties is een lineair gewicht in g of kg nodig.');return;
        }
        toevoegen(r.data);
    }
    return <section className={s.inhoud}>
        <div className={s.vlag}>Mijn boek &nbsp; / &nbsp; Nieuwe bladzijde</div><h2>Nieuw recept</h2>
        <p>Schrijf de hoeveelheden op voor één hele partij. Na het toevoegen kun je meteen omrekenen op het gewicht van een ingrediënt.</p>
        <div className={s.velden}>
            <label>Receptnaam<input value={naam} maxLength={170} placeholder="Bijv. buikspek van de Yoder" onChange={e=>titel(e.target.value)}/></label>
            <label>Rubriek<input value={gang} maxLength={45} onChange={e=>kies(e.target.value)}/></label>
            <label>Porties per partij · optioneel<input inputMode="numeric" value={porties} onChange={e=>{if(/^\d{0,6}$/.test(e.target.value))aantal(e.target.value);}}/></label>
        </div>
        <label>Korte beschrijving<textarea rows={2} maxLength={500} value={beschrijving} onChange={e=>zin(e.target.value)}/></label>
        <EigenFoto lezen={lezen} laad={laad} beeld={beeld} meld={meld}/>
        {foto && <img className={s.eigenfoto} src={foto} alt="Gekozen gerecht"/>}
        <h3>Wat gaat erin?</h3>
        {regels.map((r,j)=><div className={s.invoer} key={j}>
            <label>Ingrediënt {j+1}<input value={r.naam} maxLength={150} onChange={e=>verander(j,{naam:e.target.value})}/></label>
            <label>Hoeveelheid<input inputMode="decimal" value={r.hoeveelheid} maxLength={16} onChange={e=>verander(j,{hoeveelheid:e.target.value})}/></label>
            <label>Eenheid<select value={r.eenheid} onChange={e=>verander(j,{eenheid:e.target.value as Rij['eenheid']})}>
                {['g','kg','ml','cl','dl','l','stuk','portie'].map(k=><option key={k}>{k}</option>)}</select></label>
            <label>Rekenwijze<select value={r.schaalregel} onChange={e=>verander(j,{schaalregel:e.target.value as Rij['schaalregel']})}>
                <option value="lineair">In verhouding</option><option value="per_bak">Per bak</option>
                <option value="per_run">Per ronde</option><option value="per_oppervlakte">Per oppervlakte</option>
                <option value="opnieuw_beproeven">Opnieuw testen</option></select></label>
            <Button type="button" variant="ghost" aria-label={'Verwijder regel '+(j+1)} disabled={regels.length===1} onClick={()=>zet(regels.filter((_,k)=>k!==j))}><X size={17}/></Button>
        </div>)}
        <Button type="button" variant="ghost" icon={<Plus size={16}/>} disabled={regels.length>=150} onClick={()=>zet([...regels,leeg()])}>Ingrediënt toevoegen</Button>
        <label>Bereiding · één stap per regel<textarea value={stappen} maxLength={6000} rows={5} onChange={e=>schrijf(e.target.value)}/></label>
        <p>Verwijs voor gewichten naar de weeglijst. Je eigen staptekst blijft bij het omrekenen gelijk.</p>
        {fout&&<p role="alert" className={s.waarschuwing}>{fout}</p>}
        <Button type="button" loading={lezen} onClick={voegToe}>Voeg toe aan mijn boek</Button>
    </section>;
}
