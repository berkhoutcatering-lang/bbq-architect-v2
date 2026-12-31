/** Alleen een raming. Geen voorraad muteren of tijd uit omschrijvingen raden. */
interface Taak { klaar: boolean; minuten?: number | null }
interface Regel {
    soort: string; klaar: boolean; klusId?: number; taken?: readonly Taak[];
}
export interface DagWerk { dag: string; bekend: number; onbekend: number }

export function telWerk(
    dagen: readonly { dag: string; regels: readonly Regel[] }[],
    klussen: readonly (Taak & { id: number; dag: string })[],
    voorstellen: readonly { dag: string; minuten?: number | null }[],
): DagWerk[] {
    const keuken = new Map(klussen.map(k => [k.id, k]));
    return dagen.map(({ dag, regels }) => {
        let bekend = 0, onbekend = 0;
        function tel(min?: number | null) {
            if (typeof min === 'number' && Number.isFinite(min) && min > 0) bekend += Math.ceil(min);
            else onbekend++;
        }
        // De planning bepaalt dag en status. Klussen leveren alleen de duur.
        for (const r of regels) {
            if (r.klaar) continue;
            if (r.soort === 'voorbereiding' && r.taken?.length) {
                for (const t of r.taken) if (!t.klaar) tel(t.minuten);
            } else if (r.soort === 'keuken' && r.klusId !== undefined) {
                const k = keuken.get(r.klusId);
                tel(k?.dag === dag && !k.klaar ? k.minuten : null);
            } else tel();
        }
        for (const v of voorstellen) if (v.dag === dag) tel(v.minuten);
        return { dag, bekend, onbekend };
    });
}

export interface Actie {
    naam: string; voorraad: number; vraag: number; stukCent: number; vastCent: number;
    maken: [number, number]; inpakken: [number, number];
}
export interface Tijd { dag: string; vrij: number }
const geldig = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 1000000;

/** Dagbudgetten na bestaand werk. Vaste minuten per stap plus minuten per set. */
export function berekenActie(a: Actie, maak: Tijd, pak: Tijd, uurCent: number) {
    if (!maak.dag || !pak.dag || maak.dag > pak.dag || ![maak.vrij, pak.vrij, uurCent,
        a.voorraad, a.vraag, a.stukCent, a.vastCent, ...a.maken, ...a.inpakken].every(geldig)
        || !uurCent || !a.maken[1] || !a.inpakken[1]) return null;

    const [m, mp] = a.maken, [p, pp] = a.inpakken;
    const grenzen: [string, number][] = [['voorraad', a.voorraad], ['vraag', a.vraag]];
    if (maak.dag === pak.dag) {
        if (maak.vrij !== pak.vrij) return null;
        grenzen.push(['dagtijd', Math.floor((maak.vrij - m - p) / (mp + pp))]);
    } else {
        grenzen.push(['maken', Math.floor((maak.vrij - m) / mp)], ['inpakken', Math.floor((pak.vrij - p) / pp)]);
    }
    const aantal = Math.max(0, Math.min(...grenzen.map(([, n]) => n)));
    const grens = grenzen.filter(([, n]) => Math.max(0, n) === aantal).map(([naam]) => naam).join(' en ');
    const maakMin = aantal ? m + mp * aantal : 0;
    const pakMin = aantal ? p + pp * aantal : 0;
    const minuten = maakMin + pakMin;
    const cent = aantal ? aantal * a.stukCent - a.vastCent - Math.round(minuten * uurCent / 60) : 0;
    return { naam: a.naam, aantal, grens, maakMin, pakMin, minuten, cent };
}

export function vergelijk(acties: Actie[], maak: Tijd, pak: Tijd, uurCent: number, ondergrens: number) {
    const opties = acties.map(a => berekenActie(a, maak, pak, uurCent));
    if (!geldig(ondergrens) || opties.some(o => o === null)) return null;
    const geldigAanbod = opties.filter(o => o !== null);
    const beste = geldigAanbod.filter(o => o.aantal && o.cent > 0 && o.cent >= ondergrens)
        .sort((a, b) => b.cent - a.cent || a.minuten - b.minuten)[0] ?? null;
    return { opties: geldigAanbod, beste };
}

/** Lege invoer blijft onbekend. Bedragen zonder drijvendekomma-afronding. */
export function lees(tekst: string, geld = false): number {
    if (!(geld ? /^\d{1,7}([.,]\d{1,2})?$/ : /^\d{1,7}$/).test(tekst)) return NaN;
    const [heel, fractie = ''] = tekst.split(/[.,]/);
    return geld ? Number(heel) * 100 + Number(fractie.padEnd(2, '0')) : Number(heel);
}
