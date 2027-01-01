import type {Blad} from './boek';
import {z} from 'zod';
import {controleerEan} from '@/lib/winkel/ean';
import {leesSjabloon,sjabloon,type EtiketArtikel,type EtiketTekst} from './etiket';

export type Vak={org:string;kok:string;vak:string};
export type Kopie={versie:number;inhoud:string};
export const winkelActief=(org?:string,kok?:string)=>z.uuid().safeParse(org).success&&z.uuid().safeParse(kok).success;
const resultaat=z.object({versie:z.int().nonnegative(),totaal:z.int().min(0).max(80),stuk:z.string().max(750000).optional()});
const fout='Winkelkopie niet bevestigd. Controleer je verbinding en open de winkelkopie opnieuw. Bewaar eigen wijzigingen eerst als bestand.';
async function deel(v:Vak,nr:number,versie:number,reeks:string|null=null,aantal:number|null=null,stuk:string|null=null){
    const antwoord=await fetch('/recepten/boek/opslag',{method:'POST',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json','X-HB-Keuken':'1'},
        body:JSON.stringify({...v,nr,versie,reeks,aantal,stuk}),signal:AbortSignal.timeout(22000)});
    if(antwoord.status===409)throw new KopieFout('Andere versie of onderbroken overdracht. Bewaar je werk als bestand en open de laatste winkelkopie.');
    if(antwoord.status===403)throw new KopieFout('Alleen de ingelogde beheerder van deze winkel kan zijn eigen kopie gebruiken.');
    if(!antwoord.ok)throw new KopieFout(fout);
    const r=await antwoord.json();
    if(r?.org!==v.org||r.kok!==v.kok||r.vak!==v.vak||r.nr!==nr)throw new KopieFout(fout);
    return resultaat.parse(r.resultaat);
}
class KopieFout extends Error{}
export const uitleg=(e:unknown)=>e instanceof KopieFout?e.message:fout;

export function stukken(s:string){
    if(!s||new TextEncoder().encode(s).length>50000000)throw new KopieFout('Controleer de grootte van de invoer. Maximaal 50 MB.');
    const lijst:string[]=[];
    for(let i=0;i<s.length;){
        let eind=Math.min(i+750000,s.length);
        if(eind<s.length&&/[\uD800-\uDBFF]/.test(s[eind-1]))eind--;
        lijst.push(s.slice(i,eind));i=eind;
    }
    return lijst;
}
export async function schrijfKopie(v:Vak,inhoud:string,versie:number){
    const delen=stukken(inhoud);
    const reeks=crypto.randomUUID();
    for(let nr=0;nr<delen.length;nr++){
        const r=await deel(v,nr,versie,reeks,delen.length,delen[nr]);
        if(r.versie!==versie+Number(nr+1===delen.length)||r.totaal!==delen.length)throw new KopieFout(fout);
    }
    return versie+1;
}
export async function leesKopie(v:Vak):Promise<Kopie>{
    const eerste=await deel(v,0,0);
    if(!eerste.totaal&&!eerste.versie)return {versie:0,inhoud:''};
    if(!eerste.stuk||!eerste.totaal||!eerste.versie)throw new KopieFout(fout);
    const delen=[eerste.stuk];
    for(let i=1;i<eerste.totaal;i++){
        const r=await deel(v,i,eerste.versie);
        if(!r.stuk||r.totaal!==eerste.totaal||r.versie!==eerste.versie)throw new KopieFout(fout);
        delen.push(r.stuk);
    }
    return {versie:eerste.versie,inhoud:delen.join('')};
}

const artikel=z.object({id:z.uuid(),naam:z.string().min(1).max(500),ean:z.string().refine(e=>controleerEan(e).ok),
    ingredienten:z.array(z.string()).nullable(),allergenen:z.array(z.string()).nullable(),bewaren:z.string().nullable()}).strict();
export async function stempel(kaart:Blad){
    const data=new TextEncoder().encode(JSON.stringify([kaart.naam,kaart.porties,kaart.regels,kaart.alternatief,kaart.vulling,kaart.scheppen]));
    const bytes=await crypto.subtle.digest('SHA-256',data);
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
const model=z.object({revisie:z.string().length(64),naam:z.string().max(190),artikel,etiket:z.string().max(32000)}).strict();
export type Koppeling={versie:number;revisie:string;naam:string;artikel:EtiketArtikel;tekst:EtiketTekst};
export function maakKoppeling(naam:string,a:EtiketArtikel,tekst:EtiketTekst,revisie:string){
    const {id,ean,naam:product,ingredienten,allergenen,bewaren}=a;
    const raw=JSON.stringify({naam,revisie,artikel:{id,ean,naam:product,ingredienten,allergenen,bewaren},etiket:sjabloon(a,tekst)});
    if(new TextEncoder().encode(raw).length>96000 || !leesKoppeling({versie:1,inhoud:raw}))throw new KopieFout('Controleer de lengte van de etikettekst.');
    return raw;
}
export function leesKoppeling(k:Kopie):Koppeling|null{
    if(!k.versie)return null;
    const data=model.parse(JSON.parse(k.inhoud));
    const {id,naam,ean,ingredienten,allergenen,bewaren}=data.artikel;
    const product:EtiketArtikel={id,naam,ean,ingredienten,allergenen,bewaren};
    const tekst=leesSjabloon(product,data.etiket);
    if(!tekst)throw new KopieFout('Opgeslagen etiket onleesbaar. Controleer de winkelkaart.');
    return {versie:k.versie,revisie:data.revisie,naam:data.naam,artikel:product,tekst};
}
export function komtOvereen(k:Koppeling,a:EtiketArtikel,naam:string,revisie:string){
    const b=k.artikel;
    return k.revisie===revisie&&k.naam===naam&&b.id===a.id&&b.ean===a.ean&&b.naam===a.naam&&
        b.bewaren===a.bewaren&&JSON.stringify(b.ingredienten)===JSON.stringify(a.ingredienten)
        &&JSON.stringify(b.allergenen)===JSON.stringify(a.allergenen);
}
