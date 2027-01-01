import { controleerEan, eanVarianten } from '../winkel/ean';

export type EtiketArtikel = {
    id: string;
    naam: string;
    ean: string;
    ingredienten: string[] | null;
    allergenen: string[] | null;
    bewaren: string | null;
};
export type EtiketInvoer = {
    artikel: EtiketArtikel;
    partij: string;
    aantal: number;
    datum: string;
    soort: string;
    bedrijf: string;
};

export const formaten = [
    { naam: 'Rol · 100 × 100 mm', breed: 100, hoog: 100, kolommen: 1, rijen: 1 },
    { naam: 'Rol · 100 × 150 mm', breed: 100, hoog: 150, kolommen: 1, rijen: 1 },
    { naam: 'Rol · 80 × 100 mm', breed: 80, hoog: 100, kolommen: 1, rijen: 1 },
    { naam: 'A4 · 6 per vel, 95 × 90 mm', breed: 95, hoog: 90, kolommen: 2, rijen: 3 },
] as const;
export type Formaat = typeof formaten[number];

// 7 modules per cijfer, met het patroon voor links-odd als basis.
// Rechts is het inverse. Links-even is het omgekeerde van rechts.
const links = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const rechts = links.map(s=>s.replace(/[01]/g,v=>v==='1'?'0':'1'));
const even = rechts.map(s=>[...s].reverse().join(''));
const pariteit = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];

export function streepjes(waarde: string) {
    const invoer=controleerEan(waarde);
    if (!invoer.ok || /^0+$/.test(invoer.code)) return null;
    const code=invoer.soort==='UPC-A'?'0'+invoer.code:invoer.code;
    const klein=code.length===8;
    const schema=klein?'LLLL':pariteit[Number(code[0])];
    const start=klein?0:1;
    const midden=start+schema.length;
    const l=[...code.slice(start,midden)].map((c,i)=>(schema[i]==='L'?links:even)[Number(c)]).join('');
    const r=[...code.slice(midden)].map(c=>rechts[Number(c)]).join('');
    const patroon='101'+l+'01010'+r+'101';
    return {code,patroon,klein};
}

export function scanKlopt(verwacht:string,scan:string) {
    const doel=streepjes(verwacht);
    const invoer=controleerEan(scan);
    return !!doel && invoer.ok && eanVarianten(doel.code).includes(invoer.code);
}

const woorden=(s:string)=>s.toLocaleLowerCase('nl-NL').normalize('NFC').trim();
const ontsnap=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** Geen afleiding uit een recept of schatting van allergenen. Onbekend blijft onbekend. */
export function markeer(ingredienten:string[],allergenen:string[]) {
    const bron=ingredienten.map(s=>s.trim()).join(', ').normalize('NFC');
    const termen=Array.from(new Set(allergenen.map(woorden))).sort((a,b)=>b.length-a.length);
    if(!termen.length)return {teksten:[{tekst:bron,vet:false}],ontbreken:[]};
    // Laat 'ei' niet oplichten in bijvoorbeeld 'prei'. Bij samengestelde woorden
    // moet de winkel de naam van het allergeen expliciet in de ingrediënten zetten.
    const re=new RegExp('(^|[^\\p{L}\\p{N}])('+termen.map(ontsnap).join('|')+')(?=$|[^\\p{L}\\p{N}])','giu');
    const gevonden=new Set<string>();
    const teksten:{tekst:string;vet:boolean}[]=[];
    let i=0;
    for(const match of bron.matchAll(re)){
        const start=match.index!+match[1].length;
        if(start>i)teksten.push({tekst:bron.slice(i,start),vet:false});
        teksten.push({tekst:match[2],vet:true});
        gevonden.add(woorden(match[2]));
        i=start+match[2].length;
    }
    if(i<bron.length)teksten.push({tekst:bron.slice(i),vet:false});
    return {teksten,ontbreken:termen.filter(s=>!gevonden.has(s))};
}

export function vandaagNL(datum = new Date()){
    return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(datum);
}
export function controleerEtiket(x:EtiketInvoer,nu=vandaagNL()):string|null {
    const a=x.artikel;
    if(!a.id?.trim()||!a.naam?.trim()||!streepjes(a.ean))return 'Kies een artikel met een geldige EAN.';
    if(!x.partij.trim()||x.partij.trim().length>48||!Number.isSafeInteger(x.aantal)||x.aantal<1||x.aantal>999999)
        return 'Controleer de partijcode en het aantal bakjes.';
    if(!a.ingredienten?.length||a.ingredienten.some(s=>!s.trim()))
        return 'Vul de ingrediënten van dit artikel in.';
    if(!a.allergenen || a.allergenen.some(s=>!s.trim()))
        return 'Controleer de allergenen en vul ze in of bevestig dat er geen zijn.';
    const fout=markeer(a.ingredienten,a.allergenen).ontbreken;
    if(fout.length)return 'Zet elk allergeen herkenbaar bij de ingrediënten van het winkelartikel. Controleer '+fout.join(', ')+'.';
    if(!a.bewaren?.trim())return 'Vul het gecontroleerde bewaaradvies in.';
    if(!x.bedrijf.trim())return 'Vul de bedrijfsnaam en het volledige adres in.';
    if(!['Te gebruiken tot','Ten minste houdbaar tot'].includes(x.soort))return 'Kies de gecontroleerde soort datum.';
    if(!/^20\d\d-\d\d-\d\d$/.test(x.datum)||!Number.isFinite(Date.parse(x.datum))||
        new Date(x.datum).toISOString().slice(0,10)!==x.datum||x.datum<nu)return 'Controleer de datum. Een ontbrekende, ongeldige of verstreken datum blokkeert de afdruk.';
    return null;
}

export function reeks(van:string,tot:string,aantal:number){
    if(!Number.isSafeInteger(aantal)||aantal<1||aantal>999999||![van,tot].every(s=>/^[1-9]\d{0,5}$/.test(s)))return null;
    const a=Number(van),b=Number(tot);
    if(b<a||b>aantal||b-a>=250)return null;
    return Array.from({length:b-a+1},(_,i)=>a+i);
}

export type EtiketTekst={
    ingredienten:string;allergenen:string;bewaren:string;bedrijf:string;aanvulling:string;
};
const grenzen:Record<keyof EtiketTekst,number>={ingredienten:2400,allergenen:600,bewaren:450,bedrijf:250,aanvulling:2000};

export function sjabloon(a:EtiketArtikel,tekst:EtiketTekst){
    return JSON.stringify({formaat:'HB-etikettekst-1',id:a.id,ean:a.ean,naam:a.naam,tekst});
}
export function leesSjabloon(a:EtiketArtikel,raw:string):EtiketTekst|null{
    if(typeof raw!=='string'||raw.length>32000)return null;
    try{
        const data=JSON.parse(raw);
        if(data.formaat!=='HB-etikettekst-1'||data.id!==a.id||data.ean!==a.ean||data.naam!==a.naam||
            Object.keys(data).length!==5||Object.keys(data.tekst).length!==5)return null;
        for(const [veld,grens] of Object.entries(grenzen)){
            const invoer=data.tekst[veld];
            if(typeof invoer!=='string'||invoer.length>grens||/[\x00-\x08\x0b-\x1f\x7f]/.test(invoer))return null;
        }
        return data.tekst as EtiketTekst;
    } catch {return null;}
}
