/**
 * Lijstmaker — het ochtendlijstje (zuiver, geen AI).
 *
 * Om 07:00 hooguit drie keuzes, elk A, B of C. Alleen kettingen in de modus
 * 'echt' die op jou wachten tellen mee; schaduwkettingen staan apart, ter
 * info, zonder melding. Wat niet in de drie past, blijft wachten en komt
 * morgen weer langs (doorgeschoven).
 *
 * Volgorde, vast:
 *   1. rood (plan.rood = true, bv. van de Onderhoud-kettingen)
 *   2. akkoordniveau 2 (los: per stuk, met bedrag of ontvanger)
 *   3. werk dat geld of tijd kost als het blijft liggen: drank, inkoop, deli
 *   4. twijfel (onbekende mail)
 *   5. de rest
 * Binnen een groep: wat het langst wacht eerst.
 *
 * De zinnen komen uit vaste sjablonen; geen AI nodig.
 */

import { afzenderOmTeOnthouden, ZELF } from './poortwachter';

export const MAX_KEUZES = 3;

export interface WachtendeKetting {
    id: string;
    soort: string;
    titel: string | null;
    modus: 'schaduw' | 'echt';
    akkoord_niveau: number;
    plan: Record<string, unknown>;
    created_at: string;
}

export interface Optie { letter: 'A' | 'B' | 'C'; tekst: string }
export interface Keuze { keten_id: string; positie: number; vraag: string; opties: Optie[] }

const TIJDWERK = new Set(['drank', 'inkoopbon', 'deli']);

export function prioriteit(k: WachtendeKetting): number {
    if (k.plan?.rood === true) return 1;
    if (k.akkoord_niveau >= 2) return 2;
    if (TIJDWERK.has(k.soort)) return 3;
    if (k.soort === 'twijfel') return 4;
    return 5;
}

const tekst = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const voorstelVan = (k: WachtendeKetting): string => tekst(k.plan?.voorstel) ?? 'geen';
const getal = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Eén vraag met drie opties, per soort ketting. */
export function zin(k: WachtendeKetting): { vraag: string; opties: Optie[] } {
    const p = k.plan ?? {};
    if (k.soort === 'drank') {
        const leverancier = tekst(p.leverancier) ?? 'drankleverancier';
        const delen = [`${getal(p.nieuw)} nieuw`, `${getal(p.bekend)} bekend`];
        if (getal(p.let_op) > 0) delen.push(`${getal(p.let_op)} let op`);
        return {
            vraag: `Levering ${leverancier}: ${delen.join(', ')}.`,
            opties: [
                { letter: 'A', tekst: 'Akkoord, ga door' },
                { letter: 'B', tekst: 'Eerst bekijken' },
                { letter: 'C', tekst: 'Later' },
            ],
        };
    }
    if (k.soort === 'twijfel') {
        const van = tekst(p.van_naam) ?? tekst(p.van_email) ?? 'onbekende afzender';
        const onderwerp = tekst(p.onderwerp);
        const naam = voorstelVan(k) === 'geen' ? null : tekst(p.voorstel_naam) ?? voorstelVan(k);
        return {
            vraag: `Telt deze afzender? ${van}${onderwerp ? ` stuurde "${onderwerp.slice(0, 60)}"` : ' stuurde een mail zonder onderwerp'}.`,
            opties: [
                { letter: 'A', tekst: naam ? `Ja, telt als ${naam.toLowerCase()}` : 'Ja, ik lees zijn mail zelf' },
                { letter: 'B', tekst: 'Nee, vraag er niet meer naar' },
                { letter: 'C', tekst: 'Later' },
            ],
        };
    }
    if (k.soort === 'publiceren') {
        return {
            vraag: tekst(k.titel) ?? 'Er staan bieren nog niet op de site.',
            opties: [
                { letter: 'A', tekst: 'Doe ik, vraag het over een week weer' },
                { letter: 'B', tekst: 'Laat maar, ze hoeven niet op de site' },
                { letter: 'C', tekst: 'Later' },
            ],
        };
    }
    return {
        vraag: tekst(k.titel) ?? 'Er wacht iets op je akkoord.',
        opties: [
            { letter: 'A', tekst: 'Akkoord' },
            { letter: 'B', tekst: 'Eerst bekijken' },
            { letter: 'C', tekst: 'Later' },
        ],
    };
}

/** Eén vraag per afzender: tien mails van dezelfde groothandel zijn samen één ja of nee. */
export const afzenderVan = (k: WachtendeKetting): string | null => (k.soort === 'twijfel' ? afzenderOmTeOnthouden(tekst(k.plan?.van_email)) : null);

export interface Lijst { keuzes: Keuze[]; doorgeschoven: string[]; schaduw: WachtendeKetting[] }

export function maakLijst(wachtend: WachtendeKetting[]): Lijst {
    const echt = wachtend.filter((k) => k.modus === 'echt');
    const schaduw = wachtend.filter((k) => k.modus !== 'echt');
    const gehad = new Set<string>();
    const gesorteerd = [...echt].sort((a, b) => prioriteit(a) - prioriteit(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).filter((k) => {
        const afzender = afzenderVan(k);
        if (!afzender) return true;
        return !gehad.has(afzender) && gehad.add(afzender);
    });
    const keuzes = gesorteerd.slice(0, MAX_KEUZES).map((k, i) => ({ keten_id: k.id, positie: i + 1, ...zin(k) }));
    return { keuzes, doorgeschoven: gesorteerd.slice(MAX_KEUZES).map((k) => k.id), schaduw };
}

/** De melding voor het lijstje. Een betalingsherinnering gaat voor. Nooit een naam, onderwerp of bedrag: dit staat op een vergrendeld scherm. null = zijn mail was niet te lezen. */
export function lijstMelding(l: Lijst, herinneringen: number | null = 0): { title: string; body: string } | null {
    if (herinneringen === null) return { title: 'Je mail was niet te lezen', body: 'Er kan een betalingsherinnering liggen. Tik om te kijken.' };
    if (herinneringen > 0) {
        const n = l.keuzes.length;
        return {
            title: herinneringen === 1 ? 'Er ligt een betalingsherinnering' : `Er liggen ${herinneringen} betalingsherinneringen`,
            body: n === 0 ? 'Tik om te kijken.' : `En ${n} ${n === 1 ? 'keuze' : 'keuzes'} voor jou. Tik om te kijken.`,
        };
    }
    if (l.keuzes.length === 0) return null;
    const n = l.keuzes.length;
    const door = l.doorgeschoven.length ? ` (${l.doorgeschoven.length} schuift door naar morgen)` : '';
    return {
        title: n === 1 ? 'Vandaag 1 keuze voor jou' : `Vandaag ${n} keuzes voor jou`,
        body: `Tik om te kijken.${door}`,
    };
}

/** Wat een keuze doet met de ketting. Zuiver: de server voert het uit. */
export interface Gevolg { ketting: 'klaar' | 'afgewezen' | 'blijft'; afzender?: { ketting: string } }

export function gevolgVan(k: WachtendeKetting, letter: 'A' | 'B' | 'C'): Gevolg {
    if (letter === 'C') return { ketting: 'blijft' };
    if (k.soort === 'twijfel') {
        /* Ja of nee wordt onthouden. Zonder passend voorstel blijft "ja" iets wat hij zelf leest; er start dan niets. */
        const voorstel = voorstelVan(k);
        return letter === 'A' ? { ketting: 'klaar', afzender: { ketting: voorstel === 'geen' ? ZELF : voorstel } } : { ketting: 'afgewezen', afzender: { ketting: 'negeren' } };
    }
    /* Afgewezen: pas weer een vraag als er een ander bier bij komt. */
    if (k.soort === 'publiceren') return { ketting: letter === 'A' ? 'klaar' : 'afgewezen' };
    return letter === 'A' ? { ketting: 'klaar' } : { ketting: 'blijft' };
}

export interface LeegBron {
    /** Is het lijstje van vandaag al gemaakt? */
    gemaakt: boolean;
    /** Staat onbekende mail op echt? */
    aan: boolean;
    /** Vandaag aangezet: de eerste vragen komen morgen. */
    netAan?: boolean;
    /** Vragen die op proef klaarliggen. */
    proef: number;
    /** Vragen die op echt staan maar vandaag niet meer op de lijst kwamen. */
    wacht: number;
    /** Waarom de post vannacht niet nagekeken is; null = dat ging goed. */
    fout: string | null;
}
/** Een leeg lijstje zegt waarom het leeg is. Alleen "er was niets" als dat ook echt zo is. */
export function waaromLeeg(b: LeegBron): string {
    if (b.fout) return `De post is niet goed nagekeken: ${b.fout} Het lijstje kan dus onterecht leeg zijn.`;
    if (!b.gemaakt) return 'Het lijstje van vandaag is er nog niet. Het komt elke ochtend na 07:00.';
    if (!b.aan) return b.proef > 0
        ? `Onbekende mail staat nog op proef. Er ${b.proef === 1 ? 'ligt 1 vraag' : `liggen ${b.proef} vragen`} van de proef. Die krijg je niet op je lijstje, ook later niet. Zet je onbekende mail hieronder aan, dan vraag ik vanaf de volgende ochtend naar nieuwe mail.`
        : 'Onbekende mail staat nog op proef. Daarom krijg je er geen vragen over.';
    if (b.wacht > 0) return `${b.wacht === 1 ? 'Er kwam na het maken van dit lijstje 1 vraag bij. Die staat' : `Er kwamen na het maken van dit lijstje ${b.wacht} vragen bij. Die staan`} morgen op je lijstje.`;
    if (b.netAan) return 'Onbekende mail staat sinds vandaag aan. De eerste vragen komen morgen na 07:00, als er dan nieuwe mail is.';
    return 'Er kwam geen mail van een onbekende afzender bij. Je hoeft niets te kiezen.';
}
