/**
 * De keuring van geschreven tekst, voor alle schrijftaken van onderdeel 3.
 * Zuiver. De AI schrijft; de software keurt. Een getal telt alleen als het in
 * de feiten staat. Er gaat niets de deur uit: elke tekst blijft een concept.
 */
import { tekstFouten } from '../paspoort/agents';
import { aantalWoorden, leesJson } from './aitaak';

export const PRIJS = /€|\beuro'?s?\b|\bEUR\b|\bprijs\w*|\bkost\b|\bkosten\b|\bgratis\b|\bkorting\w*|\bper persoon\b|\d+,\d{2}\b|\d+,-/i;
export const BELOFTE = /\b(garander\w*|gegarandeerd|garantie|belofte|beloven|beloof\w*|zeker weten|staat vast|vastgelegd|is gereserveerd|zijn beschikbaar|is beschikbaar|kunnen we zeker|dat komt goed|altijd|nooit)\b/i;
const GEZOND = /\b(gezond\w*|vitamin\w*|goed voor (je|uw|de)|caloriearm|geneeskrachtig|verantwoord)\b/i;
export const OPENINGSTIJD = /\b(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|geopend|open van|openingstijd\w*)\b/i;

/** Getallen en tijden zoals een Nederlander ze schrijft: 1.500 = 1500, 9,50 = 9.5, 13:00 blijft een tijd. */
export function getallenIn(t: string): string[] {
    const uit: string[] = [];
    const rest = t.replace(/\b\d{1,2}:\d{2}\b/g, (m) => { uit.push(m.padStart(5, '0')); return ' '; });
    for (const m of rest.matchAll(/\d{1,3}(?:\.\d{3})+(?:,\d+)?(?!\d)|\d+(?:[.,]\d+)?/g)) uit.push(String(Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(m[0]) ? m[0].replaceAll('.', '').replace(',', '.') : m[0].replace(',', '.'))));
    return uit;
}
export const vreemdeGetallen = (tekst: string, feiten: string[]) => { const ok = new Set(getallenIn(feiten.join(' \n '))); return [...new Set(getallenIn(tekst).filter((g) => !ok.has(g)))]; };

export interface Schrijfregels { feiten: string[]; maxWoorden: number; geenPrijs?: boolean; geenBelofte?: boolean; geenOpeningstijd?: boolean; /** De huisregels voor posts, site en winkel. */ huisstijl?: boolean; moetErin?: string[] }
export function keurTekst(tekst: string, r: Schrijfregels): string[] {
    const p: string[] = [], bron = r.feiten.join(' ').toLowerCase();
    if (!tekst.trim()) return ['geen tekst gekregen'];
    const w = aantalWoorden(tekst);
    if (w > r.maxWoorden) p.push(`${w} woorden, hooguit ${r.maxWoorden}`);
    if (r.geenPrijs) { const m = tekst.match(PRIJS); if (m) p.push(`noemt een prijs ("${m[0]}")`); }
    if (r.geenBelofte) { const m = tekst.match(BELOFTE); if (m && !bron.includes(m[0].toLowerCase())) p.push(`doet een belofte ("${m[0]}")`); }
    if (r.geenOpeningstijd && OPENINGSTIJD.test(tekst)) p.push('noemt een dag of openingstijd');
    if (r.huisstijl) { const f = tekstFouten(tekst); if (f.length) p.push(`woorden die niet mogen: ${f.join(', ')}`); if (GEZOND.test(tekst)) p.push('claim over gezondheid'); }
    if (/untappd/i.test(tekst) && !r.huisstijl) p.push('noemt Untappd');
    for (const g of vreemdeGetallen(tekst, r.feiten)) p.push(`het getal ${g} staat niet in de feiten`);
    for (const m of r.moetErin ?? []) if (!tekst.toLowerCase().includes(m.toLowerCase())) p.push(`"${m}" ontbreekt`);
    return p;
}
export const tekstUit = (antwoord: string | null, veld = 'tekst'): string => { const t = antwoord ? leesJson(antwoord)?.[veld] : null; return typeof t === 'string' ? t.trim() : ''; };
