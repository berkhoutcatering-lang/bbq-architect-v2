/**
 * Pixelpoppetjes en kamereffecten op canvas. De tekenstijl komt uit het
 * Codex-ontwerp van Mathijs (21 dec 2026): omlijnde poppetjes met schort,
 * verschillend haar en huid, die spullen dragen. Hier gestuurd door de echte
 * stand in plaats van een simulatie. Oorsprong van een poppetje: de voeten.
 */
import type { Status } from '@/lib/kantoor/hotel/stand';

type C = CanvasRenderingContext2D;

const INK = '#20160f';
const CREAM = '#fff0c9';
const GOLD = '#eabc60';
const LEAF = '#a8c270';
const RED = '#d9534f';
const BLUE = '#4f8fd6';

/** Negen gezichten: haar, jas, licht, huid. */
const LOOK: [string, string, string, string][] = [
    ['#733e21', '#52632c', '#a5b16a', '#f0b575'], ['#68341a', '#733e23', '#bf7c43', '#ffca86'], ['#544331', '#59582c', '#b9ac6c', '#ffbe82'],
    ['#73351a', '#94652b', '#ecb04c', '#bc7743'], ['#331d13', '#4e6229', '#a4b469', '#e6a56a'], ['#6d3920', '#4c412c', '#947f5d', '#ffcb8c'],
    ['#9b5524', '#59581d', '#d5a841', '#ffce92'], ['#c8af83', '#784025', '#b8783f', '#d18e59'], ['#35271a', '#434a23', '#9eae61', '#f7b478'],
];

export type Draagt = 'papier' | 'doos' | 'camera' | 'fles' | 'klembord' | 'loep' | null;

export interface Figuur {
    x: number;
    y: number;
    /** Schaal: 3 in het pand, 4 in een kamer. */
    k: number;
    /** Welk gezicht (0–8). */
    id: number;
    /** Software = robot; AI = mens met gouden gloed. */
    robot?: boolean;
    ai?: boolean;
    kroon?: boolean;
    zit?: boolean;
    status: Status;
    draagt?: Draagt;
    /** Hoe ver hij heen en weer loopt als hij bezig is (0 = blijft staan). */
    loopt?: number;
}

function rr(c: C) {
    const r = (x: number, y: number, w: number, h: number, f: string) => { c.fillStyle = f; c.fillRect(x, y, w, h); };
    const box = (x: number, y: number, w: number, h: number, f: string) => { r(x, y, w, h, INK); r(x + 1, y + 1, w - 2, h - 2, f); };
    return { r, box };
}

function draagStuk(c: C, wat: Draagt, a: number) {
    const { r, box } = rr(c);
    if (wat === 'doos') { box(-3, -14, 12, 9, '#bb7734'); r(-2, -13, 10, 2, '#edb75c'); r(2, -13, 2, 4, '#ffda89'); }
    else if (wat === 'camera') { box(0, -15 - a, 10, 6, '#594e3c'); box(4, -14 - a, 5, 5, '#26221b'); r(6, -13 - a, 1, 1, CREAM); }
    else if (wat === 'fles') { box(3, -15, 5, 7, '#ab6823'); r(4, -18, 3, 4, INK); r(5, -18, 1, 3, GOLD); r(4, -13, 3, 3, CREAM); }
    else if (wat === 'klembord') { box(1, -16 + a, 8, 9, '#a47b2c'); r(2, -14 + a, 6, 6, CREAM); r(3, -12 + a, 4, 1, '#ae8248'); r(3, -10 + a, 3, 1, '#ae8248'); }
    else if (wat === 'loep') { box(4, -18 + a, 7, 7, GOLD); r(5, -17 + a, 5, 5, '#cfe6ee'); r(4, -11 + a, 2, 4, '#7c4c16'); }
    else { box(0, -15 + a, 8, 7, CREAM); r(2, -13 + a, 4, 1, '#ae8248'); r(2, -11 + a, 3, 1, '#ae8248'); }
}

/** Eén poppetje op tijdstip t (seconden). */
export function poppetje(c: C, f: Figuur, t: number) {
    const { r, box } = rr(c);
    const bezig = f.status === 'bezig';
    const slaapt = f.status === 'vrij';
    const handOp = f.status === 'wacht_op_jou';
    const loopt = bezig && !f.zit && (f.loopt ?? 0) > 0;
    const fase = t * 0.85 + f.id * 1.7 + f.x * 0.01;
    const dx = loopt ? Math.sin(fase) * (f.loopt ?? 0) : 0;
    const flip = loopt ? Math.cos(fase) < 0 : f.id % 2 === 0;
    const [hair, coat, hi, skin] = LOOK[f.id % 9];
    const step = loopt ? Math.round(Math.sin(t * 12) * 2) : 0;
    const taak = bezig || handOp;
    const a = taak ? Math.floor(t * 5) % 2 : 0;

    c.save();
    c.translate(Math.round(f.x + dx), Math.round(f.y));
    /* AI: zachte gouden gloed achter het hoofd */
    if (f.ai && !slaapt) {
        c.globalAlpha = 0.18 + 0.1 * Math.sin(t * 3 + f.id);
        c.fillStyle = GOLD;
        c.beginPath(); c.arc(0, -21 * f.k, 11 * f.k, 0, Math.PI * 2); c.fill();
        c.globalAlpha = 1;
    }
    c.scale(flip ? -f.k : f.k, f.k);
    // schaduw
    r(-8, -2, 16, 2, '#130d0888');
    if (!f.zit) {
        for (const kant of [-1, 1]) {
            const xx = kant * (2 + step) - 2;
            const op = loopt && kant * Math.cos(t * 12) > 0 ? 1 : 0;
            box(xx, -9, 4, 9 - op, f.robot ? '#3b4a20' : '#503622');
            r(xx, -2 - op, 5, 2, INK);
        }
    }
    c.translate(0, (f.zit ? 3 : 0) - (Math.abs(step) === 2 ? 1 : 0));
    // lijf
    if (f.robot) {
        box(-5, -16, 10, 10, '#52632c');
        r(-4, -15, 8, 2, '#93a564');
        r(-2, -12, 4, 3, INK);
        r(-1, -11, 2, 1, (Math.floor(t * 3) + f.id) % 2 ? LEAF : GOLD);
    } else {
        box(-5, -16, 10, 10, coat);
        r(-4, -15, 8, 2, hi);
        r(-3, -14, 6, 6, '#50321e');
        r(-2, -13, 4, 4, '#87512b');
        r(-2, -10, 4, 1, GOLD);
    }
    const armHuid = f.robot ? '#93a564' : skin;
    if (f.zit) {
        box(4, -14 + a, 6, 4, armHuid); // typende hand
    } else if (handOp) {
        box(-6, -14, 4, 7, coat);
        box(3, -24, 4, 9, f.robot ? '#52632c' : hi);
        r(4, -25, 2, 2, armHuid);
    } else {
        box(-6, -14, 4, 7, f.robot ? '#52632c' : coat);
        box(3, -14, 4, 7, f.robot ? '#52632c' : hi);
        if (taak || f.draagt) { draagStuk(c, f.draagt ?? 'papier', a); r(-2, -11 + a, 3, 2, armHuid); r(6, -11 + a, 2, 2, armHuid); }
    }
    // hoofd (ademt een beetje)
    c.translate(0, Math.sin(t * 2.7 + f.id) > 0.7 ? 1 : 0);
    if (slaapt) c.translate(1, 1);
    if (f.robot) {
        r(0, -30, 1, 4, INK); r(-1, -31, 3, 2, GOLD);
        box(-5, -26, 11, 11, '#93a564');
        r(-4, -25, 9, 2, '#b8c98a');
        const oog = slaapt ? '#52632c' : '#e9f7c9';
        r(-2, -21, 2, slaapt ? 1 : 2, oog); r(2, -21, 2, slaapt ? 1 : 2, oog);
        r(-2, -17, 6, 1, '#52632c');
    } else {
        box(-5, -25, 11, 11, skin);
        r(-4, -24, 9, 3, hair);
        r(-5, -23, 4, 5, hair);
        r(-3, -24, 5, 1, hi);
        if (slaapt) { r(0, -19, 2, 1, INK); r(3, -19, 2, 1, INK); }
        else {
            const knipper = ((Math.floor(t * 8) + f.id * 5) % 31 === 0) ? 1 : 2;
            r(0, -20, 1, knipper, INK); r(4, -20, 1, knipper, INK);
        }
        r(2, -17, 2, 1, '#7c3d21');
        if ([3, 5, 8].includes(f.id)) { box(-6, -27, 12, 5, coat); r(-5, -23, 14, 2, INK); r(-4, -23, 12, 1, hi); }
        if ([1, 4, 6].includes(f.id)) box(-8, -26, 6, 7, hair);
    }
    if (f.kroon) { r(-4, -30, 9, 3, GOLD); r(-4, -32, 2, 2, GOLD); r(0, -33, 2, 3, GOLD); r(3, -32, 2, 2, GOLD); }
    c.restore();

    /* ballon boven het hoofd */
    const bx = Math.round(f.x + dx);
    const by = Math.round(f.y - (f.zit ? 31 : 34) * f.k);
    ballon(c, bx, by, f.status, t, f.k / 3);
}

/** Ballon per status. Klaar en proef: geen ballon. */
export function ballon(c: C, x: number, y: number, status: Status, t: number, s = 1) {
    if (status === 'klaar' || status === 'proef') return;
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    if (status === 'vrij') {
        const h = (t * 9) % 26;
        c.globalAlpha = Math.max(0, 1 - h / 26);
        c.fillStyle = CREAM;
        c.font = 'bold 15px monospace';
        c.fillText('z', 6 + h * 0.3, -h);
        c.font = 'bold 11px monospace';
        c.fillText('z', 2 + h * 0.2, 6 - h * 0.6);
        c.restore();
        return;
    }
    if (status === 'bezig') y = Math.round(Math.sin(t * 4) * 3);
    else if (status === 'wacht_op_jou') y = -Math.abs(Math.round(Math.sin(t * 5) * 6));
    else y = 0;
    const sx = status === 'vast' && Math.floor(t * 2) % 3 === 0 ? Math.round(Math.sin(t * 40) * 2) : 0;
    c.translate(sx, y);
    const kleur = status === 'wacht_op_jou' ? BLUE : status === 'vast' ? RED : GOLD;
    c.fillStyle = INK;
    c.fillRect(-17, -14, 34, 26); c.fillRect(-14, -17, 28, 32); c.fillRect(-4, 15, 8, 5);
    c.fillStyle = CREAM;
    c.fillRect(-15, -12, 30, 22); c.fillRect(-12, -15, 24, 28);
    c.fillStyle = kleur;
    if (status === 'wacht_op_jou') { c.fillRect(-2, -10, 5, 11); c.fillRect(-2, 4, 5, 5); }
    else if (status === 'vast') { for (let i = 0; i < 5; i++) { c.fillRect(-8 + i * 4, -8 + i * 4, 4, 4); c.fillRect(8 - i * 4, -8 + i * 4, 4, 4); } }
    else for (let i = -1; i < 2; i++) c.fillRect(i * 8 - 2, -2 - (Math.floor(t * 5) % 3 === i + 1 ? 4 : 0), 5, 5);
    c.restore();
}

/**
 * Leven in de kamer, op de plek in het pand (overzicht) of in de kameruitsnede
 * (binnen). Index = volgorde van de negen kamers.
 */
export function effecten(c: C, i: number, t: number, bezig: boolean, binnen: boolean, lijstKlaar: boolean) {
    const r = (x: number, y: number, w: number, h: number, f: string) => { c.fillStyle = f; c.fillRect(Math.round(x), Math.round(y), w, h); };
    const op = (x: number, y: number, u: number, v: number) => { c.translate(binnen ? x : u, binnen ? y : v); if (!binnen) c.scale(0.72, 0.72); };
    c.save();
    if (i === 1 && bezig) { // postkamer: papier rolt uit de printer
        op(414, 125, 512, 391);
        const h = (t * 17) % 30;
        r(-19, -h, 38, h, INK); r(-17, 2 - h, 34, h, CREAM);
        for (let j = 6; j < h; j += 5) r(-12, j - h, 24, 2, '#9b8757');
        r(-25, 0, 50, 26, INK); r(-22, 3, 44, 19, '#89825f'); r(-17, 11, 34, 8, INK); r(14, 5, 4, 3, LEAF);
    }
    if (i === 3 && bezig) { // ontvangst: scannerlicht
        op(330, 183, 321, 677);
        r(-34, Math.sin(t * 5) * 13, 68, 2, '#fff6a4'); r(-30, Math.sin(t * 5) * 13 + 2, 60, 2, '#eeaa47');
    }
    if (i === 5 && bezig && Math.floor(t * 8) % 19 === 0) { // studio: flits
        op(285, 117, 1040, 646);
        r(-81, -60, 162, 115, '#fff4cd9e'); r(-43, -3, 86, 6, CREAM); r(-3, -43, 6, 86, CREAM);
    }
    if (i === 7) { // bibliotheek: vis in het aquarium
        op(452, 148, 1039, 934);
        const a = Math.sin(t * 0.92) * 30;
        c.translate(Math.round(a), Math.round(4 * Math.sin(t * 3)));
        if (Math.cos(t * 0.92) < 0) c.scale(-1, 1);
        r(-8, 0, 15, 6, '#ea9c23'); r(-5, -2, 9, 9, GOLD); r(-11, -1, 4, 8, GOLD); r(3, 0, 2, 2, INK);
        for (let j = 0; j < 3; j++) r(9, -((t * 9 + j * 9) % 21), 2, 2, CREAM);
    }
    if (i === 8) { // kelder: lampjes in de serverkast
        op(133, 76, 472, 1114);
        for (let j = 0; j < 5; j++) r((j % 3) * 8, 20 * j, 5, 3, (Math.floor(t * 5 + j * 7) % 4) ? LEAF : GOLD);
    }
    if (i === 0 && lijstKlaar) { // penthouse: de map ligt klaar voor jou
        op(285, 168, 621, 169);
        c.translate(0, Math.round(2 * Math.sin(t * 3)));
        r(-24, -17, 48, 30, INK); r(-22, -15, 44, 26, '#b67a23'); r(-23, -21, 21, 6, INK); r(-21, -19, 17, 6, GOLD);
        r(-18, -12, 37, 17, CREAM); r(-22, -7, 44, 18, GOLD); r(-2, -3, 6, 10, '#7c4c16');
    }
    c.restore();
}

/** Kamerblad public/beeld/kamers.webp: 3 × 3 tegels van 512 × 341. */
export const ATLAS = { src: '/beeld/kamers.webp', tegelB: 512, tegelH: 341 } as const;
export const tegel = (i: number) => ({ x: (i % 3) * 512 + 1, y: [0, 342, 683][Math.floor(i / 3)] + 1, w: 510, h: 338 });

/* ── De bemanning van ChatGPT (21 dec 2026): 8 personen, staand en zittend ── */

export const BLADEN = { staan: '/beeld/team.webp', zitten: '/beeld/werkplekken.webp' } as const;

/** Staand: [links, boven, breed, hoog, anker bij de voeten] per persoon, beeld 0 en 1. */
const STAAN: [number, number, number, number, number][][] = [
    [[90, 4, 150, 304, 162], [377, 4, 179, 304, 471]],
    [[687, 3, 187, 305, 786], [994, 4, 192, 304, 1095]],
    [[57, 319, 197, 302, 152], [374, 318, 182, 304, 469]],
    [[701, 315, 159, 307, 772], [995, 316, 201, 306, 1095]],
    [[70, 627, 174, 308, 148], [377, 632, 177, 303, 466]],
    [[694, 631, 185, 304, 770], [944, 631, 277, 304, 1109]],
    [[72, 941, 159, 310, 149], [366, 941, 187, 310, 467]],
    [[692, 938, 181, 313, 773], [941, 940, 267, 311, 1106]],
];

export interface Bladen { staan: HTMLImageElement; zitten: HTMLImageElement }

const klaar = (im: HTMLImageElement) => im.complete && im.naturalWidth > 0;

/**
 * Een persoon uit de bladen. Geeft false als de bladen nog niet geladen zijn;
 * dan tekent de aanroeper het pixelpoppetje.
 */
export function persoon(c: C, b: Bladen | null, f: Figuur, t: number): boolean {
    if (!b) return false;
    const zit = Boolean(f.zit);
    const blad = zit ? b.zitten : b.staan;
    if (!klaar(blad)) return false;
    const id = f.id % 8; // 0–7
    const bezig = f.status === 'bezig';
    const slaapt = f.status === 'vrij';
    const handOp = f.status === 'wacht_op_jou';
    const loopt = bezig && !zit && (f.loopt ?? 0) > 0;
    const fase = t * 0.85 + id * 1.7 + f.x * 0.01;
    const dx = loopt ? Math.sin(fase) * (f.loopt ?? 0) : 0;
    const periode = bezig ? 2.45 : 5.8;
    const p = ((t + id * 0.35) % periode) / periode;
    const beeld = handOp ? 1 : slaapt ? 0 : (p > 0.35 && p < 0.78 ? 1 : 0);
    const h = (zit ? 22 : 29) * f.k;
    const x = Math.round(f.x + dx);
    const y = Math.round(f.y + (slaapt ? 1 : 0));

    c.save();
    if (f.ai && !slaapt) {
        c.globalAlpha = 0.16 + 0.1 * Math.sin(t * 3 + id);
        c.fillStyle = GOLD;
        c.beginPath(); c.arc(x, y - h * 0.82, h * 0.32, 0, Math.PI * 2); c.fill();
        c.globalAlpha = 1;
    }
    if (!zit) { // schaduw
        c.fillStyle = '#140d0780';
        c.beginPath(); c.ellipse(x, y - 1, h * 0.2, h * 0.04, 0, 0, Math.PI * 2); c.fill();
    }
    if (slaapt) c.globalAlpha = 0.82;
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    if (zit) {
        const col = (id % 2) * 2 + beeld;
        const row = Math.floor(id / 2);
        const top = [14, 323, 636, 951][row];
        const bottom = [306, 620, 934, 1247][row];
        const sx = [35, 348, 650, 969][col];
        const w = [239, 236, 255, 255][col];
        const anker = [184, 495, 801, 1116][col];
        const k = h / (bottom - top);
        c.drawImage(blad, sx, top, w, bottom - top, x - (anker - sx) * k, y - h, k * w, h);
    } else {
        const [sx, sy, sw, sh, anker] = STAAN[id][beeld];
        const k = h / sh;
        c.translate(x, y);
        if (loopt && Math.cos(fase) < 0) c.scale(-1, 1);
        // loopt: klein huppeltje
        const hup = loopt ? -Math.abs(Math.sin(t * 6)) * 0.6 * f.k : 0;
        c.drawImage(blad, sx, sy, sw, sh, -(anker - sx) * k, -h + hup, sw * k, h);
    }
    c.restore();
    ballon(c, x, Math.round(y - h - 6 * f.k), f.status, t, f.k / 3);
    return true;
}
