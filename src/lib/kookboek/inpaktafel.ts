import { telInpak } from '../speedy/inpak';
import { vrijProducten } from '../winkel/vrij';

export type Telling = {gevuld:string; apart:string; gelabeld:string; herdruk:string; reserveringen:string};
export type Maat = 'g' | 'kg';
export type Onderdeel = [string,number];
export type Gemeten = {naam:string;per:number;gram:number;capaciteit:number;over:number};

const geheel=(s:string)=>typeof s==='string' && /^\d{1,6}$/.test(s)?Number(s):null;

/** De weegschaal levert hele grammen. Een fractie van een gram wordt nooit een hele bak. */
export function weging(s:string,maat:Maat) {
    if(typeof s!=='string') return null;
    if(maat==='g')return /^\d{1,9}$/.test(s)?Number(s):null;
    if(maat!=='kg'||!/^\d{1,6}(?:[.,]\d{1,3})?$/.test(s)) return null;
    const [kg,g='']=s.replace(',','.').split('.');
    return Number(kg)*1000+Number(g.padEnd(3,'0'));
}

export function meetPartij(onderdelen:Onderdeel[],gewogen:string[],maat:Maat) {
    if(!onderdelen.length || onderdelen.length!==gewogen.length ||
       onderdelen.some(([naam,per])=> !naam.trim() || !Number.isSafeInteger(per) || per<=0) ||
       onderdelen.reduce((s,[,g])=>s+g,0)!==450) return null;
    const regels:Gemeten[]=[];
    for(const [j,[naam,per]] of onderdelen.entries()){
        const gram=weging(gewogen[j],maat);
        if(gram===null) return null;
        regels.push({naam,per,gram,capaciteit:Math.floor(gram/per),over:0});
    }
    const max=Math.min(...regels.map(x=>x.capaciteit));
    return {max,regels:regels.map(x=>({...x,over:x.gram-max*x.per}))};
}

export const legeTelling=():Telling=>({gevuld:'',apart:'',gelabeld:'',herdruk:'',reserveringen:''});

export function telPartij(max:number,v:Telling){
    const stop=(fout:string,nodig:number|null=null,verschil:number|null=null)=>({fout,nodig,verschil,vrij:null});
    if(!Number.isSafeInteger(max)||max<1) return stop('Er kan nog geen hele bak worden gevuld.');
    const gevuld=geheel(v.gevuld),apart=geheel(v.apart);
    if(gevuld===null||gevuld<1)return stop('Vul het werkelijke aantal gevulde bakken in.');
    if(gevuld>max)return stop('Meer bakken geteld dan je met deze gewichten kunt vullen. Controleer de weging.');
    if(apart===null || apart>gevuld)return stop('Tel de apart gehouden bakken. Dit kan niet meer zijn dan het gevulde aantal.');
    const nodig=gevuld-apart;
    const fysiek=geheel(v.gelabeld);
    if(fysiek===null)return stop('Tel de bakken met een sticker. Vul 0 in als er nog geen zijn.',nodig);
    const uit=telInpak(gevuld,1,'bakjes',v.gelabeld,v.apart);
    if(uit.verschil===undefined)return stop(uit.melding||'Controleer de telling.',nodig);
    const d=uit.verschil;
    if(d!==0)return stop(d>0?'Nog '+d+' zonder sticker of nog niet geteld.':'Je telt '+(-d)+' meer dan er beschikbaar zijn. Tel opnieuw.',nodig,d);
    if(geheel(v.herdruk)===null)return stop('Vul het aantal herdrukken in. Bij geen herdruk vul je 0 in.',nodig,d);
    const bezet=geheel(v.reserveringen);
    if(bezet===null)return stop('Controleer de open reserveringen voor deze partij. Vul 0 in als er geen zijn.',nodig,d);
    // Alleen deze partij als los artikel. Geen totale winkelvoorraad en geen mutatie.
    const [kaart]=vrijProducten([{id:'partij',naam:'Partij',eenheid:'stuk',voorraad:fysiek}],new Map([['partij',bezet]]));
    const vrij=kaart.vrij;
    if(vrij===null)return stop('Beschikbaarheid onbekend.',nodig,d);
    return {fout:vrij<0?'Voor de reserveringen kom je '+(-vrij)+' tekort.':null,nodig,verschil:d,vrij};
}
