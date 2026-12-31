/**
 * De prijs van één productpagina lezen. Software, geen AI: alleen wat de winkel zelf voor zoekmachines
 * in de pagina zet (JSON-LD, meta, microdata). Staat de prijs er niet eenduidig, dan komt er geen prijs maar een reden.
 */
export type Gelezen = { ok: true; cents: number } | { ok: false; reden: string; keuzes: number[] };

/** "3,19", "3.19", "€ 1.234,50" of 3.19 → centen; null als het geen gewone prijs is. */
export function centen(v: unknown): number | null {
    let t = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/[€\s\u00a0]|EUR/gi, '') : '';
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '');
    else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(t)) t = t.replace(/,/g, '');
    t = t.replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(t)) return null;
    const c = Math.round(Number(t) * 100);
    return c > 0 && c < 100_000 ? c : null;
}

type Gevonden = { cents: number; munt: string | null };
/** Hier staan ándere producten in: die prijzen horen niet bij deze pagina. */
const ANDERE = new Set(['isRelatedTo', 'isSimilarTo', 'isAccessoryOrSparePartFor', 'itemListElement', 'review', 'hasPart']);
const soort = (o: Record<string, unknown>, re: RegExp) => [o['@type']].flat().some((t) => typeof t === 'string' && re.test(t));

function uitJsonLd(html: string): Gevonden[] {
    const uit: Gevonden[] = [];
    const aanbod = (v: unknown, munt: string | null = null) => {
        if (Array.isArray(v)) { v.forEach((x) => aanbod(x, munt)); return; }
        if (!v || typeof v !== 'object') return;
        const o = v as Record<string, unknown>, m = typeof o.priceCurrency === 'string' ? o.priceCurrency : munt;
        const c = centen(o.price);
        if (c !== null) uit.push({ cents: c, munt: m });
        else if (o.priceSpecification) aanbod(o.priceSpecification, m);
        else if (o.offers) aanbod(o.offers, m);
        else if (o.lowPrice !== undefined) for (const x of new Set([centen(o.lowPrice), centen(o.highPrice)])) if (x !== null) uit.push({ cents: x, munt: m });
    };
    const loop = (v: unknown, diep = 0) => {
        if (!v || typeof v !== 'object' || diep > 8) return;
        if (Array.isArray(v)) { v.forEach((x) => loop(x, diep + 1)); return; }
        const o = v as Record<string, unknown>;
        if (soort(o, /Product/)) { if (o.offers) aanbod(o.offers); if (o.hasVariant) loop(o.hasVariant, diep + 1); return; }
        for (const [k, x] of Object.entries(o)) if (!ANDERE.has(k)) loop(x, diep + 1);
    };
    for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
        try { loop(JSON.parse(m[1].trim())); } catch { /* kapot blok: dan telt het niet mee */ }
    }
    return uit;
}

/** De waarde van een attribuut in één tag, ongeacht de volgorde of de aanhalingstekens. */
const attr = (tag: string, naam: string): string | null => { const m = new RegExp(`\\s${naam}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? m[1] ?? m[2] : null; };

function uitMeta(html: string): Gevonden[] {
    const tags = html.match(/<meta\s[^>]*>/gi) ?? [];
    const zoek = (re: RegExp) => tags.filter((t) => re.test(attr(t, 'property') ?? attr(t, 'name') ?? '')).map((t) => attr(t, 'content'));
    const munt = zoek(/^(product|og):price:currency$/i)[0] ?? null;
    return zoek(/^(product|og):price:amount$/i).flatMap((v) => { const c = centen(v); return c === null ? [] : [{ cents: c, munt }]; });
}

function uitMicrodata(html: string): Gevonden[] {
    const tags = html.match(/<[a-z]+\s[^>]*itemprop\s*=\s*["']price(?:Currency)?["'][^>]*>/gi) ?? [];
    const munt = tags.filter((t) => /pricecurrency/i.test(t)).map((t) => attr(t, 'content'))[0] ?? null;
    return tags.filter((t) => !/pricecurrency/i.test(t)).flatMap((t) => { const c = centen(attr(t, 'content')); return c === null ? [] : [{ cents: c, munt }]; });
}

/** `vorige`: de prijs van de vorige keer. Staan er meer prijzen op de pagina en is die er nog bij, dan is het die. */
export function leesPrijs(html: string, vorige: number | null = null): Gelezen {
    for (const vind of [uitJsonLd, uitMeta, uitMicrodata]) {
        const gevonden = vind(html);
        if (!gevonden.length) continue;
        if (gevonden.some((g) => g.munt && g.munt.toUpperCase() !== 'EUR')) return { ok: false, reden: 'de prijs staat er niet in euro', keuzes: [] };
        const keuzes = [...new Set(gevonden.map((g) => g.cents))].sort((a, b) => a - b);
        if (keuzes.length === 1) return { ok: true, cents: keuzes[0] };
        if (vorige !== null && keuzes.includes(vorige)) return { ok: true, cents: vorige };
        return { ok: false, reden: 'er staan meer prijzen op de pagina', keuzes: keuzes.slice(0, 8) };
    }
    return { ok: false, reden: 'geen leesbare prijs op de pagina', keuzes: [] };
}

/** Mag een gewone lezer dit pad volgens robots.txt? De langste regel wint, zoals zoekmachines het doen. */
export function magLezen(robots: string, pad: string): boolean {
    let geldt = false, vorigeAgent = false, lengte = -1, mag = true;
    for (const ruw of robots.split(/\r?\n/)) {
        const m = /^\s*([\w-]+)\s*:\s*(.*?)\s*$/.exec(ruw.replace(/#.*/, ''));
        if (!m) continue;
        const sleutel = m[1].toLowerCase(), v = m[2];
        if (sleutel === 'user-agent') { geldt = (vorigeAgent && geldt) || v === '*'; vorigeAgent = true; continue; }
        vorigeAgent = false;
        if (!geldt || !v || (sleutel !== 'disallow' && sleutel !== 'allow')) continue;
        const re = new RegExp('^' + v.replace(/[.+?^{}()|[\]\\$]/g, '\\$&').replace(/\*+/g, '.*').replace(/\\\$$/, '$'));
        if (re.test(pad) && (v.length > lengte || (v.length === lengte && sleutel === 'allow'))) { lengte = v.length; mag = sleutel === 'allow'; }
    }
    return mag;
}

/** Alleen gewone adressen op internet; nooit deze computer, een thuisnetwerk of een interne dienst. */
export function isOpenbaarAdres(ip: string): boolean {
    const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip);
    if (v4) {
        const [a, b, c] = v4.slice(1).map(Number);
        return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32)
            || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
    }
    /* Van IPv6 alleen het gewone internet (2000::/3), zonder de blokken die een IPv4-adres kunnen verstoppen. */
    return /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2002|2001:0{0,3}:|2001:0?db8)/i.test(ip) && !/^2001::/i.test(ip);
}

export function geldigeLink(v: string): URL | null {
    try {
        const u = new URL(v.trim());
        if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') || !u.hostname.includes('.') || /^[\d.]+$|^\[/.test(u.hostname) || /\.(local|internal|localhost|test)$/i.test(u.hostname) || v.length > 500) return null;
        u.hash = '';
        return u;
    } catch { return null; }
}

export const winkelnaam = (u: URL) => u.hostname.replace(/^www\./, '');
