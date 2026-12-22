/**
 * Taakregister (team Onderhoud) — zuiver, geen database.
 *
 * Eén taak komt precies één keer voor per sleutel: organisatie, dossier,
 * object, taak en versie (SYNC-02). Een nieuwe poging houdt dezelfde sleutel.
 * Statussen en overgangen komen uit H5 van het masterplan. Wat er niet in de
 * tabel staat, wordt geweigerd.
 */

export const STATUSSEN = [
    'wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd',
    'uitvoering_onzeker', 'uitgevoerd', 'bevestigd', 'teruggestuurd', 'afgewezen', 'verouderd', 'overgeslagen',
] as const;
export type Status = (typeof STATUSSEN)[number];

/** Vijf lampjes op de telefoon (H5). Verouderd wordt niet getoond. */
export type Lampje = 'wacht' | 'bezig' | 'wacht_op_jou' | 'vast' | 'klaar' | null;
export const LAMPJE: Record<Status, Lampje> = {
    wacht_op_bron: 'wacht', gereed: 'wacht', bezig: 'bezig', mens_nodig: 'wacht_op_jou', controle_nodig: 'bezig',
    akkoord_nodig: 'wacht_op_jou', goedgekeurd: 'bezig', uitvoering_onzeker: 'vast', uitgevoerd: 'bezig',
    bevestigd: 'klaar', teruggestuurd: 'bezig', afgewezen: 'klaar', verouderd: null, overgeslagen: 'klaar',
};

export type Wie = 'manager' | 'rol' | 'mens' | 'reviewer' | 'mathijs' | 'regel' | 'uitvoerder' | 'herstelbewaker' | 'standlezer' | 'registerbeheerder';

const OPEN: Status[] = ['wacht_op_bron', 'gereed', 'bezig', 'mens_nodig', 'controle_nodig', 'akkoord_nodig', 'goedgekeurd', 'uitvoering_onzeker', 'uitgevoerd', 'teruggestuurd'];

/** De overgangen uit H5: van, naar, wie het mag. */
export const OVERGANGEN: { van: Status | 'nieuw'; naar: Status; wie: Wie[] }[] = [
    { van: 'nieuw', naar: 'wacht_op_bron', wie: ['manager'] },
    { van: 'nieuw', naar: 'gereed', wie: ['manager'] },
    { van: 'wacht_op_bron', naar: 'gereed', wie: ['manager'] },
    { van: 'gereed', naar: 'overgeslagen', wie: ['manager'] },
    { van: 'gereed', naar: 'bezig', wie: ['rol'] },
    { van: 'bezig', naar: 'mens_nodig', wie: ['rol'] },
    { van: 'mens_nodig', naar: 'controle_nodig', wie: ['mens'] },
    { van: 'bezig', naar: 'controle_nodig', wie: ['rol'] },
    { van: 'controle_nodig', naar: 'bevestigd', wie: ['reviewer'] },
    { van: 'controle_nodig', naar: 'akkoord_nodig', wie: ['reviewer'] },
    { van: 'controle_nodig', naar: 'teruggestuurd', wie: ['reviewer'] },
    { van: 'teruggestuurd', naar: 'bezig', wie: ['manager'] },
    { van: 'teruggestuurd', naar: 'mens_nodig', wie: ['manager'] },
    { van: 'akkoord_nodig', naar: 'goedgekeurd', wie: ['mathijs', 'regel'] },
    { van: 'akkoord_nodig', naar: 'afgewezen', wie: ['mathijs'] },
    { van: 'akkoord_nodig', naar: 'teruggestuurd', wie: ['mathijs'] },
    { van: 'goedgekeurd', naar: 'uitgevoerd', wie: ['uitvoerder'] },
    { van: 'goedgekeurd', naar: 'uitvoering_onzeker', wie: ['uitvoerder'] },
    { van: 'uitvoering_onzeker', naar: 'uitgevoerd', wie: ['uitvoerder', 'herstelbewaker'] },
    { van: 'uitvoering_onzeker', naar: 'goedgekeurd', wie: ['herstelbewaker'] },
    { van: 'uitgevoerd', naar: 'bevestigd', wie: ['reviewer', 'standlezer'] },
    // Onzeker eerst teruglezen; uitgevoerd krijgt een correctie. Die twee verouderen dus nooit.
    ...OPEN.filter((s) => s !== 'uitvoering_onzeker' && s !== 'uitgevoerd').map((van) => ({ van, naar: 'verouderd' as Status, wie: ['registerbeheerder'] as Wie[] })),
];

export function magOvergang(van: Status | 'nieuw', naar: Status, wie: Wie): boolean {
    return OVERGANGEN.some((o) => o.van === van && o.naar === naar && o.wie.includes(wie));
}

export interface Taak {
    sleutel: string;
    orgId: string;
    dossierId: string;
    object: string;
    taakId: string;
    versie: number;
    team: string;
    status: Status;
    poging: number;
    resultaat: unknown;
    bewijs: unknown;
    foutreden: string | null;
    voorgangers: string[];
    /** Was dit met de hand? ("Ik neem dit over") */
    handmatig: boolean;
}

export function sleutel(k: { orgId: string; dossierId: string; object: string; taakId: string; versie: number }): string {
    return [k.orgId, k.dossierId, k.object, k.taakId, `v${k.versie}`].join('|');
}

export class OngeldigeOvergang extends Error {
    constructor(public van: string, public naar: string, public wie: string) {
        super(`overgang ${van} → ${naar} door ${wie} mag niet`);
    }
}

export const KLAAR: Status[] = ['bevestigd', 'overgeslagen'];
export const MAX_POGINGEN = 3;

/**
 * Het register zelf: een kaart sleutel → taak, en een logboek dat alleen
 * aanvult (SYNC-08). Bewaart nooit de inhoud van een document.
 */
export class Register {
    readonly taken = new Map<string, Taak>();

    constructor(private log: (r: LogInvoer) => void = () => {}) {}

    /** SYNC-02: zelfde sleutel → het bestaande resultaat; anders een nieuwe taak. */
    bied(n: Omit<Taak, 'sleutel' | 'status' | 'poging' | 'resultaat' | 'bewijs' | 'foutreden' | 'handmatig'> & { gereed?: boolean }): { nieuw: boolean; taak: Taak } {
        const s = sleutel(n);
        const er = this.taken.get(s);
        if (er) return { nieuw: false, taak: er };
        const status: Status = n.gereed === false ? 'wacht_op_bron' : 'gereed';
        const taak: Taak = {
            sleutel: s, orgId: n.orgId, dossierId: n.dossierId, object: n.object, taakId: n.taakId, versie: n.versie,
            team: n.team, voorgangers: n.voorgangers, status, poging: 1, resultaat: null, bewijs: null, foutreden: null, handmatig: false,
        };
        this.taken.set(s, taak);
        this.log({ taak: s, wie: 'manager', van: 'nieuw', naar: status });
        return { nieuw: true, taak };
    }

    zet(s: string, naar: Status, wie: Wie, extra: { resultaat?: unknown; bewijs?: unknown; foutreden?: string } = {}): Taak {
        const t = this.taken.get(s);
        if (!t) throw new Error(`taak ${s} bestaat niet`);
        if (!magOvergang(t.status, naar, wie)) throw new OngeldigeOvergang(t.status, naar, wie);
        const van = t.status;
        t.status = naar;
        if (naar === 'bezig' && van === 'teruggestuurd') t.poging += 1;
        if (extra.resultaat !== undefined) t.resultaat = extra.resultaat;
        if (extra.bewijs !== undefined) t.bewijs = extra.bewijs;
        if (extra.foutreden !== undefined) t.foutreden = extra.foutreden;
        this.log({ taak: s, wie, van, naar });
        return t;
    }

    /** Snelweg voor software-taken: gereed → bezig → controle → bevestigd, met resultaat. */
    rond(s: string, resultaat: unknown): Taak {
        this.zet(s, 'bezig', 'rol');
        this.zet(s, 'controle_nodig', 'rol', { resultaat });
        return this.zet(s, 'bevestigd', 'reviewer');
    }

    vanDossier(dossierId: string): Taak[] {
        return [...this.taken.values()].filter((t) => t.dossierId === dossierId);
    }
}

export interface LogInvoer { taak: string; wie: string; van: string; naar: string }

/* ---------- SYNC-03 Wachtrijbeheerder ---------- */

/** Een taak mag starten als hij gereed is en al zijn voorgangers klaar zijn. */
export function uitvoerbaar(t: Pick<Taak, 'status' | 'voorgangers'>, statusVan: (taakId: string) => Status | undefined): boolean {
    if (t.status !== 'gereed') return false;
    return t.voorgangers.every((v) => {
        const s = statusVan(v);
        return s !== undefined && KLAAR.includes(s);
    });
}

/* ---------- SYNC-04 Versiebewaker ---------- */

/**
 * Een bronveld wijzigt. Alleen taken die van dat veld zijn afgeleid en nog
 * open zijn, worden verouderd. Taken die uitgevoerd zijn, of misschien uitgevoerd
 * zijn, blijven staan en krijgen een correctietaak.
 */
export function verouder(reg: Register, dossierId: string, afgeleid: (t: Taak) => boolean): { verouderd: string[]; correctie: string[] } {
    const verouderd: string[] = [];
    const correctie: string[] = [];
    for (const t of reg.vanDossier(dossierId)) {
        if (!afgeleid(t)) continue;
        if (magOvergang(t.status, 'verouderd', 'registerbeheerder')) {
            reg.zet(t.sleutel, 'verouderd', 'registerbeheerder');
            verouderd.push(t.sleutel);
        } else if (t.status === 'uitvoering_onzeker' || t.status === 'uitgevoerd' || t.status === 'bevestigd') {
            correctie.push(t.sleutel);
        }
    }
    return { verouderd, correctie };
}

/* ---------- SYNC-06 Herstelmedewerker ---------- */

export type Foutsoort = 'technisch' | 'onzeker_uitgevoerd' | 'inhoudelijk';
export type Herstel =
    | { doe: 'opnieuw'; sleutel: string }
    | { doe: 'teruglezen' }
    | { doe: 'mens'; reden: string };

/** Leestaken mag je herhalen. Een onzekere schrijfactie eerst teruglezen, nooit blind herhalen. */
export function herstel(t: Pick<Taak, 'sleutel' | 'poging'>, fout: Foutsoort, veiligHerhaalbaar: boolean): Herstel {
    if (fout === 'onzeker_uitgevoerd') return { doe: 'teruglezen' };
    if (fout === 'technisch' && veiligHerhaalbaar && t.poging < MAX_POGINGEN) return { doe: 'opnieuw', sleutel: t.sleutel };
    return { doe: 'mens', reden: fout === 'technisch' ? 'maximum aantal pogingen bereikt' : 'inhoudelijke fout' };
}
