/** De voornaam voor de begroeting; een mailadres of leeg veld geeft geen naam. */
export function voornaamVan(naam: unknown): string | null {
    if (typeof naam !== 'string' || /[@.]/.test(naam)) return null;
    const eerste = naam.trim().split(/\s+/)[0];
    return eerste ? eerste.charAt(0).toUpperCase() + eerste.slice(1) : null;
}
