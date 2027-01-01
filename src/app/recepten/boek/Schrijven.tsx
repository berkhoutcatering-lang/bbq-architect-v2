'use client';
import { useState } from 'react';
import { X, Plus, Camera } from 'lucide-react';
import Button from '@/components/Button';
import { bladSchema, type Blad } from '@/lib/kookboek/boek';
import s from './boek.module.css';
import v from './schrijven.module.css';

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
type Deel=[string,string];
type Uitvoering=Pick<Blad,'regels'|'stappen'|'opbrengst'>;
type Props={toevoegen:(b:Blad)=>void;blad?:Blad;wijzig?:(gewijzigd:boolean)=>void};

function Receptregels({waarde,zet,gram,variant=false}:{
    waarde:Uitvoering;zet:(v:Uitvoering)=>void;gram:boolean;variant?:boolean;
}){
    const {regels,stappen,opbrengst}=waarde;
    const prefix=variant?'Inclusief jus · ':'';
    const schrijf=(nieuw:Rij[])=>zet({...waarde,regels:nieuw});
    const verander=(j:number,wat:Partial<Rij>)=>schrijf(regels.map((r,n)=>n===j?{...r,...wat}:r));
    return <>
        {regels.map((r,j)=><div key={j} className={v.regel}>
            <div className={s.invoer}>
                <label>{prefix}Ingrediënt {j+1}<input value={r.naam} maxLength={190} onChange={e=>verander(j,{naam:e.target.value})}/></label>
                <label>{prefix}Hoeveelheid<input inputMode="decimal" value={r.hoeveelheid} maxLength={19} onChange={e=>verander(j,{hoeveelheid:e.target.value})}/></label>
                <label>{prefix}Eenheid<select disabled={gram} value={r.eenheid} onChange={e=>verander(j,{eenheid:e.target.value as Rij['eenheid']})}>
                    {['g','kg','ml','cl','dl','l','stuk','portie'].map(k=><option key={k}>{k}</option>)}</select></label>
                <label>{prefix}Rekenwijze<select value={r.schaalregel} onChange={e=>verander(j,{schaalregel:e.target.value as Rij['schaalregel']})}>
                    <option value="lineair">In verhouding</option><option value="per_bak">Per bak</option>
                    <option value="per_run">Per ronde</option><option value="per_oppervlakte">Per oppervlakte</option>
                    <option value="opnieuw_beproeven">Opnieuw testen</option></select></label>
                <Button type="button" variant="ghost" aria-label={prefix+'Verwijder regel '+(j+1)} disabled={regels.length===1}
                    onClick={()=>schrijf(regels.filter((_,k)=>k!==j))}><X size={17}/></Button>
            </div>
            <details>
                <summary>{r.tip?'Tip bij '+(r.naam||'ingrediënt '+(j+1)):'Tip toevoegen'}</summary>
                <label>{prefix}Tip {j+1}<textarea rows={2} maxLength={6000} value={r.tip} onChange={e=>verander(j,{tip:e.target.value})}/></label>
            </details>
        </div>)}
        <Button type="button" variant="ghost" icon={<Plus size={16}/>} disabled={regels.length>=150} onClick={()=>schrijf([...regels,leeg()])}>Ingrediënt toevoegen</Button>
        <h3>Bereiding</h3>
        <p>Gebruik de weeglijst voor hoeveelheden. Noteer tijden, temperaturen en andere aanwijzingen in de stappen.</p>
        {stappen.map((tekst,j)=><div key={j} className={v.stap}>
            <label>{prefix}Stap {j+1}<textarea value={tekst} rows={3} maxLength={6000}
                onChange={e=>zet({...waarde,stappen:stappen.map((t,k)=>j===k?e.target.value:t)})}/></label>
            <Button type="button" variant="ghost" aria-label={prefix+'Verwijder stap '+(j+1)}
                onClick={()=>zet({...waarde,stappen:stappen.filter((_,k)=>k!==j)})}><X size={17}/></Button>
        </div>)}
        <Button type="button" variant="ghost" icon={<Plus size={16}/>} disabled={stappen.length>=90}
            onClick={()=>zet({...waarde,stappen:[...stappen,'']})}>Stap toevoegen</Button>
        <label>{prefix}Opbrengst en controlepunten<textarea rows={2} maxLength={6000} value={opbrengst}
            onChange={e=>zet({...waarde,opbrengst:e.target.value})}/></label>
    </>;
}

function Verdeling({delen,zet,naam,vereist=false}:{delen:Deel[];zet:(d:Deel[])=>void;naam:string;vereist?:boolean}){
    const totaal=delen.reduce((som,[,g])=>som+(/^\d{1,3}$/.test(g)?Number(g):0),0);
    const wijzig=(j:number,d:Deel)=>zet(delen.map((x,k)=>k===j?d:x));
    return <div className={v.verdeling}>
        <div className={s.boven}>
            <strong>{naam}</strong>
            {!!delen.length&&<span role="status">{totaal} / 450 g{totaal===450?'':totaal<450?' · nog '+(450-totaal)+' g':' · '+(totaal-450)+' g te veel'}</span>}
        </div>
        {delen.map(([tekst,g],j)=><div key={j} className={v.deel}>
            <label>{naam} {j+1}<input maxLength={190} value={tekst} onChange={e=>wijzig(j,[e.target.value,g])}/></label>
            <label>Gram per bak<input inputMode="numeric" value={g} onChange={e=>wijzig(j,[tekst,e.target.value])}/></label>
            <Button type="button" variant="ghost" disabled={vereist&&delen.length===1}
                aria-label={'Verwijder '+naam+' '+(j+1)} onClick={()=>zet(delen.filter((_,k)=>k!==j))}><X size={17}/></Button>
        </div>)}
        <Button type="button" variant="ghost" icon={<Plus size={16}/>} disabled={delen.length>=60}
            onClick={()=>zet([...delen,['','']])}>{naam} toevoegen</Button>
    </div>;
}

const naarVelden=(lijst:Blad['vulling']):Deel[]=>lijst.map(([t,g])=>[t,String(g)]);
const naarGram=(lijst:Deel[])=>lijst.map(([naam,g])=>[naam,/^\d{1,3}$/.test(g)?Number(g):null]);
const nieuwId=()=> 'eigen-'+Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const begin=():Blad=>({
    id:'',naam:'',gang:'Vlees',beschrijving:'',porties:null,accent:'',familie:'',team:'',gemak:false,
    regels:[leeg(),leeg()],stappen:[''],scheppen:[],vulling:[],werk:'',aandacht:'',thuis:'',toets:'',opbrengst:'',
});
function schoon({regels,stappen,opbrengst}:Uitvoering){
    return {
        regels:regels.filter(x=>x.naam.trim()||x.hoeveelheid||x.tip),
        stappen:stappen.filter(x=>x.trim()),opbrengst,
    };
}
export default function Schrijven({toevoegen,blad,wijzig}:Props){
    const [kaart,zet]=useState<Blad>(()=>blad??begin());
    const [porties,aantal]=useState(blad?.porties?.toString()??'');
    const [vulling,vul]=useState(()=>naarVelden(kaart.vulling)), [scheppen,schep]=useState(()=>naarVelden(kaart.scheppen));
    const [fout,meld]=useState(''), [lezen,laad]=useState(false);
    const vast=kaart.id.startsWith('W');
    function bewerk(){wijzig?.(true);meld('');}
    function verander(patch:Partial<Blad>){bewerk();zet(vorige=>({...vorige,...patch}));}
    function voegToe(){
        if(porties!==''&&!/^\d{1,7}$/.test(porties))return meld('Vul voor porties een heel getal van 1 t/m 1.000.000 in.');
        const r=bladSchema.safeParse({...kaart,...schoon(kaart),id:blad?.id??nieuwId(),
            porties:porties?Number(porties):null, vulling:naarGram(vulling),scheppen:naarGram(scheppen),
            ...(kaart.alternatief?{alternatief:schoon(kaart.alternatief)}:{})});
        if(!r.success){
            const eerste=r.error.issues[0];
            const pad=eerste.path;
            const veld=pad[0]==='alternatief'?pad[1]:pad[0];
            const index=pad[0]==='alternatief'?pad[2]:pad[1];
            if(veld==='regels') return meld((pad[0]==='alternatief'?'Bij vlees inclusief jus, ':'')+
                (typeof index==='number'?'Ingrediënt '+(index+1)+' heeft een naam en positieve hoeveelheid nodig. Gebruik maximaal negen decimalen en 100.000 kg.':'Vul minstens één ingrediënt in.'));
            if(veld==='vulling'||veld==='scheppen')return meld((veld==='vulling'?'Losse onderdelen':'Scheppen')+
                ' moeten verschillende namen hebben en samen precies 450 g wegen. Gebruik positieve hele grammen.');
            if(veld==='porties')return meld('Het aantal porties moet tussen 1 en 1.000.000 liggen.');
            if(veld==='foto')return meld('Deze foto is niet leesbaar. Kies een andere foto.');
            return meld(eerste.code==='custom'?eerste.message:'Vul de receptnaam en rubriek in.');
        }
        toevoegen(r.data);
    }
    const {naam,gang,beschrijving,foto,alternatief}=kaart;
    return <section className={s.inhoud}>
        <div className={s.vlag}>Mijn boek &nbsp; / &nbsp; {blad?(vast?blad.id:'Eigen recept'):'Nieuwe bladzijde'}</div>
        <h2>{blad?'Recept bewerken':'Nieuw recept'}</h2>
        <p>Vul de hoeveelheden voor één hele partij in. Bewaar na afloop je boek om de wijzigingen ook na het sluiten te houden.</p>
        <div className={s.velden}>
            <label>Receptnaam<input value={naam} maxLength={190} placeholder="Bijv. buikspek van de Yoder" onChange={e=>verander({naam:e.target.value})}/></label>
            <label>Rubriek<input value={gang} maxLength={190} onChange={e=>verander({gang:e.target.value})}/></label>
            <label>Porties per partij{vast?' · vaste basis':' · optioneel'}<input inputMode="numeric" readOnly={vast} value={porties}
                onChange={e=>{bewerk();aantal(e.target.value);}}/></label>
        </div>
        <label>Korte beschrijving<textarea rows={2} maxLength={6000} value={beschrijving} onChange={e=>verander({beschrijving:e.target.value})}/></label>
        <EigenFoto lezen={lezen} laad={laad} beeld={foto=>verander({foto})} meld={meld}/>
        {foto && <div className={s.acties}><img className={s.eigenfoto} src={foto} alt="Gekozen gerecht"/>
            <Button type="button" variant="ghost" disabled={lezen} onClick={()=>verander({foto:undefined})}>Foto weghalen</Button></div>}
        <details className={v.blok}>
            <summary>Smaak en indeling</summary>
            <label>Accent<textarea rows={2} maxLength={6000} value={kaart.accent} onChange={e=>verander({accent:e.target.value})}/></label>
            <div className={s.velden}>
                <label>Familie<input value={kaart.familie} maxLength={6000} onChange={e=>verander({familie:e.target.value})}/></label>
                <label>Team<input value={kaart.team} maxLength={6000} onChange={e=>verander({team:e.target.value})}/></label>
            </div>
            <label className={v.keuze}><input type="checkbox" checked={kaart.gemak} onChange={e=>verander({gemak:e.target.checked})}/>Korte route</label>
        </details>
        <h3>{alternatief?'Ingrediënten met losse jus':'Wat gaat erin?'}</h3>
        {vast&&<p>Voor deze kaart horen alle gramgewichten bij vier bakken.</p>}
        <Receptregels waarde={{regels:kaart.regels,stappen:kaart.stappen,opbrengst:kaart.opbrengst}} zet={verander} gram={vast}/>
        {alternatief&&<details className={v.blok}>
            <summary>Tweede uitvoering · vlees inclusief jus</summary>
            <p>Vervang vlees zonder jus en de losse jus door één regel voor vlees inclusief jus met hetzelfde totaalgewicht. Controleer ook de overige regels en stappen.</p>
            <Receptregels waarde={alternatief} zet={alternatief=>verander({alternatief})} gram={vast} variant/>
        </details>}
        <details className={v.blok}>
            <summary>Inpaktafel · {vulling.length?'verdeling per bak':'bak van 450 g toevoegen'}</summary>
            <p>Vul bovenaan het aantal porties in en noteer hieronder per onderdeel het gewenste gewicht na bereiding. Weeg je na het mengen, vul dan ook de scheppen in. Elke verdeling telt afzonderlijk op tot 450 g.</p>
            <Verdeling naam="Onderdeel" delen={vulling} vereist={vast} zet={d=>{bewerk();vul(d);}}/>
            {(!!vulling.length||!!scheppen.length)&&<Verdeling naam="Schep" delen={scheppen} zet={d=>{bewerk();schep(d);}}/>}
        </details>
        <details className={v.blok}>
            <summary>Werkwijze en proefnotities</summary>
            <label>Werkwijze<textarea rows={3} value={kaart.werk} maxLength={6000} onChange={e=>verander({werk:e.target.value})}/></label>
            <label>Aandachtspunt<textarea rows={3} value={kaart.aandacht} maxLength={6000} onChange={e=>verander({aandacht:e.target.value})}/></label>
            <label>Proefcontrole<textarea rows={3} value={kaart.toets} maxLength={6000} onChange={e=>verander({toets:e.target.value})}/></label>
            <label>Thuis<textarea rows={3} value={kaart.thuis} maxLength={6000} onChange={e=>verander({thuis:e.target.value})}/></label>
        </details>
        <div className={v.opslaan}>
            {fout&&<p role="alert" className={s.waarschuwing}>{fout}</p>}
            <Button type="button" loading={lezen} onClick={voegToe}>{blad?'Wijzigingen toepassen':'Voeg toe aan mijn boek'}</Button>
        </div>
    </section>;
}
