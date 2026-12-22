/** Naamkaartje op een bureau: lange namen op twee regels, nooit afgekapt. */
const ACHTER = ['voorsteller', 'klaarzetter', 'herinnering', 'momentwachter', 'rapporteur', 'koppelaar', 'uitlegger', 'schrijver', 'bedenker', 'bewerker', 'rekenaar', 'keurder', 'wachter', 'zoeker', 'matcher', 'legger', 'rechter', 'planner', 'ophaler', 'checker', 'check', 'bouwer', 'boeker', 'lezer', 'maker', 'teller', 'scout', 'pitcher'];

export function naamRegels(naam: string, max = 12): string[] {
    if (naam.length <= max) return [naam];
    const streep = naam.indexOf('-');
    if (streep > 0 && streep < naam.length - 1) return [naam.slice(0, streep + 1), naam.slice(streep + 1)];
    const laag = naam.toLowerCase();
    for (const a of ACHTER) {
        if (laag.endsWith(a) && laag.length - a.length >= 3) return [naam.slice(0, naam.length - a.length), naam.slice(naam.length - a.length)];
    }
    const helft = Math.ceil(naam.length / 2);
    return [`${naam.slice(0, helft)}-`, naam.slice(helft)];
}

/** De voornaam voor de begroeting; een mailadres of leeg veld geeft geen naam. */
export function voornaamVan(naam: unknown): string | null {
    if (typeof naam !== 'string' || /[@.]/.test(naam)) return null;
    const eerste = naam.trim().split(/\s+/)[0];
    return eerste ? eerste.charAt(0).toUpperCase() + eerste.slice(1) : null;
}
