import { z } from 'zod';
import { vandaagISO } from '@/lib/websiteBijsturing';
import { bedenk } from './ideeen';
import { bereken, euro, getal, MAX_LEEFTIJD, nieuw, type Pakket, type Bron } from './pakket';
import { schap } from './schap';

export interface ActieBron extends Bron {
    vandaag: string;
    taken: { bekend: number; onbekend: number }[] | null;
    kassa: Record<string, number> | null;
    buffers: Record<string, number> | null;
}
export interface Dag { tijd: string; overig: string; plekken: string }
export interface Norm { prijs: string; bijdrage: string; per: string; vraag: string }
export interface Plan {
    dagen: Dag[];
    uur: string; ondergrens: string; vast: string; opstart: string;
    normen: Record<string, Norm>;
    buffers: Record<string, string>;
}

export function leegPlan(): Plan {
    return { dagen: [0,1].map(() => ({ tijd:'', overig:'', plekken:'' })),
        uur:'', ondergrens:'', vast:'0', opstart:'', normen:{}, buffers:{} };
}

export function basis(p: Pakket, bron: ActieBron) {
    const winkel = schap(p, bron.producten);
    const prijs = p.prijs || (winkel == null ? '' : (winkel / 100).toFixed(2).replace('.', ','));
    // Een andere prijs, portie, eenheid of product vraagt nieuwe uitgangspunten.
    const sleutel = JSON.stringify([p.titel, prijs, winkel, p.regels.map(r => [r.id, r.eenheid, r.per])]);
    return { sleutel, winkel, norm:{ prijs, bijdrage:'', per:'', vraag:'' } };
}

export function mogelijkheden(bron: ActieBron, eigen?: Pakket, plan?: Plan) {
    const reeks = bedenk(bron.producten, bron.vandaag, plan ? id=>buffer(bron,plan,id) : undefined);
    if (!eigen?.titel.trim() || !eigen.regels.length) return reeks;
    // De inhoud kan mee naar een nieuwe week. Neem geen oude afhaalruimte of buffer over.
    const opzet = { ...nieuw(bron.vandaag), titel:eigen.titel, zin:eigen.zin, regels:eigen.regels, prijs:eigen.prijs };
    return [opzet, ...reeks.filter(p => p.titel !== opzet.titel)].slice(0, 3);
}
export function buffer(bron: ActieBron, plan: Plan, id: string) {
    return plan.buffers[id] ?? String(bron.buffers?.[id] ?? '');
}

export function dagruimte(d: Dag, bron: ActieBron, i: number) {
    const taak = bron.taken?.[i];
    const tijd = getal(d.tijd), overig = getal(d.overig), plekken = getal(d.plekken);
    if (plekken === 0) return { minuten:0, plekken:0 };
    if (!taak || !(tijd > 0 && tijd <= 1440 && overig >= 0 && overig <= 1440 && plekken > 0 && plekken <= 9999)
        || (taak.onbekend > 0 && overig === 0)) return null;
    return { minuten: Math.max(0, tijd - taak.bekend - overig), plekken };
}

type Verdeling = { aantal: number; verdeling: number[]; minuten: number; cent: number };

/** Maximaliseer de bijdrage na arbeid bij voorverkoop. Open elke afhaaldag alleen als dat loont.
 * Elke set heeft dezelfde variabele tijd en opbrengst. Binnen één dagcombinatie is de
 * opbrengst vóór afronding lineair. Kies bij gelijke centen de kortste werktijd. */
export function verdeel(limiet: number, ruimte: number[], per: number, opstart: number, uur: number, bijdrage: number, vast: number) {
    const opties: Verdeling[] = [];
    if (bijdrage * 60 <= per * uur) return null;
    for (const [vr, za] of [[true, false], [false, true], [true, true]]) {
        let aantal = Math.min(limiet, (vr ? ruimte[0] : 0) + (za ? ruimte[1] : 0));
        if (aantal < Number(vr) + Number(za) || (vr && !ruimte[0]) || (za && !ruimte[1])) continue;
        const vasteTijd = (Number(vr) + Number(za)) * opstart;
        const netto = (n: number) => n * bijdrage - vast - Math.round((vasteTijd + n * per) * uur / 60);
        const cent = netto(aantal);
        let onder = Number(vr) + Number(za);
        while (onder < aantal) {
            const midden = Math.floor((onder + aantal) / 2);
            if (netto(midden) < cent) onder = midden + 1;
            else aantal = midden;
        }
        const vrijdag = vr ? Math.min(ruimte[0], aantal - Number(za)) : 0;
        opties.push({ aantal, verdeling:[vrijdag, aantal - vrijdag], minuten:vasteTijd + aantal * per, cent });
    }
    return opties.sort((a,b) => b.cent - a.cent || a.minuten - b.minuten)[0] ?? null;
}

function toets(p: Pakket, bron: ActieBron, plan: Plan, nu: Date) {
    const start = basis(p,bron);
    const norm = plan.normen[start.sleutel] ?? start.norm;
    const regels = p.regels.map(r => ({ ...r, apart:buffer(bron,plan,r.id) }));
    const bronpakket = { ...p, regels, prijs:norm.prijs };
    const voorraad = bereken(bronpakket,bron,nu).voorraad;
    const steun = bron.kassa == null ? null : regels.filter(r => (bron.kassa?.[r.id] ?? 0) > 0).length;
    const gegevens = { ...start, norm, p:bronpakket, voorraad, steun };
    const stop = (reden: string, mist = false) => ({ ...gegevens, reden, mist, keuze:null });
    if (getal(norm.vraag) === 0) return stop('Overgeslagen voor deze week.');
    if (voorraad == null) return stop('Controleer de winkelbuffers, producten en porties.',true);
    if (voorraad < 1) return stop('Er blijft na de winkelbuffer geen heel pakket over.');
    const uur = euro(plan.uur), minimum = euro(plan.ondergrens), vast = euro(plan.vast), opstart = getal(plan.opstart);
    const vr = dagruimte(plan.dagen[0],bron,0), za = dagruimte(plan.dagen[1],bron,1);
    if (!bron.taken) return stop('De keukentaken ontbreken. Ververs de bronnen.',true);
    if (!vr || !za) return stop('Controleer de afhaalruimte en overige tijd per dag.',true);
    if (!(uur > 0 && minimum >= 0 && vast >= 0 && opstart >= 0 && opstart <= 1440)) return stop('Vul de tijden, kosten en ondergrens in.',true);
    const prijs = euro(norm.prijs), bijdrage = euro(norm.bijdrage), per = getal(norm.per), vraag = getal(norm.vraag);
    if (!(prijs > 0 && bijdrage > 0 && bijdrage <= prijs && per > 0 && per <= 1440 && vraag > 0 && vraag <= 9999))
        return stop('Controleer prijs, bijdrage, minuten en afzet voor deze actie.',true);
    const ruimte = [vr,za].map(d => Math.min(d.plekken, Math.max(0, Math.floor((d.minuten - opstart) / per))));
    if (!ruimte[0] && !ruimte[1]) return stop('Geen tijd of afhaalplek. Houd de keuken vrij.');
    const v = verdeel(Math.min(voorraad,vraag),ruimte,per,opstart,uur,bijdrage,vast);
    if (!v || v.cent <= 0) return stop('Deze actie verdient de extra tijd en kosten niet terug.');
    if (v.cent < minimum) return stop('De bijdrage na arbeid blijft onder je minimum.');
    const afhalen = p.afhalen.flatMap((a,i) => v.verdeling[i] ? [{...a, aantal:String(v.verdeling[i])}] : []);
    const pakket = { ...bronpakket, keuken:String(v.aantal), afhalen };
    const controle = bereken(pakket,bron,nu);
    if (!controle.concept) return stop(controle.fouten[0] || 'Controleer het pakket.',true);
    const grens = [v.aantal === voorraad && 'voorraad', v.aantal === vraag && 'gekozen afzet',
        v.aantal === ruimte[0] + ruimte[1] && 'tijd of afhaalplekken'].filter(Boolean).join(' en ') || 'kortste werktijd bij de beste bijdrage';
    return { ...gegevens, reden:'', mist:false, keuze:{...v, pakket, grens} };
}

export function vergelijk(bron: ActieBron, plan: Plan, nu: Date, eigen?: Pakket) {
    const verlopen = !Number.isFinite(bron.gelezen) || +nu < bron.gelezen || +nu - bron.gelezen >= MAX_LEEFTIJD ||
        vandaagISO(nu) !== bron.vandaag;
    const opties = verlopen ? [] : mogelijkheden(bron,eigen,plan).map(p => toets(p,bron,plan,nu));
    const keuzes = opties.flatMap(o => o.keuze ? [{ ...o.keuze, sleutel:o.sleutel,
        aandeel:(o.steun ?? 0) / o.p.regels.length }] : []);
    const beste = keuzes.sort((a,b) => b.cent - a.cent || a.minuten - b.minuten || b.aandeel - a.aandeel)[0] ?? null;
    return { verlopen, opties, beste, aantal:keuzes.length };
}

// Alleen vaste invoer blijft in het bestand. Geen voorraad, vraag, rooster, kassastand of besluit.
const veld = z.string().max(12);
const profiel = z.object({
    versie:z.literal(1), uur:veld, ondergrens:veld, vast:veld, opstart:veld,
    regels:z.array(z.object({ sleutel:z.string().max(2400), prijs:veld, bijdrage:veld, per:veld }).strict()).max(3),
}).strict();

export function bewaarPlan(plan: Plan, opties: ReturnType<typeof vergelijk>['opties']) {
    const { uur, ondergrens, vast, opstart } = plan;
    return JSON.stringify({ versie:1, uur, ondergrens, vast, opstart, regels: opties.map(({sleutel,norm}) =>
        ({ sleutel, prijs:norm.prijs, bijdrage:norm.bijdrage, per:norm.per })) }, null, 2);
}

export function openPlan(tekst: string, opties: ReturnType<typeof vergelijk>['opties']) {
    if (tekst.length > 20000) return null;
    try {
        const { uur, ondergrens, vast, opstart, regels } = profiel.parse(JSON.parse(tekst));
        if (new Set(regels.map(r => r.sleutel)).size !== regels.length) return null;
        const plan = { ...leegPlan(), uur, ondergrens, vast, opstart };
        for (const { sleutel, ...norm } of regels) {
            if (opties.some(o => o.sleutel === sleutel)) plan.normen[sleutel] = {...norm,vraag:''};
        }
        return plan;
    } catch { return null; }
}
