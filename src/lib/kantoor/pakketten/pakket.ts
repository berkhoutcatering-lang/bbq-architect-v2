import { z } from 'zod';
import { formatEur } from '@/lib/format';
import { vandaagISO, type BijsturingContract } from '@/lib/websiteBijsturing';

export interface Product { id: string; naam: string; eenheid: 'gram' | 'stuk'; vrij: number | null; prijsPer?: number | null; winkelCent?: number | null }
export interface Bron { producten: Product[]; gelezen: number }

const kort = z.string().max(80).regex(/^[^\r\n]*$/);
const invoer = z.string().max(12);
const regel = z.object({ id: z.string().max(60), eenheid: z.enum(['gram', 'stuk']), per: invoer, apart: invoer, klantnaam: kort.optional() }).strict();
const venster = z.object({ dag: invoer, van: invoer, tot: invoer, aantal: invoer }).strict();
const schema = z.object({
    versie: z.literal(1), titel: kort, zin: z.string().max(160), prijs: invoer, keuken: invoer,
    regels: z.array(regel).max(20), sluit: invoer, tijd: invoer, afhalen: z.array(venster).min(1).max(2),
}).strict();
export type Pakket = z.infer<typeof schema>;

export function leesOpzet(tekst: string): Pakket | null {
    if (tekst.length > 20000) return null;
    try {
        const r = schema.safeParse(JSON.parse(tekst));
        return r.success ? r.data : null;
    } catch { return null; }
}

function geldig(dag: string) {
    if (!/^20\d\d-\d\d-\d\d$/.test(dag)) return false;
    const d = new Date(dag + 'T12:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === dag;
}
export function plus(dag: string, dagen: number) {
    if (!geldig(dag)) return '';
    const d = new Date(dag + 'T12:00Z');
    d.setUTCDate(d.getUTCDate() + dagen);
    return d.toISOString().slice(0, 10);
}
const dagtekst = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
export function datum(d: string) { return geldig(d) ? dagtekst.format(new Date(d + 'T12:00Z')) : 'Kies een dag'; }

export function nieuw(vandaag: string): Pakket {
    const dag = new Date(vandaag + 'T12:00Z').getUTCDay();
    const maandag = plus(vandaag, 7 - (dag + 6) % 7);
    return {
        versie: 1, titel: '', zin: '', prijs: '', keuken: '', regels: [], sluit: plus(maandag, 2), tijd: '13:00',
        afhalen: [
            { dag: plus(maandag, 4), van: '15:00', tot: '19:00', aantal: '' },
            { dag: plus(maandag, 5), van: '10:00', tot: '14:00', aantal: '' },
        ],
    };
}

/** Zelfde weekdag en volgnummer als de eerste afhaaldag, zo nodig de laatste van de maand. */
export function maandafstand(dag: string) {
    if (!geldig(dag)) return null;
    const d = new Date(dag + 'T12:00Z');
    const volgende = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12));
    const maand = volgende.getUTCMonth();
    const plaats = Math.floor((d.getUTCDate() - 1) / 7);
    volgende.setUTCDate(1 + (d.getUTCDay() - volgende.getUTCDay() + 7) % 7 + 7 * plaats);
    if (volgende.getUTCMonth() !== maand) volgende.setUTCDate(volgende.getUTCDate() - 7);
    return (+volgende - +d) / 86400000;
}

/** Schuif alle momenten even ver. Controleer de nieuwe capaciteit opnieuw. */
export function herhaal(p: Pakket, periode: 7 | 14 | 28 | 'maand'): Pakket {
    const dagen = periode === 'maand' ? maandafstand(p.afhalen[0].dag) : periode;
    if (dagen == null) return p;
    return { ...p, sluit: plus(p.sluit, dagen), keuken: '',
        afhalen: p.afhalen.map(a => ({ ...a, dag: plus(a.dag, dagen), aantal: '' })) };
}
export function getal(s: string) { return /^\d{1,7}$/.test(s) ? Number(s) : NaN; }
export function euro(s: string) {
    if (!/^\d{1,4}([.,]\d{1,2})?$/.test(s)) return NaN;
    const [heel, fractie = ''] = s.split(/[.,]/);
    return Number(heel) * 100 + Number(fractie.padEnd(2, '0'));
}
export function maat(n: number, soort: Product['eenheid']) {
    return n.toLocaleString('nl-NL') + (soort === 'gram' ? ' g' : n === 1 ? ' stuk' : ' stuks');
}
const tijdOK = (s: string) => /^(?:0[6-9]|1\d|2[0-2]):[0-5]\d$/.test(s);
export const MAX_LEEFTIJD = 5 * 60 * 1000;

export function bereken(p: Pakket, bron: Bron, nu: Date, link='') {
    const fouten: string[] = [];
    const vandaag = vandaagISO(nu);
    const prijs = euro(p.prijs), keuken = getal(p.keuken);
    const gekozen = new Set<string>();
    const onderdelen = p.regels.map(r => {
        const product = bron.producten.find(x => x.id === r.id);
        const per = getal(r.per), apart = getal(r.apart);
        if (!product || product.eenheid !== r.eenheid) {
            fouten.push('Een product is vervallen of heeft een andere eenheid. Kies het opnieuw.');
            return null;
        }
        if (gekozen.has(r.id)) fouten.push('Gebruik ' + product.naam + ' één keer en tel de hoeveelheden op.');
        gekozen.add(r.id);
        if (!(per > 0) || !(apart >= 0)) {
            fouten.push('Controleer hoeveelheid en winkelbuffer voor ' + product.naam + '.');
            return null;
        }
        const vrij = product.vrij;
        if (vrij == null || !Number.isSafeInteger(vrij)) {
            fouten.push('Geen betrouwbare vrije voorraad voor ' + product.naam + '. Controleer de telling.');
            return null;
        }
        const sets = Math.max(0, Math.floor((vrij - apart) / per));
        return { ...product, vrij, per, apart, sets, klantnaam: r.klantnaam?.trim() || product.naam };
    }).filter(x => x !== null);
    if (!p.regels.length) fouten.push('Kies minstens één product.');
    if (!p.titel.trim() || !(prijs > 0)) fouten.push('Vul de pakketnaam en een positieve prijs in.');
    if (!(keuken > 0)) fouten.push('Vul in hoeveel pakketten je kunt maken.');
    // Alleen winkeluren, buiten de dubbele en overgeslagen uren in Amsterdam.
    if (!geldig(p.sluit) || p.sluit <= vandaag || !tijdOK(p.tijd))
        fouten.push('Kies een sluiting vanaf morgen, tussen 06.00 en 22.59 uur.');
    const totaal = p.afhalen.reduce((n, a) => n + getal(a.aantal), 0);
    for (const [i, a] of p.afhalen.entries()) {
        if (!geldig(a.dag) || !tijdOK(a.van) || !tijdOK(a.tot) || a.van >= a.tot ||
            a.dag + a.van <= p.sluit + p.tijd || (i > 0 && a.dag + a.van < p.afhalen[i-1].dag + p.afhalen[i-1].tot))
            fouten.push('Controleer afhaalmoment ' + (i + 1) + '. Kies een tijd na sluiting, zonder overlap, tussen 06.00 en 22.59 uur.');
        if (!(getal(a.aantal) > 0)) fouten.push('Vul een positief aantal pakketten in bij afhaalmoment ' + (i + 1) + '.');
    }
    const voorraad = onderdelen.length && onderdelen.length === p.regels.length && gekozen.size === p.regels.length
        ? Math.min(...onderdelen.map(o => o.sets)) : null;
    const grens = voorraad != null && keuken >= 0 ? Math.min(voorraad, keuken) : null;
    const beperkt = onderdelen.filter(o => o.sets === grens).map(o => o.naam);
    if (grens === keuken) beperkt.push('keuken');
    if (grens != null && totaal > grens) fouten.push('Verlaag de afhaalaantallen samen met ' + (totaal - grens) + '.');
    const verlopen = !Number.isFinite(bron.gelezen) || +nu < bron.gelezen || +nu - bron.gelezen >= MAX_LEEFTIJD;
    if (verlopen) fouten.unshift('Ververs de voorraad om de concepten opnieuw te bekijken.');
    const inhoud = onderdelen.map(o => (o.eenheid === 'gram' ? maat(o.per, o.eenheid) : o.per + ' ×') + ' ' + o.klantnaam).join(', ');
    const afhalen = p.afhalen.map(a => datum(a.dag) + ' van ' + a.van + ' tot ' + a.tot + ' uur').join(' of ');
    const basis = { fouten, onderdelen, totaal, voorraad, grens, beperkt, verlopen, prijs };
    if (fouten.length) return { ...basis, concept: null };

    const titel = p.titel.trim(), inleiding = p.zin.trim();
    const geld = formatEur(prijs / 100);
    const info = 'Afhalen in Schoonoord op ' + afhalen + '.';
    const deadline = 'Reserveer vóór ' + datum(p.sluit) + ' om ' + p.tijd + ' uur.' + (link?'\nOnline reserveren via '+link:'');
    const tijden = p.afhalen.map(a => datum(a.dag) + ' ' + a.van + '–' + a.tot).join(' of ');
    const tekst = [inleiding, inhoud + '.', geld + ' per pakket.', 'Afhalen in Schoonoord op ' + tijden + '.',
        'Reserveer vóór ' + datum(p.sluit) + ' om ' + p.tijd + ' uur.'].filter(Boolean).join(' ');
    // De website gebruikt hele dagen. Stop uiterlijk de avond vóór de sluiting.
    // De online variant toont tijden en prijs in het reserveringsformulier.
    const intro = [inleiding, inhoud + '.'].filter(Boolean).join(' ');
    const web: BijsturingContract['weekaanbod'] = tekst.length <= 400
        ? { van: vandaag, tot: plus(p.sluit, -1), titel, tekst, producten: [] } : null;
    const mail = [
        'Onderwerp · ' + titel + ' bij Hop & Bites', 'Hoi,', inleiding || 'Ik heb een pakket voor je samengesteld.',
        'In dit pakket zit het volgende.\n' + inhoud + '.', 'Een pakket kost ' + geld + '. ' + info, deadline, 'Groet,\nMathijs · Hop & Bites',
    ].join('\n\n');
    const kaart = [titel, geld + ' per pakket', inhoud, info, deadline].join('\n\n');
    const post = [inleiding || 'Wat zetten we op tafel?', titel + ' · ' + geld, inhoud, info, deadline, '— Mathijs'].join('\n\n');
    const samen = 'Samen · ' + totaal + ' pakketten\n' + onderdelen.map(o => o.naam + ' · ' + maat(o.per * totaal, o.eenheid)).join('\n');
    const keukenplan = p.afhalen.map(a => [datum(a.dag) + ' · ' + a.van + '–' + a.tot + ' · ' + a.aantal + ' pakketten',
        ...onderdelen.map(o => o.naam + ' · ' + maat(o.per * getal(a.aantal), o.eenheid))].join('\n')).concat(samen).join('\n\n');
    const controle = 'Intern concept. De website toont het weekpakket pas na afzonderlijke goedkeuring door de beheerder. Controleer voorraad, verpakking, openingstijden, reserveringsroute, ingrediënten, allergenen en foto. Mail alleen na controle van toestemming voor specials, afmelding en afzender.';
    const dossier = [controle, 'Keukenraming · geen bestellingen\n' + keukenplan,
        web ? 'Website · ' + web.van + ' t/m ' + web.tot + '\n' + titel + '\n' + web.tekst : 'Website · eerst inkorten\n' + titel + '\n' + tekst,
        'Winkelkaart\n' + kaart, 'Nieuwsbrief · specials\n' + mail, 'Sociale media\n' + post].join('\n\n──────────\n\n');
    return { ...basis, concept: { web, intro, tekst, kaart, mail, post, keukenplan, controle, dossier } };
}
