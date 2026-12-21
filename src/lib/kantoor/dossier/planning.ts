/**
 * Mensen, spullen en rit (T12): BEZET-01 t/m 05 en RIT-01 t/m 05. Zuiver.
 *
 * De bestaande schermen (uren, materieel, logistiek, ritten) blijven. Hier
 * wordt gerekend en gemeld; niets wordt stil ingevuld. RIT-06 staat in mensen.ts.
 */
import { som, type Persoon } from './basis';

export const minuten = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const klok = (m: number) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
export const isTijd = (t: string | null | undefined): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
/** Loopt een blok door na middernacht, dan ligt het einde op de volgende dag. */
const duur = (van: string, tot: string) => { const d = minuten(tot) - minuten(van); return d > 0 ? d : d + 1440; };

/* ---------- BEZET-01 Urenplanner ---------- */

export type Fase = 'voorbereiding' | 'service' | 'afbouw';
export interface Werkblok { id: string; fase: Fase; rol: string | null; van: string | null; tot: string | null; mensen: number | null }
export interface Rolregel { rol: string; fase: Fase; minuten: number }
export function planUren(blokken: Werkblok[]): { regels: Rolregel[]; open: string[] } {
    const regels: Rolregel[] = [], open: string[] = [];
    for (const b of blokken) {
        const mist = [...(b.rol?.trim() ? [] : ['rol']), ...(isTijd(b.van) && isTijd(b.tot) ? [] : ['tijd']), ...(b.mensen ? [] : ['aantal mensen'])];
        if (mist.length) { open.push(`${b.id}: ${mist.join(' en ')} ontbreekt`); continue; }
        const m = duur(b.van!, b.tot!) * b.mensen!, er = regels.find((r) => r.rol === b.rol && r.fase === b.fase);
        if (er) er.minuten += m; else regels.push({ rol: b.rol!, fase: b.fase, minuten: m });
    }
    return { regels, open };
}

/* ---------- BEZET-02 Roostermaker ---------- */

export interface Dienst { id: string; dag: string; van: string; tot: string; rol: string }
export interface Kracht { naam: string; rollen: string[]; beschikbaar: { dag: string; van: string; tot: string }[] }
const eind = (d: { van: string; tot: string }) => minuten(d.van) + duur(d.van, d.tot);
const botst = (a: Dienst, b: Dienst) => a.dag === b.dag && minuten(a.van) < eind(b) && minuten(b.van) < eind(a);
/** Zoekt de verdeling met de minste gaten. Een gat blijft een gat; niemand wordt ingevuld die niet kan. */
export function maakRooster(diensten: Dienst[], mensen: Kracht[]): { status: 'concept'; verdeling: { dienstId: string; naam: string }[]; gaten: string[] } {
    const kan = (d: Dienst) => mensen.filter((m) => m.rollen.includes(d.rol) && m.beschikbaar.some((b) => b.dag === d.dag && minuten(b.van) <= minuten(d.van) && eind(b) >= eind(d))).map((m) => m.naam);
    const rij = diensten.map((d) => ({ d, kan: kan(d) })).sort((a, b) => a.kan.length - b.kan.length);
    let best: Map<Dienst, string> = new Map(), stappen = 0;
    const zoek = (i: number, nu: Map<Dienst, string>) => {
        if (nu.size > best.size) best = new Map(nu);
        if (i === rij.length || best.size === rij.length || nu.size + rij.length - i <= best.size || ++stappen > 50_000) return;
        const { d, kan: wie } = rij[i];
        for (const naam of wie) if (![...nu].some(([x, n]) => n === naam && botst(x, d))) { nu.set(d, naam); zoek(i + 1, nu); nu.delete(d); }
        zoek(i + 1, nu);
    };
    zoek(0, new Map());
    return { status: 'concept', verdeling: diensten.flatMap((d) => (best.has(d) ? [{ dienstId: d.id, naam: best.get(d)! }] : [])), gaten: diensten.filter((d) => !best.has(d)).map((d) => `${d.id}: niemand voor ${d.rol}, ${d.van} tot ${d.tot}`) };
}

/* ---------- BEZET-03 Materieelplanner ---------- */

export interface Inzet { stuk: string; aantal: number; opdracht: string; /** Eerste en laatste dag dat het weg is. */ van: string; tot: string }
export function planMaterieel(nodig: { stuk: string; aantal: number }[], o: { van: string; tot: string; opdracht: string }, bezit: Record<string, number | null | undefined>, inzet: Inzet[]): { voorstel: Inzet[]; conflicten: string[]; onbekend: string[] } {
    const voorstel: Inzet[] = [], conflicten: string[] = [], onbekend: string[] = [], per = new Map<string, number>();
    for (const n of nodig) per.set(n.stuk, (per.get(n.stuk) ?? 0) + n.aantal);
    for (const [stuk, aantal] of per) {
        const heb = bezit[stuk], ook = inzet.filter((i) => i.stuk === stuk && i.opdracht !== o.opdracht && i.van <= o.tot && o.van <= i.tot);
        if (heb === null || heb === undefined) { onbekend.push(`${stuk}: hoeveel hebben we ervan?`); continue; }
        const vrij = heb - som(ook.map((i) => i.aantal));
        if (vrij < aantal) conflicten.push(`${stuk}: nodig ${aantal}, vrij ${Math.max(0, vrij)}${ook.length ? ` (ingepland bij ${ook.map((i) => i.opdracht).join(', ')})` : ''}`);
        else voorstel.push({ stuk, aantal, ...o });
    }
    return { voorstel, conflicten, onbekend };
}

/* ---------- BEZET-04 Dienstbevestiger ---------- */

export interface Conceptdienst { dienstId: string; versie: number; naam: string; stand: 'concept' | 'bevestigd' | 'geweigerd'; op: string | null }
/** Alleen de persoon zelf tikt, en alleen voor de dienst zoals hij hem zag. */
export function reageer(d: Conceptdienst, r: { door: Persoon; versie: number; antwoord: 'ja' | 'nee'; op: string }): Conceptdienst {
    if (r.door.naam !== d.naam) throw new Error('deze dienst is van iemand anders');
    if (r.versie !== d.versie) throw new Error('de dienst is intussen veranderd, kijk opnieuw');
    return { ...d, stand: r.antwoord === 'ja' ? 'bevestigd' : 'geweigerd', op: r.op };
}
export const wijzigDienst = (d: Conceptdienst): Conceptdienst => ({ ...d, versie: d.versie + 1, stand: 'concept', op: null });

/* ---------- BEZET-05 Urenregistrator ---------- */

export interface Urenregel { naam: string; dienstId: string; minuten: number }
export function legUrenVast(i: { naam: string; dienstId: string; start: string | null; pauze: number | null; einde: string | null; /** Aantikken als het na middernacht werd. */ eindeVolgendeDag?: boolean }): Urenregel | { geweigerd: string } {
    if (!isTijd(i.start) || !isTijd(i.einde)) return { geweigerd: 'vul start en einde in' };
    if (i.pauze === null || !Number.isInteger(i.pauze) || i.pauze < 0) return { geweigerd: 'hoeveel minuten pauze? 0 mag ook' };
    const bruto = minuten(i.einde) + (i.eindeVolgendeDag ? 1440 : 0) - minuten(i.start);
    if (bruto <= 0) return { geweigerd: 'het einde ligt voor de start' };
    if (bruto > 1440) return { geweigerd: 'dat is langer dan een dag' };
    return i.pauze >= bruto ? { geweigerd: 'de pauze is langer dan de dienst' } : { naam: i.naam, dienstId: i.dienstId, minuten: bruto - i.pauze };
}

/* ---------- RIT-01 Paklijstmaker ---------- */

export type Zone = 'eten' | 'saus' | 'materiaal' | 'servies';
export const ZONES: Zone[] = ['eten', 'saus', 'materiaal', 'servies'];
export interface Pakregel { zone: Zone; wat: string; /** null = vraagteken op de lijst. */ aantal: number | null; eenheid: string; waarom: string | null }
export interface Paknorm { zone: Zone; wat: string; perGast: number; eenheid: string }
export function maakPaklijst(o: { menuBevestigd: boolean; gerechten: string[]; gasten: number | null; recepten: Record<string, Paknorm[] | undefined>; /** Service en locatie: vaste spullen. */ vast: { zone: Zone; wat: string; aantal: number; eenheid: string }[] }): { regels: Pakregel[] } | { wacht: string } {
    if (!o.menuBevestigd) return { wacht: 'een bevestigd menu' };
    if (!o.gasten) return { wacht: 'het aantal gasten' };
    const regels: Pakregel[] = [];
    const bij = (r: Pakregel) => { const er = regels.find((x) => x.zone === r.zone && x.wat === r.wat && x.eenheid === r.eenheid && x.aantal !== null && r.aantal !== null); if (er) er.aantal! += r.aantal!; else regels.push(r); };
    for (const g of o.gerechten) {
        const n = o.recepten[g];
        if (!n?.length) bij({ zone: 'eten', wat: g, aantal: null, eenheid: '?', waarom: 'geen recept' });
        else for (const x of n) bij({ zone: x.zone, wat: x.wat, aantal: x.perGast * o.gasten, eenheid: x.eenheid, waarom: null });
    }
    for (const v of o.vast) bij({ ...v, waarom: null });
    for (const r of regels) if (r.aantal !== null) r.aantal = Math.ceil(Math.round(r.aantal * 1000) / 1000);
    return { regels: regels.sort((a, b) => ZONES.indexOf(a.zone) - ZONES.indexOf(b.zone)) };
}

/* ---------- RIT-02 Bakkenplanner ---------- */

export interface Bak { id: string; inhoudGram: number | null }
/** Eén product per bak. Eerst de kleinste bak waar de rest in past, anders de grootste. */
export function verdeelBakken(producten: { product: string; gram: number }[], bakken: Bak[]): { indeling: { bak: string; product: string; gram: number }[]; past_niet: { product: string; gram: number }[]; zonderInhoud: string[] } {
    const vrij = bakken.filter((b) => b.inhoudGram).sort((a, b) => a.inhoudGram! - b.inhoudGram!), indeling: { bak: string; product: string; gram: number }[] = [], over: { product: string; gram: number }[] = [];
    for (const p of [...producten].sort((a, b) => b.gram - a.gram)) {
        let rest = p.gram;
        while (rest > 0 && vrij.length) {
            const past = vrij.findIndex((b) => b.inhoudGram! >= rest), [b] = vrij.splice(past < 0 ? vrij.length - 1 : past, 1), gram = Math.min(rest, b.inhoudGram!);
            indeling.push({ bak: b.id, product: p.product, gram });
            rest -= gram;
        }
        if (rest > 0) over.push({ product: p.product, gram: rest });
    }
    return { indeling, past_niet: over, zonderInhoud: bakken.filter((b) => !b.inhoudGram).map((b) => b.id) };
}

/* ---------- RIT-03 Ritplanner ---------- */

export interface Stop { adres: string; /** Zo laat moeten we er zijn. */ om: string; losMinuten: number | null }
export interface Ritblad { vertrek: string; marge: number; stops: { adres: string; aankomst: string; om: string }[]; teLaat: string[] }
/** Rekent alleen met reistijden en een marge die Mathijs heeft bevestigd. */
export function planRit(o: { start: string; stops: Stop[]; margeMinuten: number | null; reistijd: (a: string, b: string) => number | null }): Ritblad | { geenVertrektijd: string[] } {
    const st = [...o.stops].sort((a, b) => minuten(a.om) - minuten(b.om)), p: string[] = [], reis: number[] = [];
    if (!st.length) return { geenVertrektijd: ['er is geen adres'] };
    st.forEach((s, i) => { const van = i ? st[i - 1].adres : o.start, r = o.reistijd(van, s.adres); if (r === null) p.push(`reistijd van ${van} naar ${s.adres} is niet bevestigd`); else reis.push(r); if (i < st.length - 1 && s.losMinuten === null) p.push(`hoe lang duurt het lossen bij ${s.adres}?`); });
    if (o.margeMinuten === null) p.push('welke marge wil je?');
    if (p.length) return { geenVertrektijd: p };
    const vertrek = minuten(st[0].om) - reis[0] - o.margeMinuten!, stops: Ritblad['stops'] = [], teLaat: string[] = [];
    let nu = vertrek;
    st.forEach((s, i) => {
        nu += reis[i];
        stops.push({ adres: s.adres, aankomst: klok(nu), om: s.om });
        if (nu > minuten(s.om)) teLaat.push(`${s.adres}: ${nu - minuten(s.om)} minuten te laat`);
        nu += s.losMinuten ?? 0;
    });
    return { vertrek: klok(vertrek), marge: o.margeMinuten!, stops, teLaat };
}

/* ---------- RIT-04 Laadcontroleur ---------- */

export interface Laadregel { id: string; wat: string; geladen: { door: string; op: string } | null }
export const vinkAf = (l: Laadregel[], id: string, door: string, op: string): Laadregel[] => l.map((r) => (r.id === id ? { ...r, geladen: r.geladen ?? { door, op } } : r));
/** Wat ontbreekt staat bovenaan. */
export function vertrekcontrole(l: Laadregel[]): { klaar: boolean; ontbreekt: string[]; lijst: Laadregel[] } {
    const mist = l.filter((r) => !r.geladen);
    return { klaar: l.length > 0 && !mist.length, ontbreekt: mist.map((r) => r.wat), lijst: [...mist, ...l.filter((r) => r.geladen)] };
}

/* ---------- RIT-05 Retourcontroleur materieel ---------- */

export interface Retourtik { stuk: string; terug: number; kapot: number; weg: number }
export function controleerRetour(event: string, mee: { stuk: string; aantal: number; schoonmaken: boolean }[], tikken: Retourtik[]): { event: string; vermist: { stuk: string; aantal: number }[]; kapot: { stuk: string; aantal: number }[]; schoonmaak: { stuk: string; aantal: number }[]; nogTikken: string[] } {
    const uit = { event, vermist: [] as { stuk: string; aantal: number }[], kapot: [] as { stuk: string; aantal: number }[], schoonmaak: [] as { stuk: string; aantal: number }[], nogTikken: [] as string[] };
    for (const m of mee) {
        const t = tikken.find((x) => x.stuk === m.stuk);
        if (!t) { uit.nogTikken.push(m.stuk); continue; }
        const rest = m.aantal - t.terug - t.kapot - t.weg;
        if (rest < 0) { uit.nogTikken.push(`${m.stuk}: er is meer getikt dan er meeging`); continue; }
        if (t.weg + rest > 0) uit.vermist.push({ stuk: m.stuk, aantal: t.weg + rest });
        if (t.kapot > 0) uit.kapot.push({ stuk: m.stuk, aantal: t.kapot });
        if (m.schoonmaken && t.terug > 0) uit.schoonmaak.push({ stuk: m.stuk, aantal: t.terug });
    }
    return uit;
}
