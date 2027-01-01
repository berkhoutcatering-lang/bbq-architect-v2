/**
 * Van producten en receptuur naar het etiket. Alleen optellen, niets raden:
 * mist er één product of is een kaart niet bevestigd, dan is het etiket niet
 * compleet en zegt de uitkomst welk product dat is.
 *
 *   productkaart (ingekocht)  →  regel in een receptuur  →  etiket
 *   receptuur (zelfgemaakt)   →  regel in een receptuur  →  etiket
 */
import { allergeenInWoord, allergenenTekst, gedektDoor, markeer, ordenAllergenen, nietInTekst, sporenTekst } from './allergenen';
import { MAX_INGREDIENTEN_TEKENS, leesIngredienten } from '@/lib/winkel/opGewicht';

/** Een ingekocht product met wat er op de verpakking staat. */
export interface Productkaart {
    id: string;
    naam: string;
    /** Zo heet het op jouw etiket: "honing-mosterdsaus" in plaats van de artikelnaam met inhoud. */
    etiketnaam: string;
    /** Zoals op de verpakking. Leeg = één ingrediënt: de naam zelf. */
    ingredienten: string | null;
    bevat: string[];
    kan_bevatten: string[];
    bevestigd: boolean;
}

/** Eén regel in een receptuur: een product, een eigen receptuur, of alleen nog een naam. */
export interface Onderdeel {
    naam: string;
    gram: number | null;
    kaart_id: string | null;
    component_id: number | null;
}

export interface Receptuur {
    naam: string;
    onderdelen: Onderdeel[];
}

export interface Bronnen {
    kaarten: ReadonlyMap<string, Productkaart>;
    /** Je eigen recepturen (bouwstenen), op nummer. */
    recepturen: ReadonlyMap<number, Receptuur>;
}

export interface Mist {
    /** Het product waar het om gaat. */
    naam: string;
    waarom: 'geen_product' | 'niet_bevestigd' | 'geen_receptuur' | 'kring';
    /** In welke eigen receptuur het zit, als het niet rechtstreeks in dit product zit. */
    via: string | null;
    kaart_id: string | null;
    component_id: number | null;
}

export interface EtiketUitkomst {
    /** Alles bekend en bevestigd. Alleen dan mag het naar het etiket. */
    compleet: boolean;
    mist: Mist[];
    /** Wat er zeker in zit, ook als het etiket nog niet compleet is. */
    bevat: string[];
    kanBevatten: string[];
    /** Waar elk allergeen vandaan komt: melk ← honing-mosterdsaus. */
    herkomst: { allergeen: string; uit: string[] }[];
    /** De ingrediëntenlijst met de allergenen tussen sterretjes. */
    ingredienten: string[];
    /** Past de lijst niet op de sticker, dan gaan alleen de allergenen erop. */
    teLang: boolean;
    tekens: number;
    /** Precies wat er in het product komt te staan. */
    etiket: { ingredienten: string[]; allergenen: string[] };
}

const MAX_DIEPTE = 8;

/** Grootste eerst als elk gewicht bekend is; anders de volgorde van de eigenaar. */
export function opGewicht<T extends { gram: number | null }>(regels: readonly T[]): T[] {
    if (!regels.every((r) => r.gram != null && r.gram > 0)) return [...regels];
    return [...regels].map((r, i) => ({ r, i })).sort((a, b) => b.r.gram! - a.r.gram! || a.i - b.i).map((x) => x.r);
}

/**
 * tekst  = als onderdeel tussen andere: "honing-mosterdsaus (water, *mosterd*)".
 * regels = als het hele product hieruit bestaat: "water", "*mosterd*". De naam
 *          staat dan al boven aan de sticker.
 */
interface Deel { tekst: string; regels: string[]; mist: Mist[]; bevat: { woord: string; uit: string }[]; kan: { woord: string; uit: string }[] }

function leesOnderdelen(onderdelen: readonly Onderdeel[], bronnen: Bronnen, via: string | null, pad: readonly number[]): Deel[] {
    return opGewicht(onderdelen).map((o): Deel => {
        const mis = (waarom: Mist['waarom'], naam = o.naam): Deel => ({
            tekst: naam, regels: [naam], mist: [{ naam, waarom, via, kaart_id: o.kaart_id, component_id: o.component_id }], bevat: [], kan: [],
        });
        if (o.component_id != null) {
            const r = bronnen.recepturen.get(o.component_id);
            if (!r || r.onderdelen.length === 0) return mis('geen_receptuur', r?.naam ?? o.naam);
            if (pad.includes(o.component_id) || pad.length >= MAX_DIEPTE) return mis('kring', r.naam);
            const delen = leesOnderdelen(r.onderdelen, bronnen, r.naam, [...pad, o.component_id]);
            return {
                tekst: `${r.naam.toLowerCase()} (${delen.map((d) => d.tekst).join(', ')})`, regels: samen(delen),
                mist: delen.flatMap((d) => d.mist), bevat: delen.flatMap((d) => d.bevat), kan: delen.flatMap((d) => d.kan),
            };
        }
        const k = o.kaart_id ? bronnen.kaarten.get(o.kaart_id) : undefined;
        if (!k) return mis('geen_product');
        const lijst = k.ingredienten?.trim();
        const naam = k.etiketnaam.trim() || k.naam;
        /* Noemt de tekst een allergeen niet bij naam (worcestersaus met vis), dan zetten we het erachter: het hoort leesbaar op de sticker. */
        const erbij = (tekst: string) => {
            const stil = nietInTekst(tekst, k.bevat);
            const woorden = allergenenTekst(k.bevat.filter((w) => stil.some((g) => gedektDoor(w, [g])))).join(', ');
            return woorden && `bevat: ${woorden}`;
        };
        const binnen = [lijst, erbij(`${naam} ${lijst ?? ''}`)].filter(Boolean).join('; ');
        /* Hier telt de naam niet mee: die staat niet in de lijst. */
        const los = [lijst || naam, erbij(lijst || naam)].filter(Boolean).join(', ');
        return {
            tekst: markeer(binnen ? `${naam} (${binnen})` : naam, k.bevat), regels: leesIngredienten(markeer(los, k.bevat)),
            mist: k.bevestigd ? [] : [{ naam: k.naam, waarom: 'niet_bevestigd', via, kaart_id: k.id, component_id: null }],
            /* Ook van een kaart die nog niet bevestigd is: liever te vroeg gewaarschuwd dan te laat. */
            bevat: k.bevat.map((woord) => ({ woord, uit: naam })),
            kan: k.kan_bevatten.map((woord) => ({ woord, uit: naam })),
        };
    });
}

/** Bestaat het uit maar één ding, dan is het dat ding: kant-en-klare salade, of je eigen saus in een potje. */
const samen = (delen: readonly Deel[]) => (delen.length === 1 ? delen[0]!.regels : delen.map((d) => d.tekst));

export function berekenEtiket(onderdelen: readonly Onderdeel[], bronnen: Bronnen, zelf: number | null = null): EtiketUitkomst {
    const delen = leesOnderdelen(onderdelen, bronnen, null, zelf == null ? [] : [zelf]);
    const gezien = new Set<string>();
    const mist = delen.flatMap((d) => d.mist).filter((m) => {
        const sleutel = `${m.waarom}:${m.kaart_id ?? m.component_id ?? m.naam}`;
        return gezien.has(sleutel) ? false : (gezien.add(sleutel), true);
    });
    const bevat = ordenAllergenen(delen.flatMap((d) => d.bevat.map((b) => b.woord)));
    /* Zit het er zeker in, dan hoeft "kan sporen van" er niet meer bij. */
    const kanBevatten = ordenAllergenen(delen.flatMap((d) => d.kan.map((b) => b.woord))).filter((w) => !gedektDoor(w, bevat));
    const herkomst = bevat.map((allergeen) => ({
        allergeen, uit: [...new Set(delen.flatMap((d) => d.bevat).filter((b) => b.woord === allergeen).map((b) => b.uit))],
    }));
    const sporen = sporenTekst(kanBevatten);
    const ingredienten = [...samen(delen), ...(delen.length && sporen ? [sporen] : [])];
    const tekens = ingredienten.join(', ').length;
    const teLang = tekens > MAX_INGREDIENTEN_TEKENS;
    const compleet = onderdelen.length > 0 && mist.length === 0;
    const woorden = [...allergenenTekst(bevat), ...(sporen ? [sporen] : [])];
    return {
        compleet, mist, bevat, kanBevatten, herkomst, ingredienten, teLang, tekens,
        etiket: {
            ingredienten: teLang ? [] : ingredienten,
            /* "geen" mag alleen als alles nagekeken is; anders blijft het leeg. */
            allergenen: woorden.length ? woorden : compleet ? ['geen'] : [],
        },
    };
}

/* ── Hoe staat het etiket ervoor? ────────────────────────────────────────── */

export type EtiketStand = 'geen_receptuur' | 'hand' | 'mist' | 'klaar' | 'klopt' | 'anders' | 'fout';

const gelijk = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * geen_receptuur = er staat nog niets op en je koos nog niets.
 * hand  = je koos nog niets, maar er staat al iets op dat je zelf invulde.
 * fout  = op het etiket mist een allergeen dat er volgens je producten in zit.
 * anders = je vulde het etiket zelf anders in, maar er mist geen allergeen.
 */
export function etiketStand(
    onderdelen: readonly Onderdeel[], u: EtiketUitkomst, nu: { ingredienten: readonly string[]; allergenen: readonly string[] },
): { stand: EtiketStand; ontbreekt: string[] } {
    const leeg = nu.ingredienten.length === 0 && nu.allergenen.length === 0;
    /* Met een ingrediëntenlijst drukt de kassa alleen die af, niet de regel "Bevat:". */
    const zichtbaar = nu.ingredienten.length ? gemarkeerdeWoorden(nu.ingredienten.join(', ')) : nu.allergenen.join(', ').toLowerCase();
    const ontbreekt = leeg ? [] : allergenenTekst(u.bevat).filter((a) => !staatErop(a, zichtbaar));
    if (onderdelen.length === 0) return { stand: leeg ? 'geen_receptuur' : 'hand', ontbreekt: [] };
    if (ontbreekt.length) return { stand: 'fout', ontbreekt };
    if (!u.compleet) return { stand: 'mist', ontbreekt: [] };
    if (gelijk(nu.ingredienten, u.etiket.ingredienten) && gelijk(nu.allergenen, u.etiket.allergenen)) return { stand: 'klopt', ontbreekt: [] };
    return { stand: leeg ? 'klaar' : 'anders', ontbreekt: [] };
}

function gemarkeerdeWoorden(tekst: string): string {
    return [...tekst.matchAll(/\*([^*]+)\*/g)].map((m) => m[1]!.toLowerCase()).join(', ');
}

function staatErop(allergeen: string, zichtbaar: string): boolean {
    /* "kan sporen van melk bevatten" is minder dan "bevat melk". */
    const zeker = zichtbaar.replace(/kan [^,]*bevatten/g, '');
    return ordenAllergenen([allergeen.split(' (')[0]!]).every((g) => gedektDoor(g, woordenIn(zeker)));
}

function woordenIn(tekst: string): string[] {
    return tekst.split(/[^\p{L}\p{N}'’-]+/u).map((w) => allergeenInWoord(w)).filter((w): w is string => w != null);
}

/** Zou deze regel een receptuur in zichzelf zetten? */
export function maaktKring(component: number, onderdelen: readonly Onderdeel[], recepturen: Bronnen['recepturen']): boolean {
    const bezocht = new Set<number>();
    const loop = (l: readonly Onderdeel[]): boolean => l.some((o) => {
        if (o.component_id == null) return false;
        if (o.component_id === component) return true;
        if (bezocht.has(o.component_id)) return false;
        bezocht.add(o.component_id);
        return loop(recepturen.get(o.component_id)?.onderdelen ?? []);
    });
    return loop(onderdelen);
}
