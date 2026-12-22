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
        const voorstel = tekst(p.voorstel) ?? 'geen';
        const naam = tekst(p.voorstel_naam) ?? voorstel;
        const kop = `Onbekende mail van ${van}${onderwerp ? `: "${onderwerp.slice(0, 60)}"` : ''}.`;
        return voorstel === 'geen'
            ? {
                vraag: `${kop} Voorstel: negeren.`,
                opties: [
                    { letter: 'A', tekst: 'Negeer deze afzender voortaan' },
                    { letter: 'B', tekst: 'Zelf bekijken' },
                    { letter: 'C', tekst: 'Later' },
                ],
            }
            : {
                vraag: `${kop} Voorstel: ${naam}.`,
                opties: [
                    { letter: 'A', tekst: `Ja, ${naam.toLowerCase()}` },
                    { letter: 'B', tekst: 'Nee, negeer deze afzender' },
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

export interface Lijst { keuzes: Keuze[]; doorgeschoven: string[]; schaduw: WachtendeKetting[] }

export function maakLijst(wachtend: WachtendeKetting[]): Lijst {
    const echt = wachtend.filter((k) => k.modus === 'echt');
    const schaduw = wachtend.filter((k) => k.modus !== 'echt');
    const gesorteerd = [...echt].sort((a, b) => prioriteit(a) - prioriteit(b) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const keuzes = gesorteerd.slice(0, MAX_KEUZES).map((k, i) => ({ keten_id: k.id, positie: i + 1, ...zin(k) }));
    return { keuzes, doorgeschoven: gesorteerd.slice(MAX_KEUZES).map((k) => k.id), schaduw };
}

/** De pushmelding voor het lijstje. */
export function lijstMelding(l: Lijst): { title: string; body: string } | null {
    if (l.keuzes.length === 0) return null;
    const n = l.keuzes.length;
    const door = l.doorgeschoven.length ? ` (${l.doorgeschoven.length} schuift door naar morgen)` : '';
    return {
        title: n === 1 ? 'Vandaag 1 keuze voor jou' : `Vandaag ${n} keuzes voor jou`,
        body: `${l.keuzes[0].vraag}${n > 1 ? ` +${n - 1}` : ''}${door}`.slice(0, 180),
    };
}

/** Wat een keuze doet met de ketting. Zuiver: de server voert het uit. */
export interface Gevolg { ketting: 'klaar' | 'afgewezen' | 'blijft'; afzender?: { ketting: string } }

export function gevolgVan(k: WachtendeKetting, letter: 'A' | 'B' | 'C'): Gevolg {
    if (letter === 'C') return { ketting: 'blijft' };
    if (k.soort === 'twijfel') {
        const voorstel = tekst(k.plan?.voorstel) ?? 'geen';
        if (letter === 'A') return voorstel === 'geen'
            ? { ketting: 'klaar', afzender: { ketting: 'negeren' } }
            : { ketting: 'klaar', afzender: { ketting: voorstel } };
        /* B: bij "geen" kijk je zelf in de mailbox (geen regel), anders voortaan negeren. */
        return voorstel === 'geen' ? { ketting: 'klaar' } : { ketting: 'afgewezen', afzender: { ketting: 'negeren' } };
    }
    return letter === 'A' ? { ketting: 'klaar' } : { ketting: 'blijft' };
}
