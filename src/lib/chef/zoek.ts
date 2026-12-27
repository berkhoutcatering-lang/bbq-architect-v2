import type { SupabaseClient } from '@supabase/supabase-js';
import { laadPassages } from './laden';
import type { PassageMetBron } from './types';

/** Woorden die in de keuken hetzelfde betekenen. Elke rij is één begrip. */
const SYNONIEMEN: string[][] = [
    ['procureur', 'varkensnek', 'nek', 'pork butt', 'schouder', 'pulled pork'], ['buikspek', 'speklap', 'buik', 'pork belly'], ['kippendij', 'dij', 'dijfilet', 'pulled chicken'],
    ['jus', 'vocht', 'bouillon', 'kookvocht', 'braadvocht'], ['azijn', 'zuur', 'azijnzuur', 'ciderazijn', 'appelazijn'], ['zout', 'natrium', 'zouten', 'pekel'],
    ['korst', 'bark'], ['regenereren', 'opwarmen', 'warm maken', 'opwarmsmaak'], ['vriezer', 'invriezen', 'vriezen', 'ontdooien', 'diepvries'], ['kartonsmaak', 'oude smaak', 'opwarmsmaak', 'ranzig', 'wof'],
    ['stoom', 'steamer', 'stomen', 'combi'], ['rook', 'roken', 'smoker', 'rookhout', 'hout'], ['mals', 'zacht', 'malsheid', 'collageen', 'gelatine'], ['droog', 'uitgedroogd', 'sappig', 'sappigheid', 'vochtverlies'],
    ['ribs', 'spareribs', 'sparerib'], ['pekelen', 'pekel', 'droog zouten'], ['stall', 'plateau'], ['witte saus', 'alabama'], ['injecteren', 'injectie', 'inspuiten'],
];
const STOP = new Set('de het een en of in op aan van voor met bij uit is zijn was wat waarom hoe welke wanneer moet kan mag ik je jij mijn wij we dit dat die deze er niet wel ook als dan na door naar om te over hoeveel wordt worden doet doe heeft heb meer minder beter goed veel weinig nog maar tussen dus zo waar wie gaat gebeurt helpt maakt geeft'.split(' '));

/** Elke term is één begrip: het woord zelf en daarachter, met een |, wat hetzelfde betekent. */
export interface Zoekopdracht { code: string | null; termen: string[] }

/** Wat er gezocht wordt: eerst een code, dan de woorden zelf en wat in de keuken hetzelfde heet. */
export function zoekopdracht(vraag: string): Zoekopdracht {
    const t = vraag.toLowerCase().normalize('NFC');
    const code = vraag.match(/\b(R\d{1,2}|D-[A-Z]+)\b/i)?.[1].toUpperCase().replace(/^R(\d)$/, 'R0$1') ?? null;
    const woorden = [...new Set(t.replace(/[^\p{L}\p{N}-]+/gu, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w) && w.toUpperCase() !== code))];
    const heel = ` ${t.replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    const past = (rij: string[], w: string) => rij.some((s) => s === w || (s.length > 4 && w.startsWith(s)) || (w.length > 5 && s.startsWith(w)));
    const los = woorden.map((w) => [w, ...SYNONIEMEN.filter((rij) => past(rij, w)).flat()]);
    // Een begrip van twee woorden ("oude smaak") telt als één extra begrip.
    const samen = SYNONIEMEN.flatMap((rij) => rij.filter((s) => s.includes(' ') && heel.includes(` ${s} `)).map((s) => [s, ...rij]));
    return { code, termen: [...los, ...samen].slice(0, 30).map((r) => [...new Set(r)].join('|')) };
}

/** De beste passages bij een vraag, het beste eerst. */
export async function zoekPassages(sb: SupabaseClient, orgId: string, vraag: string, max = 8): Promise<PassageMetBron[]> {
    const o = zoekopdracht(vraag);
    if (!o.code && o.termen.length === 0) return [];
    const { data, error } = await sb.rpc('chef_zoek', { p_org: orgId, p_code: o.code, p_termen: o.termen, p_max: max });
    if (error) throw new Error('Zoeken in de kennis lukte niet.');
    const ids = ((data ?? []) as { passage_id: string }[]).map((r) => r.passage_id);
    const gevonden = await laadPassages(sb, orgId, ids);
    return ids.flatMap((id) => gevonden.filter((p) => p.id === id));
}
