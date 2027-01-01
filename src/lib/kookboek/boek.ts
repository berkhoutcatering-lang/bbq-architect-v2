import { z } from 'zod';
import type { Recept } from './bron';
import { bereken, getal, type Grondslag, type Instelling } from './rekenkamer';
import { convertQty } from '@/lib/unitPrice';

const naam=z.string().trim().min(1).max(190);
const tekst=z.string().max(6000);
const positief=z.string().trim().max(19).refine(n=>!!getal(n));
const rij=z.object({
    naam, hoeveelheid:positief, eenheid:z.enum(['g','kg','ml','cl','dl','l','stuk','portie']),
    tip:tekst, schaalregel:z.enum(['lineair','per_bak','per_run','per_oppervlakte','opnieuw_beproeven']),
}).strict().refine(r=>{
    const x=getal(r.hoeveelheid);
    if(!x) return false;
    const gram=r.eenheid==='kg'?1000:r.eenheid==='g'?1:0;
    return x.n*BigInt(gram)<=x.d*BigInt(100000000);
}, 'Gebruik per ingrediënt maximaal 100.000 kg.');
type Rij=z.infer<typeof rij>;
const schep=z.tuple([naam,z.number().int().positive().max(450)]).transform(([naam,gram]):[string,number]=>[naam,gram]);
const sleutel=(naam:string)=>naam.trim().toLowerCase().replace(/\s+/g,' ');
const verdeling=z.array(schep).max(60).refine(
    lijst=>!lijst.length || (lijst.reduce((som,x)=>som+x[1],0)===450 &&
        new Set(lijst.map(x=>sleutel(x[0]))).size===lijst.length),
    'Gebruik per verdeling unieke namen en samen precies 450 g.'
);

// Op W16 vervangt de regel met jus beide losse gewichten. Tel in vaste
// decimalen, zodat ook kleine verschillen tussen de uitvoeringen opvallen.
const metJus=(r:Rij)=>/jus\b/i.test(r.naam);
function somGram(regels:Rij[]){
    let som=BigInt(0);
    for(const r of regels){
        const x=getal(r.hoeveelheid);
        if(!x) return null;
        som+=x.n*(BigInt(1000000000)/x.d);
    }
    return som;
}
function zelfdeJus(los:Rij[],samen:Rij[]){
    const apart=los.filter(metJus),gemengd=samen.filter(metJus);
    if(!apart.length && !gemengd.length) return true;
    if(apart.length!==2 || gemengd.length!==1 || somGram(apart)!==somGram(gemengd)) return false;
    const overige=(regels:Rij[])=>regels.filter(r=>!metJus(r)).map(r=>sleutel(r.naam)+'|'+somGram([r])).sort();
    return JSON.stringify(overige(los))===JSON.stringify(overige(samen));
}
const prent=z.string().max(8000000).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/).refine(src=>(src.length-src.indexOf(',')-1)%4===0);
export const bladSchema=z.object({
    id:z.string().regex(/^(W(0[1-9]|1\d|20)|eigen-[a-zA-Z0-9-]{1,60})$/),
    naam, gang:naam, beschrijving:tekst, accent:tekst, familie:tekst, team:tekst,
    gemak:z.boolean(), porties:z.number().int().positive().max(1000000).nullable(),
    regels:z.array(rij).min(1).max(150), stappen:z.array(tekst).max(90),
    scheppen:verdeling, vulling:verdeling,
    opbrengst:tekst, toets:tekst, werk:tekst, aandacht:tekst, thuis:tekst, foto:prent.optional(),
    alternatief:z.object({regels:z.array(rij).min(1).max(150),stappen:z.array(tekst).max(90),opbrengst:tekst}).strict().optional()
}).strict()
    .refine(b=>!!b.porties || b.regels.some(r=>r.schaalregel==='lineair' && ['g','kg'].includes(r.eenheid)),
        'Vul porties in of kies een ingrediënt in gram of kilo dat in verhouding meerekent.')
    .refine(b=>!b.vulling.length || !!b.porties, 'Vul bij de bakverdeling ook het aantal porties in.')
    .refine(b=>!b.scheppen.length || !!b.vulling.length, 'Vul eerst de losse onderdelen van de bak in.')
    .refine(b=>!b.id.startsWith('W') || (b.porties===4 && !!b.vulling.length &&
        b.regels.every(r=>r.eenheid==='g') && (!b.alternatief || b.alternatief.regels.every(r=>r.eenheid==='g'))),
        'De W-kaarten gebruiken vier porties, gramgewichten en een bakverdeling van 450 g.')
    .refine(b=>!b.alternatief || (b.id==='W16' && zelfdeJus(b.regels,b.alternatief.regels)),
        'Controleer W16. Vlees en jus samen moeten evenveel wegen als de twee losse regels. Houd de overige ingrediënten gelijk.');
export type Blad = z.infer<typeof bladSchema>;
const boek=z.object({formaat:z.literal('HB-kookboek-1'), bladen:z.array(bladSchema).min(1).max(500)}).strict();
export type Boek = z.infer<typeof boek>;
export function openBoek(inhoud:string):Boek|null {
    if(typeof inhoud!=='string' || inhoud.length>50000000 || new TextEncoder().encode(inhoud).length>50000000) return null;
    try {
        const r=boek.safeParse(JSON.parse(inhoud));
        if(!r.success || new Set(r.data.bladen.map(b=>b.id)).size!==r.data.bladen.length) return null;
        return r.data;
    } catch { return null; }
}
export function proefkaart(b:Blad, metJus:boolean):Recept {
    const v=metJus && b.alternatief || b;
    return {
        id:b.id, naam:b.naam, beschrijving:b.beschrijving, gang:b.gang, foto:b.foto||null,
        ingredienten:'',bereidingswijze:'', porties:b.porties, blokkades:[],
        regels:v.regels.map((r,j)=>({...r,id:String(j),bereid:false})),
        stappen:v.stappen.map(tekst=>({deel:'',tekst,minuten:null,passief:null,temperatuur:null,kern:null})),
    };
}
export function grondslag(recept:Recept, lokaal?:Blad):Grondslag {
    return {regels:recept.regels, basisGram:recept.basisGram,
        aantal:lokaal ? lokaal.porties ?? undefined :
            /^(chef:|archief:)/.test(recept.id) ? undefined : 1 };
}
/** Invoer voor de bestaande HB-batch-v1 rekenkamer. Eén regel per product in de
 * toestand waarin het gewogen is. Geen verzonnen voorraad, brutorendement of prijs. */
export function chefPartij(g:Grondslag,i:Instelling,prijzen:Record<string,string>) {
    const uit=bereken(g,i);
    if(!('delen' in uit) || uit.controle || !g.aantal || !uit.aantal ||
        !Number.isInteger(uit.aantal) || (!i.hele && uit.afwegen!==0)) return null;
    const gezien = new Set<string>();
    const regels=[];
    for(const r of uit.delen){
        const id=r.naam.trim().toLowerCase().replace(/\s+/g,' ');
        const gram=convertQty(Number(r.hoeveelheid.replace(',','.')),r.eenheid,'g');
        const kg=prijzen[r.id];
        if(gezien.has(id) || !gram || gram/g.aantal<1e-9 || gram/g.aantal>1e8 ||
            (kg && (!getal(kg,true)||Number(kg.replace(',','.'))>1e8))) return null;
        gezien.add(id);
        regels.push({naam:r.naam, delen:[{g:gram/g.aantal,fractie:1,rendement:1}],
            ...(kg?{euro_kg:Number(kg.replace(',','.')),bron:'Ingevoerd in het kookboek per kg in genoemde toestand'}:{})});
    }
    return {gevuld:uit.aantal,regels};
}
export function schrijf(bestandsnaam:string,inhoud:string){
    const url=URL.createObjectURL(new Blob([inhoud],{type:bestandsnaam.endsWith('.json')?'application/json':'text/plain;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url;
    a.download=bestandsnaam;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
}
