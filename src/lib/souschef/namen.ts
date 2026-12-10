// Namen van een briefje: handschrift wordt vaak net verkeerd gelezen ("Bericht" voor
// "Berkhof"). Hier wordt gerekend welke bekende naam erop lijkt. Zuiver, zonder database.

export interface BekendeNaam {
    naam: string;
    telefoon: string | null;
    bron: 'klanten' | 'bestelling';
    /** Laatste bestelling (JJJJ-MM-DD), als die er is. */
    laatst: string | null;
}

const woorden = (t: string) =>
    t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3);

function afstand(a: string, b: string): number {
    const vorige = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let links = i;
        let schuin = i - 1;
        for (let j = 1; j <= b.length; j++) {
            const boven = vorige[j]!;
            const nieuw = Math.min(boven + 1, links + 1, schuin + (a[i - 1] === b[j - 1] ? 0 : 1));
            schuin = boven;
            vorige[j] = nieuw;
            links = nieuw;
        }
    }
    return vorige[b.length]!;
}

/** 0 … 1: hoe goed één gelezen woord op een woord uit de naam past. Een gedeeld begin telt zwaar. */
function woordScore(gelezen: string, bekend: string): number {
    if (gelezen === bekend) return 1;
    const gelijk = 1 - afstand(gelezen, bekend) / Math.max(gelezen.length, bekend.length);
    let begin = 0;
    while (begin < Math.min(gelezen.length, bekend.length) && gelezen[begin] === bekend[begin]) begin++;
    return Math.min(0.99, gelijk * 0.6 + Math.min(begin, 4) / 4 * 0.4);
}

/** Hoe goed de gelezen tekst op een bekende naam lijkt: per gelezen woord het best passende woord. */
export function lijktOp(gelezen: string, bekend: string): number {
    const g = woorden(gelezen);
    const b = woorden(bekend);
    if (!g.length || !b.length) return 0;
    const scores = g.map((w) => Math.max(...b.map((x) => woordScore(w, x))));
    return Math.max(...scores) * 0.7 + (scores.reduce((s, x) => s + x, 0) / scores.length) * 0.3;
}

/** Zoekstukjes voor de database: de eerste drie letters van elk woord. */
export function zoekBegins(gelezen: string): string[] {
    return [...new Set(woorden(gelezen).map((w) => w.slice(0, 3)))].slice(0, 4);
}

/** De beste treffers, één per naam (de nieuwste bestelling wint), alleen als ze echt lijken. */
export function besteNamen(gelezen: string, kandidaten: BekendeNaam[], max = 8): (BekendeNaam & { lijkt: number })[] {
    const per = new Map<string, BekendeNaam & { lijkt: number }>();
    for (const k of kandidaten) {
        const sleutel = k.naam.trim().toLowerCase();
        if (!sleutel) continue;
        const lijkt = Math.round(lijktOp(gelezen, k.naam) * 100) / 100;
        if (lijkt < 0.5) continue;
        const al = per.get(sleutel);
        if (!al || (!al.telefoon && k.telefoon) || (k.laatst && (!al.laatst || k.laatst > al.laatst))) {
            per.set(sleutel, { ...k, telefoon: k.telefoon ?? al?.telefoon ?? null, laatst: [k.laatst, al?.laatst].filter(Boolean).sort().at(-1) ?? null, lijkt });
        }
    }
    return [...per.values()].sort((a, b) => b.lijkt - a.lijkt || (b.laatst ?? '').localeCompare(a.laatst ?? '')).slice(0, max);
}
