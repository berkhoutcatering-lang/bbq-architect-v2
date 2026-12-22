/**
 * Nummers van een leverancier nakijken voordat ze bewaard worden — zuiver, geen database.
 *
 * Het kantoor herkent een leverancier alleen op KvK, btw-nummer of IBAN. Een
 * tikfout of ons eigen nummer hier koppelt straks facturen aan de verkeerde.
 * Bewaard wordt het nummer zoals gedrukt; vergelijken gaat via normId en normBtw.
 */
import { normBtw, normId, type Identiteit } from './dossier/plek';

export interface Nummers { kvk: string | null; btw: string | null; iban: string | null }
export type NummerFouten = Partial<Record<keyof Nummers, string>>;

/** Alleen voor het nakijken van de vorm: punten en streepjes tellen dan niet mee. */
const kaal = (s: string) => normId(s).replace(/[.\-]/g, '');

/** Vaste lengte per land; een land dat hier niet staat, wordt alleen op het controlegetal nagekeken. */
const IBAN_LENGTE: Record<string, number> = { NL: 18, BE: 16, DE: 22, FR: 27, LU: 20, GB: 22, IE: 22, DK: 18, AT: 20, CH: 21, ES: 24, IT: 27, PL: 28, SE: 24, CZ: 24 };

function ibanKlopt(ruw: string): boolean {
    const s = kaal(ruw);
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
    if (s.length !== (IBAN_LENGTE[s.slice(0, 2)] ?? s.length)) return false;
    let rest = 0;
    for (const t of s.slice(4) + s.slice(0, 4)) rest = Number(`${rest}${parseInt(t, 36)}`) % 97;
    return rest === 1;
}

/** Nederlands (met of zonder NL): negen cijfers, een B en twee cijfers. Ander land: landcode en het nummer. Alleen de vorm. */
function btwKlopt(ruw: string): boolean {
    const s = kaal(ruw);
    if (/^(NL|\d)/.test(s)) return /^(NL)?\d{9}B\d{2}$/.test(s);
    if (/^CHE/.test(s)) return /^CHE\d{9}(MWST|TVA|IVA)?$/.test(s);
    return /^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|GB|HR|HU|IE|IT|LT|LU|LV|MT|PL|PT|RO|SE|SI|SK|XI)(?=.*\d)[A-Z0-9]{2,12}$/.test(s);
}

const VORM: Record<keyof Nummers, { klopt: (s: string) => boolean; fout: string }> = {
    kvk: { klopt: (s) => /^\d{8}$/.test(kaal(s)), fout: 'Een KvK-nummer heeft 8 cijfers.' },
    btw: { klopt: btwKlopt, fout: 'Dit btw-nummer klopt niet. Nederlands is het NL, negen cijfers, een B en twee cijfers.' },
    iban: { klopt: ibanKlopt, fout: 'Dit rekeningnummer klopt niet. Kijk het nog eens na op de factuur.' },
};

/** Per veld wat er mis is; leeg object = alles goed. Een leeg veld is goed. */
export function keurNummers(n: Nummers, anderen: Identiteit[], eigen: Omit<Identiteit, 'id' | 'naam'>[]): NummerFouten {
    const fouten: NummerFouten = {};
    for (const veld of ['kvk', 'btw', 'iban'] as const) {
        const w = n[veld];
        if (!w || !normId(w)) continue;
        const norm = (s?: string | null) => { const x = kaal(s ?? ''); return veld === 'btw' ? normBtw(x) : x; };
        const ander = anderen.find((l) => norm(l[veld]) === norm(w));
        if (!VORM[veld].klopt(w)) fouten[veld] = VORM[veld].fout;
        else if (eigen.some((e) => norm(e[veld]) === norm(w))) fouten[veld] = 'Dit is ons eigen nummer. Vul het nummer van de leverancier in.';
        else if (ander) fouten[veld] = `Dit nummer staat al bij ${ander.naam}.`;
    }
    return fouten;
}
