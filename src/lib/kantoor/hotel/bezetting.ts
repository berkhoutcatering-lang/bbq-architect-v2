/**
 * Welk poppetje hoort bij welke opdracht, en wie zie je in de kamer (zuiver).
 *
 *  - software: een robot. In Onderhoud een monteur.
 *  - AI: het poppetje met een naam van die kamer. Alle AI-rollen van een kamer
 *    delen dat ene gezicht: de status hoort bij de opdracht, niet bij hem.
 *  - controle: de reviewer. Volgorde: de manager met klembord.
 *  - mensenwerk: jij of de medewerker.
 *  - tussen kamers: de postbode (lobby).
 *
 * Alleen wie een opdracht heeft, staat in de kamer. Geen opdracht is een lege kamer.
 */
import { MAX_ZICHTBAAR, zichtbarePoppen, type OpdrachtStatus } from './blender';
import { kamerVan, type Kamer } from './register';
import { HOTEL_KAMERS, type HotelKamer } from './plaatsen';
import type { BordOpdracht, HotelStand, KamerStand } from './stand';

/** Vaste gezichten per kamer (voorstel uit H6). Die van Beeld en Ideeën hebben nog geen naam: Mathijs kiest. */
export const GEZICHTEN: Record<string, string[]> = {
    secretariaat: ['noor'], onderhoud: ['job'], 'factuur-prijs': ['bram'], ontvangst: ['teun'], bierkenner: ['bente'], studio: ['mats'],
    etalage: ['roos', 'tess'], keuken: ['koen', 'isa'], bestellen: ['niek'], cijfers: ['lou'], klant: ['fleur', 'bas'], beeld: ['gezicht-beeld'], ideeen: ['gezicht-ideeen'],
};
const ROBOTS = ['robot-koper', 'robot-messing', 'robot-groen'];
const MONTEURS = ['monteur-1', 'monteur-2', 'monteur-3'];

export type PopSoort = 'software' | 'ai' | 'manager' | 'reviewer' | 'mens' | 'post';
export const SOORT_WOORD: Record<PopSoort, string> = {
    software: 'Software', ai: 'AI-medewerker', manager: 'Manager (software)', reviewer: 'Controle', mens: 'Mensenwerk', post: 'Post tussen kamers',
};

export interface Pop {
    /** Vast per poppetje, zodat hij bij een nieuwe status loopt en niet verspringt. */
    id: string;
    sheet: string;
    naam: string;
    soort: PopSoort;
    rol: string;
}

const hoofd = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function popVoor(kamer: Kamer, wie: string): Pop {
    if (wie === 'mathijs' || wie === 'jij') return { id: 'mathijs', sheet: 'mathijs', naam: 'Mathijs', soort: 'mens', rol: 'Jij' };
    if (wie === 'medewerker') return { id: 'medewerker', sheet: 'medewerker', naam: 'Medewerker', soort: 'mens', rol: 'Winkel' };
    if (wie === kamer.reviewer.id) return { id: wie, sheet: `reviewer-${((kamer.nr + 2) % 3) + 1}`, naam: kamer.reviewer.naam, soort: 'reviewer', rol: kamer.reviewer.naam };
    const n = kamer.agents.findIndex((a) => a.id === wie);
    if (n < 0) return { id: 'manager', sheet: `manager-${(kamer.nr % 3) + 1}`, naam: 'Manager', soort: 'manager', rol: `Manager van ${kamer.naam}` };
    const a = kamer.agents[n];
    const gezichten = GEZICHTEN[kamer.slug];
    if (a.ai && gezichten) {
        const sheet = gezichten[kamer.agents.slice(0, n).filter((x) => x.ai).length % gezichten.length];
        return { id: sheet, sheet, naam: sheet.startsWith('gezicht-') ? `AI van ${kamer.naam}` : hoofd(sheet), soort: 'ai', rol: a.naam };
    }
    const reeks = kamer.slug === 'onderhoud' ? MONTEURS : ROBOTS;
    return { id: a.id, sheet: reeks[n % reeks.length], naam: a.naam, soort: a.ai ? 'ai' : 'software', rol: a.naam };
}

export interface PopStand extends Pop { status: OpdrachtStatus; opdracht: BordOpdracht }
export interface Telling { wacht_op_jou: number; vast: number; bezig: number; wacht: number; klaar: number }
export interface Bezetting { zichtbaar: PopStand[]; buitenBeeld: number; tel: Telling }

const GEWICHT: Record<OpdrachtStatus, number> = { wacht_op_jou: 0, vast: 1, bezig: 2, klaar: 3, wacht: 4 };

/** Wie staat er in de kamer: per poppetje zijn dringendste opdracht, hooguit vijf poppetjes. */
export function bezetting(kamer: Kamer, opdrachten: BordOpdracht[], max = MAX_ZICHTBAAR): Bezetting {
    const tel: Telling = { wacht_op_jou: 0, vast: 0, bezig: 0, wacht: 0, klaar: 0 };
    for (const o of opdrachten) tel[o.status]++;
    const per = new Map<string, PopStand>();
    for (const o of [...opdrachten].sort((a, b) => GEWICHT[a.status] - GEWICHT[b.status] || b.sinds.localeCompare(a.sinds))) {
        const p = popVoor(kamer, o.wie);
        if (!per.has(p.id)) per.set(p.id, { ...p, status: o.status, opdracht: o });
    }
    const zichtbaar = zichtbarePoppen([...per.values()], max);
    const getoond = new Set(zichtbaar.map((p) => p.opdracht.id));
    const buitenBeeld = opdrachten.filter((o) => o.status !== 'klaar' && !getoond.has(o.id)).length;
    return { zichtbaar, buitenBeeld, tel };
}

/** Losse voorwerpen die aan staan. Alleen op echte gegevens. */
export function lagenAan(slug: string, st: KamerStand | undefined, hotel: Pick<HotelStand, 'penthouse'>): string[] {
    if (slug === 'penthouse') return hotel.penthouse.keuzes.some((k) => !k.gekozen) ? ['penthouse.gouden_dossier_baas'] : [];
    const o = st?.opdrachten ?? [];
    const uit: string[] = [];
    const wacht = o.filter((x) => x.status === 'wacht').length;
    if (wacht > 0) uit.push(`${slug}.capsule`);
    if (wacht > 2) uit.push(`${slug}.dossiers_1`);
    if (slug === 'secretariaat' && o.some((x) => x.wie === 'poortwachter' && x.status !== 'klaar')) uit.push('secretariaat.envelop');
    if (slug === 'secretariaat' && o.some((x) => x.wie === 'lijstmaker' && x.status === 'klaar')) uit.push('secretariaat.gouden_dossier');
    if (slug === 'ontvangst' && o.some((x) => x.status === 'wacht_op_jou')) uit.push('ontvangst.nieuwe_kratten');
    return uit;
}

/** Dossiers die van de ene naar de andere kamer gaan: de manager daar heeft ze nog niet opgepakt. */
export function onderweg(hotel: Pick<HotelStand, 'kamers'>): { kamer: string; onderwerp: string; sinds: string }[] {
    return hotel.kamers.flatMap((k) => k.opdrachten.filter((o) => o.wie === 'manager' && o.status === 'wacht')
        .map((o) => ({ kamer: kamerVan(k.slug)?.naam ?? k.slug, onderwerp: o.onderwerp, sinds: o.sinds })));
}

// ---------- alles bij elkaar, klaar voor het scherm ----------
/** Wat het scherm van één getekende kamer nodig heeft. Uitgerekend op de server, alleen lezen. */
export interface KamerView {
    slug: HotelKamer;
    naam: string;
    poppen: PopStand[];
    buitenBeeld: number;
    tel: Telling;
    lagen: string[];
    /** Eén regel in gewone woorden. */
    zin: string;
    lampje: OpdrachtStatus | null;
    /** Staat niet op het bord, maar vraagt wel aandacht (geplande taak stuk, levering klaar). */
    letOp?: string;
}

const NUL: Telling = { wacht_op_jou: 0, vast: 0, bezig: 0, wacht: 0, klaar: 0 };
const meer = (n: number, een: string, veel: string) => `${n} ${n === 1 ? een : veel}`;

export function telZin(t: Telling): string {
    const d = [t.wacht_op_jou && `${t.wacht_op_jou} wacht op jou`, t.vast && `${t.vast} vast`, t.bezig && `${t.bezig} bezig`, t.wacht && `${t.wacht} in de rij`, t.klaar && `${t.klaar} klaar`].filter(Boolean) as string[];
    return d.length ? d.slice(0, 2).join(' · ') : 'Rustig';
}
const lamp = (t: Telling): OpdrachtStatus | null => (['wacht_op_jou', 'vast', 'bezig', 'wacht', 'klaar'] as const).find((s) => t[s] > 0) ?? null;

export function kamerView(slug: HotelKamer, hotel: HotelStand): KamerView {
    if (slug === 'penthouse') {
        const open = hotel.penthouse.keuzes.filter((k) => !k.gekozen);
        const tel = { ...NUL, wacht_op_jou: open.length };
        const poppen: PopStand[] = open.length ? [{
            id: 'mathijs', sheet: 'mathijs', naam: 'Mathijs', soort: 'mens', rol: 'Jij', status: 'wacht_op_jou',
            opdracht: { id: 'keuzes', wie: 'mathijs', onderwerp: open[0].vraag, status: 'wacht_op_jou', sinds: hotel.bijgewerkt, kostenCents: 0, fout: null },
        }] : [];
        return { slug, naam: 'Penthouse', poppen, buitenBeeld: 0, tel, lagen: lagenAan(slug, undefined, hotel), zin: open.length ? `${meer(open.length, 'keuze', 'keuzes')} voor jou` : 'Niets voor jou', lampje: lamp(tel) };
    }
    if (slug === 'lobby') {
        const w = onderweg(hotel);
        const tel = { ...NUL, wacht: w.length };
        const poppen: PopStand[] = w.length ? [{
            id: 'postbode', sheet: 'postbode-1', naam: 'Postbode', soort: 'post', rol: 'Buizenpost', status: 'wacht',
            opdracht: { id: 'post', wie: 'postbode', onderwerp: `${w[0].onderwerp}, naar ${w[0].kamer}`, status: 'wacht', sinds: w[0].sinds, kostenCents: 0, fout: null },
        }] : [];
        return { slug, naam: 'Lobby', poppen, buitenBeeld: 0, tel, lagen: [], zin: w.length ? `${meer(w.length, 'dossier', 'dossiers')} onderweg` : 'Rustig', lampje: lamp(tel) };
    }
    if (slug === 'bibliotheek') return { slug, naam: 'Bibliotheek', poppen: [], buitenBeeld: 0, tel: NUL, lagen: [], zin: 'Jouw regels', lampje: null };
    const kamer = kamerVan(slug)!;
    const st = hotel.kamers.find((k) => k.slug === slug);
    const b = bezetting(kamer, st?.opdrachten ?? []);
    /* Niets op het bord, maar een geplande taak is stuk of er ligt een levering: dan nooit "Rustig". */
    const buitenBord = st?.open && !lamp(b.tel) && (st.lampje === 'vast' || st.lampje === 'wacht_op_jou') ? st.lampje : null;
    const reden = buitenBord ? [...st!.agents, st!.reviewer].find((a) => a.status === buitenBord && a.zin)?.zin ?? null : null;
    return { slug, naam: kamer.naam, poppen: b.zichtbaar, buitenBeeld: b.buitenBeeld, tel: b.tel, lagen: lagenAan(slug, st, hotel), zin: st && !st.open ? 'Staat uit' : buitenBord ? (buitenBord === 'vast' ? 'Iets zit vast' : 'Wacht op jou') : telZin(b.tel), lampje: lamp(b.tel) ?? buitenBord, letOp: buitenBord ? reden ?? 'Open de kamer om te zien wat er is.' : undefined };
}

export const hotelView = (hotel: HotelStand): KamerView[] => HOTEL_KAMERS.map((s) => kamerView(s, hotel));
