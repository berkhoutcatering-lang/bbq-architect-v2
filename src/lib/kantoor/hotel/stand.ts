/**
 * De stand van het hotel (zuiver): wat elke kamer en elke agent nu doet.
 *
 * Bronnen, van best naar grof:
 *  1. het opdrachtenbord (kantoor_opdrachten), als die tabel er is;
 *  2. de kettingen (kantoor_ketens) en het logboek van de geplande taken;
 *  3. wat de kamers zelf achterlaten: ontvangstconcepten, paspoorten,
 *     studiofoto's en etalageconcepten.
 *
 * De status hoort bij de opdracht, niet bij het poppetje. Een poppetje toont
 * de status van zijn nieuwste opdracht; het bord van de kamer toont ze allemaal.
 */
import type { Herinnering } from '@/lib/mail/herinnering';
import { geldendeBonnen, isOud } from './bonnen';
import { kantoorTaken, vragenLater, type KantoorTaak } from './lijst';
import { nachtzin, type Nacht } from './nacht';
import { NIET_ALLES, STAAT_STIL, alsTitel, gewoon } from './taal';
import { GEBOUWD, KAMERS, KETTINGEN, receptVan, type Kamer } from './register';

/** proef: werk dat in schaduw meeliep. Er is niets mee te doen, dus het wacht niet op jou. */
export type Status = 'bezig' | 'klaar' | 'vast' | 'wacht_op_jou' | 'proef' | 'vrij';

export interface OpdrachtRij {
    id: string;
    keten_id: string | null;
    kamer: string;
    wie: string;
    onderwerp: string | null;
    status: 'wacht' | 'bezig' | 'klaar' | 'vast' | 'wacht_op_jou';
    kosten_cents: number | null;
    fout: string | null;
    created_at: string;
    updated_at?: string | null;
    /** Het mailadres, als de naam van de afzender niet bekend is. */
    mail?: string;
}

export interface KetenRij {
    id: string;
    soort: string;
    titel: string | null;
    status: string;
    /** Loopt deze ketting nu alleen als proef? Zie schaduw.ts (standVan). */
    proef?: boolean;
    created_at: string;
    updated_at?: string | null;
    plan?: { review?: { goed?: boolean; punten?: string[] } } | null;
}

export interface BolletjeRij { taak: string; kleur: 'groen' | 'oranje' | 'rood' | 'grijs'; reden: string; laatsteRun: string | null }

export interface Bronnen {
    nu: Date;
    opdrachten: OpdrachtRij[] | null;
    /** Gelezen facturen, als regels op het bord (factuurbord.ts). */
    facturen?: OpdrachtRij[];
    ketens: KetenRij[];
    bolletjes: BolletjeRij[];
    keuzes: { vraag: string; gekozen: string | null }[];
    wachtendOpJou: number;
    /** vandaagEur null = niet te lezen; dan staat er geen bedrag. */
    kosten: { vandaagEur: number | null; veertienEur: number; perKetting: { ketting: string; eur: number }[] };
    /** Open ontvangstconcepten (nog uit te pakken). */
    teUitpakken: number;
    /** Paspoorten: per vakje de status. */
    paspoorten: { naam: string; vakjes: Record<string, { status: string; melding?: string | null }> ; updated_at: string }[];
    studioFotos: { sleutel: string; goed: boolean; created_at: string }[];
    concepten: { soort: string; titel: string; status: string; opmerkingen: number; created_at: string }[];
    /** Betalingsherinneringen uit jouw mail. Die gaan altijd voor. */
    herinneringen?: Herinnering[];
    /** Wat er vannacht gebeurde. */
    nacht?: Nacht;
    /** Koppelingen die nu niet werken, op naam. */
    kapot?: string[];
    /** Bronnen met werk voor jou die niet gelezen konden worden. */
    mist?: string[];
    bron: 'live' | 'voorbeeld';
}

/** oud: een fout van langer dan een dag geleden. Hij blijft staan, maar het lampje gaat er niet meer om aan. */
export interface PoppetjeStand { id: string; status: Status; zin: string | null; wanneer: string | null; kostenCents: number; oud?: true; /** Zijn vaste taak loopt nu niet: er komt niets nieuws bij. */ stil?: true }
export interface BordRegel { id: string; onderwerp: string; wie: string; status: Status; wanneer: string; oud?: true; /** Waar je dit afhandelt of terugziet. */ href?: string; /** Het mailadres van een onbekende afzender. */ mail?: string }

export interface KamerStand {
    slug: string;
    open: boolean;
    /** Fase 2/3: de code staat er, maar de kamer staat uit. */
    gebouwd: boolean;
    lampje: Status;
    manager: PoppetjeStand;
    agents: PoppetjeStand[];
    reviewer: PoppetjeStand;
    bord: BordRegel[];
    /** Hoeveel opdrachten nu lopen of op jou wachten. */
    lopend: number;
    /** Per status hoeveel opdrachten, ook wat niet meer op het bord past. */
    tel: Record<Status, number>;
    /** Er ligt nog een fout van langer dan een dag geleden. Het lampje brandt er niet om; de zin noemt hem wel. */
    oudeFout?: boolean;
    /** Alleen bij Onderhoud: wat er nu stuk is, in één zin. */
    storing?: string;
    /** Iemand in dit team staat stil door een storing: dan is niet alles klaar. */
    stil?: true;
    /** Een bron van deze kamer was niet te lezen: dan zegt "klaar" of "rustig" niets. */
    onbekend?: true;
}

export interface Penthouse {
    keuzes: { vraag: string; gekozen: string | null }[];
    wachtendOpJou: number;
    /** Gelezen facturen die op jou wachten, elke factuur één keer. */
    facturen: number;
    /** Echte vragen die niet op het lijstje van vandaag staan. */
    later: number;
}

export interface HotelStand {
    bron: 'live' | 'voorbeeld';
    bijgewerkt: string;
    kamers: KamerStand[];
    penthouse: Penthouse;
    /** Alles wat het kantoor van jou nodig heeft, met waar je het afhandelt. */
    taken: KantoorTaak[];
    /** Wat niet gelezen kon worden; dan is het lijstje misschien niet compleet. */
    mist: string[];
    /** De versie voor een medewerker: wat op de eigenaar wacht staat er niet in (zie voorMedewerker). */
    medewerker?: true;
    /** Eén regel over vannacht; null als er niets te melden is. */
    nacht: string | null;
    kelder: {
        vandaagEur: number | null;
        veertienEur: number;
        perKetting: { ketting: string; eur: number }[];
        bolletjes: Record<'groen' | 'oranje' | 'rood', number>;
        vaakAfgekeurd: { wie: string; keer: number }[];
        mislukt: number;
    };
}

const ERNST: Record<Status, number> = { vast: 5, wacht_op_jou: 4, bezig: 3, proef: 2, klaar: 1, vrij: 0 };

/** Hoe hard iemand opvalt in de tekening; een oude fout telt niet meer mee. */
export const zwaarte = (p: PoppetjeStand): number => (p.oud ? 0 : p.status === 'wacht_op_jou' ? 6 : ERNST[p.status]);

/** De zwaarste status wint: vast boven wacht op jou boven bezig boven proef boven klaar. */
export function zwaarste(lijst: Status[]): Status {
    return lijst.reduce<Status>((a, b) => (ERNST[b] > ERNST[a] ? b : a), 'vrij');
}

function vanOpdracht(s: OpdrachtRij['status']): Status {
    return s === 'wacht' ? 'vrij' : s;
}

function vanKeten(k: KetenRij, kamer: string): Status {
    if (k.status === 'fout') return kamer === 'factuur-prijs' || kamer === 'secretariaat' ? 'vast' : 'vrij';
    if (k.status === 'klaar' || k.status === 'afgewezen') return 'klaar';
    if (k.status === 'wacht_op_jou') {
        const recept = receptVan(k.soort);
        if (recept?.los?.includes(kamer)) return 'wacht_op_jou';
        return kamer === 'secretariaat' && k.soort === 'twijfel' ? 'wacht_op_jou' : 'klaar';
    }
    return 'bezig';
}

const leeg = (id: string): PoppetjeStand => ({ id, status: 'vrij', zin: null, wanneer: null, kostenCents: 0 });

/** Per agent: welke soort concept of welke paspoortvakjes horen bij hem. */
const CONCEPT_VAN: Record<string, string> = {
    kaartjesmaker: 'kaartje', kassamaker: 'kassa', sitemaker: 'site', bierkaartmaker: 'bierkaart', quizmaker: 'quiz', postschrijver: 'post',
};
const VAKJES_VAN: Record<string, string[]> = {
    feitenzoeker: ['alcohol', 'stijl', 'inhoud_cl'],
    smaakschrijver: ['smaakprofiel', 'smaaktekst'],
    combinatiemaker: ['combinatie'],
    cijfervoorsteller: ['cijfervoorstel'],
};

const STILSTAND = 'Staat stil door een storing. Zie Onderhoud.';
const HAPERT = 'Draait niet zoals het hoort. Zie Onderhoud.';
const ONBEKEND = 'Niet te lezen of dit liep.';

/** Welke kamers iets missen als een bron (de namen uit bronnen.ts) niet te lezen is. `alle` = elk team kan er werk in hebben. */
export const MIST_RAAKT: Record<string, readonly string[] | 'alle'> = {
    'het werk van het team': 'alle', vragen: 'alle',
    'de vaste taken': ['onderhoud', ...KAMERS.filter((k) => k.agents.some((a) => a.taken.length)).map((k) => k.slug)],
    'de koppelingen': ['onderhoud'], leveringen: ['ontvangst'], facturen: ['factuur-prijs', 'ontvangst', 'secretariaat'],
    'de paspoorten': ['bierkenner'], 'de foto’s': ['studio'], 'de voorstellen': ['etalage'], betalingsherinneringen: [],
};
const stuks = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

function afgeleid(kamer: Kamer, id: string, b: Bronnen, bolOp: Map<string, BolletjeRij>, taken: string[]): PoppetjeStand {
    /* Een storing staat één keer in het gebouw: bij Onderhoud. Hier staat alleen waarom hij stilstaat. */
    /* Een taak die nog niet aan de beurt was (grijs) zegt nog niets over dit poppetje. */
    const bol = taken.map((t) => bolOp.get(t)).filter((x): x is BolletjeRij => Boolean(x) && x!.kleur !== 'grijs');
    const rood = bol.find((x) => x.kleur === 'rood');
    if (taken.length && b.mist?.includes('de vaste taken')) return { ...leeg(id), zin: ONBEKEND };
    if (rood) return { id, status: 'vrij', zin: STILSTAND, wanneer: rood.laatsteRun, kostenCents: 0, stil: true };

    if (kamer.slug === 'ontvangst') {
        if (b.teUitpakken > 0) {
            if (id === 'uitpaklijst') return { id, status: 'klaar', zin: `${stuks(b.teUitpakken, 'levering', 'leveringen')} klaar om uit te pakken`, wanneer: null, kostenCents: 0 };
            if (id === 'barcodekoppelaar' || id === 'ontvangstboeker') return { id, status: 'wacht_op_jou', zin: 'Wacht tot jij gaat uitpakken en scannen', wanneer: null, kostenCents: 0 };
        }
    }

    const soort = CONCEPT_VAN[id];
    if (soort) {
        const c = b.concepten.filter((x) => x.soort === soort).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
        if (c) return { id, status: c.opmerkingen > 0 ? 'vast' : 'klaar', zin: c.opmerkingen > 0 ? `${c.titel}: de controleur zag ${stuks(c.opmerkingen, 'punt', 'punten')}` : `${c.titel} ligt klaar`, wanneer: c.created_at, kostenCents: 0 };
    }
    if (id === 'etalagekeurder') {
        const opTijd = [...b.concepten].sort((x, y) => y.created_at.localeCompare(x.created_at));
        const mis = opTijd.find((c) => c.opmerkingen > 0);
        if (opTijd[0]) return { id, status: mis ? 'vast' : 'klaar', zin: 'Voorstellen nagekeken', wanneer: (mis ?? opTijd[0]).created_at, kostenCents: 0 };
    }

    const vakjes = VAKJES_VAN[id];
    if (vakjes && b.paspoorten.length) {
        const p = [...b.paspoorten].sort((x, y) => y.updated_at.localeCompare(x.updated_at))[0];
        const st = vakjes.map((v) => p.vakjes[v]?.status ?? 'leeg');
        if (st.some((s) => s === 'concept' || s === 'klaar')) return { id, status: 'klaar', zin: `${p.naam}: ingevuld`, wanneer: p.updated_at, kostenCents: 0 };
        const melding = vakjes.map((v) => p.vakjes[v]?.melding).find(Boolean);
        if (melding) return { id, status: 'vast', zin: `${p.naam}: ${gewoon(melding)}`, wanneer: p.updated_at, kostenCents: 0 };
    }

    if (kamer.slug === 'studio' && b.studioFotos.length) {
        const f = [...b.studioFotos].sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
        if (id === 'keurmeester' || id === 'belichter' || id === 'rechtzetter' || id === 'opzetter') {
            return { id, status: f.goed ? 'klaar' : id === 'keurmeester' ? 'vast' : 'klaar', zin: f.goed ? `${f.sleutel}: goedgekeurd` : `${f.sleutel}: afgekeurd`, wanneer: f.created_at, kostenCents: 0 };
        }
    }

    if (bol.length && bol.every((x) => x.kleur === 'groen')) return { id, status: 'klaar', zin: gewoon(bol[0].reden), wanneer: bol[0].laatsteRun, kostenCents: 0 };
    if (bol.length) return { id, status: 'vrij', zin: HAPERT, wanneer: bol[0].laatsteRun, kostenCents: 0 };
    return leeg(id);
}

const voorop = (s: Status) => (s === 'wacht_op_jou' ? 2 : s === 'vast' ? 1 : 0);

const geteld = (lijst: Status[]): Record<Status, number> => {
    const uit: Record<Status, number> = { bezig: 0, klaar: 0, vast: 0, wacht_op_jou: 0, proef: 0, vrij: 0 };
    for (const x of lijst) uit[x]++;
    return uit;
};

const STAND_ZIN: Record<Status, string> = { bezig: 'Aan het werk', klaar: 'Alles klaar', vast: 'Loopt vast', wacht_op_jou: 'Wacht op jou', proef: 'Oefende mee', vrij: 'Rustig' };

/** Wat er bij de manager ligt, in één zin. */
function werkzin(tel: Record<Status, number>): string {
    const delen = [tel.wacht_op_jou && stuks(tel.wacht_op_jou, 'opdracht wacht op jou', 'opdrachten wachten op jou'), tel.bezig && `${tel.bezig} in de maak`, tel.vast && stuks(tel.vast, 'liep vast', 'liepen vast'), tel.proef && `${tel.proef} keer meegeoefend`].filter(Boolean);
    return delen.length ? delen.join(', ') : tel.klaar ? 'Alles is klaar' : 'Nog geen opdrachten';
}

/** "myPOS werkt niet", "2 vaste taken lopen niet" of allebei. null = er is niets stuk. */
function storingzin(taken: number, kapot: readonly string[]): string | null {
    const delen = [kapot.length === 1 ? `${kapot[0]} werkt niet` : kapot.length ? `${kapot.length} koppelingen werken niet` : '', taken ? `${stuks(taken, 'vaste taak loopt', 'vaste taken lopen')} niet` : ''].filter(Boolean);
    return delen.length ? delen.join(', ') : null;
}

/** Deze lampjes beweren dat er niets meer hoeft. */
const rust = (s: Status): boolean => s === 'klaar' || s === 'vrij' || s === 'proef';

/** Wat er op de kaart van een kamer staat. Het getal telt alleen wat bij het woord hoort. */
export function kamerzin(k: Pick<KamerStand, 'lampje' | 'tel' | 'oudeFout' | 'stil' | 'onbekend'>): string {
    if (rust(k.lampje) && (k.onbekend || k.stil)) return k.onbekend ? NIET_ALLES : STAAT_STIL;
    const n = k.lampje === 'klaar' || k.lampje === 'vrij' ? 0 : k.tel[k.lampje];
    /* Met een oude fout is niet alles klaar. */
    const woord = STAND_ZIN[k.oudeFout && k.lampje === 'klaar' ? 'vrij' : k.lampje];
    return `${woord}${n ? ` · ${n}` : ''}${k.oudeFout ? ' · oude fout' : ''}`;
}

/** Wat er in het penthouse op je wacht, en waar je dat afhandelt. */
export function voorJou(p: Penthouse): { zin: string | null; href: string } {
    const n = p.keuzes.filter((k) => !k.gekozen).length;
    const delen = [n && `${n} keuze${n === 1 ? '' : 's'}`, p.facturen && `${p.facturen} ${p.facturen === 1 ? 'factuur' : 'facturen'}`, p.later && `${p.later} ${p.later === 1 ? 'vraag' : 'vragen'} voor later`].filter(Boolean);
    const zin = delen.length > 1 ? `${delen.slice(0, -1).join(', ')} en ${delen.at(-1)}` : delen[0];
    return { zin: !zin ? null : p.later ? zin : `${zin} voor jou`, href: n ? '/kantoor/vandaag' : p.facturen ? '/kantoor/besluiten' : p.later ? '/kantoor/ruimte/penthouse#team' : '/kantoor/vandaag' };
}

/** Het scherm waar het werk van een team op staat. Ideeën heeft er nog geen. */
const WERKSCHERM: Record<string, string> = {
    secretariaat: '/kantoor/besluiten', onderhoud: '/systeem/onderhoud', 'factuur-prijs': '/bonnen', ontvangst: '/voorraad/ontvangst', bierkenner: '/winkel/paspoort',
    studio: '/verkoop/fotostraat', beeld: '/verkoop/fotostraat', etalage: '/verkoop/webshop', keuken: '/gerechten', bestellen: '/inkoop', cijfers: '/geld/boekhouder', klant: '/verkoop/leads',
};
/** Elke regel op het bord is een deur: wat wacht naar de plek waar je beslist, de rest naar het scherm waar je het terugziet. */
function deurVan(slug: string, status: Status, factuur?: OpdrachtRij): string | undefined {
    if (factuur && (status === 'wacht_op_jou' || status === 'vast')) return factuur.fout === 'Wacht op uitpakken en tellen' ? '/m/uitpakken' : '/kantoor/besluiten';
    if (status === 'wacht_op_jou') return slug === 'ontvangst' ? '/m/uitpakken' : '/kantoor/vandaag';
    return WERKSCHERM[slug];
}

export function bouwStand(b: Bronnen): HotelStand {
    const proef = new Set(b.ketens.filter((k) => k.proef).map((k) => k.id));
    const bolOp = new Map(b.bolletjes.map((x) => [x.taak, x]));
    const alsProef = (s: Status, ketenId: string | null): Status => (s === 'wacht_op_jou' && ketenId !== null && proef.has(ketenId) ? 'proef' : s);
    const vanBon = (o: OpdrachtRij) => alsProef(vanOpdracht(o.status), o.keten_id);
    const ops = b.opdrachten ?? [];
    /* Wat nu nog geldt. De kosten en de kelder tellen wel alles. */
    const bonnen = geldendeBonnen(ops, b.nu);
    const metOud = <T extends { status: Status; wanneer: string | null }>(x: T): T => (x.status === 'vast' && isOud(x.wanneer, b.nu) ? { ...x, oud: true } : x);
    const kamers: KamerStand[] = KAMERS.map((kamer) => {
        const nieuwst = (x: OpdrachtRij, y: OpdrachtRij) => (y.updated_at ?? y.created_at).localeCompare(x.updated_at ?? x.created_at);
        const vanBord = bonnen.filter((o) => o.kamer === kamer.slug).sort(nieuwst);
        const facturen = (b.facturen ?? []).filter((o) => o.kamer === kamer.slug);
        const klussen = [...vanBord, ...facturen].sort(nieuwst);
        /* Fase 1 is open. Een gebouwde kamer gaat open zodra jij er een klus in liet draaien. */
        const open = kamer.fase === 1 || (kamer.slug in GEBOUWD && vanBord.length > 0);
        const gebouwd = kamer.fase === 1 || kamer.slug in GEBOUWD;
        const poppetje = (id: string, taken: string[] = []): PoppetjeStand => {
            if (!open) return leeg(id);
            const mijn = klussen.filter((o) => o.wie === id);
            if (mijn.length) {
                const o = mijn[0];
                return metOud({
                    id,
                    status: vanBon(o),
                    zin: o.fout ? gewoon(o.fout) : o.onderwerp,
                    wanneer: o.updated_at ?? o.created_at,
                    kostenCents: ops.filter((x) => x.kamer === kamer.slug && x.wie === id).reduce((s, x) => s + Number(x.kosten_cents ?? 0), 0),
                });
            }
            return metOud(afgeleid(kamer, id, b, bolOp, taken));
        };

        const agents = kamer.agents.map((a) => poppetje(a.id, a.taken));
        const reviewer = poppetje(kamer.reviewer.id);

        /* Het bord: de werkbonnen, en elke ketting langs deze kamer die daar niet bij staat. Een bon verbergt nooit een andere ketting. */
        const managers = vanBord.filter((o) => o.wie === 'manager');
        const getoond = managers.length ? managers : vanBord;
        const metBon = new Set(getoond.map((o) => o.keten_id));
        const soorten = new Set(KETTINGEN.filter((k) => k.kamers.includes(kamer.slug) || k.los?.includes(kamer.slug)).map((k) => k.soort));
        let bord: BordRegel[] = [
            ...getoond.map((o) => ({ id: o.id, onderwerp: o.onderwerp ?? (o.wie === 'manager' ? 'Opdracht' : o.wie), wie: o.wie, status: vanBon(o), wanneer: o.updated_at ?? o.created_at })),
            ...(open ? b.ketens : []).filter((k) => soorten.has(k.soort) && !metBon.has(k.id))
                .map((k) => ({ id: k.id, onderwerp: k.titel ?? k.soort, wie: 'manager', status: alsProef(vanKeten(k, kamer.slug), k.id), wanneer: k.updated_at ?? k.created_at })),
        ];

        if (open && facturen.length) {
            bord = [...bord, ...facturen.filter((o) => o.wie === 'manager').map((o) => ({ id: o.id, onderwerp: o.fout ? `${o.onderwerp}: ${gewoon(o.fout)}` : o.onderwerp ?? 'Factuur', wie: 'manager', status: vanOpdracht(o.status), wanneer: o.created_at, href: deurVan(kamer.slug, vanOpdracht(o.status), o), ...(o.mail ? { mail: o.mail } : {}) }))];
        }
        /* Wat op jou wacht of vastzit staat bovenaan: dat mag niet van het bord vallen. Tellen doen we vóór het afkappen. */
        const alle = bord.map((r) => metOud({ href: deurVan(kamer.slug, r.status), ...r }));
        const tel = geteld(alle.map((r) => r.status));
        bord = [...alle].sort((x, y) => voorop(y.status) - voorop(x.status) || y.wanneer.localeCompare(x.wanneer)).slice(0, 8);

        /* De reviewer van Factuur & prijs: zijn oordeel staat in het plan van de ketting. */
        if (open && kamer.slug === 'factuur-prijs' && reviewer.status === 'vrij') {
            const k = b.ketens.filter((x) => x.soort === 'drank' && x.plan?.review).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
            if (k?.plan?.review) {
                Object.assign(reviewer, metOud({
                    status: k.plan.review.goed ? 'klaar' as const : 'vast' as const,
                    zin: k.plan.review.goed ? `${k.titel ?? 'Factuur'}: goedgekeurd` : gewoon((k.plan.review.punten ?? [])[0] ?? 'afgekeurd'),
                    wanneer: k.created_at,
                }));
            }
        }

        const lopend = tel.bezig + tel.wacht_op_jou;
        /* Wat nu stuk is, is nu stuk, hoe lang geleden de laatste ronde ook was. */
        const storingen = kamer.slug === 'onderhoud' ? b.bolletjes.filter((x) => x.kleur === 'rood') : [];
        const storing = kamer.slug === 'onderhoud' && open ? storingzin(storingen.length, b.kapot ?? []) : null;
        const samen: { status: Status; oud?: true }[] = open ? [...agents, reviewer, ...alle, ...(storing ? [{ status: 'vast' as const }] : [])] : [];
        const status = zwaarste(samen.filter((x) => !x.oud).map((x) => x.status));
        const stil = open && [...agents, reviewer].some((p) => p.stil);
        const onbekend = open && (b.mist ?? []).some((m) => { const r = MIST_RAAKT[m]; return r === 'alle' || !!r?.includes(kamer.slug); });
        /* "Alles is klaar" alleen als dat ook te zien is. */
        const rustig = tel.wacht_op_jou + tel.bezig + tel.vast === 0;
        const manager: PoppetjeStand = {
            id: 'manager',
            status: !open ? 'vrij' : lopend > 0 ? 'bezig' : status === 'vast' ? 'vast' : bord.length ? 'klaar' : 'vrij',
            zin: !open ? (gebouwd ? 'Gebouwd, staat uit.' : 'Deze kamer gaat later open.') : storing ?? (rustig && onbekend ? NIET_ALLES : rustig && stil ? STAAT_STIL : werkzin(tel)),
            wanneer: bord[0]?.wanneer ?? null,
            kostenCents: 0,
        };
        const net = (p: PoppetjeStand): PoppetjeStand => (p.zin === null ? p : { ...p, zin: alsTitel(p.zin) });
        bord = bord.map((r) => ({ ...r, onderwerp: alsTitel(r.onderwerp) }));
        return { slug: kamer.slug, open, gebouwd, lampje: status, manager, agents: agents.map(net), reviewer: net(reviewer), bord, lopend, tel, oudeFout: samen.some((x) => x.oud), ...(storing ? { storing } : {}), ...(stil ? { stil } : {}), ...(onbekend ? { onbekend } : {}) };
    });

    const telBol = { groen: 0, oranje: 0, rood: 0, grijs: 0 };
    for (const x of b.bolletjes) telBol[x.kleur]++;
    const afgekeurd = new Map<string, number>();
    for (const o of ops) if (o.status === 'vast') afgekeurd.set(o.wie, (afgekeurd.get(o.wie) ?? 0) + 1);

    return {
        bron: b.bron,
        bijgewerkt: b.nu.toISOString(),
        kamers,
        penthouse: { keuzes: b.keuzes.slice(0, 3), wachtendOpJou: b.wachtendOpJou, facturen: new Set((b.facturen ?? []).filter((o) => o.status === 'wacht_op_jou').map((o) => o.keten_id)).size, later: vragenLater(b) },
        taken: kantoorTaken(b),
        mist: b.mist ?? [],
        nacht: nachtzin(b.nacht),
        kelder: {
            vandaagEur: b.kosten.vandaagEur,
            veertienEur: b.kosten.veertienEur,
            perKetting: b.kosten.perKetting,
            bolletjes: telBol,
            vaakAfgekeurd: [...afgekeurd].map(([wie, keer]) => ({ wie, keer })).sort((x, y) => y.keer - x.keer).slice(0, 5),
            mislukt: ops.filter((o) => o.status === 'vast').length,
        },
    };
}

const OP_EIGENAAR = 'Wacht op de eigenaar';
/** Zinnen zonder namen, nummers of bedragen; al het andere gaat niet mee naar een medewerker. */
const MAG_MEE = new Set([STILSTAND, HAPERT, ONBEKEND]);
const poppetjeVoorMedewerker = (p: PoppetjeStand): PoppetjeStand => (p.status === 'wacht_op_jou'
    ? { ...p, status: 'bezig', zin: OP_EIGENAAR, kostenCents: 0 } : { ...p, zin: p.zin !== null && MAG_MEE.has(p.zin) ? p.zin : null, kostenCents: 0 });

/**
 * Wat een medewerker ziet: de kamers, de lampjes en hoeveel werk er loopt. Wat op de
 * eigenaar wacht (facturen, herinneringen, keuzes), de kosten en het nachtrapport niet.
 * Namen van leveranciers, factuurnummers, mailadressen en links gaan er hier uit, op de
 * server: wat niet op het scherm hoort, mag ook niet naar de browser.
 */
export const voorMedewerker = (s: HotelStand): HotelStand => ({
    ...s, medewerker: true, taken: [], nacht: null, penthouse: { keuzes: [], wachtendOpJou: 0, facturen: 0, later: 0 },
    kelder: { ...s.kelder, vandaagEur: null, veertienEur: 0, perKetting: [] },
    kamers: s.kamers.map((k) => ({
        ...k,
        /* De zin van de manager telt alleen; hij noemt nooit een onderwerp. */
        manager: { ...k.manager, zin: k.manager.zin?.replace(/op jou\b/g, 'op de eigenaar') ?? null, kostenCents: 0 },
        agents: k.agents.map(poppetjeVoorMedewerker), reviewer: poppetjeVoorMedewerker(k.reviewer),
        bord: k.bord.map((r) => ({
            id: r.id, wie: r.wie, wanneer: r.wanneer, ...(r.oud ? { oud: r.oud } : {}),
            ...(r.status === 'wacht_op_jou' ? { status: 'bezig' as const, onderwerp: `Opdracht: ${OP_EIGENAAR.toLowerCase()}` } : { status: r.status, onderwerp: 'Opdracht' }),
        })),
    })),
});
