/**
 * De laatst bekende stand, bewaard op dit toestel.
 *
 * Openen begon elke keer leeg en wachtte dan op de traagste vraag (gemeten 31 december 2026: het
 * beginscherm was na 4,4 seconden pas vol). Nu staat er meteen wat je de vorige keer zag, en wordt
 * het op de achtergrond ververst. Het bewaarde wordt getoond, nooit vertrouwd:
 *   - er wordt altijd ververst;
 *   - tot dat gelukt is, zegt het scherm van wanneer de stand is (components/StandVan);
 *   - wijzigen kan pas na het verversen (useSupabase, de bestellijst).
 *
 * Per gebruiker en per bedrijf. Een andere gebruiker of uitloggen wist alles. Een nieuwe versie van
 * de app begint leeg: een oude vorm mag een nieuw scherm nooit laten struikelen.
 * Geen lonen, instellingen of inlogsleutels: alleen wat hieronder of in de bron zelf is aangewezen.
 */
const KOP = 'ba-stand:';
const VERSIE = process.env.NEXT_PUBLIC_BA_VERSIE || 'dev';
/** Van zaterdagavond tot dinsdagochtend is de winkel dicht; een week is ruim. */
export const BEWAAR_MS = 7 * 86_400_000;
/** Browsers geven ongeveer vijf miljoen tekens per site. We blijven daar ruim onder. */
export const MAX_PER_STUK = 400_000;
export const MAX_SAMEN = 2_500_000;

type Doos = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
export interface Bewaard<T> { waarde: T; at: number }

let eigenaar: string | null = null;

function doos(): Doos | null {
    try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}
const sleutels = (d: Doos) => Array.from({ length: d.length }, (_, i) => d.key(i)).filter((k): k is string => !!k?.startsWith(KOP));
const kopVan = (userId: string) => `${KOP}${VERSIE}:${userId}:`;
const naam = (orgId: string, sleutel: string) => `${kopVan(eigenaar!)}${orgId}:${sleutel}`;

/** Wie er ingelogd is. Zetten vóór het eerste scherm; alles van een ander of van een vorige versie gaat weg. */
export function zetEigenaar(userId: string | null, d: Doos | null = doos()): void {
    if (eigenaar === userId && userId !== null) return;
    eigenaar = userId;
    if (!d) return;
    try { for (const k of sleutels(d)) if (!userId || !k.startsWith(kopVan(userId))) d.removeItem(k); } catch { /* geen opslag */ }
}

export function wisToestel(d: Doos | null = doos()): void {
    zetEigenaar(null, d);
    oud.clear();
    meld();
}

export function leesStand<T>(orgId: string | null | undefined, sleutel: string, d: Doos | null = doos(), nu = Date.now()): Bewaard<T> | null {
    if (!eigenaar || !orgId || !d) return null;
    try {
        const tekst = d.getItem(naam(orgId, sleutel));
        if (!tekst) return null;
        const b = JSON.parse(tekst) as Partial<Bewaard<T>> | null;
        if (!b || typeof b.at !== 'number' || b.waarde === undefined || nu - b.at > BEWAAR_MS || b.at > nu + 60_000) return null;
        return { waarde: b.waarde, at: b.at };
    } catch {
        return null;
    }
}

export function bewaarStand(orgId: string | null | undefined, sleutel: string, waarde: unknown, d: Doos | null = doos(), nu = Date.now()): void {
    if (!eigenaar || !orgId || !d) return;
    const mijn = naam(orgId, sleutel);
    try {
        const tekst = `{"at":${nu},"waarde":${JSON.stringify(waarde ?? null)}}`;
        /* Te groot: ook het oude weg, anders blijft dat eeuwig als "laatst bekend" staan. */
        if (tekst.length > MAX_PER_STUK) { d.removeItem(mijn); return; }
        ruimOp(d, mijn, tekst.length);
        try { d.setItem(mijn, tekst); } catch { ruimOp(d, mijn, MAX_SAMEN); try { d.setItem(mijn, tekst); } catch { d.removeItem(mijn); } }
    } catch { /* geen opslag: de volgende keer gewoon wachten */ }
}

/** Hetzelfde, maar pas als het scherm even niets te doen heeft. Per sleutel telt alleen de laatste. */
const wachtrij = new Map<string, () => void>();
export function bewaarRustig(orgId: string | null | undefined, sleutel: string, waarde: unknown, at: number = Date.now()): void {
    if (typeof window === 'undefined' || !eigenaar || !orgId) return;
    const wie = eigenaar, leeg = wachtrij.size === 0;
    /* Intussen uitgelogd of iemand anders: dan niet meer bewaren. */
    wachtrij.set(`${orgId}:${sleutel}`, () => { if (eigenaar === wie) bewaarStand(orgId, sleutel, waarde, doos(), at); });
    if (!leeg) return;
    const schrijf = () => { const werk = [...wachtrij.values()]; wachtrij.clear(); werk.forEach((f) => f()); };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(schrijf, { timeout: 2_000 });
    else window.setTimeout(schrijf, 300);
}

/** Oudste eruit tot er plaats is. */
function ruimOp(d: Doos, behalve: string, erbij: number): void {
    const rijen = sleutels(d).filter((k) => k !== behalve).map((k) => {
        const t = d.getItem(k) ?? '';
        return { k, lengte: t.length, at: Number(/^\{"at":(\d+)/.exec(t)?.[1] ?? 0) };
    }).sort((a, b) => a.at - b.at);
    let samen = erbij + rijen.reduce((s, r) => s + r.lengte, 0);
    for (const r of rijen) {
        if (samen <= MAX_SAMEN) return;
        d.removeItem(r.k);
        samen -= r.lengte;
    }
}

/* ── Wat staat er nu op het scherm dat nog niet ververst is? ─────────── */
export interface Oud { at: number; mislukt: boolean }
const oud = new Map<string, Oud>();
const luisteraars = new Set<() => void>();
let beeld: Oud | null = null;

function meld(): void {
    const alle = [...oud.values()];
    beeld = alle.length ? { at: Math.min(...alle.map((o) => o.at)), mislukt: alle.some((o) => o.mislukt) } : null;
    luisteraars.forEach((f) => f());
}
/** Deze bron toont een bewaarde stand. */
export function toontOud(bron: string, at: number): void { oud.set(bron, { at, mislukt: false }); meld(); }
/** Ververst, of het scherm is weg. */
export function isVers(bron: string): void { if (oud.delete(bron)) meld(); }
/** Verversen lukte niet: de oude stand blijft staan, en het scherm zegt dat. */
export function bleefOud(bron: string): void { const o = oud.get(bron); if (o && !o.mislukt) { oud.set(bron, { ...o, mislukt: true }); meld(); } }
export function volgOud(f: () => void): () => void { luisteraars.add(f); return () => { luisteraars.delete(f); }; }
export function oudsteStand(): Oud | null { return beeld; }

/* ── Tabellen die useSupabase mag bewaren ─────────────────────────────
   Alleen lijsten die je bij openen meteen wilt zien. Bewust niet: voorraadaantallen (een telling
   bouwt voort op het vorige getal), personeel en uren (lonen), instellingen en mail. */
export const BEWAAR_TABELLEN: ReadonlySet<string> = new Set([
    'events', 'offertes', 'facturen', 'klanten', 'leveranciers', 'gerechten', 'gangen', 'recepten', 'leads', 'materieel', 'winkel_wegzet_taken',
]);

/* ── Tabellen waar de database echt een seintje van geeft ─────────────
   Meeluisteren met een tabel die niet in de publicatie `supabase_realtime` staat, levert nooit iets
   op en kost de database wel werk: 75% van alle databasetijd sinds april (gemeten 31 december 2026).
   Komt er een tabel in de publicatie bij, zet hem dan ook hier. */
export const LIVE_TABELLEN: ReadonlySet<string> = new Set([
    'offertes', 'agenda_personal', 'agenda_categories', 'pos_menu_items', 'pos_orders', 'pos_order_items', 'component_folders', 'mep_items',
]);
