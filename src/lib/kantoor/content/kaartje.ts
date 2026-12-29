/**
 * Kaartjesmaker (software) — schapkaartje 89 × 50 mm, in de bestaande opmaak.
 *
 * De tekencode komt één op één uit de pagina "Bierkaartjes rail" (15 dec 2026):
 * olijfgroene kopbalk met stijl en HOP & BITES, naam in Bitter, brouwer-kader
 * met verhaal en "sinds", prijs groot, vlag + land, alcohol en cl, smaak als
 * vijf stippen per as. 10 kaartjes per A4 (2 × 5), grijze snijlijnen.
 * Hier tekent @napi-rs/canvas in plaats van de browser; jsPDF maakt de pdf.
 *
 * Geen AI, geen Untappd. Dezelfde invoer geeft altijd hetzelfde kaartje.
 */
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import { jsPDF } from 'jspdf';
import { join } from 'node:path';
import { klaar, ontbreekt, type ContentPaspoort, type Smaakprofiel } from './paspoort';

// ---------- lettertypes ----------
let fontsKlaar = false;
export function laadLettertypes(root = process.cwd()) {
    if (fontsKlaar) return;
    const dir = join(root, 'public', 'fonts', 'kaartjes');
    /* Zonder lettertype zou er een leeg of lelijk kaartje uit komen, zonder dat iemand het merkt. */
    const laad = (bestand: string, naam: string) => { if (!GlobalFonts.registerFromPath(join(dir, bestand), naam)) throw new Error(`kaartjes: lettertype ${bestand} ontbreekt`); };
    for (const w of [500, 700, 800]) laad(`bitter-${w}.ttf`, 'Bitter');
    for (const w of [500, 600, 700]) laad(`barlow-semi-condensed-${w}.ttf`, 'Barlow Semi Condensed');
    fontsKlaar = true;
}

// ---------- maten (mm) ----------
export const W = 89, H = 50;
const HIDE_T = 1.8, HIDE_B = 47.0;
const COLS = 2, ROWS = 5, PER = COLS * ROWS, A4W = 210, A4H = 297;
const MX = (A4W - COLS * W) / 2, MY = (A4H - ROWS * H) / 2, PT = 0.3528;
const C = { paper: '#FFFFFF', ink: '#1F1F1C', soft: '#56574C', olive: '#5B6236', gold: '#A3833F', ring: '#D6D3C6', cut: '#BDBDB6' };
const FD = '"Bitter", Georgia, serif', FU = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';
const AXES: [keyof Smaakprofiel, string][] = [['bitter', 'Bitter'], ['fruitig', 'Fruitig'], ['zuur', 'Zuur'], ['moutig', 'Moutig'], ['zoet', 'Zoet'], ['body', 'Body']];
const LANDEN: Record<string, string> = {
    BE: 'België', NL: 'Nederland', DE: 'Duitsland', US: 'Verenigde Staten', DK: 'Denemarken', ES: 'Spanje', EE: 'Estland',
    NO: 'Noorwegen', SCO: 'Schotland', UK: 'Verenigd Koninkrijk', FR: 'Frankrijk', IT: 'Italië', AT: 'Oostenrijk', CZ: 'Tsjechië',
    IE: 'Ierland', PL: 'Polen', HR: 'Kroatië', SE: 'Zweden', HU: 'Hongarije', CA: 'Canada', JP: 'Japan',
};
/** "België" wordt BE, voor de vlag. Een land dat hier niet staat blijft zoals het is. */
export function landcode(land: string): string {
    const z = land.trim().toLowerCase();
    return Object.keys(LANDEN).find((c) => c.toLowerCase() === z || LANDEN[c].toLowerCase() === z) ?? land.trim();
}

/** Wat er op één kaartje staat (zelfde velden als de rail-lijst). */
export interface KaartBier {
    naam: string;
    brouwerij: string;
    land: string;
    stijl: string;
    alc: number | null;
    inhoud: number | null;
    /** Euro's incl. btw. */
    prijs: number;
    smaak: Smaakprofiel;
    verhaal: string;
    sinds: number | null;
}

export function kaartUitPaspoort(p: ContentPaspoort): KaartBier {
    const mist = ontbreekt(p, 'kaartje');
    if (mist.length) throw new Error(`kaartje: vakjes niet klaar: ${mist.join(', ')}`);
    return {
        naam: klaar(p.naam)!,
        brouwerij: klaar(p.brouwerij)!,
        land: klaar(p.land)!,
        stijl: klaar(p.stijl)!,
        alc: klaar(p.alcoholPct),
        inhoud: klaar(p.inhoudCl),
        prijs: klaar(p.prijsCents)! / 100,
        smaak: klaar(p.smaak)!,
        verhaal: klaar(p.verhaal) ?? '',
        sinds: klaar(p.sinds),
    };
}

const nl2 = new Intl.NumberFormat('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nl1 = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });

type Ctx = SKRSContext2D;
const font = (w: number, pt: number, fam: string, s: number) => `${w} ${pt * PT * s}px ${fam}`;
function tracked(ctx: Ctx, t: string, x: number, y: number, tr: number, align?: 'right') {
    const ch = [...t], w = ch.reduce((a, c) => a + ctx.measureText(c).width, 0) + tr * (ch.length - 1);
    let cx = align === 'right' ? x - w : x;
    for (const c of ch) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + tr; }
    return w;
}
function fit(ctx: Ctx, t: string, max: number) {
    if (ctx.measureText(t).width <= max) return t;
    while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t.trimEnd() + '…';
}

function flag(ctx: Ctx, code: string, x: number, y: number, w: number, h: number) {
    const R = (c: string, a: number, b: number, cw: number, chh: number) => { ctx.fillStyle = c; ctx.fillRect(x + a * w, y + b * h, cw * w, chh * h); };
    const vert = (cs: string[]) => cs.forEach((c, i) => R(c, i / cs.length, 0, 1 / cs.length + .002, 1));
    const hor = (cs: string[]) => cs.forEach((c, i) => R(c, 0, i / cs.length, 1, 1 / cs.length + .002));
    const nordic = (bg: string, c1: string, c2?: string) => { R(bg, 0, 0, 1, 1); R(c1, .28, 0, .2, 1); R(c1, 0, .4, 1, .2); if (c2) { R(c2, .32, 0, .12, 1); R(c2, 0, .44, 1, .12); } };
    ctx.save();
    switch (code) {
        case 'BE': vert(['#111', '#FDDA24', '#EF3340']); break;
        case 'FR': vert(['#0055A4', '#fff', '#EF4135']); break;
        case 'IT': vert(['#009246', '#fff', '#CE2B37']); break;
        case 'IE': vert(['#169B62', '#fff', '#FF883E']); break;
        case 'NL': hor(['#AE1C28', '#fff', '#21468B']); break;
        case 'DE': hor(['#111', '#DD0000', '#FFCE00']); break;
        case 'AT': hor(['#C8102E', '#fff', '#C8102E']); break;
        case 'HU': hor(['#CE2939', '#fff', '#477050']); break;
        case 'EE': hor(['#0072CE', '#111', '#fff']); break;
        case 'PL': hor(['#fff', '#DC143C']); break;
        case 'HR': hor(['#FF0000', '#fff', '#171796']); break;
        case 'ES': R('#AA151B', 0, 0, 1, 1); R('#F1BF00', 0, .25, 1, .5); break;
        case 'DK': nordic('#C8102E', '#fff'); break;
        case 'SE': nordic('#006AA7', '#FECC00'); break;
        case 'NO': nordic('#BA0C2F', '#fff', '#00205B'); break;
        case 'CZ': hor(['#fff', '#D7141A']); ctx.fillStyle = '#11457E'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * .5, y + h / 2); ctx.lineTo(x, y + h); ctx.fill(); break;
        case 'SCO': case 'UK': {
            R('#005EB8', 0, 0, 1, 1); ctx.strokeStyle = '#fff'; ctx.lineWidth = h * .2; ctx.beginPath();
            ctx.moveTo(x, y); ctx.lineTo(x + w, y + h); ctx.moveTo(x + w, y); ctx.lineTo(x, y + h); ctx.stroke();
            if (code === 'UK') { ctx.strokeStyle = '#C8102E'; ctx.lineWidth = h * .07; ctx.stroke(); R('#fff', 0, .36, 1, .28); R('#fff', .42, 0, .16, 1); R('#C8102E', 0, .42, 1, .16); R('#C8102E', .455, 0, .09, 1); }
            break;
        }
        case 'US': for (let i = 0; i < 7; i++) R(i % 2 ? '#fff' : '#B22234', 0, i / 7, 1, 1 / 7 + .002); R('#3C3B6E', 0, 0, .42, 4 / 7); break;
        case 'CA': vert(['#D80621', '#fff', '#D80621']); break;
        case 'JP': R('#fff', 0, 0, 1, 1); ctx.fillStyle = '#BC002D'; ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, h * .3, 0, 7); ctx.fill(); break;
        default: R('#E4E1D6', 0, 0, 1, 1);
    }
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = Math.max(.6, w * .03); ctx.strokeRect(x, y, w, h); ctx.restore();
}

const DOT_LIGHT = C.ring, DOT_DARK = '#3A4020';
function sun(ctx: Ctx, b: KaartBier, cx: number, cy: number, s: number) {
    const x0 = cx - 15 * s, lw = 12.6 * s, y0 = cy - 11.0 * s, p = 4.35 * s, r = 1.25 * s, dp = 3.6 * s;
    ctx.save();
    AXES.forEach(([k, lab], i) => {
        const y = y0 + i * p, v = Math.max(0, Math.min(5, Math.round(b.smaak[k] ?? 0))), strong = v >= 4;
        ctx.font = font(strong ? 700 : 600, 6.2, FU, s); ctx.fillStyle = strong ? C.olive : C.soft; ctx.textAlign = 'right';
        ctx.fillText(lab, x0 + lw - .6 * s, y + 1.05 * s); ctx.textAlign = 'left';
        for (let d = 0; d < 5; d++) {
            const x = x0 + lw + r + .6 * s + d * dp; ctx.beginPath(); ctx.arc(x, y - .05 * s, r, 0, 7);
            if (d < v) { ctx.fillStyle = strong ? DOT_DARK : C.olive; ctx.fill(); } else { ctx.strokeStyle = DOT_LIGHT; ctx.lineWidth = .3 * s; ctx.stroke(); }
        }
    });
    ctx.restore();
}

const SF = [9.2, 8.8, 8.4];
function wrapN(ctx: Ctx, t: string, max: number) {
    const w = t.split(/\s+/), out: string[] = []; let a = '';
    for (const x of w) { const c = a ? a + ' ' + x : x; if (ctx.measureText(c).width > max && a) { out.push(a); a = x; } else a = c; }
    if (a) out.push(a); return out;
}
function balanced(ctx: Ctx, t: string, max: number) {
    const l = wrapN(ctx, t, max); if (l.length < 2) return l;
    let lo = max * .4, hi = max;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (wrapN(ctx, t, m).length === l.length) hi = m; else lo = m; }
    return wrapN(ctx, t, hi);
}
/** ok = false: het verhaal past niet in drie regels en is afgekapt. De reviewer meldt dat. */
function storyLines(ctx: Ctx, t: string, max: number, s: number) {
    for (const pt of SF) { ctx.font = font(500, pt, FU, s); if (wrapN(ctx, t, max).length <= 3) return { pt, l: balanced(ctx, t, max), ok: true }; }
    ctx.font = font(500, SF[SF.length - 1], FU, s); const l = wrapN(ctx, t, max);
    return { pt: SF[SF.length - 1], l: [l[0], l[1], fit(ctx, l.slice(2).join(' '), max)], ok: false };
}

/** Past dit verhaal in het kader van het kaartje, dus in drie regels? */
export function verhaalPast(t: string): boolean {
    laadLettertypes();
    return storyLines(createCanvas(10, 10).getContext('2d'), t, (53.6 - 3.4 - 3.2) * 12, 12).ok;
}

type XY = (v: number) => number;
function storyBox(ctx: Ctx, b: KaartBier, X: XY, Y: XY, s: number, x0: number, x1: number, y0: number, meld: string[]) {
    const brew = (b.brouwerij || '').trim(), txt = (b.verhaal || '').trim(), yr = b.sinds;
    if (!brew && !txt) return;
    const st = txt ? storyLines(ctx, txt, (x1 - x0 - 3.2) * s, s) : null, lh = st ? st.pt * PT * 1.2 : 0;
    if (st && !st.ok) meld.push('verhaal past niet in drie regels: afgekapt');
    const y1 = y0 + (st ? 2.0 + st.pt * PT * .72 + lh * (st.l.length - 1) + 1.9 : 3.0), r = 1.3;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(X(x0), Y(y0), (x1 - x0) * s, (y1 - y0) * s, r * s);
    ctx.fillStyle = 'rgba(91,98,54,.06)'; ctx.fill();
    ctx.strokeStyle = C.olive; ctx.lineWidth = Math.max(.6, .26 * s); ctx.stroke();
    const lx = X(x0 + 2.0); let right = X(x1 - 2.0);
    if (yr) {
        ctx.font = font(700, 5.4, FU, s); const tg = 'SINDS ' + yr, tr = .08 * 5.4 * PT * s;
        const tw = [...tg].reduce((a, c) => a + ctx.measureText(c).width, 0) + tr * (tg.length - 1), ph = 2.5 * s, pw = tw + 2.2 * s;
        const px = X(x1 - 2.0) - pw, py = Y(y0) - ph / 2;
        ctx.fillStyle = C.olive; ctx.beginPath(); ctx.roundRect(px, py, pw, ph, ph / 2); ctx.fill();
        ctx.fillStyle = '#fff'; tracked(ctx, tg, px + 1.1 * s, Y(y0) + .68 * s, tr); right = px - 1.6 * s;
    }
    if (brew) {
        ctx.font = font(700, 5.8, FU, s); const tr = .1 * 5.8 * PT * s; let t = brew.toUpperCase();
        while (t.length > 2 && [...t].reduce((a, c) => a + ctx.measureText(c).width, 0) + tr * t.length > right - lx - 1.6 * s) t = t.slice(0, -1);
        const tw = [...t].reduce((a, c) => a + ctx.measureText(c).width, 0) + tr * (t.length - 1);
        ctx.fillStyle = C.paper; ctx.fillRect(lx - .8 * s, Y(y0) - .6 * s, tw + 1.6 * s, 1.2 * s);
        ctx.fillStyle = 'rgba(91,98,54,.06)'; ctx.fillRect(lx - .8 * s, Y(y0), tw + 1.6 * s, .6 * s);
        ctx.fillStyle = C.olive; tracked(ctx, t, lx, Y(y0) + .72 * s, tr);
    }
    if (st) {
        ctx.font = font(500, st.pt, FU, s); ctx.fillStyle = C.ink;
        st.l.forEach((ln, i) => ln && ctx.fillText(ln, X(x0 + 1.6), Y(y0 + 2.0 + st.pt * PT * .72 + i * lh)));
    }
    ctx.restore();
}

/** Tekent één kaartje met linksboven (ox, oy) en s pixels per mm. Geeft meldingen terug. */
export function tekenKaartje(ctx: Ctx, b: KaartBier, ox: number, oy: number, s: number): string[] {
    const meld: string[] = [];
    const X: XY = (v) => ox + v * s, Y: XY = (v) => oy + v * s, pad = 3.4;
    ctx.save(); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillStyle = C.paper; ctx.fillRect(X(0), Y(0), W * s, H * s);
    // kopbalk
    ctx.fillStyle = C.olive; ctx.fillRect(X(0), Y(0), W * s, 10.6 * s);
    ctx.fillStyle = '#fff';
    const st = (b.stijl || 'Speciaalbier').toUpperCase();
    ctx.font = font(700, 6, FD, s); const wb = ctx.measureText('HOP & BITES').width + 10 * .1 * 6 * PT * s;
    ctx.font = font(600, 6.8, FU, s); tracked(ctx, fit(ctx, st, (W - pad * 2) * s - wb - 3 * s), X(pad), Y(8.3), .12 * 6.8 * PT * s);
    ctx.font = font(700, 6, FD, s); tracked(ctx, 'HOP & BITES', X(W - pad), Y(8.3), .1 * 6 * PT * s, 'right');
    // naam: altijd 1 regel, krimpt bij lange namen
    const SX = 53.6;
    ctx.fillStyle = C.ink; const name = (b.naam || '').trim(), nameW = (W - 2 * pad) * s;
    let npt = 17; ctx.font = font(800, npt, FD, s);
    while (npt > 8 && ctx.measureText(name).width > nameW) { npt -= .25; ctx.font = font(800, npt, FD, s); }
    if (ctx.measureText(name).width > nameW) meld.push('naam te lang: afgekapt');
    ctx.fillText(fit(ctx, name, nameW), X(pad), Y(17.6));
    storyBox(ctx, b, X, Y, s, pad, SX, 21.2, meld);
    // prijs
    const [eu, ce] = nl2.format(b.prijs).split(','), base = 44.6;
    ctx.fillStyle = C.ink; let px = X(pad);
    ctx.font = font(700, 14, FD, s); ctx.fillText('€', px, Y(base) - .1 * s); px += ctx.measureText('€').width + .8 * s;
    ctx.font = font(800, 28.5, FD, s); ctx.fillText(eu, px, Y(base)); px += ctx.measureText(eu).width;
    ctx.font = font(800, 15.5, FD, s); ctx.fillText(',' + ce, px, Y(base) - 4.0 * s); px += ctx.measureText(',' + ce).width;
    // land + alcohol naast de prijs
    const bx = Math.max(px + 2.6 * s, X(27)), land = ({ US: 'Amerika', UK: 'Engeland' } as Record<string, string>)[b.land] || LANDEN[b.land] || b.land || '';
    const alc = b.alc, ml = b.inhoud;
    ctx.strokeStyle = C.ring; ctx.lineWidth = Math.max(.6, .22 * s); ctx.beginPath(); ctx.moveTo(bx, Y(37.6)); ctx.lineTo(bx, Y(45.0)); ctx.stroke();
    const rx = bx + 2.4 * s; const maxW = X(55.5) - rx;
    if (land) {
        flag(ctx, b.land, rx, Y(40.5 - 3.0), 5.0 * s, 3.4 * s);
        ctx.font = font(600, 8.4, FU, s); ctx.fillStyle = C.ink; ctx.fillText(fit(ctx, land, maxW - 6.6 * s), rx + 6.6 * s, Y(40.5));
    }
    let ax = rx;
    if (alc !== null) {
        ctx.font = font(800, 10, FD, s); ctx.fillStyle = C.olive; const t = nl1.format(alc) + '%'; ctx.fillText(t, ax, Y(44.6)); ax += ctx.measureText(t).width + 1.0 * s;
        ctx.font = font(500, 7.4, FU, s); ctx.fillStyle = C.soft; const at = alc === 0 ? 'alcoholvrij' : 'alcohol'; ctx.fillText(at, ax, Y(44.6)); ax += ctx.measureText(at).width;
    }
    if (ml) { ctx.font = font(500, 7.4, FU, s); ctx.fillStyle = C.soft; const t = (alc !== null ? '  ·  ' : '') + nl1.format(ml) + ' cl'; ctx.fillText(t, ax, Y(44.6)); }
    // onderrand, valt achter de lip van de rail
    ctx.fillStyle = C.olive; ctx.fillRect(X(0), Y(HIDE_B), W * s, (H - HIDE_B) * s);
    sun(ctx, b, X(71.4), Y(32.2), s);
    ctx.restore();
    return meld;
}

/** Eén kaartje als PNG, voor het voorbeeld en om zelf te bekijken. */
export function kaartjePng(b: KaartBier, pxPerMm = 12): { png: Buffer; meldingen: string[] } {
    laadLettertypes();
    const cv = createCanvas(Math.round(W * pxPerMm), Math.round(H * pxPerMm));
    const meldingen = tekenKaartje(cv.getContext('2d'), b, 0, 0, pxPerMm);
    return { png: cv.toBuffer('image/png'), meldingen };
}

function tekenVel(ctx: Ctx, lijst: KaartBier[], s: number) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, A4W * s, A4H * s);
    lijst.forEach((b, i) => tekenKaartje(ctx, b, (MX + (i % COLS) * W) * s, (MY + Math.floor(i / COLS) * H) * s, s));
    ctx.strokeStyle = C.cut; ctx.lineWidth = Math.max(.6, .12 * s); ctx.beginPath();
    for (let c = 0; c <= COLS; c++) { const x = (MX + c * W) * s; ctx.moveTo(x, 0); ctx.lineTo(x, A4H * s); }
    for (let r = 0; r <= ROWS; r++) { const y = (MY + r * H) * s; ctx.moveTo(0, y); ctx.lineTo(A4W * s, y); }
    ctx.stroke();
}

/** De print-pdf: 10 kaartjes per A4, zoals de knop "PDF voor printen". Plus de vellen als PNG. */
export function kaartjesPdf(lijst: KaartBier[], s = 12): { pdf: Buffer; vellen: Buffer[] } {
    laadLettertypes();
    if (!lijst.length) throw new Error('kaartjes: geen bieren');
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const cv = createCanvas(A4W * s, A4H * s), ctx = cv.getContext('2d');
    const vellen: Buffer[] = [];
    const pages = Math.ceil(lijst.length / PER);
    for (let i = 0; i < pages; i++) {
        tekenVel(ctx, lijst.slice(i * PER, i * PER + PER), s);
        if (i) doc.addPage('a4', 'portrait');
        const jpg = cv.toBuffer('image/jpeg', 93);
        doc.addImage(new Uint8Array(jpg), 'JPEG', 0, 0, A4W, A4H, undefined, 'FAST');
        vellen.push(cv.toBuffer('image/png'));
    }
    return { pdf: Buffer.from(doc.output('arraybuffer')), vellen };
}
