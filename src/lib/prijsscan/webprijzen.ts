/** Webprijzen: wat andere winkels vragen, naast jouw prijs. Zuiver; de rijen komen uit winkel_prijsbronnen (één per dag gelezen). */
import { sleutel } from '@/lib/kantoor/drankketen';

export interface BronRij { bier: string; winkel: string; url: string; prijs_cents: number; inhoud_cl: number | null; gezien_op: string; gestopt?: boolean | null }
export interface WebProduct { id: string; naam: string; winkelprijs_incl_cents: number | null; eenheid: string }

export interface Link { url: string; winkel: string; cents: number; gezienOp: string; vorigeCents: number | null; vorigeOp: string | null; oud: boolean }
export interface WebRij {
    productId: string; naam: string; eigenCents: number | null; links: Link[];
    /** De laagste en hoogste prijs die nog vers is; null zonder verse prijs. */
    laag: number | null; hoog: number | null;
    /** Jouw prijs min de middelste van de andere winkels, in centen. */
    verschil: number | null;
}

/** Na zoveel dagen wordt een link opnieuw gelezen. */
export const LEES_NA = 7;
/** Zo oud telt een prijs niet meer mee in de vergelijking. */
export const OUD_NA = 30;
export const dagenTussen = (van: string, tot: string) => Math.round((Date.parse(`${tot}T12:00:00Z`) - Date.parse(`${van}T12:00:00Z`)) / 86_400_000);

const perLink = (rijen: readonly BronRij[]) => {
    const op = new Map<string, BronRij[]>();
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
        return [{ productId: p[0].id, naam: p[0].naam, eigenCents: eigen, links: lijst.sort((a, b) => a.cents - b.cents), laag: vers.length ? Math.min(...vers) : null, hoog: vers.length ? Math.max(...vers) : null, verschil: eigen === null || m === null ? null : eigen - m }];
    }).sort((a, b) => (b.verschil ?? -Infinity) - (a.verschil ?? -Infinity) || a.naam.localeCompare(b.naam, 'nl'));
}

/** Welke links zijn vandaag aan de beurt. Lukt het vier weken niet, dan proberen we het nog één keer per vier weken. */
export function aanDeBeurt(bronnen: readonly BronRij[], vandaag: string, max: number): BronRij[] {
    return perLink(bronnen).map((l) => l[0])
        .filter((r) => { const d = dagenTussen(r.gezien_op, vandaag); return d >= LEES_NA && (d <= 28 || d % 28 === 0); })
        .sort((a, b) => a.gezien_op.localeCompare(b.gezien_op) || a.url.localeCompare(b.url)).slice(0, max);
}

/** Meer dan de helft anders dan vorige keer is vaker een andere verpakking dan een nieuwe prijs. */
export const vreemdVerschil = (oud: number, nieuw: number) => nieuw > oud * 1.5 || nieuw < oud / 1.5;
