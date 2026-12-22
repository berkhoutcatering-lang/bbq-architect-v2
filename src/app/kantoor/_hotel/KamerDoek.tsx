'use client';

/**
 * Eén getekende kamer op een canvas, met de poppetjes van het opdrachtenbord.
 * Alleen lezen. Laadt alleen deze kamer en de poppetjes die er nu staan.
 *
 * De beelden komen uit public/beeld/hotel/ (docs/kantoor/blender/app_beelden.py).
 * De naam op het bord en de statusbolletjes tekent de app; in de beelden zelf
 * staat geen tekst. Een poppetje loopt alleen als zijn opdracht verandert.
 */
import { useEffect, useRef, useState } from 'react';
import { ANKER, CEL, KAMER_B, KAMER_H, RIJEN, kortstePad, opPad, type OpdrachtStatus, type Pt, type Rij } from '@/lib/kantoor/hotel/blender';
import { isAvond, plaatsen, type AppKamer, type Plaats } from '@/lib/kantoor/hotel/plaatsen';
import type { KamerView } from '@/lib/kantoor/hotel/bezetting';
import Button from '@/components/Button';
import { PIX } from './palet';
import s from './gebouw.module.css';

const PAD = '/beeld/hotel';
const LOOP = 230; // pixels per seconde, op 1536 breed

const beelden = new Map<string, Promise<HTMLImageElement>>();
function laad(src: string): Promise<HTMLImageElement> {
    let p = beelden.get(src);
    if (!p) {
        p = new Promise<HTMLImageElement>((ok, fout) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.onerror = () => { beelden.delete(src); fout(new Error(src)); };
            i.src = src;
        });
        beelden.set(src, p);
    }
    return p;
}
const kamers = new Map<string, Promise<AppKamer>>();
function laadKamer(slug: string): Promise<AppKamer> {
    let p = kamers.get(slug);
    if (!p) {
        p = fetch(`${PAD}/kamers/${slug}.json`).then((r) => { if (!r.ok) throw new Error(slug); return r.json() as Promise<AppKamer>; });
        p.catch(() => kamers.delete(slug));
        kamers.set(slug, p);
    }
    return p;
}

interface Acteur { id: string; sheet: string; status: OpdrachtStatus; x: number; y: number; punt: string; rij: Rij; spiegel: boolean; pad: Pt[]; af: number; fase: number }
interface Toneel { slug: string; naam: string; j: AppKamer; kamer: HTMLImageElement; blad?: HTMLImageElement; schaduw?: HTMLImageElement; sheets: Map<string, HTMLImageElement>; acteurs: Acteur[]; lagen: Set<string> }

const KLEUR: Record<OpdrachtStatus, string> = { bezig: PIX.bezig, klaar: PIX.klaar, vast: PIX.vast, wacht_op_jou: PIX.wacht, wacht: PIX.vrij };
export const WOORD: Record<OpdrachtStatus, string> = { bezig: 'Bezig', klaar: 'Klaar', vast: 'Zit vast', wacht_op_jou: 'Wacht op jou', wacht: 'In de rij' };

export default function KamerDoek({ view, kies, avond }: { view: KamerView; kies: (id: string) => void; avond?: boolean }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const toneel = useRef<Toneel | null>(null);
    const vies = useRef(true);
    const [plekken, setPlekken] = useState<Plaats[]>([]);
    const [stand, setStand] = useState<'laden' | 'klaar' | 'fout'>('laden');
    const [nacht, setNacht] = useState<boolean | null>(avond ?? null);

    useEffect(() => { setNacht(avond ?? isAvond(new Date())); }, [avond, view]);

    // laden: eerst de lege kamer, daarna de poppetjes
    const sleutel = JSON.stringify([view.poppen.map((p) => [p.id, p.sheet, p.status, p.rol]), view.lagen]);
    useEffect(() => {
        if (nacht === null) return;
        let weg = false;
        const a = nacht ? '_avond' : '';
        const zelfde = toneel.current?.slug === view.slug;
        if (!zelfde) setStand('laden');
        (async () => {
            const [j, kamer] = await Promise.all([laadKamer(view.slug), laad(`${PAD}/kamers/${view.slug}${a}.webp`)]);
            if (weg) return;
            const plaats = plaatsen(j, view.poppen);
            const oud = zelfde ? toneel.current : null;
            const stil = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const t: Toneel = { slug: view.slug, naam: view.naam, j, kamer, blad: undefined, schaduw: oud?.schaduw, sheets: oud?.sheets ?? new Map(), acteurs: oud?.acteurs ?? [], lagen: new Set(view.lagen) };
            if (!oud) { toneel.current = t; vies.current = true; setStand('klaar'); setPlekken([]); }
            const [blad, schaduw, ...sheets] = await Promise.all([
                laad(`${PAD}/kamers/${view.slug}-lagen${a}.webp`), laad(`${PAD}/poppetjes/schaduw.webp`),
                ...view.poppen.map((p) => laad(`${PAD}/poppetjes/${p.sheet}.webp`)),
            ]);
            if (weg) return;
            view.poppen.forEach((p, i) => t.sheets.set(p.sheet, sheets[i]));
            t.blad = blad; t.schaduw = schaduw;
            t.acteurs = view.poppen.map((p, i) => {
                const q = plaats[i];
                const was = oud?.acteurs.find((x) => x.id === p.id);
                const basis: Acteur = { id: p.id, sheet: p.sheet, status: p.status, x: q.x, y: q.y, punt: q.punt, rij: q.rij, spiegel: false, pad: [], af: 0, fase: i * 1.3 };
                if (!was || was.punt === q.punt || stil) return basis;
                const ids = kortstePad(j, was.punt, q.punt);
                if (!ids) return basis;
                const punt = new Map(j.looproute.punten.map((x) => [x.id, x]));
                return { ...basis, x: was.x, y: was.y, pad: [{ x: was.x, y: was.y }, ...ids.slice(1).map((id) => punt.get(id)!)] };
            });
            toneel.current = t; vies.current = true;
            setPlekken(plaats); setStand('klaar');
        })().catch(() => { if (!weg) setStand('fout'); });
        return () => { weg = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- sleutel vat de poppen en lagen samen
    }, [view.slug, sleutel, nacht]);

    // bewegen en tekenen: rustig, en alleen als de kamer in beeld is
    useEffect(() => {
        const c = canvas.current;
        const ctx = c?.getContext('2d', { alpha: false });
        if (!c || !ctx) return;
        const stil = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const letter = getComputedStyle(c).fontFamily;
        document.fonts?.load(`600 50px ${letter}`).then(() => { vies.current = true; }).catch(() => {});
        let raf = 0, vorige = 0, zicht = true, tijd = 0;
        const kijker = new IntersectionObserver(([e]) => { zicht = e.isIntersecting; });
        kijker.observe(c);
        const stap = (nu: number) => {
            raf = requestAnimationFrame(stap);
            const t = toneel.current;
            if (!t || !zicht) return;
            const loopt = t.acteurs.some((x) => x.pad.length > 0);
            const tussen = nu - vorige;
            if (!vies.current && (t.acteurs.length === 0 || (stil && !loopt))) return;
            if (!vies.current && tussen < (loopt ? 32 : 180)) return;
            const dt = Math.min(0.25, tussen / 1000);
            vorige = nu; tijd += stil ? 0 : dt; vies.current = false;
            for (const x of t.acteurs) {
                if (!x.pad.length) continue;
                x.af += LOOP * dt;
                const p = opPad(x.pad, x.af);
                x.x = p.x; x.y = p.y; x.spiegel = p.spiegel;
                if (p.klaar) { x.pad = []; x.af = 0; x.spiegel = false; }
            }
            teken(ctx, t, tijd, letter);
        };
        raf = requestAnimationFrame(stap);
        return () => { cancelAnimationFrame(raf); kijker.disconnect(); };
    }, []);

    const uitleg = view.poppen.length ? view.poppen.map((p) => `${p.naam}: ${WOORD[p.status]}`).join(', ') : 'rustig, geen poppetjes';
    return (
        <div className={s.doek}>
            <canvas ref={canvas} width={KAMER_B} height={KAMER_H} className={s.canvas} role="img" aria-label={`${view.naam}: ${uitleg}`} data-stand={stand} data-testid="kamerdoek" />
            {stand === 'laden' && <p className={s.laden}>Kamer laden…</p>}
            {stand === 'fout' && <p className={s.laden}>De tekening laadt niet. De lijst hieronder klopt gewoon.</p>}
            {plekken.map((q) => {
                const p = view.poppen.find((x) => x.id === q.id);
                if (!p) return null;
                return (
                    <Button key={q.id} type="button" variant="ghost" className={s.tik} onClick={() => kies(q.id)} aria-label={`${p.naam}: ${WOORD[p.status]}`}
                        style={{ left: `${((q.x - 78) / KAMER_B) * 100}%`, top: `${((q.y - 200) / KAMER_H) * 100}%`, width: `${(156 / KAMER_B) * 100}%`, height: `${(215 / KAMER_H) * 100}%` }} />
                );
            })}
        </div>
    );
}

function teken(ctx: CanvasRenderingContext2D, t: Toneel, tijd: number, letter: string) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(t.kamer, 0, 0, KAMER_B, KAMER_H);
    const stukken: { z: number; pop: number; doe: () => void }[] = [];
    if (t.blad) {
        for (const l of t.j.stukken) {
            if (l.soort === 'laag' && !t.lagen.has(l.id)) continue;
            const [bx, by, bw, bh] = l.blad;
            stukken.push({ z: l.z, pop: 0, doe: () => ctx.drawImage(t.blad!, bx, by, bw, bh, l.x, l.y, bw * 2, bh * 2) });
        }
        for (const a of t.acteurs) stukken.push({ z: a.y, pop: 1, doe: () => tekenPop(ctx, t, a, tijd) });
    }
    stukken.sort((p, q) => p.z - q.z || q.pop - p.pop);
    for (const x of stukken) x.doe();
    naambord(ctx, t, letter);
    if (t.blad) for (const a of t.acteurs) if (!a.pad.length) bolletje(ctx, a.x, a.y - 178, a.status);
}

function tekenPop(ctx: CanvasRenderingContext2D, t: Toneel, a: Acteur, tijd: number) {
    const im = t.sheets.get(a.sheet);
    if (!im) return;
    const loopt = a.pad.length > 0;
    const rij = RIJEN.indexOf(loopt ? 'lopen' : a.rij);
    const beeld = Math.floor(tijd * (loopt ? 8 : 5) + a.fase) % 4;
    const x = Math.round(a.x - ANKER.x), y = Math.round(a.y - ANKER.y);
    if (t.schaduw && (loopt || a.rij !== 'typen')) ctx.drawImage(t.schaduw, x, y, CEL, CEL);
    ctx.save();
    if (a.spiegel) { ctx.translate(x + CEL, y); ctx.scale(-1, 1); } else ctx.translate(x, y);
    ctx.drawImage(im, beeld * CEL, rij * CEL, CEL, CEL, 0, 0, CEL, CEL);
    ctx.restore();
}

/** De naam van de kamer, op de plek van het naambord en in de lijn van de achterwand. */
function naambord(ctx: CanvasRenderingContext2D, t: Toneel, letter: string) {
    const b = t.j.buizenpost;
    const hoek = b ? Math.atan2(b.uit.y - b.in.y, b.uit.x - b.in.x) : 0;
    ctx.save();
    ctx.font = `600 54px ${letter}`;
    const tekst = t.naam.toUpperCase();
    const w = ctx.measureText(tekst).width + 64;
    ctx.translate(t.j.naambord.x, Math.max(t.j.naambord.y, 78));
    ctx.rotate(hoek);
    ctx.fillStyle = PIX.rand; ctx.fillRect(-w / 2, -44, w, 88);
    ctx.lineWidth = 5; ctx.strokeStyle = PIX.goudDonker; ctx.strokeRect(-w / 2, -44, w, 88);
    ctx.fillStyle = PIX.goud; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(tekst, 0, 4);
    ctx.restore();
}

/** Bolletje boven het hoofd: kleur en teken samen, zodat "wacht op jou" en "vast" nooit op elkaar lijken. */
function bolletje(ctx: CanvasRenderingContext2D, x: number, y: number, status: OpdrachtStatus) {
    const groot = status === 'wacht_op_jou' || status === 'vast';
    const r = groot ? 40 : 30;
    ctx.save();
    ctx.translate(x, Math.max(y, r + 6));
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = KLEUR[status]; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = PIX.rand; ctx.stroke();
    ctx.scale(r / 30, r / 30);
    ctx.strokeStyle = PIX.rand; ctx.fillStyle = PIX.rand; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (status === 'bezig') for (const d of [-12, 0, 12]) { ctx.moveTo(d + 4, 0); ctx.arc(d, 0, 4, 0, Math.PI * 2); }
    if (status === 'klaar') { ctx.moveTo(-12, 1); ctx.lineTo(-3, 10); ctx.lineTo(13, -9); }
    if (status === 'vast') { ctx.moveTo(-10, -10); ctx.lineTo(10, 10); ctx.moveTo(10, -10); ctx.lineTo(-10, 10); }
    if (status === 'wacht') { ctx.moveTo(0, -12); ctx.lineTo(0, 1); ctx.lineTo(9, 6); }
    if (status === 'wacht_op_jou') { ctx.moveTo(0, -14); ctx.lineTo(0, 3); ctx.moveTo(0, 14); ctx.lineTo(0, 14.1); }
    if (status === 'bezig') ctx.fill(); else ctx.stroke();
    ctx.restore();
}
