import { openBoek, type Boek } from './boek';
import { leesWerkdag, pakWerkdag, type Werkstand } from './werkstand';

const naam='hb-keuken-werkdag';
const vak='kopie';
type Kopie={versie:string;inhoud:string};
type Dag={boek:Boek;werk:Werkstand[]};
export type Handeling='bewaar'|'open'|'wis';

// Pas na een expliciete klik. Lezen en wissen maken geen lege database aan.
async function verbind(aanmaken:boolean):Promise<IDBDatabase|null>{
    if(!aanmaken && typeof indexedDB.databases==='function'){
        const lijst=await indexedDB.databases();
        if(!lijst.some(x=>x.name===naam))return null;
    }
    return new Promise((ok,fout)=>{
        const vraag=indexedDB.open(naam,1);
        let gestopt=false;
        vraag.onblocked=()=>{gestopt=true;fout(new Error('Geblokkeerd'));};
        vraag.onerror=()=>fout(vraag.error);
        vraag.onupgradeneeded=()=>{
            if(!aanmaken||gestopt){vraag.transaction?.abort();ok(null);return;}
            vraag.result.createObjectStore(vak);
        };
        vraag.onsuccess=()=>{
            const db=vraag.result;
            if(gestopt){db.close();return;}
            db.onversionchange=()=>db.close();
            ok(db);
        };
    });
}

// Lees en vergelijk de eerdere versie nogmaals binnen dezelfde schrijftransactie.
// Een andere tab mag tijdens een bevestiging geen stil gegevensverlies veroorzaken.
function transactie(db:IDBDatabase,sleutel:string[],wijzig?:{vorige?:string;volgende?:Kopie}){
    return new Promise<Kopie|undefined>((ok,fout)=>{
        const tx=db.transaction(vak,wijzig?'readwrite':'readonly');
        const opslag=tx.objectStore(vak);
        const vraag=opslag.get(sleutel);
        let eerder:Kopie|undefined;
        tx.oncomplete=()=>ok(eerder);
        tx.onabort=()=>fout(tx.error??new Error('Afgebroken'));
        vraag.onsuccess=()=>{
            eerder=vraag.result;
            if(!wijzig)return;
            if(eerder?.versie!==wijzig.vorige){tx.abort();return;}
            if(wijzig.volgende)opslag.put(wijzig.volgende,sleutel);
            else opslag.delete(sleutel);
        };
    });
}

export function inpakken(dag:Dag,winkel:string,gebruiker:string){
    if(dag.werk.length)return pakWerkdag(dag.boek,dag.werk,winkel,gebruiker);
    const boek=JSON.stringify(dag.boek);
    return openBoek(boek)?JSON.stringify({formaat:'HB-lokaal-boek-1',winkel,gebruiker,boek}):null;
}
export function uitpakken(raw:string,winkel:string,gebruiker:string):Dag|null{
    const dag=leesWerkdag(raw,winkel,gebruiker);
    if(dag)return dag;
    try{
        const data=JSON.parse(raw);
        if(data.formaat!=='HB-lokaal-boek-1'||data.winkel!==winkel||data.gebruiker!==gebruiker)return null;
        const boek=openBoek(data.boek);
        return boek?{boek,werk:[]}:null;
    }catch{return null;}
}

export async function apparaat(actie:Handeling,org:string,gebruiker:string,dag:Dag,actief:()=>boolean):
    Promise<{bericht:string;geopend?:Dag;opgeslagen?:true}>{
    if(!org||!gebruiker||!actief())return {bericht:'Kies eerst je eigen winkel en account.'};
    const sleutel=[org,gebruiker];
    const bewaar=actie==='bewaar';
    const raw=bewaar?inpakken(dag,org,gebruiker):null;
    if(bewaar&&!raw)return {bericht:'Controleer de invoer en de grootte van je boek. Er is niets opgeslagen.'};
    if(bewaar&&!window.confirm('Bewaar je boek, eigen foto’s en tellingen in deze browser? Dit overschrijft een eerdere lokale kopie van deze winkel en dit account. Doe dit alleen op een vertrouwd apparaat.'))
        return {bericht:'Lokale kopie niet gewijzigd.'};
    const db=await verbind(bewaar);
    const leeg={bericht:'Geen lokale kopie gevonden voor deze winkel en dit account.'};
    if(!db)return leeg;
    try{
        const vorig=await transactie(db,sleutel);
        if(!actief())return {bericht:''};
        if(!vorig&&!bewaar)return leeg;
        if(actie==='open'){
            const geopend=uitpakken(vorig!.inhoud,org,gebruiker);
            if(!geopend)return {bericht:'De lokale kopie is onleesbaar of hoort bij een andere winkel of gebruiker.'};
            if(dag.boek.bladen.length&&!window.confirm('Je vervangt het huidige boek en de open tellingen. Niet opgeslagen wijzigingen gaan verloren. Doorgaan?'))
                return {bericht:'Huidige invoer behouden.'};
            return {geopend,bericht:'Lokale kopie geopend. Controleer de partij opnieuw.'};
        }
        if(actie==='wis'&&!window.confirm('De lokale kopie voor dit account en deze winkel wissen? Je geopende boek en downloads blijven staan.'))
            return {bericht:'Lokale kopie niet gewijzigd.'};
        await transactie(db,sleutel,{vorige:vorig?.versie,
            volgende:raw?{versie:crypto.randomUUID(),inhoud:raw}:undefined});
        return bewaar
            ?{opgeslagen:true,bericht:'Opgeslagen in deze browser. Werk de kopie na wijzigingen opnieuw bij.'}
            :{bericht:'Lokale kopie gewist. Je geopende boek en downloads zijn behouden.'};
    }finally{db.close();}
}
