'use client';
/**
 * Het leven in het pand: een canvas over de tekening, waarop de poppetjes
 * bewegen volgens de echte stand. Tekent ±10 beelden per seconde; met
 * "minder beweging" aan staat alles stil.
 */
import { useEffect, useRef } from 'react';
import { KAMERS } from '@/lib/kantoor/hotel/register';
import type { HotelStand, KamerStand, Status } from '@/lib/kantoor/hotel/stand';
import { PAND, PAND_KAMERS, bezetting } from '@/lib/kantoor/hotel/pand';
import { ATLAS, BLADEN, effecten, persoon, poppetje, tegel, type Bladen, type Draagt, type Figuur } from './sprites';

const DRAAGT: Record<string, Draagt> = { ontvangst: 'doos', studio: 'camera', bierkenner: 'fles' };

/** Plekken in een kameruitsnede (512 × 341): één stoel, dan de vloer. */
const BINNEN_ZIT = { x: 111, y: 286 };
const BINNEN_VLOER: [number, number][] = [[236, 308], [318, 312], [398, 306], [276, 286], [358, 288], [196, 290], [436, 288]];
const BINNEN_MANAGER = { x: 168, y: 316 };
const BINNEN_REVIEWER = { x: 474, y: 314 };

function figurenVanKamer(slug: string, st: KamerStand, modus: 'pand' | 'kamer', k: number): Figuur[] {
    const kamer = KAMERS.find((x) => x.slug === slug);
    const pk = PAND_KAMERS.find((x) => x.slug === slug);
    if (!kamer || !pk) return [];
    const status = (s: Status): Status => (st.open ? s : 'vrij');
    const draagt = DRAAGT[slug] ?? 'papier';
    const uit: Figuur[] = [];
    if (modus === 'pand') {
        const b = bezetting(pk, kamer.agents.length);
        kamer.agents.forEach((a, n) => uit.push({ x: b.agents[n].plek.x, y: b.agents[n].plek.y, k, id: (n * 3 + slug.length) % 9, robot: !a.ai, ai: a.ai, zit: b.agents[n].zit, status: status(st.agents[n].status), draagt, loopt: 22 }));
        uit.push({ x: b.manager.x, y: b.manager.y, k, id: (slug.length + 4) % 9, status: status(st.manager.status), draagt: 'klembord', loopt: 26 });
        uit.push({ x: b.reviewer.x, y: b.reviewer.y, k, id: (slug.length + 7) % 9, status: status(st.reviewer.status), draagt: 'loep', loopt: 0 });
    } else {
        kamer.agents.forEach((a, n) => {
            const p = n === 0 ? BINNEN_ZIT : { x: BINNEN_VLOER[(n - 1) % BINNEN_VLOER.length][0], y: BINNEN_VLOER[(n - 1) % BINNEN_VLOER.length][1] };
            uit.push({ x: p.x, y: p.y, k, id: (n * 3 + slug.length) % 9, robot: !a.ai, ai: a.ai, zit: n === 0, status: status(st.agents[n].status), draagt, loopt: 30 });
        });
        uit.push({ x: BINNEN_MANAGER.x, y: BINNEN_MANAGER.y, k, id: (slug.length + 4) % 9, status: status(st.manager.status), draagt: 'klembord', loopt: 24 });
        uit.push({ x: BINNEN_REVIEWER.x, y: BINNEN_REVIEWER.y, k, id: (slug.length + 7) % 9, status: status(st.reviewer.status), draagt: 'loep', loopt: 0 });
    }
    return uit.sort((a, b) => a.y - b.y);
}

/** Plekken van de figuren in een kameruitsnede, voor de tikvlakken. */
export function binnenPlekken(agents: number) {
    return {
        agents: Array.from({ length: agents }, (_, n) => (n === 0 ? BINNEN_ZIT : { x: BINNEN_VLOER[(n - 1) % BINNEN_VLOER.length][0], y: BINNEN_VLOER[(n - 1) % BINNEN_VLOER.length][1] })),
        manager: BINNEN_MANAGER,
        reviewer: BINNEN_REVIEWER,
    };
}

/** Op een kaart: alleen wie iets doet, op een rij over de vloer. */
const ACTIEF: Status[] = ['bezig', 'wacht_op_jou', 'vast'];
const KAART_VLOER: [number, number][] = [[250, 318], [340, 320], [430, 316], [190, 322]];

function figurenOpKaart(slug: string, st: KamerStand): Figuur[] {
    const alle = figurenVanKamer(slug, st, 'kamer', 3.9);
    const zitter = alle.find((f) => f.zit && ACTIEF.includes(f.status));
    const staan = alle.filter((f) => !f.zit && ACTIEF.includes(f.status)).slice(0, zitter ? 3 : 4);
    const uit: Figuur[] = [];
    if (zitter) uit.push(zitter);
    staan.forEach((f, n) => uit.push({ ...f, x: KAART_VLOER[n][0], y: KAART_VLOER[n][1], loopt: 18 }));
    return uit.sort((a, b) => a.y - b.y);
}

export function PandLeven({ stand, modus, slug, className, kaart }: { stand: HotelStand | { kamers: KamerStand[]; penthouse?: HotelStand['penthouse'] }; modus: 'pand' | 'kamer'; slug?: string; className?: string; kaart?: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const can = ref.current;
        const c = can?.getContext('2d');
        if (!can || !c) return;
        const st = new Map(stand.kamers.map((k) => [k.slug, k]));
        const lijstKlaar = (stand.penthouse?.keuzes ?? []).some((k) => !k.gekozen);
        const index = (s: string) => PAND_KAMERS.findIndex((p) => p.slug === s);
        let atlas: HTMLImageElement | null = null;
        if (modus === 'kamer') { atlas = new Image(); atlas.src = ATLAS.src; }
        const bladen: Bladen = { staan: new Image(), zitten: new Image() };
        bladen.staan.src = BLADEN.staan;
        bladen.zitten.src = BLADEN.zitten;

        const figuren = modus === 'pand'
            ? PAND_KAMERS.flatMap((pk) => { const ks = st.get(pk.slug); return ks ? figurenVanKamer(pk.slug, ks, 'pand', 2.4) : []; })
            : (slug && st.get(slug) ? (kaart ? figurenOpKaart(slug, st.get(slug)!) : figurenVanKamer(slug, st.get(slug)!, 'kamer', 3.6)) : []);
        if (modus === 'pand') figuren.push({ x: PAND_KAMERS[0].zit[0].x, y: PAND_KAMERS[0].zit[0].y - 16, k: 2.4, id: 0, kroon: true, zit: true, status: lijstKlaar ? 'wacht_op_jou' : 'klaar' });

        const teken = (t: number) => {
            c.setTransform(1, 0, 0, 1, 0, 0);
            c.clearRect(0, 0, can.width, can.height);
            c.imageSmoothingEnabled = false;
            if (modus === 'kamer') {
                c.setTransform(can.width / ATLAS.tegelB, 0, 0, can.height / ATLAS.tegelH, 0, 0);
                const i = slug ? index(slug) : -1;
                if (atlas?.complete && i >= 0) { const tg = tegel(i); c.drawImage(atlas, tg.x, tg.y, tg.w, tg.h, 0, 0, ATLAS.tegelB, ATLAS.tegelH); }
                if (i >= 0) effecten(c, i, t, st.get(slug!)?.lampje === 'bezig', true, lijstKlaar);
            } else {
                c.setTransform(can.width / PAND.breed, 0, 0, can.height / PAND.hoog, 0, 0);
                PAND_KAMERS.forEach((pk, i) => effecten(c, i, t, st.get(pk.slug)?.lampje === 'bezig', false, lijstKlaar));
            }
            for (const f of figuren) if (!persoon(c, bladen, f, t)) poppetje(c, f, t);
        };

        const stil = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        let raf = 0;
        let vorige = 0;
        const start = performance.now();
        const lus = (nu: number) => {
            raf = requestAnimationFrame(lus);
            if (nu - vorige < 95) return;
            vorige = nu;
            teken((nu - start) / 1000);
        };
        if (stil) {
            teken(0);
            for (const im of [atlas, bladen.staan, bladen.zitten]) if (im) im.onload = () => teken(0);
        } else raf = requestAnimationFrame(lus);
        return () => cancelAnimationFrame(raf);
    }, [stand, modus, slug, kaart]);

    const [w, h] = modus === 'pand' ? [PAND.breed, PAND.hoog] : [ATLAS.tegelB * 2, ATLAS.tegelH * 2];
    return <canvas ref={ref} width={w} height={h} className={className} aria-hidden />;
}

/** Eén stilstaand poppetje, voor de legenda. */
export function EenPop({ id = 0, ai, draagt }: { id?: number; ai?: boolean; draagt?: Draagt }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const c = ref.current?.getContext('2d');
        if (!c) return;
        const staan = new Image();
        const teken = () => {
            c.clearRect(0, 0, 48, 76);
            const f: Figuur = { x: 24, y: 74, k: 2.3, id, ai, status: 'klaar', draagt };
            if (!persoon(c, { staan, zitten: staan }, f, 0)) poppetje(c, { ...f, k: 2 }, 0);
        };
        staan.onload = teken;
        staan.src = BLADEN.staan;
        teken();
    }, [id, ai, draagt]);
    return <canvas ref={ref} width={48} height={76} style={{ width: 24, height: 38 }} aria-hidden />;
}
