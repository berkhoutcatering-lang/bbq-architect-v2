import { convertQty, unitFamily } from '@/lib/unitPrice';
import type { Regel } from './bron';

/** Alle verhoudingen en aantallen blijven breuken tot de uiteindelijke weergave.
 * Reken elke wijziging opnieuw vanuit de ongewijzigde receptuur. */
type Breuk = { n: bigint; d: bigint };
const nul = BigInt(0), een = BigInt(1);
const geheel = (n: number | bigint) => ({ n:BigInt(n), d:een });
function maal(a: Breuk, b: Breuk) { return { n:a.n*b.n, d:a.d*b.d }; }
function deel(a: Breuk, b: Breuk) { return { n:a.n*b.d, d:a.d*b.n }; }
function min(a: Breuk, b: Breuk) { return { n:a.n*b.d-b.n*a.d, d:a.d*b.d }; }
// Hier tellen we uitsluitend vaste decimalen op. Beide noemers zijn machten van tien.
function plus(a: Breuk, b: Breuk) {
    const d=a.d>b.d?a.d:b.d;
    return {n:a.n*(d/a.d)+b.n*(d/b.d),d};
}
const waarde = (x:Breuk) => Number(x.n)/Number(x.d);
export function getal(s: string, ookNul=false): Breuk | null {
    if (typeof s !== 'string' || !/^\d{1,9}([,.]\d{1,9})?$/.test(s.trim())) return null;
    const [voor, na=''] = s.trim().split(/[,.]/);
    const n = BigInt(voor+na);
    if (!ookNul && n===nul) return null;
    return {n,d:BigInt('1'+'0'.repeat(na.length))};
}
export function dec(x: number, cijfers=3) {
    return x.toLocaleString('nl-NL',{ maximumFractionDigits:cijfers });
}
export function invoer(n:number) {
    return n.toLocaleString('nl-NL',{maximumFractionDigits:9,useGrouping:false});
}
export function gewicht(g:number) {
    if (g > 0 && g < 0.001) return '< 0,001 g';
    return g >= 1000 ? dec(g/1000,6)+' kg' : dec(g)+' g';
}
export const EUR = (n:number) => n.toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
export type Grondslag = {
    regels:Regel[]; basisGram?:string; aantal?:number; // aantal porties behorend bij de regels
};
export type Instelling = {
    anker:string; gepland:string; werkelijk:string; maat:'kg'|'g'|'porties';
    hele:boolean;
};
export const LINEAIR = (r: Regel) => r.schaalregel === undefined || r.schaalregel === 'lineair';
export const isMassa = (r: Regel) => unitFamily(r.eenheid) === 'gewicht' && LINEAIR(r);
const gram = (r: Regel) => {
    const hoeveelheid=getal(r.hoeveelheid), factor=convertQty(1,r.eenheid,'g');
    return hoeveelheid && factor ? maal(hoeveelheid,geheel(factor)) : null;
};
function basis(g: Grondslag, anker: string) {
    if (anker === 'porties') return g.aantal && Number.isSafeInteger(g.aantal) && g.aantal>0 ? geheel(g.aantal) : null;
    if (anker === 'partij') return g.basisGram ? getal(g.basisGram) : null;
    const r = g.regels.find(x=>'r:'+x.id===anker);
    return r && isMassa(r) ? gram(r) : null;
}
/** Een invoerveld is geen afgeronde weergave. Voer een wijziging alleen uit als
 * de nieuwe waarde exact past, ook bij delen van een gram en hele porties. */
function exactVeld(x:Breuk):string|null {
    const miljard=BigInt(1000000000);
    if(x.d<=nul || x.n<=nul || (x.n*miljard)%x.d!==nul) return null;
    const n=x.n*miljard/x.d;
    if(n/miljard>=miljard) return null;
    const fractie=String(n%miljard).padStart(9,'0').replace(/0+$/,'');
    return String(n/miljard)+(fractie?','+fractie:'');
}
export function begin(g:Grondslag, anker?:string):Instelling {
    const a=anker ?? (g.basisGram ? 'partij' : g.aantal ? 'porties' : '');
    const b=basis(g,a);
    const kg=b && a!=='porties' && b.n>=b.d*BigInt(1000) ? exactVeld(deel(b,geheel(1000))) : null;
    const maat = a==='porties'?'porties':kg ? 'kg':'g';
    const start=kg ?? (b ? exactVeld(b) ?? '' : '');
    return {anker:a, gepland:start, werkelijk:start, maat, hele:false};
}
export function andereMaat(i:Instelling):Instelling {
    if(i.maat==='porties') return i;
    const factor=i.maat==='kg' ? geheel(1000) : deel(geheel(1),geheel(1000));
    const wissel=(s:string)=>{
        if(s==='')return '';
        const x=getal(s,true);
        return x ? x.n===nul ? '0' : exactVeld(maal(x,factor)) : null;
    };
    const gepland=wissel(i.gepland), werkelijk=wissel(i.werkelijk);
    if(gepland===null || werkelijk===null)return i;
    return {...i, gepland, werkelijk, maat:i.maat==='kg'?'g':'kg'};
}
export function aantalTekst(n: number, e: string) {
    const familie=unitFamily(e);
    if (familie==='gewicht') return gewicht(convertQty(n,e,'g')!);
    if (familie==='volume') {
        const ml=convertQty(n,e,'ml')!;
        return ml>=1000 ? dec(ml/1000,6)+' l' : ml>0 && ml<0.0005 ? '< 0,001 ml' : dec(ml)+' ml';
    }
    return (n>0 && n<0.0005 ? '< 0,001' : dec(n))+' '+e;
}
export function bereken(g: Grondslag,i: Instelling) {
    if (!g.regels.length || new Set(g.regels.map(r=>r.id)).size!==g.regels.length ||
        g.regels.some(r=>!r.id || !r.naam.trim() || !getal(r.hoeveelheid) || !unitFamily(r.eenheid)))
        return {fout:'Controleer de ingrediënten, basishoeveelheden en eenheden.'} as const;
    const b = basis(g,i.anker), plan=getal(i.gepland), echt=getal(i.werkelijk);
    if (!b || !['kg','g','porties'].includes(i.maat) || (i.anker==='porties')!==(i.maat==='porties') ||
        (i.hele && (!g.aantal || i.maat==='porties'))) return {fout:'Kies eerst de juiste gewichtsbasis.'} as const;
    if (!echt || !plan) return {fout:'Vul twee positieve getallen in zonder duizendtalscheiding.'} as const;
    const per=geheel(i.maat==='kg'?1000:1);
    const afgewogen=maal(echt,per), gepland=maal(plan,per);
    const portie=i.maat==='porties';
    if (portie && (echt.n%echt.d!==nul || plan.n%plan.d!==nul)) return {fout:'Vul hele porties in.'} as const;
    const grens=BigInt(portie?1000000:100000000);
    if (afgewogen.n>grens*afgewogen.d || gepland.n>grens*gepland.d)
        return {fout:'Controleer de grootte van de partij en de gekozen eenheid.'} as const;
    const exact=deel(afgewogen,b);
    const stuks=g.aantal && Number.isSafeInteger(g.aantal) && g.aantal>0 ? maal(exact,geheel(g.aantal)) : null;
    const vol=stuks ? Number(stuks.n/stuks.d) : null;
    if (stuks && (vol===null || !Number.isSafeInteger(vol) || vol>1000000))
        return {fout:'Deze partij is te groot. Controleer de basis.'} as const;
    const heel=i.hele && !portie && stuks && g.aantal;
    if (heel && !vol) return {fout:'Dit is minder dan één portie. Kies alles gebruiken.'} as const;
    const factor=heel ? deel(geheel(vol!),geheel(g.aantal!)) : exact;
    const gebruikt=maal(factor,b);
    const voor=deel(gepland,b);
    const delen=g.regels.map(r=>{
        const oorsprong=getal(r.hoeveelheid)!;
        const nu=maal(oorsprong,factor);
        const controle=!LINEAIR(r) ? r.schaalregel?.replace(/_/g,' ') || 'controleer' :
            unitFamily(r.eenheid)==='stuk' && nu.n%nu.d!==nul ? 'Geen heel aantal. Kies de verdeling.' : null;
        return { ...r, plan: LINEAIR(r) ? waarde(maal(oorsprong,voor)):null,
            nu: LINEAIR(r) ? waarde(nu):null, controle };
    });
    if (delen.some(x=>[x.nu,x.plan].some(q=>q!==null && (q>1e10 || !Number.isFinite(q)))))
        return {fout:'Ongeldige verhouding. Controleer de grondslag.'} as const;
    return {fout:null, delen, verhoud:waarde(deel(echt,plan)), factor:waarde(factor),
        verschil:waarde(maal(min(echt,plan),per)), gebruikt:waarde(gebruikt), hele:vol,
        theoretisch:stuks ? waarde(stuks):null, rest:waarde(min(afgewogen,gebruikt)),
        afwegen:stuks ? waarde(min(afgewogen,maal(b,deel(geheel(vol!),geheel(g.aantal!))))):null,
        aantal:heel ? vol:stuks ? waarde(stuks):null,
        controle:delen.some(r=>!!r.controle) };
}

/** Reken een reeds ingestelde partij exact om als de kok een ander ingrediënt
 * op de weegschaal legt. Een onmogelijke omzetting vereist een bewuste reset. */
export function wisselBasis(g:Grondslag,i:Instelling,anker:string):Instelling|null {
    if(i.anker===anker)return i;
    const oud=basis(g,i.anker), nieuw=basis(g,anker);
    if(!nieuw || !oud || !bereken(g,i).delen) return begin(g,anker);
    const verhouding=maal(deel(nieuw,oud),geheel(i.maat==='kg'?1000:1));
    const plan=maal(getal(i.gepland)!,verhouding);
    const nu=maal(getal(i.werkelijk)!,verhouding);
    const porties=anker==='porties';
    if(porties && (plan.n%plan.d!==nul || nu.n%nu.d!==nul))return null;
    const kg=!porties && plan.n>=BigInt(1000)*plan.d;
    for (const inKg of kg?[true,false]:[false]) {
        const per=geheel(inKg?1000:1);
        const gepland=exactVeld(deel(plan,per)), werkelijk=exactVeld(deel(nu,per));
        if(gepland && werkelijk) {
            const volgende:Instelling={anker,gepland,werkelijk,maat:porties?'porties':inKg?'kg':'g',hele:i.hele && !porties};
            if(bereken(g,volgende).delen)return volgende;
        }
    }
    return null;
}

/** Prijs per kg bruikbaar ingrediënt, zonder afronding per regel. Geen inkoopopdracht. */
export function kosten(g:Grondslag,i:Instelling, prijzen:Record<string,string>) {
    const uit=bereken(g,i);
    if (!uit.delen) return null;
    let som=geheel(0), open=0;
    for (const r of uit.delen) {
        const prijs=getal(prijzen[r.id],true);
        const massa=gram(r);
        if (!prijs || !massa || r.nu===null) { open++; continue; }
        som=plus(som,deel(maal(massa,prijs),geheel(1000)));
    }
    const bedrag=waarde(som)*uit.factor;
    return {bedrag, open, per:!open && uit.aantal ? bedrag/uit.aantal : null};
}

/** Alleen voor de gekoppelde, gecontroleerde gramvelden van het eigen boek. */
export function weegtekst(zin:string, factor:number) {
    if(!Number.isFinite(factor)||factor<=0)return zin;
    return zin.replace(/(^|[^\d.,/\w-])(\d+(?:[,.]\d+)?) g\b/g,(_,voor:string,n:string)=>
        voor+gewicht(Number(n.replace(',','.'))*factor));
}
