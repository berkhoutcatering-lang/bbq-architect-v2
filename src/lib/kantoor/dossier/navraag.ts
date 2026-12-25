/**
 * LEES-08: één kleine vraag per gegeven dat op de factuur niet te vinden was. Zuiver.
 * Mathijs leest het van het papier en tikt het in. Daarna rekent `natel` gewoon opnieuw na:
 * een verkeerd ingetikt getal laat de factuur dus niet sluiten.
 */
import { balie, natel, pasToe, type Correctie, type Lezing, type Natelling } from './lees';

export interface Vraagje { veld: string; tekst: string; soort: 'bedrag' | 'aantal' | 'btw'; }
/** Is er meer kwijt dan dit, dan is met de hand invoeren sneller dan vragen beantwoorden. */
export const MAX_VRAGEN = 8;

/** Alleen wat ontbreekt. Wat er wel staat maar niet klopt, vraagt het kantoor niet: dat staat bij de punten. */
export function vraagjes(l: Lezing): Vraagje[] {
    const uit: Vraagje[] = [];
    for (const r of l.regels) {
        const waar = `Regel ${r.nr}, ${r.omschrijving || 'zonder naam'}`;
        if (!r.bijkomend && r.aantal === null) uit.push({ veld: `regel${r.nr}.aantal`, tekst: `${waar}: welk aantal staat er?`, soort: 'aantal' });
        if (!r.bijkomend && r.prijsCents === null) uit.push({ veld: `regel${r.nr}.prijsCents`, tekst: `${waar}: wat is de prijs?`, soort: 'bedrag' });
        if (r.regeltotaalCents === null) uit.push({ veld: `regel${r.nr}.regeltotaalCents`, tekst: `${waar}: wat is het totaal van deze regel?`, soort: 'bedrag' });
        if (r.btwPct === null && r.regeltotaalCents !== 0) uit.push({ veld: `regel${r.nr}.btwPct`, tekst: `${waar}: hoeveel procent btw?`, soort: 'btw' });
    }
    if (l.kop.totaalExclCents === null) uit.push({ veld: 'kop.totaalExclCents', tekst: 'Wat is het totaal zonder btw?', soort: 'bedrag' });
    const tarieven = [...new Set(l.regels.map((r) => r.btwPct))].filter((p): p is number => p !== null && p !== 0).sort((a, b) => a - b);
    for (const p of tarieven) if (l.btwOnbewezen || !l.kop.btwCents.some((b) => b.pct === p)) uit.push({ veld: `btw.${p}`, tekst: `Hoeveel btw staat er bij ${String(p).replace('.', ',')}%?`, soort: 'bedrag' });
    if (l.kop.totaalInclCents === null) uit.push({ veld: 'kop.totaalInclCents', tekst: 'Wat is het totaal met btw?', soort: 'bedrag' });
    return uit;
}

/** "1.027,02", "€ 12,50" of "12". Een punt als komma ("12.50") mag ook; al het andere is geen bedrag. */
export function leesBedrag(t: string): number | null {
    const s = t.replace(/[€\s]/g, '');
    const m = s.match(/^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/) ?? s.match(/^(-?)(\d+)\.(\d{1,2})$/);
    if (!m) return null;
    const c = Number(m[2].replace(/\./g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
    return m[1] && c ? -c : c;
}
function leesAntwoord(soort: Vraagje['soort'], t: string): number | null {
    if (soort === 'bedrag') return leesBedrag(t);
    const s = t.replace(/[\s%]/g, '').replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s);
    return soort === 'btw' ? ([0, 9, 21].includes(n) ? n : null) : n > 0 && n <= 100_000 ? n : null;
}

/** Leeg gelaten mag: dan blijft die vraag staan. Een antwoord op iets dat niet gevraagd is telt niet. */
export function vulIn(l: Lezing, antwoorden: { veld: string; waarde: string }[], wie: string): { lezing: Lezing; natelling: Natelling; correcties: Correctie[] } | { fout: string } {
    const open = vraagjes(l);
    const gelezen: { veld: string; nieuw: number }[] = [];
    for (const a of antwoorden) {
        const v = open.find((x) => x.veld === a.veld);
        if (!v || !a.waarde.trim()) continue;
        const nieuw = leesAntwoord(v.soort, a.waarde);
        if (nieuw === null) return { fout: `"${a.waarde.trim().slice(0, 20)}" kan ik niet lezen. ${v.soort === 'btw' ? 'Vul 0, 9 of 21 in.' : v.soort === 'aantal' ? 'Vul een aantal in.' : 'Vul een bedrag in, zoals 12,50.'}` };
        gelezen.push({ veld: v.veld, nieuw });
    }
    if (!gelezen.length) return { fout: 'Er is niets ingevuld.' };
    const gewoon = gelezen.filter((g) => !g.veld.startsWith('btw.'));
    const btw = gelezen.filter((g) => g.veld.startsWith('btw.')).map((g) => ({ pct: Number(g.veld.slice(4)), cents: g.nieuw }));
    /* Btw-bedragen vullen het overzicht aan. Pas als elk tarief er staat is het overzicht bewezen. */
    const alleBtw = [...l.kop.btwCents.filter((b) => !btw.some((x) => x.pct === b.pct)), ...btw];
    const nogBtw = open.some((v) => v.veld.startsWith('btw.') && !gelezen.some((g) => g.veld === v.veld));
    const { correcties } = balie(gewoon.map((g) => ({ veld: g.veld, oud: null })), gewoon.map((g) => ({ ...g, wie, reden: 'stond niet in de lezing' })));
    if (btw.length) correcties.push({ veld: 'kop.btwCents', oud: l.kop.btwCents, nieuw: alleBtw, wie, reden: 'stond niet in de lezing' });
    const lezing = pasToe(l, correcties);
    if (btw.length && nogBtw && l.btwOnbewezen) lezing.btwOnbewezen = true;
    return { lezing, natelling: natel(lezing), correcties };
}
