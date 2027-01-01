import {z} from 'zod';
import {controleerEan} from '@/lib/winkel/ean';
import {meetPartij,telPartij} from './inpaktafel';

export const partijcode = /^[A-Z0-9][A-Z0-9._/-]{0,47}$/;
const vak=z.string().regex(/^\d{1,6}$/);
const dag=z.iso.date();
const telling=z.object({gevuld:vak,apart:vak,gelabeld:vak,herdruk:vak,reserveringen:vak}).strict();
const invoer=z.object({
    org:z.uuid(),gebruiker:z.uuid(),product:z.uuid(),artikel:z.uuid(),
    ean:z.string().max(13).refine(v=>controleerEan(v).ok),
    partij:z.string().trim().toUpperCase().regex(partijcode),
    recept:z.string().regex(/^(W(0[1-9]|1\d|20)|eigen-[a-zA-Z0-9-]{1,60})$/),
    verwacht:z.int().min(0).nullable(),versie:z.iso.datetime({offset:true}),
    nulmeting:vak.nullable(),oudste:dag.nullable(),datum:dag,
    telling,maat:z.enum(['g','kg']),weging:z.array(z.object({per:z.int().min(1).max(450),waarde:z.string().max(14)}).strict()).min(1).max(60),
    akkoord:z.literal(true),ontvangst:z.literal('hand'),
}).strict();

export function vandaagNL(nu=new Date()){
    return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(nu);
}

/** Alleen getelde verkoopbare bakken ontvangen. Geen prijzen, herdrukken of vrije stand als invoer. */
export function partijVoorBoeking(data:unknown,nu=new Date()){
    const parsed=invoer.safeParse(data);
    if(!parsed.success)return null;
    const d=parsed.data;
    const vandaag=vandaagNL(nu);
    if(d.datum<vandaag || (d.oudste!==null && d.oudste<vandaag))return null;
    if((d.verwacht===null)!==(d.nulmeting!==null) || (Number(d.nulmeting)>0)!==(d.oudste!==null))return null;
    const gemeten=meetPartij(d.weging.map((r,j)=>[String(j),r.per]),d.weging.map(r=>r.waarde),d.maat);
    const aantal=telPartij(gemeten?.max??0,d.telling);
    if(aantal.fout || !aantal.nodig || aantal.verschil!==0 || aantal.vrij===null)return null;
    return {
        p_org:d.org,p_gebruiker:d.gebruiker,p_product:d.product,p_artikel:d.artikel,p_code:d.ean,
        p_partij:d.partij,p_recept:d.recept,p_gevuld:Number(d.telling.gevuld),p_apart:Number(d.telling.apart),
        p_geteld:aantal.nodig,p_bezet:Number(d.telling.reserveringen),
        p_datum:d.datum,p_verwacht:d.verwacht,p_versie:d.versie,p_nulmeting:d.nulmeting===null?null:Number(d.nulmeting),
        p_oude_datum:d.oudste,p_akkoord:true,
    };
}
export type Ontvangst={bestond:boolean;mutatie:string;aantal:number;partij:string};
export type Winkelstuk={
    id:string;naam:string;viaSticker:boolean;voorraad:number|null;gereserveerd:number;vrij:number|null;
    gebruiker:string;beheer:boolean;ean:string;versie:string;artikel:string|null;prijs:number|null;
    ingredienten:string[]|null;allergenen:string[]|null;bewaren:string|null;
};
