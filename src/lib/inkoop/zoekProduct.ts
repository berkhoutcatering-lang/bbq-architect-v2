/** Producten op alfabet, met elk getypt woord ergens in de naam. Begint de naam ermee, dan staat hij bovenaan. */
const kaal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function zoekProducten<T extends { naam: string }>(producten: readonly T[], tekst: string, max = 50): { rijen: T[]; meer: number } {
    const q = kaal(tekst).trim(), delen = q.split(/\s+/).filter(Boolean);
    const goed = producten.map((p) => ({ p, naam: kaal(p.naam) })).filter((x) => delen.every((d) => x.naam.includes(d)));
    goed.sort((a, b) => (q ? Number(b.naam.startsWith(q)) - Number(a.naam.startsWith(q)) : 0) || a.p.naam.localeCompare(b.p.naam, 'nl'));
    return { rijen: goed.slice(0, max).map((x) => x.p), meer: Math.max(0, goed.length - max) };
}
