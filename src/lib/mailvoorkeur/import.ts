import {z} from 'zod';

export const kop='email;status;doel;datum;hash';
export type Regel={email:string;status:string;doel:string;datum:string|null;hash:string|null};
export type Uitslag={aantal:number;bestaand:number;geblokkeerd:number};
export type Proef={som:Uitslag;vervalt:number;zegel:string};
function veld(s:string){
    const t=s.trim();
    return /^"[^"]*"$/.test(t)?t.slice(1,-1).trim():t;
}
type Gelezen={fout:string;regels?:never;overgeslagen?:never}|{fout?:never;regels:readonly Regel[];overgeslagen:number};
export function leesImport(s:string,nu=Date.now()):Gelezen{
    if(!s||s.length>60000)return {fout:'Gebruik een CSV tot 60 kB.'} as const;
    const lijnen=s.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    const scheiding=lijnen[0].includes(';')?';':',';
    if(lijnen[0].split(scheiding).map(veld).join(';').toLowerCase()!==kop||lijnen.length<2||lijnen.length>101)
        return {fout:'Gebruik de voorbeeldkop en 1 tot 100 regels.'} as const;
    const regels:Regel[]=[],gezien=new Set<string>(),links=new Map<string,string>();
    for(let i=1;i<lijnen.length;i++){
        const delen=lijnen[i].split(scheiding).map(veld);
        const [adres,status,doel,datum,hash]=delen;
        const email=adres.toLowerCase(),stop=status==='afgemeld';
        const tijd=Date.parse(datum);
        const fout={fout:'Controleer regel '+(i+1)+'. Geen enkele regel is opgeslagen.'} as const;
        if(delen.length!==5||!z.email().max(200).safeParse(email).success||
          !['contact','afgemeld','klacht','harde_bounce'].includes(status)||
          (!(stop||status==='contact')?doel!=='alle':!['afhaalmoment','specials'].includes(doel)))return fout;
        if(stop){
            if(!z.iso.datetime({offset:true}).safeParse(datum).success||!Number.isFinite(tijd)||tijd>nu||
               !/^([a-f0-9]{64}|zonder_link)$/.test(hash))return fout;
            if(hash!=='zonder_link'){
                if(links.has(hash)&&links.get(hash)!==email)return fout;
                links.set(hash,email);
            }
        }else if(datum||hash)return fout;
        const sleutel=JSON.stringify([email,status,doel,datum,hash]);
        if(gezien.has(sleutel))continue;
        gezien.add(sleutel);
        regels.push({email,status,doel,datum:datum||null,hash:hash||null});
    }
    const blokkades=regels.filter(r=>r.status!=='contact');
    const contacten=regels.filter(r=>r.status==='contact'&&!blokkades.some(b=>b.email===r.email&&(b.doel===r.doel||b.doel==='alle')));
    return {regels:[...blokkades,...contacten],overgeslagen:lijnen.length-1-blokkades.length-contacten.length} as const;
}
