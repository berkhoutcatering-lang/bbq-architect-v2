/** Webprijzen: wat andere winkels vragen, naast jouw prijs. Zuiver; de rijen komen uit winkel_prijsbronnen (één per dag gelezen). */
import { sleutel } from '@/lib/kantoor/drankketen';

export interface BronRij { bier: string; winkel: string; url: string; prijs_cents: number; inhoud_cl: number | null; gezien_op: string; gestopt?: boolean | null }
export interface WebProduct { id: string; naam: string; winkelprijs_incl_cents: number | null; eenheid: string; prijs_per: number }

export interface Link { url: string; winkel: string; cents: number; gezienOp: string; vorigeCents: number | null; vorigeOp: string | null; oud: boolean }
export interface WebRij {
    productId: string; naam: string; eigenCents: number | null; links: Link[];
    /** De laagste en hoogste prijs die nog vers is; null zonder verse prijs. */
    laag: number | null; hoog: number | null;
    /** Jouw prijs min het midden van de andere winkels, in centen. Null als er niets te vergelijken is. */
    verschil: number | null;
    /** Jouw prijs geldt voor een gewicht of een aantal, die van een ander voor een heel pak: "per 100 gram". Null = gewoon per stuk. */
    andereMaat: string | null;
}

/** Na zoveel dagen wordt een link opnieuw gelezen. */
export const LEES_NA = 7;
/** Zo oud telt een prijs niet meer mee in de vergelijking. */
export const OUD_NA = 30;
export const dagenTussen = (van: string, tot: string) => Math.round((Date.parse(`${tot}T12:00:00Z`) - Date.parse(`${van}T12:00:00Z`)) / 86_400_000);

export const perLink = <T extends BronRij>(rijen: readonly T[]) => {
    const op = new Map<string, T[]>();
    for (const r of rijen) { const k = `${r.bier}|${r.url}`; const l = op.get(k); if (l) l.push(r); else op.set(k, [r]); }
    return [...op.values()].map((l) => l.sort((a, b) => b.gezien_op.localeCompare(a.gezien_op))).filter((l) => !l.some((r) => r.gestopt));
};

function midden(n: number[]): number | null {
    if (!n.length) return null;
    const s = [...n].sort((a, b) => a - b), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function webRijen(producten: readonly WebProduct[], bronnen: readonly BronRij[], vandaag: string): WebRij[] {
    const opNaam = new Map<string, WebProduct[]>();
    for (const p of producten) { const k = sleutel(p.naam); opNaam.set(k, [...(opNaam.get(k) ?? []), p]); }
    const links = new Map<string, Link[]>();
    for (const l of perLink(bronnen)) {
        const nu = l[0], vorige = l.find((r) => r.prijs_cents !== nu.prijs_cents) ?? null;
        links.set(nu.bier, [...(links.get(nu.bier) ?? []), { url: nu.url, winkel: nu.winkel, cents: nu.prijs_cents, gezienOp: nu.gezien_op, vorigeCents: vorige?.prijs_cents ?? null, vorigeOp: vorige?.gezien_op ?? null, oud: dagenTussen(nu.gezien_op, vandaag) > OUD_NA }]);
    }
    return [...links].flatMap(([k, lijst]) => {
        const p = opNaam.get(k);
        /* Twee producten met dezelfde naam: dan is niet te zeggen bij welke de prijs hoort. */
        if (p?.length !== 1) return [];
        const vers = lijst.filter((l) => !l.oud).map((l) => l.cents), m = midden(vers), eigen = p[0].winkelprijs_incl_cents;
        const andereMaat = p[0].eenheid === 'gram' ? (p[0].prijs_per === 1000 ? 'per kilo' : `per ${p[0].prijs_per} gram`) : p[0].prijs_per !== 1 ? `per ${p[0].prijs_per} stuks` : null;
        return [{ productId: p[0].id, naam: p[0].naam, eigenCents: eigen, links: lijst.sort((a, b) => a.cents - b.cents), laag: vers.length ? Math.min(...vers) : null, hoog: vers.length ? Math.max(...vers) : null, andereMaat, verschil: eigen === null || m === null || andereMaat !== null ? null : eigen - m }];
    }).sort((a, b) => (b.verschil ?? -Infinity) - (a.verschil ?? -Infinity) || a.naam.localeCompare(b.naam, 'nl'));
}

/** Links waarvan de naam bij geen enkel product past, of bij twee. Ze worden nog gelezen, maar staan nergens bij. */
export function losseLinks(producten: readonly WebProduct[], bronnen: readonly BronRij[]): string[] {
    const n = new Map<string, number>();
    for (const p of producten) { const k = sleutel(p.naam); n.set(k, (n.get(k) ?? 0) + 1); }
    return [...new Set(perLink(bronnen).map((l) => l[0].bier).filter((b) => n.get(b) !== 1))].sort((a, b) => a.localeCompare(b, 'nl'));
}

/** Zo lang is een link gewoon aan de beurt. Daarna lukte het lezen blijkbaar niet. */
const ACHTER_NA = LEES_NA + 3;

/**
 * Welke links zijn vandaag aan de beurt. Lukt het vier weken niet, dan proberen we het nog één keer per vier weken.
 * Links die al een tijd niet lukken komen achteraan en nemen hooguit een kwart van de plekken, elke dag andere.
 */
export function aanDeBeurt(bronnen: readonly BronRij[], vandaag: string, max: number): BronRij[] {
    const beurt = perLink(bronnen).map((l) => ({ r: l[0], d: dagenTussen(l[0].gezien_op, vandaag) }))
        .filter(({ d }) => d >= LEES_NA && (d <= 28 || d % 28 === 0))
        .sort((a, b) => b.d - a.d || a.r.url.localeCompare(b.r.url));
    const goed = beurt.filter((x) => x.d <= ACHTER_NA), achter = beurt.filter((x) => x.d > ACHTER_NA);
    const plekken = Math.min(achter.length, Math.max(Math.floor(max / 4), max - goed.length));
    const start = achter.length ? (dagenTussen('2020-01-01', vandaag) * Math.max(plekken, 1)) % achter.length : 0;
    const nu = [...achter.slice(start), ...achter.slice(0, start)].slice(0, plekken);
    return [...goed.slice(0, max - nu.length), ...nu].map((x) => x.r);
}

/** Meer dan de helft anders dan vorige keer is vaker een andere verpakking dan een nieuwe prijs. */
export const vreemdVerschil = (oud: number, nieuw: number) => nieuw > oud * 1.5 || nieuw < oud / 1.5;
