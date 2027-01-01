'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { evalueerWinkelMeldingen } from '@/lib/voorraad/meldingen';
import { verversNaAfloop } from '@/lib/website/verversSignaal';
import { controleerEan, eanVarianten } from '@/lib/winkel/ean';
import { partijVoorBoeking, type Ontvangst, type Winkelstuk } from '@/lib/kookboek/ontvangst';
import { createServerSupabase } from '@/lib/supabase-server';
import {
    kaartVan, PER_PAGINA, uitArchief, vanChef, vanGerecht,
    type BoekAntwoord, type Bron, type Recept, type ReceptAntwoord,
} from '@/lib/kookboek/bron';

type Db = Awaited<ReturnType<typeof createServerSupabase>>;
type Sessie = { db:Db; gebruiker:string; organisatie:string; beheer:boolean; stop:AbortSignal };

const zoekopdracht = z.object({
    orgId:z.uuid(), bron:z.enum(['gerechten','chef','archief']),
    zoek:z.string().trim().max(80).regex(/^[^\x00-\x1f\x7f]*$/), pagina:z.int().min(1).max(10000),
});
const sleutel = z.union([z.uuid(),z.templateLiteral(['chef:',z.uuid()]),z.string().regex(/^archief:[1-9]\d{0,9}$/)]);
const onvolledig = {error:'Het kookboek kon niet volledig worden gelezen. Probeer het opnieuw.'};
const gerecht = 'id,organization_id,naam,gang_slug,beschrijving,foto_url';
const chef = 'id,organization_id,naam,belofte,status';
const archief = 'id,organization_id,naam,categorie';

async function metWinkel<T>(organisatie:string, lees:(s:Sessie)=>Promise<T>):Promise<T|{error:string}> {
    const controller = new AbortController();
    const stop = controller.signal;
    const klok = setTimeout(()=>controller.abort(),9000);
    const verlopen = new Promise<{error:string}>(resolve=>stop.addEventListener('abort',()=>resolve(onvolledig),{once:true}));
    async function open() {
        const db = await createServerSupabase();
        const { data:{user}, error } = await db.auth.getUser();
        if (error || !user?.id) return {error:'Log opnieuw in om je kookboek te openen.'};
        if (stop.aborted) return onvolledig;
        const lid = await db.from('organization_members').select('organization_id,user_id,status,role')
            .eq('organization_id',organisatie).eq('user_id',user.id).eq('status','active').abortSignal(stop).maybeSingle();
        if (lid.error || lid.data?.organization_id!==organisatie || lid.data.user_id!==user.id || lid.data.status!=='active')
            return {error:'Kies een winkel waarin je een actief lid bent.'};
        if (stop.aborted) return onvolledig;
        return lees({db, gebruiker:user.id, organisatie, beheer:lid.data.role==='Admin', stop});
    }
    try { return await Promise.race([open(),verlopen]); }
    catch { return onvolledig; }
    finally { clearTimeout(klok); }
}

export async function leesBoek(orgId:unknown, zoek:unknown='', pagina:unknown=1, bron:unknown='gerechten'):Promise<BoekAntwoord> {
    const keuze = zoekopdracht.safeParse({orgId,zoek,pagina,bron});
    if (!keuze.success) return {error:'Controleer de winkel, zoekterm en pagina.'};
    const q = keuze.data;
    const tabel:Record<Bron,string> = {gerechten:'gerechten', chef:'chef_producten', archief:'recepten'};
    const kolommen = {gerechten:gerecht,chef,archief};
    return metWinkel(q.orgId,async ({db,gebruiker,organisatie,stop})=>{
        const begin = (q.pagina-1)*PER_PAGINA;
        const vraag = db.from(tabel[q.bron]).select(kolommen[q.bron],{count:'exact'}).eq('organization_id',organisatie);
        if (q.bron==='chef') vraag.eq('status','actief');
        // Alleen zoeken op naam. Geen PostgREST-filter uit vrije invoer samenstellen.
        if (q.zoek) vraag.ilike('naam','%'+q.zoek.replace(/[\\_%]/g,'\\$&').replace(/\*/g,'\\%')+'%');
        const {data,error,count} = await vraag.order('naam').order('id')
            .range(begin,begin+PER_PAGINA-1).abortSignal(stop);
        if (error || !Array.isArray(data) || count==null || count<0 || !Number.isSafeInteger(count) ||
            data.length!==Math.min(PER_PAGINA,Math.max(0,count-begin))) return onvolledig;
        const kaarten = data.map(r=>kaartVan(organisatie,q.bron,r));
        if (new Set(kaarten.map(k=>k.id)).size!==kaarten.length) return onvolledig;
        return {gebruiker,organisatie,kaarten,totaal:count};
    });
}

// Een receptenblad mag nooit met de eerste N rijen schijnbaar compleet worden.
function compleet<T>(antwoord:{data:T[]|null;error:unknown;count:number|null}) {
    if (antwoord.error || !Array.isArray(antwoord.data) || antwoord.data.length!==antwoord.count)
        throw new Error('Onvolledige selectie');
    return antwoord.data;
}

async function chefRecept({db,organisatie,stop}:Sessie,id:string) {
    const product = await db.from('chef_producten').select(chef)
        .eq('organization_id',organisatie).eq('id',id).eq('status','actief').abortSignal(stop).single();
    if (product.error || product.data?.id!==id) throw new Error('Onbekend product');
    // Nummer is per product oplopend. Concepten worden nooit stilzwijgend gekozen.
    const versie = await db.from('chef_versies')
        .select('id,organization_id,product_id,nummer,status,vastgelegd_at,basis_gram::text,stappen')
        .eq('organization_id',organisatie).eq('product_id',id).eq('status','vastgelegd')
        .order('nummer',{ascending:false}).limit(1).abortSignal(stop).maybeSingle();
    if (versie.error) throw new Error('Onbekende versie');
    if (!versie.data) return vanChef(organisatie,product.data,null,[]);
    const v = versie.data;
    if (v.organization_id!==organisatie || v.product_id!==id || v.status!=='vastgelegd' || !z.uuid().safeParse(v.id).success)
        throw new Error('Onjuiste versie');
    const regels = await db.from('chef_versieregels')
        .select('id,organization_id,versie_id,naam,gram::text,basis,schaalregel,ontbreekt',{count:'exact'})
        .eq('organization_id',organisatie).eq('versie_id',v.id).order('volgorde').order('id').abortSignal(stop);
    return vanChef(organisatie,product.data,v,compleet(regels));
}

async function gerechtRecept({db,organisatie,stop}:Sessie,id:string) {
    const rij = await db.from('gerechten').select(gerecht+',status,porties,ingredienten,bereidingswijze')
        .eq('organization_id',organisatie).eq('id',id).abortSignal(stop).single();
    if (rij.error || !rij.data) throw new Error('Onbekend gerecht');
    const links = compleet(await db.from('gerecht_components')
        .select('organization_id,gerecht_id,component_id::text,quantity_used::text,unit',{count:'exact'})
        .eq('organization_id',organisatie).eq('gerecht_id',id).order('component_id').abortSignal(stop));
    // Ook ontstane bouwstenen zonder hoeveelheid horen zichtbaar te blijven.
    const ids = links.map(r=>z.string().regex(/^[1-9]\d{0,18}$/).parse(r.component_id));
    // Houd de filter-URL kort bij grote recepten. Het eerste blok neemt ook de
    // losse onderdelen mee. Haal elk volgend onderdeel maximaal één keer op.
    const leesDelen = async (groep:string[], eerste:boolean) => {
        const vraag = db.from('components')
            .select('id::text,organization_id,name,type,base_unit,yield_factor::text,uit_gerecht_id',{count:'exact'})
            .eq('organization_id',organisatie);
        if (!eerste) vraag.in('id',groep);
        else if (groep.length) vraag.or('uit_gerecht_id.eq.'+id+',id.in.('+groep.join(',')+')');
        else vraag.eq('uit_gerecht_id',id);
        return compleet(await vraag.order('id').abortSignal(stop));
    };
    const blok = 100;
    const delen = await leesDelen(ids.slice(0,blok),true);
    const opgehaald = new Set(delen.map(d=>d.id));
    const overige = ids.slice(blok).filter(k=>!opgehaald.has(k));
    for (let i=0;i<overige.length;i+=blok) delen.push(...await leesDelen(overige.slice(i,i+blok),false));
    const alle = delen.map(r=>z.string().regex(/^[1-9]\d{0,18}$/).parse(r.id));
    const leesStappen = async (groep:string[], eerste:boolean) => {
        const taken = db.from('recipe_steps')
            .select('id,organization_id,gerecht_id,component_id::text,step_order,tekst,duur_actief_min,duur_passief_min,temp_doel_c,kern_temp_c',{count:'exact'})
            .eq('organization_id',organisatie);
        if (!eerste) taken.is('gerecht_id',null).in('component_id',groep);
        else if (groep.length) taken.or('gerecht_id.eq.'+id+',and(gerecht_id.is.null,component_id.in.('+groep.join(',')+'))');
        else taken.eq('gerecht_id',id);
        return compleet(await taken.order('step_order').order('id').abortSignal(stop));
    };
    const stappen = await leesStappen(alle.slice(0,blok),true);
    for (let i=blok;i<alle.length;i+=blok) stappen.push(...await leesStappen(alle.slice(i,i+blok),false));
    return vanGerecht(organisatie,rij.data,links,delen,stappen);
}

async function oudRecept({db,organisatie,stop}:Sessie,id:string) {
    const rij = await db.from('recepten').select(archief+',porties,ingredienten,instructies')
        .eq('organization_id',organisatie).eq('id',id).abortSignal(stop).single();
    if (rij.error || !rij.data) throw new Error('Onbekend archiefrecept');
    return uitArchief(organisatie,rij.data);
}

export async function leesRecept(orgId:unknown, id:unknown):Promise<ReceptAntwoord> {
    const controle = z.object({orgId:z.uuid(),id:sleutel}).safeParse({orgId,id});
    if (!controle.success) return {error:'Kies een geldig recept.'};
    const code = controle.data.id;
    return metWinkel(controle.data.orgId,async sessie=>{
        const recept:Recept = code.startsWith('chef:') ? await chefRecept(sessie,code.slice(5))
            : code.startsWith('archief:') ? await oudRecept(sessie,code.slice(8))
            : await gerechtRecept(sessie,code);
        if (recept.id!==code) return onvolledig;
        return {gebruiker:sessie.gebruiker, organisatie:sessie.organisatie, recept};
    });
}

// Alleen een momentopname van een gescand stukartikel. Niets boeken en
// winkelreserveringen nooit automatisch aan een enkele partij toeschrijven.
const scan=z.object({org:z.uuid(),ean:z.string().trim().regex(/^\d{8,14}$/)});
const aantal=z.union([z.number(),z.string().regex(/^-?\d+$/)]).transform(Number).pipe(z.int());
const standSchema=z.object({
    product_id:z.uuid(),naam:z.string().min(1),eenheid:z.literal('stuk'),
    ligt_er:aantal.nullable(),gereserveerd:aantal.refine(n=>n>=0),vrij:aantal.nullable(),bijgehouden:z.boolean(),
});
export async function leesWinkelstuk(org:unknown,ean:unknown):Promise<(Winkelstuk&{organisatie:string})|{error:string}> {
    const invoer=scan.safeParse({org,ean});
    if(!invoer.success || !controleerEan(invoer.data.ean).ok)return {error:'Scan een geldige EAN-8, UPC-A of EAN-13 met controlecijfer.'};
    const codes=eanVarianten(invoer.data.ean);
    return metWinkel(invoer.data.org,async({db,gebruiker,organisatie,beheer,stop})=>{
        const product=await db.from('winkel_producten')
            .select('id,naam,organization_id,eenheid,actief,binnen_per_sticker,ean,prijscode_nr,updated_at,ingredienten,allergenen,bewaren,winkelprijs_incl_cents')
            .eq('organization_id',organisatie).eq('actief',true).in('ean',codes)
            .abortSignal(stop).maybeSingle();
        const p=product.data;
        if(product.error||!p||p.organization_id!==organisatie||!codes.includes(p.ean)||!p.actief||
            p.eenheid!=='stuk'||p.prijscode_nr!=null||typeof p.binnen_per_sticker!=='boolean'||!z.uuid().safeParse(p.id).success)
            throw new Error('Controleer het winkelartikel.');
        const [stand,scan]=await Promise.all([
            db.rpc('winkel_vrij_producten',{p_org:organisatie}).eq('product_id',p.id).abortSignal(stop).single(),
            db.rpc('scan_resolve',{p_org:organisatie,p_code:p.ean}).abortSignal(stop),
        ]);
        const v=standSchema.parse(stand.data);
        if(stand.error || v.product_id!==p.id || v.naam!==p.naam ||
            v.bijgehouden!==(v.ligt_er!==null) || (v.ligt_er===null?null:v.ligt_er-v.gereserveerd)!==v.vrij)
            throw new Error('Controleer de winkelstand.');
        let artikel:string|null=null, prijs:number|null=null;
        if(!scan.error && scan.data?.soort==='artikel' && scan.data.code===p.ean && z.uuid().safeParse(scan.data.artikel_id).success){
            const id=scan.data.artikel_id;
            const [kassa,slots]=await Promise.all([
                db.from('winkel_artikelen').select('id,actief,kanalen,verkoop_per,prijs_cents').eq('organization_id',organisatie)
                    .eq('id',id).abortSignal(stop).single(),
                db.from('winkel_artikel_slots').select('standaard_product_id,hoeveelheid,eenheid,keuze,per')
                    .eq('organization_id',organisatie).eq('artikel_id',id).abortSignal(stop).single(),
            ]);
            const a=kassa.data,s=slots.data;
            if(!kassa.error&&!slots.error&&a?.actief&&a.id===id&&a.kanalen?.includes('toonbank')&&a.verkoop_per==='stuk'
                &&Number.isSafeInteger(a.prijs_cents)&&a.prijs_cents>0&&(p.winkelprijs_incl_cents==null||a.prijs_cents===p.winkelprijs_incl_cents)
                &&s&&s.standaard_product_id===p.id&&Number(s.hoeveelheid)===1&&s.eenheid==='stuk'&&s.keuze==='vast'&&s.per==='stuk'){
                artikel=id;prijs=a.prijs_cents;
            }
        }
        const teksten=z.array(z.string()).nullable();
        return {gebruiker,organisatie,beheer,id:v.product_id,naam:v.naam,viaSticker:p.binnen_per_sticker as boolean,
            voorraad:v.ligt_er,gereserveerd:v.gereserveerd,vrij:v.vrij,artikel,prijs,
            ean:String(p.ean),versie:z.iso.datetime({offset:true}).parse(p.updated_at),
            ingredienten:beheer?teksten.parse(p.ingredienten):null,allergenen:beheer?teksten.parse(p.allergenen):null,
            bewaren:beheer?z.string().nullable().parse(p.bewaren):null};
    }).then(r=>'error' in r ? {error:'Geen uniek actief stukartikel met leesbare voorraad gevonden. Controleer je winkel en code.'}:r);
}

const onbekend='Geen uitsluitsel over de boeking. Controleer het voorraadlogboek. Probeer alleen met dezelfde partijcode opnieuw.';
export async function boekKeukenpartij(input:unknown):Promise<Ontvangst|{error:string}>{
    const keuze=partijVoorBoeking(input);
    if(!keuze)return {error:'Controleer de telling, afweging, ontvangstwijze, datum en partijcode.'};
    try {
        const db=await createServerSupabase();
        const sessie=await db.auth.getUser();
        if(sessie.error||sessie.data.user?.id!==keuze.p_gebruiker)return {error:'Wissel terug naar de juiste gebruiker en scan opnieuw.'};
        const lid=await db.from('organization_members').select('organization_id,user_id,status,role')
            .eq('user_id',keuze.p_gebruiker).eq('organization_id',keuze.p_org).eq('status','active').eq('role','Admin').single();
        if(lid.error||lid.data?.user_id!==keuze.p_gebruiker||lid.data.organization_id!==keuze.p_org||
            lid.data.role!=='Admin'||lid.data.status!=='active')return {error:'Alleen de actieve beheerder van deze winkel kan een partij boeken.'};
        const {data,error}=await db.rpc('keuken_ontvang_partij',keuze).abortSignal(AbortSignal.timeout(12000));
        if(error){
            const uitleg:Record<string,string>={
                IP001:'Controleer de datum en de partijgegevens.',
                IP002:'Deze partijcode is al gebruikt met andere gegevens. Controleer eerst het logboek.',
                IP003:'Het product of de voorraad is gewijzigd. Scan opnieuw en controleer de telling.',
                IP004:'De kassa herkent dit niet als één verkoopbaar stuk tegen de juiste prijs.',
                IP005:'Controleer de beginvoorraad en oudste datum.',
                PGRST202:'De voorraadkoppeling is nog niet geïnstalleerd in deze omgeving.',
            };
            return {error:uitleg[error.code]??onbekend};
        }
        const ontvangst=z.object({bestond:z.boolean(),mutatie:z.string().regex(/^[1-9]\d*$/),
            aantal:z.literal(keuze.p_geteld),partij:z.literal(keuze.p_partij)}).strict().parse(data);
        try{
            revalidatePath('/voorraad/winkel'); revalidatePath('/verkoop/webshop');
            verversNaAfloop();
            await evalueerWinkelMeldingen(keuze.p_org,[keuze.p_product]);
        }catch{console.warn('Keukenontvangst geregistreerd. Ververs het voorraadoverzicht.');}
        return ontvangst;
    } catch {return {error:onbekend};}
}
