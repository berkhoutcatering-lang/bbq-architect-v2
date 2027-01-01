import { z } from 'zod';
import { herhaal, leesOpzet, plus, type Pakket } from '@/lib/kantoor/pakketten/pakket';

const heel = z.int().min(0).max(9999999);
const geld = z.int().nonnegative().max(99999999);
export const ritme = z.enum(['los','week','twee','vier','maand']);
export const ritmes = {los:'Eenmalig',week:'Elke week',twee:'Elke twee weken',vier:'Elke vier weken',maand:'Iedere maand'};
const datum = z.iso.date();
const opzet = z.unknown().transform(v=>leesOpzet(JSON.stringify(v)??'')).pipe(z.custom<Pakket>(v=>!!v));
const plan = z.object({id:z.uuid(),versie:z.int().nonnegative(),ritme,pakket:opzet});
export type Plan = z.infer<typeof plan>;
export const plannen = z.array(plan);
const ronde = z.object({naam:z.string().trim().min(1).max(80),dag:datum,aantal:heel.positive(),
    minuten:heel,afval:heel,opbrengst:geld,inkoop:geld,extra:geld,uurtarief:geld,notitie:z.string().max(180)}).strict();
export type Ronde = z.infer<typeof ronde>;
const rij = {product:z.uuid(),stand:z.iso.datetime({offset:true}),aantal:heel,akkoord:z.literal(true)};
export const invoer=z.discriminatedUnion('actie',[
    z.object({actie:z.literal('eerste'),id:z.uuid(),...rij,datum:datum.nullable(),zonder:z.boolean()}).strict(),
    z.object({actie:z.literal('bestel'),id:z.uuid(),...rij}).strict(),
    plan.extend({actie:z.literal('plan')}).strict(),
    z.object({actie:z.literal('archief'),id:z.uuid(),versie:z.int().positive()}).strict(),
    z.object({actie:z.literal('ronde'),id:z.uuid(),ronde}).strict(),
]);
export type Actie=z.infer<typeof invoer>;
const getal=z.number().nullable();
const artikel=z.object({id:z.uuid(),naam:z.string(),ean:z.string().nullable(),versie:z.iso.datetime({offset:true}),
    eenheid:z.enum(['stuk','gram']),alcohol:z.boolean().nullable(),voorraad:getal,vrij:getal,bezet:z.number(),tht:datum.nullable(),
    drempel:getal,doel:getal,pakket:getal,opLijst:getal,leverancier:z.string().nullable(),verkocht:getal,prijs:getal,kost:getal,per:getal,
    btw:getal,tekst:z.boolean(),foto:z.boolean(),sticker:z.boolean().nullable()});
export type Artikel=z.infer<typeof artikel>;
export const stand=z.object({
    dag:datum,plannen,producten:z.array(artikel),rondes:z.array(ronde),
    recent:z.array(z.object({partij:z.string(),recept:z.string(),product:z.uuid(),ontvangen:heel,tijd:z.string(),houdbaar:datum,bewijs:z.string()})),
    website:z.object({titel:z.string().nullable(),van:datum.nullable(),tot:datum.nullable(),dicht:z.boolean().nullable()}).nullable(),
    mail:z.object({wacht:heel,onzeker:heel,overgedragen:heel}),
    kassa:z.object({bonnen:heel,omzet:getal})
});
export const afhaal=z.array(z.object({dag:datum,van:z.string(),tot:z.string(),aantal:heel.positive(),titel:z.string(),
    bedrag:z.int().nonnegative(),status:z.enum(['Afgehaald','Te ontvangen','Geannuleerd'])}));
export type Dag=z.infer<typeof stand>&{orders:ReturnType<typeof groepeer>|null;kanalen:{site:boolean;online:boolean;mail:boolean}};
export function groepeer(rows:z.infer<typeof afhaal>){
    const groepen=new Map<string,z.infer<typeof afhaal>[number]>();
    for(const v of rows){
        const {dag,van,tot,titel,status,aantal,bedrag}=v;
        const id=JSON.stringify([dag,van,tot,titel,status]);
        const oud=groepen.get(id);
        groepen.set(id,{dag,van,tot,titel,status,aantal:aantal+(oud?.aantal??0),bedrag:bedrag+(oud?.bedrag??0)});
    }
    return [...groepen.values()].sort((a,b)=>(a.dag+a.van).localeCompare(b.dag+b.van));
}
export function volgende(plan:Plan,vandaag:string) {
    if(plan.ritme==='los')return null;
    const stap=plan.ritme==='week'?7:plan.ritme==='twee'?14:plan.ritme==='vier'?28:'maand';
    let p=plan.pakket;
    for(let i=0;i<600;i++){
        const nieuw=herhaal(p,stap);
        if(!nieuw.sluit || nieuw.sluit<=p.sluit || nieuw.afhalen.some(a=>!a.dag))return null;
        if(nieuw.sluit>vandaag)return nieuw;
        p=nieuw;
    }
    return null;
}
export function behoefte(p:Artikel){
    if(p.vrij===null || p.opLijst!==null || !p.leverancier)return 0;
    const grens=p.drempel??p.doel;
    if(grens===null||p.vrij>grens)return 0;
    const eenheid=p.pakket&&p.pakket>0?p.pakket:1;
    const tekort=Math.max((p.doel??grens)-p.vrij,p.pakket??0,0);
    return Math.ceil(Math.ceil(tekort/eenheid)*eenheid);
}
export function aandacht(p:Artikel,dag:string){
    return {ongeteld:p.voorraad===null,tekort:p.vrij!==null&&p.vrij<0,
        datum:!!p.tht&&p.tht<=plus(dag,3)&&(p.voorraad??0)>0,
        bestel:behoefte(p)>0,kaart:!!p.ean&&p.eenheid==='stuk'&&p.alcohol===false&&!p.tekst,
        beeld:!p.foto,lijst:p.opLijst!==null};
}
export function uitkomst(r:Ronde){
    const arbeid=Math.round(r.minuten*r.uurtarief/60);
    const bijdrage=r.opbrengst-r.inkoop-r.extra-arbeid;
    return {arbeid,bijdrage,perTien:Math.round(100*r.minuten/r.aantal)/10};
}
export function taakvolgorde(d:Dag){
    const items:{titel:string;link:string;spoed:boolean}[]=[];
    const voeg=(titel:string,link:string,spoed=false)=>items.push({titel,link,spoed});
    const aantal=(n:number,enkel:string,meer:string)=>n+' '+(n===1?enkel:meer);
    const v=d.producten.map(p=>aandacht(p,d.dag));
    const n=(sleutel:keyof ReturnType<typeof aandacht>)=>v.filter(x=>x[sleutel]).length;
    if(d.mail.onzeker)voeg('Controleer '+aantal(d.mail.onzeker,'onzekere mailoverdracht','onzekere mailoverdrachten'),'/kantoor/week/mail',true);
    if(n('tekort'))voeg('Meer gereserveerd dan aanwezig bij '+aantal(n('tekort'),'artikel','artikelen'),'#tekort',true);
    if(n('datum'))voeg('Controleer de datum van '+aantal(n('datum'),'artikel','artikelen')+' · t/m '+plus(d.dag,3),'#datum',true);
    if(!d.orders)voeg('Afhaallijst kon niet worden gecontroleerd','/kantoor/week/afhalen',true);
    const open=d.orders?.filter(r=>r.status==='Te ontvangen'&&r.dag<=d.dag).reduce((s,r)=>s+r.aantal,0);
    if(open)voeg('Zet '+aantal(open,'pakket','pakketten')+' klaar voor afhalen','/kantoor/week/afhalen',true);
    if(n('bestel'))voeg(aantal(n('bestel'),'besteladvies','besteladviezen')+' bekijken','#bestel');
    const herhalen=d.plannen.filter(p=>p.ritme!=='los' && p.pakket.sluit<=d.dag && (volgende(p,d.dag)?.sluit??'9999')<=plus(d.dag,7));
    if(herhalen.length)voeg('Nieuwe ronde voor '+herhalen[0].pakket.titel,'/kantoor/week/pakketten?plan='+herhalen[0].id);
    if(n('ongeteld'))voeg('Eerste telling voor '+aantal(n('ongeteld'),'artikel','artikelen'),'#ongeteld');
    if(n('kaart'))voeg('Controleer de etikettekst van '+aantal(n('kaart'),'stukartikel','stukartikelen'),'#kaart');
    return items;
}
