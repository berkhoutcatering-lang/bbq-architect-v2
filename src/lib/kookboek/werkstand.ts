import { z } from 'zod';
import { grondslag, openBoek, proefkaart, type Boek } from './boek';
import { bereken, type Instelling } from './rekenkamer';
import { meetPartij, type Telling, type Maat } from './inpaktafel';

export type Telstand = {code:string; datum?:string; gemengd:boolean; maat:Maat; metingen:string[]; telling:Telling};
export type Werkstand = {recept:string; jus:boolean; inkoop:Instelling; tafel:Telstand};
const invoer=z.string().max(9).regex(/^[0-9]*$/);
const schema=z.object({
    recept:z.string().max(70),jus:z.boolean(),
    inkoop:z.object({anker:z.string().max(64),gepland:z.string().max(24),werkelijk:z.string().max(24),
        maat:z.enum(['kg','g','porties']),hele:z.boolean()}).strict(),
    tafel:z.object({datum:z.iso.date().optional(),code:z.string().max(48).regex(/^[^\x00-\x1f\x7f]*$/),gemengd:z.boolean(),maat:z.enum(['kg','g']),
        metingen:z.array(z.string().max(14).regex(/^[0-9]*([,.][0-9]*)?$/)).min(1).max(60),
        telling:z.object({gevuld:invoer,apart:invoer,gelabeld:invoer,herdruk:invoer,reserveringen:invoer}).strict()
    }).strict()
}).strict();

// Geen akkoord, voorraadstand, winkelcodes, prijs of afgeleide uitkomst overnemen.
// Ook op het eigen apparaat moet de kok de fysieke partij opnieuw controleren.
export function leesWerkdag(raw:string, winkel:string, gebruiker:string):{boek:Boek;werk:Werkstand[]}|null {
    if(typeof raw!=='string'||raw.length>50000000||new TextEncoder().encode(raw).length>50000000)return null;
    try{
        const data=z.object({formaat:z.literal('HB-werkdag-1'),winkel:z.literal(winkel),gebruiker:z.literal(gebruiker),
            boek:z.unknown(),werk:z.array(schema).min(1).max(500)}).strict().parse(JSON.parse(raw));
        const boek=openBoek(JSON.stringify(data.boek));
        if(!boek || new Set(data.werk.map(w=>w.recept)).size!==data.werk.length)return null;
        for(const {recept,jus,inkoop,tafel} of data.werk){
            const b=boek.bladen.find(k=>k.id===recept);
            if(!b || !b.vulling.length || (jus&&!b.alternatief))return null;
            const regels=tafel.gemengd?b.scheppen:b.vulling;
            if(!regels.length || regels.length!==tafel.metingen.length)return null;
            const x=bereken(grondslag(proefkaart(b,jus),b),inkoop);
            if(!('delen' in x)||!x.delen||!x.hele||x.controle)return null;
            if(Object.values(tafel.telling).some(Boolean)&&!meetPartij(regels,tafel.metingen,tafel.maat)?.max)return null;
        }
        return {boek,werk:data.werk};
    }catch{return null;}
}
export function pakWerkdag(boek:Boek,werk:Werkstand[],winkel:string,gebruiker:string){
    const raw=JSON.stringify({formaat:'HB-werkdag-1',boek,werk,winkel,gebruiker});
    return leesWerkdag(raw,winkel,gebruiker)?raw:null;
}
