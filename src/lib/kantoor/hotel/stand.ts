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
import { amsterdamDatum } from '@/lib/souschef/tijd';
import { GEBOUWD, KAMERS, KETTINGEN, receptVan, type Kamer } from './register';

export type Status = 'bezig' | 'klaar' | 'vast' | 'wacht_op_jou' | 'vrij';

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
}

export interface KetenRij {
    id: string;
    soort: string;
    titel: string | null;
    status: string;
    modus?: string | null;
    created_at: string;
    updated_at?: string | null;
    plan?: { review?: { goed?: boolean; punten?: string[] } } | null;
}

export interface BolletjeRij { taak: string; kleur: 'groen' | 'oranje' | 'rood'; reden: string; laatsteRun: string | null }

export interface Bronnen {
    nu: Date;
    opdrachten: OpdrachtRij[] | null;
    ketens: KetenRij[];
    bolletjes: BolletjeRij[];
    keuzes: { vraag: string; gekozen: string | null }[];
    wachtendOpJou: number;
    kosten: { vandaagEur: number; veertienEur: number; perKetting: { ketting: string; eur: number }[] };
    /** Open ontvangstconcepten (nog uit te pakken). */
    teUitpakken: number;
    /** Paspoorten: per vakje de status. */
    paspoorten: { naam: string; vakjes: Record<string, { status: string; melding?: string | null }> ; updated_at: string }[];
    studioFotos: { sleutel: string; goed: boolean; created_at: string }[];
    concepten: { soort: string; titel: string; status: string; opmerkingen: number; created_at: string }[];
    bron: 'live' | 'voorbeeld';
}

export interface PoppetjeStand { id: string; status: Status; zin: string | null; wanneer: string | null; kostenCents: number }
export interface BordRegel { id: string; onderwerp: string; wie: string; status: Status; wanneer: string }

/** Eén opdracht op het bord, voor de poppetjes in de getekende kamer. Alleen echte regels uit kantoor_opdrachten. */
export interface BordOpdracht {
    id: string;
    wie: string;
    onderwerp: string;
    status: OpdrachtRij['status'];
    sinds: string;
    kostenCents: number;
    fout: string | null;
}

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
    /** Wat er nu echt op het bord staat: alles wat loopt, plus wat vandaag klaar kwam. */
    opdrachten: BordOpdracht[];
}

export interface HotelStand {
    bron: 'live' | 'voorbeeld';
    bijgewerkt: string;
    kamers: KamerStand[];
    penthouse: { keuzes: { vraag: string; gekozen: string | null }[]; wachtendOpJou: number };
    kelder: {
        vandaagEur: number;
        veertienEur: number;
        perKetting: { ketting: string; eur: number }[];
        bolletjes: Record<'groen' | 'oranje' | 'rood', number>;
        vaakAfgekeurd: { wie: string; keer: number }[];
        mislukt: number;
    };
}

const ERNST: Record<Status, number> = { vast: 4, wacht_op_jou: 3, bezig: 2, klaar: 1, vrij: 0 };

/** De zwaarste status wint: vast boven wacht op jou boven bezig boven klaar. */
export function zwaarste(lijst: Status[]): Status {
    return lijst.reduce<Status>((a, b) => (ERNST[b] > ERNST[a] ? b : a), 'vrij');
}

function vanOpdracht(s: OpdrachtRij['status']): Status {
    return s === 'wacht' ? 'vrij' : s;
}

function vanKeten(k: KetenRij, kamer: string): Status {
    if (k.status === 'fout') return kamer === 'factuur-prijs' || kamer === 'secretariaat' ? 'vast' : 'vrij';
    if (k.status === 'klaar') return 'klaar';
    if (k.status === 'wacht_op_jou') {
        const recept = receptVan(k.soort);
        if (recept?.los?.includes(kamer)) return 'wacht_op_jou';
        return kamer === 'secretariaat' && k.soort === 'twijfel' ? 'wacht_op_jou' : 'klaar';
    }
    return 'bezig';
}

/**
 * De regels voor de poppetjes. Doet dezelfde agent hetzelfde onderwerp in dezelfde
 * ketting nog eens, dan telt alleen de nieuwste poging. Klaar blijft staan tot
 * het eind van de dag.
 */
export function bordNu(vanBord: OpdrachtRij[], nu: Date): BordOpdracht[] {
    const tijd = (o: OpdrachtRij) => o.updated_at ?? o.created_at;
    const gezien = new Set<string>();
    const vandaag = amsterdamDatum(nu);
    return [...vanBord]
        .sort((x, y) => y.created_at.localeCompare(x.created_at) || tijd(y).localeCompare(tijd(x)))
        .filter((o) => {
            const sleutel = `${o.keten_id ?? o.id}|${o.wie}|${o.onderwerp ?? ''}`;
            if (gezien.has(sleutel)) return false;
            gezien.add(sleutel);
            return o.status !== 'klaar' || amsterdamDatum(new Date(tijd(o))) === vandaag;
        })
        .map((o) => ({ id: o.id, wie: o.wie, onderwerp: o.onderwerp ?? 'Opdracht', status: o.status, sinds: tijd(o), kostenCents: Number(o.kosten_cents ?? 0), fout: o.fout }));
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

function afgeleid(kamer: Kamer, id: string, b: Bronnen, bolOp: Map<string, BolletjeRij>, taken: string[]): PoppetjeStand {
    /* Geplande taken: rood = vast, groen = klaar. */
    const bol = taken.map((t) => bolOp.get(t)).filter((x): x is BolletjeRij => Boolean(x));
    if (bol.some((x) => x.kleur === 'rood')) {
        const r = bol.find((x) => x.kleur === 'rood')!;
        return { id, status: 'vast', zin: r.reden, wanneer: r.laatsteRun, kostenCents: 0 };
    }

    if (kamer.slug === 'ontvangst') {
        if (b.teUitpakken > 0) {
            if (id === 'uitpaklijst') return { id, status: 'klaar', zin: `${b.teUitpakken} levering(en) klaar om uit te pakken`, wanneer: null, kostenCents: 0 };
            if (id === 'barcodekoppelaar' || id === 'ontvangstboeker') return { id, status: 'wacht_op_jou', zin: 'Wacht tot jij gaat uitpakken en scannen', wanneer: null, kostenCents: 0 };
        }
    }

    const soort = CONCEPT_VAN[id];
    if (soort) {
        const c = b.concepten.filter((x) => x.soort === soort).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
        if (c) return { id, status: c.opmerkingen > 0 ? 'vast' : 'klaar', zin: c.opmerkingen > 0 ? `${c.titel}: reviewer zag ${c.opmerkingen} punt(en)` : `${c.titel} (concept)`, wanneer: c.created_at, kostenCents: 0 };
    }
    if (id === 'etalagekeurder') {
        const laatst = b.concepten.sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
        if (laatst) return { id, status: b.concepten.some((c) => c.opmerkingen > 0) ? 'vast' : 'klaar', zin: 'Concepten gekeurd', wanneer: laatst.created_at, kostenCents: 0 };
    }

    const vakjes = VAKJES_VAN[id];
    if (vakjes && b.paspoorten.length) {
        const p = [...b.paspoorten].sort((x, y) => y.updated_at.localeCompare(x.updated_at))[0];
        const st = vakjes.map((v) => p.vakjes[v]?.status ?? 'leeg');
        if (st.some((s) => s === 'concept' || s === 'klaar')) return { id, status: 'klaar', zin: `${p.naam}: ingevuld`, wanneer: p.updated_at, kostenCents: 0 };
        const melding = vakjes.map((v) => p.vakjes[v]?.melding).find(Boolean);
        if (melding) return { id, status: 'vast', zin: `${p.naam}: ${melding}`, wanneer: p.updated_at, kostenCents: 0 };
    }

    if (kamer.slug === 'studio' && b.studioFotos.length) {
        const f = [...b.studioFotos].sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
        if (id === 'keurmeester' || id === 'belichter' || id === 'rechtzetter' || id === 'opzetter') {
            return { id, status: f.goed ? 'klaar' : id === 'keurmeester' ? 'vast' : 'klaar', zin: f.goed ? `${f.sleutel}: goedgekeurd` : `${f.sleutel}: afgekeurd`, wanneer: f.created_at, kostenCents: 0 };
        }
    }

    if (bol.length && bol.every((x) => x.kleur === 'groen')) return { id, status: 'klaar', zin: bol[0].reden, wanneer: bol[0].laatsteRun, kostenCents: 0 };
    if (bol.length) return { id, status: 'vrij', zin: bol[0].reden, wanneer: bol[0].laatsteRun, kostenCents: 0 };
    return leeg(id);
}

export function bouwStand(b: Bronnen): HotelStand {
    const bolOp = new Map(b.bolletjes.map((x) => [x.taak, x]));
    const ops = b.opdrachten ?? [];
    const kamers: KamerStand[] = KAMERS.map((kamer) => {
        const vanBord = ops.filter((o) => o.kamer === kamer.slug).sort((x, y) => (y.updated_at ?? y.created_at).localeCompare(x.updated_at ?? x.created_at));
        /* Fase 1 is open. Een gebouwde kamer gaat open zodra jij er een klus in liet draaien. */
        const open = kamer.fase === 1 || (kamer.slug in GEBOUWD && vanBord.length > 0);
        const gebouwd = kamer.fase === 1 || kamer.slug in GEBOUWD;
        const poppetje = (id: string, taken: string[] = []): PoppetjeStand => {
            if (!open) return leeg(id);
            const mijn = vanBord.filter((o) => o.wie === id);
            if (mijn.length) {
                const o = mijn[0];
                return {
                    id,
                    status: vanOpdracht(o.status),
                    zin: o.fout ?? o.onderwerp,
                    wanneer: o.updated_at ?? o.created_at,
                    kostenCents: mijn.reduce((s, x) => s + Number(x.kosten_cents ?? 0), 0),
                };
            }
            return afgeleid(kamer, id, b, bolOp, taken);
        };

        const agents = kamer.agents.map((a) => poppetje(a.id, a.taken));
        const reviewer = poppetje(kamer.reviewer.id);

        /* Het bord: eerst het echte opdrachtenbord, anders de kettingen die langs deze kamer lopen. */
        let bord: BordRegel[];
        if (vanBord.length) {
            bord = vanBord.filter((o) => o.wie === 'manager').slice(0, 8).map((o) => ({
                id: o.id, onderwerp: o.onderwerp ?? 'Opdracht', wie: 'manager', status: vanOpdracht(o.status), wanneer: o.updated_at ?? o.created_at,
            }));
            if (!bord.length) bord = vanBord.slice(0, 8).map((o) => ({ id: o.id, onderwerp: o.onderwerp ?? o.wie, wie: o.wie, status: vanOpdracht(o.status), wanneer: o.updated_at ?? o.created_at }));
        } else {
            const soorten = new Set(KETTINGEN.filter((k) => k.kamers.includes(kamer.slug) || k.los?.includes(kamer.slug)).map((k) => k.soort));
            bord = open
                ? b.ketens.filter((k) => soorten.has(k.soort)).sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 8)
                    .map((k) => ({ id: k.id, onderwerp: k.titel ?? k.soort, wie: 'manager', status: vanKeten(k, kamer.slug), wanneer: k.updated_at ?? k.created_at }))
                : [];
        }

        /* De reviewer van Factuur & prijs: zijn oordeel staat in het plan van de ketting. */
        if (open && kamer.slug === 'factuur-prijs' && reviewer.status === 'vrij') {
            const k = b.ketens.filter((x) => x.soort === 'drank' && x.plan?.review).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
            if (k?.plan?.review) {
                Object.assign(reviewer, {
                    status: k.plan.review.goed ? 'klaar' : 'vast',
                    zin: k.plan.review.goed ? `${k.titel ?? 'Factuur'}: goedgekeurd` : (k.plan.review.punten ?? [])[0] ?? 'afgekeurd',
                    wanneer: k.created_at,
                });
            }
        }

        const lopend = bord.filter((r) => r.status === 'bezig' || r.status === 'wacht_op_jou').length;
        const status = open ? zwaarste([...agents, reviewer].map((p) => p.status).concat(bord.map((r) => r.status))) : 'vrij';
        const manager: PoppetjeStand = {
            id: 'manager',
            status: !open ? 'vrij' : lopend > 0 ? 'bezig' : status === 'vast' ? 'vast' : bord.length ? 'klaar' : 'vrij',
            zin: !open ? (gebouwd ? 'Gebouwd, staat uit.' : 'Deze kamer gaat later open.') : bord.length ? `${lopend} lopend, ${bord.length} op het bord` : 'Nog geen opdrachten',
            wanneer: bord[0]?.wanneer ?? null,
            kostenCents: 0,
        };
        return { slug: kamer.slug, open, gebouwd, lampje: status, manager, agents, reviewer, bord, lopend, opdrachten: bordNu(vanBord, b.nu) };
    });

    const telBol = { groen: 0, oranje: 0, rood: 0 };
    for (const x of b.bolletjes) telBol[x.kleur]++;
    const afgekeurd = new Map<string, number>();
    for (const o of ops) if (o.status === 'vast') afgekeurd.set(o.wie, (afgekeurd.get(o.wie) ?? 0) + 1);

    return {
        bron: b.bron,
        bijgewerkt: b.nu.toISOString(),
        kamers,
        penthouse: { keuzes: b.keuzes.slice(0, 3), wachtendOpJou: b.wachtendOpJou },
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
