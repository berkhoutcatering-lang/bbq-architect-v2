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

type Gevonden = { cents: number; munt: string | null; /** Per 100 gram of per liter, niet voor het pak. */ perMaat?: boolean; /** Twee prijzen binnen één aanbod: dan kan één ervan de oude zijn. */ dubbel?: boolean };
/** Meer tekst dan dit lezen we niet: een pagina of robots.txt van een ander mag ons nooit laten hangen. */
const MAX_PAGINA = 3_000_000, MAX_ROBOTS = 500_000, MAX_TAG = 4_000;
/** De doorgestreepte prijs, de adviesprijs en wat een ander als ondergrens vraagt: niet wat je nu betaalt. */
const OUDE_PRIJS = /(ListPrice|Strikethrough(?:Price)?|RegularPrice|SRP|MSRP|MinimumAdvertisedPrice|InvoicePrice)$/i;
/** Hier staan ándere producten in: die prijzen horen niet bij deze pagina. */
const ANDERE = new Set(['isRelatedTo', 'isSimilarTo', 'isAccessoryOrSparePartFor', 'itemListElement', 'review', 'hasPart']);
const soort = (o: Record<string, unknown>, re: RegExp) => [o['@type']].flat().some((t) => typeof t === 'string' && re.test(t));

/** Alle openingstags, in één keer van voor naar achter. Ook bij kapotte of kwaadwillige tekst nooit meer dan één ronde. */
function* tagsUit(html: string): Generator<{ tag: string; tot: number }> {
    let slot = -1;
    for (let i = html.indexOf('<'); i !== -1; i = html.indexOf('<', i + 1)) {
        if (slot <= i) { slot = html.indexOf('>', i); if (slot === -1) return; }
        if (slot - i > MAX_TAG || !/[a-z]/i.test(html[i + 1] ?? '')) continue;
        yield { tag: html.slice(i, slot + 1), tot: slot + 1 };
    }
}

function uitJsonLd(html: string): Gevonden[] {
    const uit: Gevonden[] = [];
    const aanbod = (v: unknown, munt: string | null = null, diep = 0) => {
        if (diep > 8) return;
        if (Array.isArray(v)) { v.forEach((x) => aanbod(x, munt, diep + 1)); return; }
        if (!v || typeof v !== 'object') return;
        const o = v as Record<string, unknown>, m = typeof o.priceCurrency === 'string' ? o.priceCurrency : munt;
        /* Alleen voor leden of alleen vanaf een aantal: niet de gewone prijs. */
        if ([o.priceType].flat().some((t) => typeof t === 'string' && OUDE_PRIJS.test(t)) || o.validForMemberTier) return;
        const c = centen(o.price);
        if (c !== null) uit.push({ cents: c, munt: m, ...(o.referenceQuantity && !(o.referenceQuantity as Record<string, unknown>).valueReference ? { perMaat: true } : {}) });
        else if (o.priceSpecification) {
            const van = uit.length;
            aanbod(o.priceSpecification, m, diep + 1);
            const hier = uit.slice(van).filter((x) => !x.perMaat);
            if (new Set(hier.map((x) => x.cents)).size > 1) hier.forEach((x) => { x.dubbel = true; });
        } else if (o.offers) aanbod(o.offers, m, diep + 1);
        else if (o.lowPrice !== undefined) for (const x of new Set([centen(o.lowPrice), centen(o.highPrice)])) if (x !== null) uit.push({ cents: x, munt: m });
    };
    const loop = (v: unknown, diep = 0) => {
        if (!v || typeof v !== 'object' || diep > 8) return;
        if (Array.isArray(v)) { v.forEach((x) => loop(x, diep + 1)); return; }
        const o = v as Record<string, unknown>;
        if (soort(o, /Product/)) { if (o.offers) aanbod(o.offers); if (o.hasVariant) loop(o.hasVariant, diep + 1); return; }
        for (const [k, x] of Object.entries(o)) if (!ANDERE.has(k)) loop(x, diep + 1);
    };
    const einde = /<\/script/gi;
    for (const t of tagsUit(html)) {
        if (t.tot <= einde.lastIndex || !/^<script\s/i.test(t.tag) || !/application\/ld\+json/i.test(t.tag)) continue;
        einde.lastIndex = t.tot;
        const slot = einde.exec(html);
        if (!slot) break;
        try { loop(JSON.parse(html.slice(t.tot, slot.index).trim())); } catch { /* kapot blok: dan telt het niet mee */ }
    }
    return uit;
}

/** De waarde van een attribuut in één tag, ongeacht de volgorde of de aanhalingstekens. */
const attr = (tag: string, naam: string): string | null => { const m = new RegExp(`\\s${naam}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? m[1] ?? m[2] : null; };

function uitMeta(html: string): Gevonden[] {
    const tags = [...tagsUit(html)].map((t) => t.tag).filter((t) => /^<meta\s/i.test(t));
    const zoek = (re: RegExp) => tags.filter((t) => re.test(attr(t, 'property') ?? attr(t, 'name') ?? '')).map((t) => attr(t, 'content'));
    const munt = zoek(/^(product|og):price:currency$/i)[0] ?? null;
    /* Staat er een actieprijs, dan is price:amount de prijs van vóór de actie. */
    const actie = zoek(/^(product|og):sale_price:amount$/i).filter((v) => centen(v) !== null);
    return (actie.length ? actie : zoek(/^(product|og):price:amount$/i)).flatMap((v) => { const c = centen(v); return c === null ? [] : [{ cents: c, munt }]; });
}

function uitMicrodata(html: string): Gevonden[] {
    const tags = [...tagsUit(html)].map((t) => t.tag).filter((t) => /\sitemprop\s*=\s*["']price(?:Currency)?["']/i.test(t));
    const munt = tags.filter((t) => /pricecurrency/i.test(t)).map((t) => attr(t, 'content'))[0] ?? null;
    return tags.filter((t) => !/pricecurrency/i.test(t)).flatMap((t) => { const c = centen(attr(t, 'content')); return c === null ? [] : [{ cents: c, munt }]; });
}

/** `vorige`: de prijs van de vorige keer. Staan er meer prijzen op de pagina en is die er nog bij, dan is het die. */
export function leesPrijs(pagina: string, vorige: number | null = null): Gelezen {
    const html = pagina.slice(0, MAX_PAGINA);
    for (const vind of [uitJsonLd, uitMeta, uitMicrodata]) {
        const alle = vind(html);
        if (!alle.length) continue;
        const pak = alle.filter((g) => !g.perMaat), gevonden = pak.length ? pak : alle;
        if (gevonden.some((g) => g.munt && g.munt.toUpperCase() !== 'EUR')) return { ok: false, reden: 'de prijs staat er niet in euro', keuzes: [] };
        const keuzes = [...new Set(gevonden.map((g) => g.cents))].sort((a, b) => a - b);
        /* Alleen een prijs per 100 gram of per liter: dat is niet wat het pak kost. Jij kijkt één keer. */
        if (!pak.length && !(vorige !== null && keuzes.length === 1 && keuzes[0] === vorige)) return { ok: false, reden: 'er staat alleen een prijs per gewicht of liter', keuzes: keuzes.slice(0, 8) };
        if (keuzes.length === 1) return { ok: true, cents: keuzes[0] };
        if (gevonden.some((g) => g.dubbel)) return { ok: false, reden: 'er staan twee prijzen bij hetzelfde aanbod, misschien een aanbieding', keuzes: keuzes.slice(0, 8) };
        if (vorige !== null && keuzes.includes(vorige)) return { ok: true, cents: vorige };
        return { ok: false, reden: 'er staan meer prijzen op de pagina', keuzes: keuzes.slice(0, 8) };
    }
    return { ok: false, reden: 'geen leesbare prijs op de pagina', keuzes: [] };
}

/** Past een robots-regel op dit pad? "*" is alles, "$" is het einde. Stuk voor stuk zoeken, zodat een rare regel nooit blijft hangen. */
function past(regel: string, pad: string): boolean {
    const vast = regel.endsWith('$'), delen = (vast ? regel.slice(0, -1) : regel).split('*');
    if (!pad.startsWith(delen[0])) return false;
    let i = delen[0].length;
    if (delen.length === 1) return !vast || i === pad.length;
    const laatste = delen.pop()!;
    for (const d of delen.slice(1)) { const j = pad.indexOf(d, i); if (j === -1) return false; i = j + d.length; }
    return vast ? pad.length - laatste.length >= i && pad.endsWith(laatste) : pad.indexOf(laatste, i) !== -1;
}

/** Mag een gewone lezer dit pad volgens robots.txt? De langste regel wint, zoals zoekmachines het doen. */
export function magLezen(robots: string, pad: string): boolean {
    let geldt = false, vorigeAgent = false, lengte = -1, mag = true;
    for (const ruw of robots.slice(0, MAX_ROBOTS).split('\n')) {
        const regel = ruw.split('#', 1)[0], punt = regel.indexOf(':');
        if (punt < 1) continue;
        const sleutel = regel.slice(0, punt).trim().toLowerCase(), v = regel.slice(punt + 1).trim();
        if (!sleutel) continue;
        if (sleutel === 'user-agent') { geldt = (vorigeAgent && geldt) || v === '*'; vorigeAgent = true; continue; }
        vorigeAgent = false;
        if (!geldt || !v || (sleutel !== 'disallow' && sleutel !== 'allow')) continue;
        if (past(v, pad) && (v.length > lengte || (v.length === lengte && sleutel === 'allow'))) { lengte = v.length; mag = sleutel === 'allow'; }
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
