import { z } from 'zod';
import { unitsCompatible } from '@/lib/unitPrice';

export type Bron = 'gerechten' | 'chef' | 'archief';
export const PER_PAGINA = 24;
export type Kaart = { id:string; naam:string; foto:string|null; beschrijving:string; gang:string };
export type Regel = {
    id:string; naam:string; hoeveelheid:string; eenheid:string; bereid:boolean;
    rendement?:string; schaalregel?:string; basis?:string;
};
export type Stap = {
    deel:string; tekst:string; minuten:number|null; passief:number|null;
    temperatuur:number|null; kern:number|null;
};
export type Recept = Kaart & {
    porties:number|null; ingredienten:string; bereidingswijze:string;
    regels:Regel[]; stappen:Stap[]; blokkades:string[];
    basisGram?:string; versie?:number; basis?:string;
};
export type BoekAntwoord = { gebruiker:string; organisatie:string; kaarten:Kaart[]; totaal:number } | { error:string };
export type ReceptAntwoord = { gebruiker:string; organisatie:string; recept:Recept } | { error:string };

/** In deze module blijven vrije tekst, recept per portie en gewogen partij gescheiden. */
const kern = { organization_id:z.uuid(), naam:z.string().trim().min(1) };
const kaartVelden = z.object({
    ...kern, id:z.uuid(), foto_url:z.string().nullable(), beschrijving:z.string().nullable(), gang_slug:z.string().nullable(),
});
const chefVelden = z.object({
    ...kern, id:z.uuid(), belofte:z.string().nullable(), status:z.literal('actief'),
});
const archiefVelden = z.object({ ...kern, id:z.int().positive(), categorie:z.string().nullable() });
const porties = z.int().positive().nullable();
const getal = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/)]).nullable();
const componentId = z.string().regex(/^[1-9]\d{0,18}$/);
const meetgegevens = {
    duur_actief_min:z.int().nonnegative().nullable().optional(),
    duur_passief_min:z.int().nonnegative().nullable().optional(),
    temp_doel_c:getal.optional(), kern_temp_c:getal.optional(),
};
const stapVelden = z.object({
    ...meetgegevens, organization_id:z.uuid(), gerecht_id:z.uuid().nullable(), component_id:componentId.nullable(),
    id:z.uuid(), tekst:z.string().trim().min(1), step_order:z.int(),
});
const bouwsteen = z.object({
    organization_id:z.uuid(), id:componentId, name:z.string().trim().min(1), base_unit:z.string(),
    type:z.enum(['prepared','bought_in']), yield_factor:getal, uit_gerecht_id:z.uuid().nullable(),
});
const koppeling = z.object({
    organization_id:z.uuid(), gerecht_id:z.uuid(), component_id:componentId, quantity_used:getal, unit:z.string(),
});
const versie = z.object({
    organization_id:z.uuid(), product_id:z.uuid(), id:z.uuid(), nummer:z.int().positive(),
    status:z.literal('vastgelegd'), vastgelegd_at:z.string().min(1), basis_gram:getal, stappen:z.array(z.unknown()),
});
const chefRegel = z.object({
    organization_id:z.uuid(), versie_id:z.uuid(), id:z.uuid(), naam:z.string().trim().min(1),
    gram:getal, ontbreekt:z.string().nullable(), basis:z.string(), schaalregel:z.string(),
});
const chefStap = z.object({
    ...meetgegevens, tekst:z.string().optional(), instructie:z.string().optional(), stap:z.union([z.string(),z.number()]).optional(),
});
const ingrediënt = z.object({
    naam:z.string().trim().min(1), hoeveelheid:z.union([z.string(),z.number()]).nullish(), eenheid:z.string().nullish(),
});

function controle(voorwaarde:unknown): asserts voorwaarde {
    if (!voorwaarde) throw new Error('Onvolledige receptbron');
}
function uniek<T extends {organization_id:string}>(org:string, rijen:T[], id:(rij:T)=>string) {
    controle(rijen.every(r => r.organization_id === org) && new Set(rijen.map(id)).size === rijen.length);
}
function beeld(url:string|null, org:string) {
    if (!url || !process.env.NEXT_PUBLIC_SUPABASE_URL) return null;
    try {
        const u = new URL(url);
        const pad = '/storage/v1/object/public/gerechten-fotos/'+org+'/';
        if (u.protocol !== 'https:' || u.origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin ||
            u.username || u.password || u.search || u.hash || !u.pathname.startsWith(pad) ||
            !/^[\w.-]+\.(?:png|webp|jpe?g|avif)$/i.test(u.pathname.slice(pad.length))) return null;
        return u.href;
    } catch { return null; }
}

export function kaartVan(org:string, bron:Bron, rij:unknown):Kaart {
    if (bron === 'chef') {
        const c = chefVelden.parse(rij);
        controle(c.organization_id === org);
        return {id:'chef:'+c.id, naam:c.naam, beschrijving:c.belofte ?? '', foto:null, gang:'Chef'};
    }
    if (bron === 'archief') {
        const a = archiefVelden.parse(rij);
        controle(a.organization_id === org);
        return {id:'archief:'+a.id, naam:a.naam, beschrijving:'', foto:null, gang:a.categorie || 'Archief'};
    }
    const g = kaartVelden.parse(rij);
    controle(g.organization_id === org);
    return {id:g.id, naam:g.naam, beschrijving:g.beschrijving ?? '', foto:beeld(g.foto_url,org), gang:g.gang_slug || ''};
}

function leeg(kaart:Kaart):Recept {
    return {...kaart, porties:null, ingredienten:'', bereidingswijze:'', regels:[], stappen:[], blokkades:[]};
}

function tekstVan(data:unknown) {
    if (typeof data === 'string') return data;
    if (data == null) return '';
    if (!Array.isArray(data)) return 'Open de bron voor de oorspronkelijke ingrediënten.';
    return data.map(r => {
        if (typeof r === 'string') return r;
        const v = ingrediënt.safeParse(r);
        return v.success ? [v.data.hoeveelheid,v.data.eenheid,v.data.naam].filter(x=>x!=null && x!=='').join(' ')
            : 'Onbekende ingrediëntregel. Bekijk de bron.';
    }).join('\n');
}

export function uitArchief(org:string, rij:unknown):Recept {
    const a = archiefVelden.extend({porties, instructies:z.string().nullable(), ingredienten:z.unknown()}).parse(rij);
    return {...leeg(kaartVan(org,'archief',rij)), porties:a.porties, ingredienten:tekstVan(a.ingredienten),
        bereidingswijze:a.instructies ?? '', blokkades:['Archiefrecept met vrije tekst. Leg eerst de hoeveelheden per portie of partij vast.']};
}

function stap(deel:string, tekst:string, m:z.infer<typeof chefStap>):Stap {
    return {deel, tekst, minuten:m.duur_actief_min ?? null, passief:m.duur_passief_min ?? null,
        temperatuur:m.temp_doel_c == null ? null : Number(m.temp_doel_c), kern:m.kern_temp_c == null ? null : Number(m.kern_temp_c)};
}
function positief(n:string|number|null):n is string|number {
    return n !== null && /^\d+(?:\.\d+)?$/.test(String(n)) && Number.isFinite(Number(n)) && Number(n)>0;
}

export function vanChef(org:string, product:unknown, vast:unknown, regels:unknown):Recept {
    const kaart = kaartVan(org,'chef',product);
    const recept = leeg(kaart);
    if (!vast) {
        recept.blokkades.push('Deze chefkaart heeft nog geen vastgelegde versie.');
        return recept;
    }
    const v = versie.parse(vast);
    controle(v.organization_id===org && 'chef:'+v.product_id===kaart.id);
    recept.versie = v.nummer;
    if (positief(v.basis_gram)) recept.basisGram = String(v.basis_gram);
    const rijen = z.array(chefRegel).parse(regels);
    uniek(org,rijen,r=>r.id);
    if (!rijen.length) recept.blokkades.push('De vastgelegde versie heeft nog geen weegregels.');
    const grondslagen = new Set(rijen.map(r=>r.basis));
    if (grondslagen.size===1) recept.basis = rijen[0].basis;
    if (grondslagen.size>1) recept.blokkades.push('De regels hebben verschillende grondslagen. Splits de bereiding vóór het omrekenen.');
    for (const r of rijen) {
        controle(r.versie_id===v.id);
        if (!['rauw_vlees','totale_mix','saus','gaar_vlees','verkoopmassa'].includes(r.basis) ||
            !['lineair','per_bak','per_oppervlakte','per_run','opnieuw_beproeven'].includes(r.schaalregel))
            recept.blokkades.push('Controleer de schaalregel en de grondslag van '+r.naam+'.');
        if (r.ontbreekt || !positief(r.gram)) {
            recept.blokkades.push('Geen bevestigd gewicht voor '+r.naam+'.');
            continue;
        }
        // 'eenheid' en 'ruw' beschrijven de invoer. Alleen de vastgelegde massa is rekenbaar.
        recept.regels.push({id:r.id,naam:r.naam,hoeveelheid:String(r.gram),eenheid:'g',bereid:false,
            schaalregel:r.schaalregel, basis:r.basis});
    }
    const deel = 'Chef · versie '+v.nummer;
    for (const x of v.stappen) {
        const s = chefStap.safeParse(typeof x === 'string' ? {tekst:x} : x);
        const t = s.success ? s.data.tekst || s.data.instructie || (typeof s.data.stap === 'string' && s.data.stap) : null;
        if (!s.success || !t || !t.trim()) {
            recept.blokkades.push('Een vastgelegde stap kon niet worden gelezen. Controleer de werkwijze bij Chef.');
            continue;
        }
        recept.stappen.push(stap(deel,t,s.data));
    }
    return recept;
}

function eenheid(raw:string) {
    const e = raw.trim().toLowerCase();
    return e==='gram' ? 'g' : e==='kilo' ? 'kg' : e==='liter' ? 'l' : e==='stuks' ? 'stuk' : e;
}

/** Componenthoeveelheden zijn per gast. Recepttekst hoort alleen bij het opgegeven aantal porties. */
export function vanGerecht(org:string, rij:unknown, links:unknown, componenten:unknown, stappen:unknown):Recept {
    const g = kaartVelden.extend({porties, status:z.string(), ingredienten:z.unknown(), bereidingswijze:z.string().nullable()}).parse(rij);
    const recept = leeg(kaartVan(org,'gerechten',rij));
    recept.porties = g.porties;
    recept.ingredienten = tekstVan(g.ingredienten);
    recept.bereidingswijze = g.bereidingswijze ?? '';
    if (g.status !== 'actief') recept.blokkades.push('Dit gerecht is nog niet actief. Controleer het eerst bij Gerechten.');
    const delen = z.array(bouwsteen).parse(componenten);
    const gebruik = z.array(koppeling).parse(links);
    const werkwijze = z.array(stapVelden).parse(stappen);
    uniek(org,delen,d=>d.id);
    uniek(org,gebruik,u=>u.component_id);
    uniek(org,werkwijze,s=>s.id);
    const gevonden = new Map(delen.map(d=>[d.id,d]));
    const gekoppeld = new Set(gebruik.map(u=>u.component_id));
    if (!gebruik.length) recept.blokkades.push('Er zijn geen hoeveelheden per portie vastgelegd. De recepttekst blijft ongewijzigd.');
    for (const d of delen) {
        if (gekoppeld.has(d.id)) continue;
        controle(d.uit_gerecht_id === g.id);
        recept.blokkades.push('Vul de hoeveelheid van '+d.name+' per portie in.');
    }
    for (const u of gebruik) {
        const d = gevonden.get(u.component_id);
        controle(u.gerecht_id === g.id && d);
        if (!positief(u.quantity_used) || !unitsCompatible(u.unit,d.base_unit) ||
            !positief(d.yield_factor) || Number(d.yield_factor)>1) {
            recept.blokkades.push('Controleer hoeveelheid, eenheid en rendement van '+d.name+'.');
            continue;
        }
        recept.regels.push({id:d.id,naam:d.name,hoeveelheid:String(u.quantity_used),eenheid:eenheid(u.unit),
            bereid:d.type==='prepared',rendement:String(d.yield_factor)});
    }
    // Toon elke deelwerkwijze bij elkaar en daarna de stappen van het gerecht.
    for (const s of werkwijze) {
        controle(s.gerecht_id===g.id || (s.gerecht_id===null && s.component_id && gevonden.has(s.component_id)));
        controle(s.component_id===null || gevonden.has(s.component_id));
    }
    for (const id of [...gevonden.keys(),null]) {
        const deel = id===null ? g.naam : gevonden.get(id)!.name;
        for (const s of werkwijze.filter(s=>s.component_id===id)) recept.stappen.push(stap(deel,s.tekst,s));
    }
    return recept;
}
