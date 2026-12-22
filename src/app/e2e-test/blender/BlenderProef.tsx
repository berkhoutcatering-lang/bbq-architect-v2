'use client';

/**
 * Testpagina voor het hotel in Blender (/e2e-test/blender). Alleen voorbeelddata,
 * geen database, niet in het menu. Drie proeven:
 *  1. Secretariaat: dag/avond, 4 poppetjes over de looproute, envelop → stempel, klik = kaartje.
 *  2. Buizenpost: een capsule van het Secretariaat naar de Ontvangst, klik = dossierkaart.
 *  3. Bierlevering: een nep-dossier door zeven kamers, terug als gouden dossier in het penthouse.
 *
 * Tekenen gebeurt op een canvas van 1536 breed (scherm met genoeg pixels, zoals een
 * telefoon) of 768 (kleiner scherm). Coördinaten in de JSON zijn op 1536-schaal.
 * Alleen kamers die in beeld zijn worden getekend.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '@/components/Button';
import { PIX } from '@/app/kantoor/_hotel/palet';
import styles from './blender.module.css';
import {
    ANKER, BLENDER_PAD, CEL, kortstePad, opPad, RIJEN, rijVoorStatus, voorgronden,
    type KamerBeeld, type Laag, type Pt, type Rij,
} from '@/lib/kantoor/hotel/blender';
import {
    BIERLEVERING, dossierStanden, SECRETARIAAT_POPPEN, STAP_TEKEN, STATUS_UITLEG, TYPE_UITLEG,
    type DossierStap, type ProefPop, type StapStand,
} from '@/lib/kantoor/hotel/blenderProef';

// schaal van het canvas t.o.v. de 1536-beelden; wordt bij het laden gekozen
let S = 0.5;
let KH = 512;
let KB = 768;
let GAP = 80;
function kiesSchaal(breedCss: number) {
    const px = breedCss * (window.devicePixelRatio || 1);
    S = px >= 1000 ? 1 : 0.5;
    KB = 1536 * S; KH = 1024 * S; GAP = 160 * S;
}
const LOOP = 150; // pixels per seconde (1536-schaal)
const CAPSULE_SNEL = 420;

type Proef = 'secretariaat' | 'buizenpost' | 'bierlevering';

const img = new Map<string, Promise<HTMLImageElement>>();
function laad(src: string): Promise<HTMLImageElement> {
    let p = img.get(src);
    if (!p) {
        p = new Promise((ok, fout) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.onerror = () => fout(new Error(src));
            i.src = src;
        });
        img.set(src, p);
    }
    return p;
}

interface KamerTeken {
    slug: string;
    j: KamerBeeld;
    oy: number;
    dag: HTMLImageElement;
    avond: HTMLImageElement;
    laag: Map<string, { l: Laag; dag: HTMLImageElement; avond: HTMLImageElement }>;
    vg: { l: Laag; dag: HTMLImageElement; avond: HTMLImageElement }[];
    aan: Set<string>;
    val: Map<string, number>;
}

type Taak =
    | { s: 'loop'; pad: Pt[]; af: number; doel?: string }
    | { s: 'doe'; rij: Rij; duur: number; t: number; bij?: () => void; na?: () => void; gestart?: boolean }
    | { s: 'blijf'; rij: Rij };

interface Acteur {
    id: string;
    sheet: string;
    kamer: number;
    x: number;
    y: number;
    rij: Rij;
    spiegel: boolean;
    plan: Taak[];
    fase: number;
    hesje?: boolean;
    info: { naam: string; type: string; rol: string; opdracht: string; status: string };
    volgende?: (a: Acteur) => Taak[];
}

interface Capsule {
    pad: Pt[];
    af: number;
    zichtbaar: boolean;
    pos: Pt;
    klaar?: () => void;
}

interface Sheet { pop: HTMLImageElement; hesje?: HTMLImageElement }

interface Wereld {
    kamers: KamerTeken[];
    acteurs: Acteur[];
    sheets: Map<string, Sheet>;
    schaduw?: HTMLImageElement;
    capsule?: HTMLImageElement;
    cap: Capsule | null;
    buizen: Pt[][];
    event?: () => void;
    dossierNu: { stap: number; klaar: boolean };
    stappen: DossierStap[];
}

/** Loopstap; het doel wordt pas bij de start uitgerekend (de acteur staat dan ergens anders). */
const loopNaar = (doel?: string): Taak => ({ s: 'loop', pad: [], af: 0, doel });

const absPt = (k: KamerTeken, p: Pt): Pt => ({ x: p.x * S, y: p.y * S + k.oy });

function punt(k: KamerTeken, id: string): Pt {
    const p = k.j.looproute?.punten.find((q) => q.id === id);
    if (!p) throw new Error(`geen punt ${id} in ${k.slug}`);
    return { x: p.x, y: p.y };
}

function plekSta(k: KamerTeken, plek: string): string {
    const p = k.j.plekken?.find((q) => q.id === plek);
    return p ? p.sta : 'midden';
}

function dichtste(k: KamerTeken, p: Pt): string {
    let best = '';
    let d = Infinity;
    for (const q of k.j.looproute?.punten ?? []) {
        if (q.id.startsWith('zit')) continue;
        const e = Math.hypot(q.x - p.x, q.y - p.y);
        if (e < d) { d = e; best = q.id; }
    }
    return best;
}

/** Route van de huidige plek van een acteur naar een routepunt (of zitplek). */
function routeNaar(k: KamerTeken, a: Acteur, naar: string): Pt[] {
    const zitNu = k.j.looproute?.punten.find((q) => q.id.startsWith('zit') && Math.hypot(q.x - a.x, q.y - a.y) < 2);
    const van = zitNu ? zitNu.id : dichtste(k, a);
    const ids = kortstePad(k.j, van, naar) ?? [naar];
    return [{ x: a.x, y: a.y }, ...ids.map((id) => punt(k, id))];
}

function buisPad(k: KamerTeken, richting: 'binnen' | 'buiten'): Pt[] {
    const b = k.j.buizenpost!;
    const r = richting === 'binnen' ? [b.in, b.knik, b.station] : [b.station, b.knik, b.uit];
    return r.map((p) => absPt(k, p));
}

function tussenBuis(a: KamerTeken, b: KamerTeken): Pt[] {
    const u = absPt(a, a.j.buizenpost!.uit);
    const i = absPt(b, b.j.buizenpost!.in);
    const midY = b.oy - GAP / 2;
    return [u, { x: KB - 28 * S, y: u.y }, { x: KB - 28 * S, y: midY }, { x: i.x - 36 * S, y: midY }, { x: i.x - 36 * S, y: i.y }, i];
}

export default function BlenderProef() {
    const [proef, setProef] = useState<Proef>('secretariaat');
    const [avond, setAvond] = useState(false);
    const [snel, setSnel] = useState(1);
    const [kaart, setKaart] = useState<Acteur['info'] | null>(null);
    const [dossier, setDossier] = useState<{ stappen: DossierStap[]; standen: StapStand[] } | null>(null);
    const [volg, setVolg] = useState(false);
    const [laden, setLaden] = useState(true);
    const [fout, setFout] = useState<string | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const wereld = useRef<Wereld | null>(null);
    const [ronde, setRonde] = useState(0);
    const [zoom, setZoom] = useState(false);
    const omhul = useRef<HTMLDivElement>(null);
    const instel = useRef({ avond, snel, volg });
    instel.current = { avond, snel, volg };

    // ---------- opbouw per proef ----------
    useEffect(() => {
        let weg = false;
        setLaden(true);
        setKaart(null);
        setDossier(null);
        setVolg(false);
        kiesSchaal(omhul.current?.clientWidth ?? window.innerWidth);
        const slugs = proef === 'secretariaat' ? ['secretariaat'] : proef === 'buizenpost' ? ['secretariaat', 'ontvangst'] : BIERLEVERING.stappen.map((s) => s.kamer);
        (async () => {
            const kamers: KamerTeken[] = await Promise.all(slugs.map(async (slug, i) => {
                const j = (await (await fetch(`${BLENDER_PAD}/kamers/${slug}.json`)).json()) as KamerBeeld;
                const p = (f: string) => laad(`${BLENDER_PAD}/kamers/${f}`);
                const [dag, av] = await Promise.all([p(`${slug}.png`), p(j.avond ?? `${slug}.png`)]);
                const laag = new Map<string, { l: Laag; dag: HTMLImageElement; avond: HTMLImageElement }>();
                await Promise.all((j.lagen ?? []).map(async (l) => laag.set(l.id, { l, dag: await p(l.bestand), avond: await p(l.bestand_avond) })));
                const vg = await Promise.all(voorgronden(j).map(async (l) => ({ l, dag: await p(l.bestand), avond: await p(l.bestand_avond) })));
                return { slug, j, oy: i * (KH + GAP), dag, avond: av, laag, vg, aan: new Set<string>(), val: new Map() };
            }));
            const sheetNamen = new Set<string>();
            const acteurs: Acteur[] = [];
            const maak = (id: string, sheet: string, kamer: number, plek: Pt, info: Acteur['info'], extra: Partial<Acteur> = {}): Acteur => {
                sheetNamen.add(sheet);
                const a: Acteur = { id, sheet, kamer, x: plek.x, y: plek.y, rij: 'staan', spiegel: false, plan: [], fase: Math.random() * 4, info, ...extra };
                acteurs.push(a);
                return a;
            };
            const infoVan = (p: ProefPop): Acteur['info'] => ({ naam: p.naam, type: TYPE_UITLEG[p.type], rol: p.rol, opdracht: p.opdracht, status: STATUS_UITLEG[p.status ?? 'geen'] });
            const w: Wereld = { kamers, acteurs, sheets: new Map<string, Sheet>(), cap: null, buizen: [], dossierNu: { stap: 0, klaar: false }, stappen: [] };

            if (proef === 'secretariaat') {
                const k = kamers[0];
                const [noor, poort, verdeler, manager] = SECRETARIAAT_POPPEN;
                maak(noor.id, noor.sheet, 0, k.j.zit[0], infoVan(noor), { hesje: noor.hesje, plan: [{ s: 'blijf', rij: rijVoorStatus(noor.status) }] });
                const pw = maak(poort.id, poort.sheet, 0, k.j.zit[1], infoVan(poort), { plan: [{ s: 'blijf', rij: rijVoorStatus(poort.status) }] });
                maak(verdeler.id, verdeler.sheet, 0, punt(k, 'achter_m'), infoVan(verdeler), {
                    volgende: (a) => [
                        { s: 'loop', pad: routeNaar(k, a, plekSta(k, 'secretariaat.postvakken')), af: 0 },
                        { s: 'doe', rij: rijVoorStatus('wacht'), duur: 2.5, t: 0 },
                        loopNaar(plekSta(k, 'secretariaat.buizenpost')),
                        { s: 'doe', rij: 'hand-op', duur: 1.6, t: 0, bij: () => k.aan.add('secretariaat.capsule'), na: () => k.aan.delete('secretariaat.capsule') },
                    ],
                });
                maak(manager.id, manager.sheet, 0, punt(k, 'voor_l'), infoVan(manager), {
                    volgende: () => {
                        const ronde = ['midden', 'achter_ml', 'achter_postbak', 'achter_m', 'achter_mr', 'achter_r', 'zij_r', 'ingang', 'voor_r', 'voor_m', 'voor_l'];
                        return [
                            { s: 'loop', pad: ronde.filter((id) => k.j.looproute!.punten.some((p) => p.id === id || p.id === `sta_${id}`)).map((id) => punt(k, k.j.looproute!.punten.some((p) => p.id === id) ? id : `sta_${id}`)), af: 0 },
                            { s: 'doe', rij: 'overleggen', duur: 2.2, t: 0 },
                        ];
                    },
                });
                k.aan.add('secretariaat.koffie_1');
                k.aan.add('secretariaat.dossiers_2');
                k.aan.add('secretariaat.stempel');
                w.event = () => {
                    if (k.aan.has('secretariaat.envelop')) return;
                    k.aan.add('secretariaat.envelop');
                    k.val.set('secretariaat.envelop', -70);
                    pw.info = { ...pw.info, opdracht: 'Nieuwe post: herkennen en stempelen', status: STATUS_UITLEG.bezig };
                    pw.plan = [
                        loopNaar(plekSta(k, 'secretariaat.postbak')),
                        { s: 'doe', rij: 'staan', duur: 1.0, t: 0, na: () => k.aan.delete('secretariaat.envelop') },
                        loopNaar(plekSta(k, 'secretariaat.stempel')),
                        { s: 'doe', rij: 'stempel', duur: 2.4, t: 0, bij: () => k.aan.delete('secretariaat.stempel'), na: () => { k.aan.add('secretariaat.stempel'); k.aan.add('secretariaat.gouden_dossier'); pw.info = { ...pw.info, opdracht: 'Factuur gestempeld en verdeeld', status: STATUS_UITLEG.klaar }; } },
                        loopNaar('zit_2'),
                        { s: 'blijf', rij: 'typen' },
                    ];
                };
            }

            if (proef === 'buizenpost' || proef === 'bierlevering') {
                const stappen: DossierStap[] = proef === 'buizenpost'
                    ? [BIERLEVERING.stappen[0], { ...BIERLEVERING.stappen[2], letOp: undefined, wat: 'Capsule ontvangen, levering uitgepakt' }]
                    : BIERLEVERING.stappen;
                w.stappen = stappen;
                for (let i = 1; i < kamers.length; i++) w.buizen.push(tussenBuis(kamers[i - 1], kamers[i]));
                const robots = ['robot-koper', 'robot-groen', 'robot-messing'];
                stappen.forEach((st, i) => {
                    const k = kamers[i];
                    if (k.slug === 'penthouse') {
                        maak('mathijs', 'mathijs', i, k.j.baas ?? k.j.zit[0], { naam: 'Mathijs', type: TYPE_UITLEG.baas, rol: 'CEO', opdracht: 'Wacht op het gouden dossier', status: STATUS_UITLEG.wacht_op_jou }, { plan: [{ s: 'blijf', rij: 'typen' }] });
                        maak('postbode', 'postbode-1', i, punt(k, plekSta(k, 'penthouse.buizenpost')), { naam: 'Postbode', type: TYPE_UITLEG.postbode, rol: 'Brengt dossiers rond', opdracht: 'Gouden dossier naar Mathijs', status: STATUS_UITLEG.wacht }, { plan: [{ s: 'blijf', rij: 'koffie' }] });
                        return;
                    }
                    maak(`werker-${i}`, st.pop.sheet, i, k.j.zit[0], { naam: st.pop.naam, type: TYPE_UITLEG[st.pop.type], rol: st.titel, opdracht: st.wat, status: STATUS_UITLEG.wacht }, { plan: [{ s: 'blijf', rij: 'typen' }] });
                    maak(`robot-${i}`, robots[i % 3], i, k.j.zit[1], { naam: 'Software-agent', type: TYPE_UITLEG.robot, rol: st.titel, opdracht: 'Ander werk in deze kamer', status: STATUS_UITLEG.bezig }, { plan: [{ s: 'blijf', rij: 'typen' }] });
                    k.aan.add(`${k.slug}.koffie_2`);
                });
                // de capsule begint in het station van de eerste kamer
                kamers[0].aan.add(`${kamers[0].slug}.capsule`);
                w.dossierNu = { stap: 0, klaar: false };
                w.cap = { pad: [], af: 0, zichtbaar: false, pos: absPt(kamers[0], kamers[0].j.buizenpost!.station) };
                setDossier({ stappen, standen: dossierStanden(stappen, 0, false) });
            }

            const sheets = new Map<string, Sheet>();
            await Promise.all([...sheetNamen].map(async (n) => {
                const pop = await laad(`${BLENDER_PAD}/poppetjes/${n}.png`);
                const hesje = await laad(`${BLENDER_PAD}/poppetjes/hesje/${n}.png`).catch(() => undefined);
                sheets.set(n, { pop, hesje });
            }));
            const schaduw = await laad(`${BLENDER_PAD}/poppetjes/schaduw.png`);
            const capsule = await laad(`${BLENDER_PAD}/kamers/sprites/capsule.png`).catch(() => undefined);
            if (weg) return;
            w.sheets = sheets;
            wereld.current = { ...w, schaduw, capsule };
            if (canvas.current) { canvas.current.width = KB; canvas.current.height = kamers.length * KH + (kamers.length - 1) * GAP; }
            setLaden(false);
            if (proef !== 'secretariaat') startKetting();
        })().catch((e: unknown) => setFout(String(e)));
        return () => { weg = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [proef, ronde]);

    // inzoomen: begin in het midden van de kamer
    useEffect(() => {
        const o = omhul.current;
        if (o) requestAnimationFrame(() => { o.scrollLeft = (o.scrollWidth - o.clientWidth) / 2; });
    }, [zoom]);

    // ---------- de ketting: capsule van kamer naar kamer ----------
    const startKetting = useCallback(() => {
        const w = wereld.current;
        if (!w || !w.cap) return;
        const verwerk = (i: number) => {
            const k = w.kamers[i];
            const st = w.stappen[i];
            w.dossierNu = { stap: i, klaar: false };
            setDossier({ stappen: w.stappen, standen: dossierStanden(w.stappen, i, false) });
            const werker = w.acteurs.find((a) => a.kamer === i && (a.id === `werker-${i}` || a.id === 'postbode'))!;
            const stationId = plekSta(k, `${k.slug}.buizenpost`);
            const plekId = plekSta(k, st.plek);
            const laatste = i === w.kamers.length - 1;
            werker.info = { ...werker.info, status: STATUS_UITLEG.bezig };
            werker.plan = [
                loopNaar(stationId),
                { s: 'doe', rij: 'hand-op', duur: 1.2, t: 0, na: () => k.aan.delete(`${k.slug}.capsule`) },
                loopNaar(plekId),
                laatste
                    ? { s: 'doe', rij: 'hand-op', duur: 1.6, t: 0, na: () => { k.aan.add('penthouse.gouden_dossier_baas'); klaarStap(i); } }
                    : { s: 'doe', rij: 'stempel', duur: 2.4, t: 0, na: () => klaarStap(i) },
                ...(laatste ? [{ s: 'blijf', rij: 'koffie' } as Taak] : [
                    loopNaar(stationId),
                    { s: 'doe', rij: 'hand-op', duur: 1.0, t: 0, bij: () => k.aan.add(`${k.slug}.capsule`), na: () => { k.aan.delete(`${k.slug}.capsule`); verstuur(i); } } as Taak,
                    loopNaar('zit_1'),
                    { s: 'blijf', rij: 'typen' } as Taak,
                ]),
            ];
        };
        const klaarStap = (i: number) => {
            w.dossierNu = { stap: i, klaar: true };
            setDossier({ stappen: w.stappen, standen: dossierStanden(w.stappen, i, true) });
            const werker = w.acteurs.find((a) => a.id === `werker-${i}` || (i === w.kamers.length - 1 && a.id === 'postbode'));
            if (werker) werker.info = { ...werker.info, status: w.stappen[i].letOp ? `Let op: ${w.stappen[i].letOp}` : STATUS_UITLEG.klaar };
            if (i === w.kamers.length - 1) {
                const m = w.acteurs.find((a) => a.id === 'mathijs');
                if (m) m.info = { ...m.info, opdracht: 'Gouden dossier ligt klaar: jouw akkoord', status: STATUS_UITLEG.wacht_op_jou };
            }
        };
        const verstuur = (i: number) => {
            const a = w.kamers[i];
            const b = w.kamers[i + 1];
            if (!b) return;
            w.cap = {
                pad: [...buisPad(a, 'buiten'), ...tussenBuis(a, b).slice(1), ...buisPad(b, 'binnen').slice(1)],
                af: 0,
                zichtbaar: true,
                pos: absPt(a, a.j.buizenpost!.station),
                klaar: () => { b.aan.add(`${b.slug}.capsule`); w.cap!.zichtbaar = false; verwerk(i + 1); },
            };
        };
        verwerk(0);
    }, []);

    // ---------- tekenen en bewegen ----------
    useEffect(() => {
        let raf = 0;
        let vorige = performance.now();
        let tijd = 0;
        const stap = (nu: number) => {
            raf = requestAnimationFrame(stap);
            const w = wereld.current;
            const c = canvas.current;
            if (!w || !c) return;
            const dt = Math.min(0.1, (nu - vorige) / 1000) * instel.current.snel;
            vorige = nu;
            tijd += dt;
            beweeg(w, dt);
            const r = c.getBoundingClientRect();
            const sc = c.height / r.height;
            // alleen tekenen wat in beeld is (plus een halve kamer marge)
            const van = (-r.top) * sc - KH / 2;
            const tot = (window.innerHeight - r.top) * sc + KH / 2;
            teken(c, w, tijd, instel.current.avond, van, tot);
            if (instel.current.volg && w.cap) {
                const y = window.scrollY + r.top + w.cap.pos.y / sc - window.innerHeight / 2;
                window.scrollTo({ top: Math.max(0, y) });
                const o = omhul.current;
                if (o && o.scrollWidth > o.clientWidth) o.scrollLeft = (w.cap.pos.x / c.width) * o.scrollWidth - o.clientWidth / 2;
            }
        };
        raf = requestAnimationFrame(stap);
        return () => cancelAnimationFrame(raf);
    }, []);

    const klik = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const w = wereld.current;
        const c = canvas.current;
        if (!w || !c) return;
        const r = c.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * c.width;
        const y = ((e.clientY - r.top) / r.height) * c.height;
        if (w.cap && Math.hypot(w.cap.pos.x - x, w.cap.pos.y - y) < 52 * S) {
            setKaart(null);
            setDossier({ stappen: w.stappen, standen: dossierStanden(w.stappen, w.dossierNu.stap, w.dossierNu.klaar) });
            document.getElementById('dossierkaart')?.scrollIntoView({ block: 'nearest' });
            return;
        }
        const geraakt = [...w.acteurs].sort((a, b) => b.y + w.kamers[b.kamer].oy * 2 - (a.y + w.kamers[a.kamer].oy * 2)).find((a) => {
            const p = absPt(w.kamers[a.kamer], a);
            return Math.abs(p.x - x) < 48 * S && y < p.y + 8 * S && y > p.y - 200 * S;
        });
        setKaart(geraakt ? geraakt.info : null);
    };

    return (
        <div className={styles.pagina}>
            <header className={styles.kop}>
                <p className={styles.boventitel}>TESTVERSIE · VOORBEELDDATA</p>
                <h1 className={styles.titel}>Hotel in Blender</h1>
                <p className={styles.zin}>Animaties tonen alleen de status van de opdrachten. Tik op een poppetje of op de capsule.</p>
            </header>
            <nav className={styles.tabs}>
                {(['secretariaat', 'buizenpost', 'bierlevering'] as const).map((p) => (
                    <Button type="button" variant="ghost" key={p} className={p === proef ? styles.tabAan : styles.tab} onClick={() => setProef(p)}>{p}</Button>
                ))}
            </nav>
            <div className={styles.knoppen}>
                <Button type="button" variant="ghost" className={styles.knop} onClick={() => setAvond((a) => !a)}>{avond ? 'Dag' : 'Avond'}</Button>
                {proef === 'secretariaat' && <Button type="button" variant="ghost" className={styles.goudknop} onClick={() => wereld.current?.event?.()}>Envelop komt binnen</Button>}
                {proef !== 'secretariaat' && <Button type="button" variant="ghost" className={styles.knop} onClick={() => setSnel((s) => (s >= 4 ? 1 : s * 2))}>Snelheid {snel}×</Button>}
                <Button type="button" variant="ghost" className={styles.knop} onClick={() => setZoom((z) => !z)}>{zoom ? 'Uitzoomen' : 'Inzoomen'}</Button>
                <Button type="button" variant="ghost" className={styles.knop} onClick={() => setRonde((r) => r + 1)}>Opnieuw</Button>
            </div>
            {fout && <p className={styles.melding}>Laden mislukt: {fout}</p>}
            {laden && !fout && <p className={styles.zin}>Laden…</p>}
            <div ref={omhul} className={styles.omhul}>
                <canvas ref={canvas} width={KB} height={KH} className={zoom ? styles.canvasZoom : styles.canvas} onClick={klik} data-testid="blender-canvas" />
            </div>
            {kaart && (
                <div className={styles.kaartje} data-testid="popkaartje">
                    <Button type="button" variant="ghost" className={styles.sluit} onClick={() => setKaart(null)} aria-label="Sluiten">×</Button>
                    <p className={styles.kaartnaam}>{kaart.naam}</p>
                    <p className={styles.kaartsoort}>{kaart.type} · {kaart.rol}</p>
                    <p className={styles.kaartregel}><span>Bezig met</span> {kaart.opdracht}</p>
                    <p className={styles.kaartregel}><span>Status</span> {kaart.status}</p>
                </div>
            )}
            {dossier && (
                <div id="dossierkaart" className={styles.dossier} data-testid="dossierkaart">
                    <p className={styles.kaartnaam}>{BIERLEVERING.titel}</p>
                    <ol className={styles.stappen}>
                        {dossier.stappen.map((s, i) => (
                            <li key={s.kamer + i}>
                                <span>{STAP_TEKEN[dossier.standen[i]]}</span> <b>{s.titel}</b> {dossier.standen[i] === 'nog' ? '' : `· ${s.wat}`}
                                {dossier.standen[i] === 'let_op' && s.letOp ? <em> · {s.letOp}</em> : null}
                            </li>
                        ))}
                    </ol>
                    <Button type="button" variant="ghost" className={styles.goudknop} onClick={() => setVolg((v) => !v)}>{volg ? 'Stop met volgen' : 'Volg dit dossier'}</Button>
                </div>
            )}
        </div>
    );
}

// ---------- beweging ----------
function beweeg(w: Wereld, dt: number) {
    for (const k of w.kamers) {
        for (const [id, v] of k.val) {
            const n = Math.min(0, v + dt * 220);
            if (n === 0) k.val.delete(id); else k.val.set(id, n);
        }
    }
    for (const a of w.acteurs) {
        if (a.plan.length === 0 && a.volgende) {
            a.plan = a.volgende(a);
        }
        const t = a.plan[0];
        if (!t) { a.rij = 'staan'; continue; }
        const k = w.kamers[a.kamer];
        if (t.s === 'loop') {
            if (t.pad.length === 0 && t.doel) t.pad = routeNaar(k, a, t.doel);
            t.af += LOOP * dt;
            const p = opPad(t.pad, t.af);
            a.x = p.x; a.y = p.y; a.spiegel = p.spiegel; a.rij = 'lopen';
            if (p.klaar) {
                a.plan.shift();
                const zit = k.j.looproute?.punten.find((q) => q.id.startsWith('zit') && Math.hypot(q.x - a.x, q.y - a.y) < 2);
                if (zit) a.spiegel = false;
            }
        } else if (t.s === 'doe') {
            if (!t.gestart) { t.gestart = true; t.bij?.(); }
            a.rij = t.rij;
            a.spiegel = false;
            t.t += dt;
            if (t.t >= t.duur) { a.plan.shift(); t.na?.(); }
        } else {
            a.rij = t.rij;
            a.spiegel = false;
        }
    }
    const c = w.cap;
    if (c && c.zichtbaar && c.pad.length) {
        c.af += CAPSULE_SNEL * S * dt;
        const p = opPad(c.pad, c.af);
        c.pos = { x: p.x, y: p.y };
        if (p.klaar) { c.pad = []; c.klaar?.(); }
    } else if (c && !c.zichtbaar) {
        // capsule ligt in een station: volg die plek
        const k = w.kamers.find((q) => q.aan.has(`${q.slug}.capsule`));
        if (k) c.pos = absPt(k, k.j.buizenpost!.station);
    }
}

// ---------- tekenen ----------
function teken(c: HTMLCanvasElement, w: Wereld, tijd: number, avond: boolean, van = 0, tot = Infinity) {
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PIX.rand;
    ctx.fillRect(0, 0, c.width, c.height);
    // buizen tussen de kamers
    for (const pad of w.buizen) {
        for (const [kl, br] of [[PIX.houtDonker, 7], [PIX.goudDonker, 5], [PIX.goud, 2]] as const) {
            ctx.strokeStyle = kl; ctx.lineWidth = br * 2 * S; ctx.lineJoin = 'round';
            ctx.beginPath();
            pad.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.stroke();
        }
    }
    for (let ki = 0; ki < w.kamers.length; ki++) {
        const k = w.kamers[ki];
        if (k.oy + KH < van || k.oy > tot) continue;
        ctx.drawImage(avond ? k.avond : k.dag, 0, k.oy, KB, KH);
        type Stuk = { z: number; pop: boolean; teken: () => void };
        const stukken: Stuk[] = [];
        for (const v of k.vg) stukken.push({ z: v.l.z, pop: false, teken: () => tekenLaag(ctx, k, v, avond, 0) });
        for (const id of k.aan) {
            const v = k.laag.get(id);
            if (v) stukken.push({ z: v.l.z, pop: false, teken: () => tekenLaag(ctx, k, v, avond, k.val.get(id) ?? 0) });
        }
        for (const a of w.acteurs) {
            if (a.kamer !== ki) continue;
            stukken.push({ z: a.y, pop: true, teken: () => tekenPop(ctx, w, k, a, tijd) });
        }
        stukken.sort((p, q) => p.z - q.z || Number(q.pop) - Number(p.pop));
        for (const s of stukken) s.teken();
    }
    // capsule in de buis (over alles heen)
    if (w.cap && w.cap.zichtbaar) {
        const p = w.cap.pos;
        if (w.capsule) ctx.drawImage(w.capsule, Math.round(p.x - w.capsule.width * S / 2), Math.round(p.y - w.capsule.height * S / 2), w.capsule.width * S, w.capsule.height * S);
        else { ctx.fillStyle = PIX.goud; ctx.fillRect(p.x - 8, p.y - 4, 16, 8); }
        ctx.strokeStyle = 'rgba(245,241,231,0.8)'; ctx.lineWidth = 3 * S;
        ctx.beginPath(); ctx.arc(p.x, p.y, (26 + Math.sin(tijd * 6) * 4) * S, 0, Math.PI * 2); ctx.stroke();
    }
}

function tekenLaag(ctx: CanvasRenderingContext2D, k: KamerTeken, v: { l: Laag; dag: HTMLImageElement; avond: HTMLImageElement }, avond: boolean, dy: number) {
    const im = avond ? v.avond : v.dag;
    ctx.drawImage(im, v.l.x * S, (v.l.y + dy) * S + k.oy, im.width * S, im.height * S);
}

function tekenPop(ctx: CanvasRenderingContext2D, w: Wereld, k: KamerTeken, a: Acteur, tijd: number) {
    const sh = w.sheets.get(a.sheet);
    if (!sh) return;
    const fps = a.rij === 'lopen' ? 8 : 5;
    const beeld = Math.floor(tijd * fps + a.fase) % 4;
    const rij = RIJEN.indexOf(a.rij);
    const x = (a.x - ANKER.x) * S;
    const y = (a.y - ANKER.y) * S + k.oy;
    const sz = CEL * S;
    const zit = a.rij === 'typen' || a.rij === 'slapen';
    if (w.schaduw && !zit) ctx.drawImage(w.schaduw, x, y, sz, sz);
    const blad = (im: HTMLImageElement) => {
        if (a.spiegel) {
            ctx.save();
            ctx.translate(x + sz, y);
            ctx.scale(-1, 1);
            ctx.drawImage(im, beeld * CEL, rij * CEL, CEL, CEL, 0, 0, sz, sz);
            ctx.restore();
        } else {
            ctx.drawImage(im, beeld * CEL, rij * CEL, CEL, CEL, x, y, sz, sz);
        }
    };
    blad(sh.pop);
    if (a.hesje && sh.hesje) blad(sh.hesje);
}
