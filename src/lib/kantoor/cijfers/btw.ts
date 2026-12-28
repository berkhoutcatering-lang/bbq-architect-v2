/**
 * De btw van het kwartaal: hoe ver is hij en wat verandert het bedrag nog.
 * Puur; de bedragen komen uit computeBtwAangifte, dezelfde berekening als het
 * Boekhouder-scherm. Indienen doet Mathijs zelf bij de Belastingdienst.
 */
import { currentQuarterPeriod, type BtwAangiftePeriod, type BtwAangifteRubrieken } from '@/lib/financeAnalytics';
import { formatEur } from '@/lib/format';
import { ruimteHref } from '@/lib/kantoor/ruimtes';
import type { HalTaak } from '@/lib/kantoor/voordeur';
import { dagenTussen } from '@/lib/kantoor/week/week';

export const BTW_SCHERM = '/geld/boekhouder?tab=afsluiten';
/** Bonnen één voor één nakijken, met de foto of pdf ernaast. */
export const NAKIJK_SCHERM = '/geld/boekhouder/nakijken';
/** In de laatste week mag hij ook op een drukke winkeldag op de voordeur staan. */
const HAAST_DAGEN = 7;
const RANG = ['', 'eerste', 'tweede', 'derde', 'vierde'];
const DATUM = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', day: 'numeric', month: 'long' });
export const dagMaand = (dag: string) => DATUM.format(new Date(`${dag}T12:00:00Z`));

/** Het kwartaal dat nu loopt of dat nog aangegeven moet worden. */
export const btwKwartaal = (vandaag: string): BtwAangiftePeriod => currentQuarterPeriod(new Date(`${vandaag}T12:00:00`));

export interface BtwPunt { id: 'kassa' | 'datum' | 'bonnen' | 'tarief' | 'kassabon' | 'concepten'; titel: string; zin: string; href: string }
export interface BtwStand {
    naam: string; van: string; tot: string; deadline: string; dagenOver: number;
    fase: 'loopt' | 'klaarzetten' | 'vastgezet';
    verschuldigdCents: number; voorbelastingCents: number;
    /** Positief = betalen, negatief = terugkrijgen. */
    saldoCents: number;
    /** Wat het bedrag nog verandert. */
    punten: BtwPunt[];
}
/** `zonderDatum` = bonnen zonder datum: die vallen in geen enkel kwartaal. `kassabonVragen` = facturen met een kassabon die nagekeken moeten worden. */
export interface BtwBron { zonderDatum: number; concepten: number; kassaFout: string | null; kassabonVragen: string[]; vastgezet: boolean }

const cent = (eur: number) => Math.round(eur * 100);
const bonnen = (n: number) => `${n} ${n === 1 ? 'bon' : 'bonnen'}`;

export function btwStand(k: BtwAangiftePeriod, r: BtwAangifteRubrieken, bron: BtwBron, vandaag: string): BtwStand {
    const punten: BtwPunt[] = [];
    const n = r.voorbelasting_onbevestigd_count;
    if (bron.kassaFout) punten.push({ id: 'kassa', titel: 'De kassa was niet te lezen', zin: 'De omzet is dus te laag. Kijk later nog eens.', href: BTW_SCHERM });
    if (bron.zonderDatum) punten.push({ id: 'datum', titel: `${bonnen(bron.zonderDatum)} zonder datum`, zin: 'Zonder datum telt een bon in geen enkel kwartaal mee.', href: `${NAKIJK_SCHERM}?k=geen` });
    if (n) punten.push({ id: 'bonnen', titel: `${bonnen(n)} nog bevestigen`, zin: `${formatEur(r.voorbelasting_onbevestigd)} btw krijg je pas terug als je zegt dat het klopt.`, href: `${NAKIJK_SCHERM}?k=${k.year}-${k.quarter}` });
    if (r.gaten.length) punten.push({ id: 'tarief', titel: `${r.gaten.length} ${r.gaten.length === 1 ? 'regel' : 'regels'} zonder btw-tarief`, zin: `${formatEur(r.gaten_bedrag)} omzet telt nog niet mee.`, href: BTW_SCHERM });
    const los = bron.kassabonVragen.length;
    if (los) punten.push({ id: 'kassabon', titel: `${los} ${los === 1 ? 'factuur' : 'facturen'} met een kassabon nakijken`, zin: `${bron.kassabonVragen.join('; ')}.`, href: '/facturen' });
    if (bron.concepten) punten.push({ id: 'concepten', titel: bron.concepten === 1 ? '1 factuur is nog een concept' : `${bron.concepten} facturen zijn nog een concept`, zin: 'Die tellen mee zodra je ze verstuurt.', href: '/facturen' });
    return {
        naam: `${RANG[k.quarter]} kwartaal ${k.year}`, van: k.start_date, tot: k.end_date, deadline: k.deadline, dagenOver: dagenTussen(vandaag, k.deadline),
        fase: bron.vastgezet ? 'vastgezet' : vandaag <= k.end_date ? 'loopt' : 'klaarzetten',
        verschuldigdCents: cent(r.rubriek_5a), voorbelastingCents: cent(r.rubriek_5b), saldoCents: cent(r.saldo),
        punten: bron.vastgezet ? [] : punten,
    };
}

/** Eén regel op de voordeur, van het einde van het kwartaal tot de uiterste dag. Vastzetten haalt hem weg. */
export function btwTaak(vandaag: string, vastgezet: boolean): HalTaak | null {
    const k = btwKwartaal(vandaag), over = dagenTussen(vandaag, k.deadline);
    if (vastgezet || vandaag <= k.end_date || over < 0) return null;
    const haast = over <= HAAST_DAGEN;
    return {
        id: `btw-${k.year}-${k.quarter}`, titel: `Btw ${RANG[k.quarter]} kwartaal klaarzetten`,
        onder: !haast ? `Uiterlijk ${dagMaand(k.deadline)} indienen` : over === 0 ? 'Vandaag is de laatste dag' : `Nog ${over} ${over === 1 ? 'dag' : 'dagen'}, uiterlijk ${dagMaand(k.deadline)}`,
        waar: 'Cijfers', plaatje: 'boek', actie: 'Bekijk', href: ruimteHref('cijfers'), ruimte: 'cijfers', rand: haast ? null : 'Btw', tijd: '',
    };
}
