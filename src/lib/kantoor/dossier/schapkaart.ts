/**
 * ETIKET-04 Schapkaartmaker (T07): het kaartje met naam, eenheid, prijs en
 * versie, in zwart-wit. Alleen met een goedgekeurde prijsversie.
 *
 * Zelfde maat en lettertypes als het bestaande railkaartje (content/kaartje.ts,
 * in kleur); dat blijft ongemoeid. De onderste 3 mm valt achter de rail, dus
 * daar staat niets.
 */
import { createCanvas } from '@napi-rs/canvas';
import { H, laadLettertypes, W } from '../content/kaartje';
import { isMooi } from '../ontvangst/prijsrekenaar';
import type { Prijsversie } from './prijs';

export interface Schapkaart { artikelId: string; naam: string; eenheid: string; prijsCents: number; prijsTekst: string; prijsversie: number; meldingen: string[] }

export function maakSchapkaart(r: { artikelId: string; naam: string | null; eenheid: string | null; prijs: Prijsversie | null }): Schapkaart | { wacht: string } {
    if (!r.prijs?.besluitId) return { wacht: 'de prijs is nog niet goedgekeurd' };
    if (!r.naam?.trim()) return { wacht: 'de naam ontbreekt' };
    if (!r.eenheid?.trim()) return { wacht: 'de eenheid ontbreekt' };
    const c = r.prijs.prijsCents;
    return {
        artikelId: r.artikelId, naam: r.naam.trim(), eenheid: r.eenheid.trim(), prijsCents: c, prijsversie: r.prijs.versie,
        prijsTekst: `€ ${Math.floor(c / 100)},${String(c % 100).padStart(2, '0')}`, meldingen: isMooi(c) ? [] : ['dit is geen mooie prijs'],
    };
}

/** Wat opnieuw geprint moet worden: het kaartje in het schap heeft een andere prijsversie dan nu geldt. */
export function herprintlijst(inSchap: { artikelId: string; prijsversie: number }[], geldig: Schapkaart[]): Schapkaart[] {
    return geldig.filter((g) => inSchap.find((s) => s.artikelId === g.artikelId)?.prijsversie !== g.prijsversie);
}

/** Tekent het kaartje, zwart op wit. Een lange naam krijgt twee regels en krimpt; past hij dan nog niet, dan staat dat in de meldingen. */
export function schapkaartPng(k: Schapkaart, s = 12): { png: Buffer; meldingen: string[] } {
    laadLettertypes();
    const cv = createCanvas(W * s, H * s), x = cv.getContext('2d'), meldingen = [...k.meldingen];
    const PT = 0.3528 * s, pad = 4 * s, breed = W * s - 2 * pad;
    const zet = (gewicht: number, pt: number, fam = 'Bitter') => { x.font = `${gewicht} ${pt * PT}px "${fam}"`; };
    x.fillStyle = 'white'; x.fillRect(0, 0, W * s, H * s);
    x.fillStyle = 'black'; x.textBaseline = 'alphabetic';
    zet(700, 8); x.fillText('HOP & BITES', pad, 7.4 * s);
    x.fillRect(pad, 9.2 * s, breed, 0.35 * s);

    const breek = (pt: number) => {
        zet(800, pt);
        const uit: string[] = [''];
        for (const w of k.naam.split(/\s+/)) {
            const i = uit.length - 1, t = uit[i] ? `${uit[i]} ${w}` : w;
            if (uit[i] && x.measureText(t).width > breed) uit.push(w); else uit[i] = t;
        }
        return uit;
    };
    const past = (r: string[]) => r.length <= 2 && r.every((t) => x.measureText(t).width <= breed);
    let pt = 20, regels = breek(pt);
    while (pt > 10 && !past(regels)) { pt -= 0.5; regels = breek(pt); }
    if (!past(regels)) meldingen.push('de naam past niet op het kaartje');
    regels.slice(0, 2).forEach((t, i) => x.fillText(t, pad, (17.6 + i * pt * 0.3528 * 1.08) * s));

    zet(600, 12, 'Barlow Semi Condensed'); x.fillText(k.eenheid, pad, 44 * s);
    zet(800, 38); x.textAlign = 'right'; x.fillText(k.prijsTekst, W * s - pad, 44 * s);
    x.textAlign = 'left'; zet(500, 6, 'Barlow Semi Condensed'); x.fillText(`prijsversie ${k.prijsversie}`, pad, 39.4 * s);
    return { png: cv.toBuffer('image/png'), meldingen };
}
