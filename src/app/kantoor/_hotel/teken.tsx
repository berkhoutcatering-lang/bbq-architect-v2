/**
 * De tekeningen van het kantoor: poppetjes, bureaus en inrichting, als SVG in
 * code (geen plaatjes), zodat het scherm snel laadt op de telefoon.
 *
 * Een poppetje laat zien wat voor agent het is:
 *  - robothoofd met antenne: software (gratis, elke keer hetzelfde)
 *  - gezicht met haar: AI (schrijft, zoekt op of beoordeelt; kost een paar cent)
 *  - klembord: de manager (software, zet de volgorde)
 *  - vergrootglas: de reviewer
 * Boven elk hoofd een bolletje met de status; het laptopscherm kleurt mee.
 */
import type { Status } from '@/lib/kantoor/hotel/stand';
import type { Thema } from '@/lib/kantoor/hotel/register';
import { T } from '@/app/kantoor/_hotel/palet';

export const KLEUR = {
    grond: T.t141311,
    grond2: T.t1d1b18,
    muur: T.t26231f,
    muurZij: T.t1f1c19,
    goud: T.td3ae62,
    goudAntiek: T.ta47b2c,
    olijf: T.t52632c,
    olijfLicht: T.t93a564,
    creme: T.tf5f1e7,
    hout: T.t6b4a2b,
    houtLicht: T.t8a6238,
    staal: T.t8c8f93,
    huid: T.te7c3a0,
    haar: T.t3b2a1d,
};

export const STATUS_KLEUR: Record<Status, string> = {
    bezig: T.te2b93b,
    klaar: T.t6fae5b,
    vast: T.td9534f,
    wacht_op_jou: T.t4f8fd6,
    proef: T.tf5f1e7,
    vrij: T.t8a857a,
};

export const STATUS_WOORD: Record<Status, string> = {
    bezig: 'Aan het werk',
    klaar: 'Klaar',
    vast: 'Vastgelopen',
    wacht_op_jou: 'Wacht op jou',
    proef: 'Proef',
    vrij: 'Vrij',
};

/** Een klein icoon in het statusbolletje: puntjes, vinkje, kruis, poppetje of klokje. */
export function StatusIcoon({ status, x, y, r = 7 }: { status: Status; x: number; y: number; r?: number }) {
    const k = STATUS_KLEUR[status];
    const w = T.t141311;
    const s = r / 7;
    return (
        <g>
            <circle cx={x} cy={y} r={r} fill={k} stroke={w} strokeWidth={1.2} />
            {status === 'bezig' && (
                <g fill={w}>
                    <circle cx={x - 3 * s} cy={y} r={1.1 * s} />
                    <circle cx={x} cy={y} r={1.1 * s} />
                    <circle cx={x + 3 * s} cy={y} r={1.1 * s} />
                </g>
            )}
            {status === 'klaar' && <path d={`M${x - 3.2 * s} ${y} l${2.2 * s} ${2.4 * s} l${4.2 * s} ${-4.6 * s}`} stroke={w} strokeWidth={1.6 * s} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            {status === 'vast' && <path d={`M${x - 2.6 * s} ${y - 2.6 * s} l${5.2 * s} ${5.2 * s} M${x + 2.6 * s} ${y - 2.6 * s} l${-5.2 * s} ${5.2 * s}`} stroke={w} strokeWidth={1.6 * s} strokeLinecap="round" />}
            {status === 'wacht_op_jou' && (
                <g fill={w}>
                    <circle cx={x} cy={y - 2.2 * s} r={1.7 * s} />
                    <path d={`M${x - 3 * s} ${y + 3.6 * s} q${3 * s} ${-5.4 * s} ${6 * s} 0 z`} />
                </g>
            )}
            {status === 'vrij' && (
                <g stroke={w} strokeWidth={1.2 * s} fill="none" strokeLinecap="round">
                    <circle cx={x} cy={y} r={3.6 * s} />
                    <path d={`M${x} ${y - 2 * s} v${2 * s} l${1.6 * s} ${1 * s}`} />
                </g>
            )}
        </g>
    );
}

export type Soort = 'software' | 'ai' | 'manager' | 'reviewer' | 'ceo';

/**
 * Een poppetje, met zijn voeten op (x, y). Schaal 1 is ongeveer 34 hoog.
 * `zit`: achter een bureau (alleen bovenlijf zichtbaar boven het blad).
 */
export function Poppetje({ x, y, soort, status, schaal = 1, shirt }: { x: number; y: number; soort: Soort; status: Status; schaal?: number; shirt?: string }) {
    const s = schaal;
    const romp = shirt ?? (soort === 'ai' ? KLEUR.olijf : soort === 'manager' ? KLEUR.goudAntiek : soort === 'reviewer' ? T.t3d4a5c : soort === 'ceo' ? KLEUR.goud : T.t4a4640);
    const hoofdY = y - 26 * s;
    return (
        <g>
            {/* schaduw op de vloer */}
            <ellipse cx={x} cy={y} rx={8 * s} ry={3 * s} fill="#000" opacity={0.35} />
            {/* benen */}
            <rect x={x - 4.5 * s} y={y - 9 * s} width={3.6 * s} height={9 * s} rx={1.2 * s} fill={T.t2b2824} />
            <rect x={x + 0.9 * s} y={y - 9 * s} width={3.6 * s} height={9 * s} rx={1.2 * s} fill={T.t2b2824} />
            {/* romp */}
            <rect x={x - 6.5 * s} y={y - 20 * s} width={13 * s} height={12 * s} rx={4 * s} fill={romp} />
            {/* hoofd */}
            {soort === 'software' ? (
                <g>
                    <line x1={x} y1={hoofdY - 7 * s} x2={x} y2={hoofdY - 11 * s} stroke={KLEUR.staal} strokeWidth={1.2 * s} />
                    <circle cx={x} cy={hoofdY - 11.5 * s} r={1.6 * s} fill={STATUS_KLEUR[status]} />
                    <rect x={x - 6 * s} y={hoofdY - 7 * s} width={12 * s} height={11 * s} rx={2.5 * s} fill={KLEUR.staal} />
                    <rect x={x - 4.2 * s} y={hoofdY - 4.2 * s} width={8.4 * s} height={4.6 * s} rx={1.4 * s} fill={T.t1a1a1a} />
                    <circle cx={x - 2 * s} cy={hoofdY - 1.9 * s} r={1 * s} fill={STATUS_KLEUR[status]} />
                    <circle cx={x + 2 * s} cy={hoofdY - 1.9 * s} r={1 * s} fill={STATUS_KLEUR[status]} />
                </g>
            ) : (
                <g>
                    <circle cx={x} cy={hoofdY - 1.5 * s} r={6 * s} fill={KLEUR.huid} />
                    {/* haar */}
                    <path d={`M${x - 6.2 * s} ${hoofdY - 1.5 * s} a${6.2 * s} ${6.2 * s} 0 0 1 ${12.4 * s} 0 q${-3 * s} ${-3.2 * s} ${-6.2 * s} ${-2 * s} q${-3 * s} ${1.2 * s} ${-6.2 * s} ${2 * s} z`} fill={soort === 'ceo' ? T.t5a3b22 : KLEUR.haar} />
                    <circle cx={x - 2.1 * s} cy={hoofdY - 0.6 * s} r={0.8 * s} fill={T.t2b2118} />
                    <circle cx={x + 2.1 * s} cy={hoofdY - 0.6 * s} r={0.8 * s} fill={T.t2b2118} />
                </g>
            )}
            {/* attribuut */}
            {soort === 'manager' && (
                <g>
                    <rect x={x + 4 * s} y={y - 19 * s} width={7 * s} height={9 * s} rx={1 * s} fill={KLEUR.houtLicht} />
                    <rect x={x + 5 * s} y={y - 17.5 * s} width={5 * s} height={6.5 * s} fill={KLEUR.creme} />
                    <rect x={x + 6 * s} y={y - 20 * s} width={3 * s} height={1.6 * s} fill={KLEUR.staal} />
                </g>
            )}
            {soort === 'reviewer' && (
                <g>
                    <circle cx={x + 8 * s} cy={y - 17 * s} r={3.4 * s} fill="none" stroke={KLEUR.goud} strokeWidth={1.5 * s} />
                    <line x1={x + 5.6 * s} y1={y - 14.6 * s} x2={x + 3.2 * s} y2={y - 11.8 * s} stroke={KLEUR.goud} strokeWidth={1.8 * s} strokeLinecap="round" />
                </g>
            )}
            {soort === 'ceo' && <path d={`M${x - 5 * s} ${hoofdY - 7 * s} l${2 * s} ${-4 * s} l${3 * s} ${3 * s} l${3 * s} ${-3 * s} l${2 * s} ${4 * s} z`} fill={KLEUR.goud} />}
            <StatusIcoon status={status} x={x} y={hoofdY - (soort === 'software' ? 18 : 13) * s} r={5.5 * s} />
        </g>
    );
}

/* ---------- isometrie ---------- */

export interface Iso { ox: number; oy: number; w: number; h: number }

/** Rooster (i, j) → scherm. i loopt naar rechtsvoor, j naar linksvoor. */
export function iso(g: Iso, i: number, j: number) {
    return { x: g.ox + (i - j) * (g.w / 2), y: g.oy + (i + j) * (g.h / 2) };
}

/** Een iso-blok (bureau, kast) op rooster (i, j) met breedte di, diepte dj en hoogte z (in px). */
export function Blok({ g, i, j, di = 1, dj = 1, z, boven, links, rechts }: { g: Iso; i: number; j: number; di?: number; dj?: number; z: number; boven: string; links: string; rechts: string }) {
    const a = iso(g, i, j);
    const b = iso(g, i + di, j);
    const c = iso(g, i + di, j + dj);
    const d = iso(g, i, j + dj);
    const up = (p: { x: number; y: number }) => `${p.x},${p.y - z}`;
    const pt = (p: { x: number; y: number }) => `${p.x},${p.y}`;
    return (
        <g>
            <polygon points={`${up(d)} ${up(c)} ${pt(c)} ${pt(d)}`} fill={links} />
            <polygon points={`${up(c)} ${up(b)} ${pt(b)} ${pt(c)}`} fill={rechts} />
            <polygon points={`${up(a)} ${up(b)} ${up(c)} ${up(d)}`} fill={boven} />
        </g>
    );
}

/** Een bureau met laptop; het scherm kleurt mee met de status. */
export function Bureau({ g, i, j, status }: { g: Iso; i: number; j: number; status: Status }) {
    const top = iso(g, i + 0.5, j + 0.5);
    return (
        <g>
            <Blok g={g} i={i} j={j} di={1} dj={0.7} z={14} boven={KLEUR.houtLicht} links={KLEUR.hout} rechts={T.t5a3d23} />
            {/* laptop */}
            <polygon points={`${top.x - 7},${top.y - 16} ${top.x + 3},${top.y - 21} ${top.x + 3},${top.y - 30} ${top.x - 7},${top.y - 25}`} fill="#222" />
            <polygon points={`${top.x - 6},${top.y - 17} ${top.x + 2},${top.y - 21} ${top.x + 2},${top.y - 28.5} ${top.x - 6},${top.y - 24.5}`} fill={STATUS_KLEUR[status]} opacity={0.85} />
        </g>
    );
}

/** Inrichting van de achterwand per soort kamer. */
export function Inrichting({ g, thema }: { g: Iso; thema: Thema }) {
    const A = (i: number, j: number) => iso(g, i, j);
    switch (thema) {
        case 'archief':
            return (
                <g>
                    {[0.2, 1.2, 2.2].map((i) => (
                        <g key={i}>
                            <Blok g={g} i={i} j={-0.05} di={0.9} dj={0.45} z={44} boven={T.t5d6450} links={T.t454b3b} rechts={T.t3a3f31} />
                            {[12, 24, 36].map((h) => { const p = A(i + 0.45, 0.4); return <rect key={h} x={p.x - 3} y={p.y - h} width={6} height={2} fill={KLEUR.goud} opacity={0.8} />; })}
                        </g>
                    ))}
                    <Blok g={g} i={3.4} j={0} di={0.8} dj={0.5} z={10} boven={KLEUR.creme} links={T.tcfc8b6} rechts={T.tbdb6a3} />
                </g>
            );
        case 'magazijn':
            return (
                <g>
                    {[0, 1.1].map((i) => (
                        <g key={i}>
                            <Blok g={g} i={i} j={0} di={1} dj={0.9} z={5} boven={T.t8a6a45} links={T.t6a5034} rechts={T.t5c442b} />
                            <Blok g={g} i={i + 0.1} j={0.1} di={0.8} dj={0.7} z={30} boven={T.tc59b62} links={T.ta37e4c} rechts={T.t8f6c3f} />
                        </g>
                    ))}
                    {/* roldeur */}
                    {(() => { const a = A(2.6, 0), b = A(3.8, 0); return <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b.x},${b.y - 52} ${a.x},${a.y - 52}`} fill={T.t5b5f63} />; })()}
                    {[10, 20, 30, 40].map((h) => { const a = A(2.6, 0), b = A(3.8, 0); return <line key={h} x1={a.x} y1={a.y - h} x2={b.x} y2={b.y - h} stroke={T.t44474a} strokeWidth={1.2} />; })}
                </g>
            );
        case 'studio':
            return (
                <g>
                    {(() => { const a = A(1, 0), b = A(3, 0); return <polygon points={`${a.x},${a.y} ${b.x},${b.y} ${b.x},${b.y - 58} ${a.x},${a.y - 58}`} fill={T.tece7dc} />; })()}
                    {[0.4, 3.3].map((i) => { const p = A(i, 0.4); return (
                        <g key={i}>
                            <line x1={p.x} y1={p.y} x2={p.x} y2={p.y - 40} stroke="#555" strokeWidth={1.4} />
                            <rect x={p.x - 9} y={p.y - 56} width={18} height={16} rx={2} fill={T.tf8f5ee} stroke="#bbb" />
                        </g>
                    ); })}
                    {(() => { const p = A(2, 0.3); return <rect x={p.x - 3} y={p.y - 18} width={6} height={13} rx={2} fill={KLEUR.goud} />; })()}
                </g>
            );
        case 'bar':
            return (
                <g>
                    <Blok g={g} i={0.2} j={0.1} di={3.4} dj={0.5} z={22} boven={KLEUR.olijf} links={T.t3f4c22} rechts={T.t36411d} />
                    {[0.8, 1.6, 2.4].map((i) => { const p = A(i, 0.3); return (
                        <g key={i}>
                            <rect x={p.x - 1.5} y={p.y - 36} width={3} height={14} fill={KLEUR.goud} />
                            <circle cx={p.x} cy={p.y - 37} r={2.6} fill={KLEUR.goud} />
                        </g>
                    ); })}
                    {[0.6, 1.2, 1.8, 2.4, 3.0].map((i, n) => { const p = A(i, -0.05); return <rect key={i} x={p.x - 2} y={p.y - 50} width={4} height={10} rx={1} fill={[T.t5b3a1d, T.t2f4d2a, T.t7a5a1d, T.t3b2a1d, T.t4d3a2a][n]} />; })}
                </g>
            );
        case 'drukkerij':
            return (
                <g>
                    <Blok g={g} i={0.3} j={0} di={1.4} dj={0.8} z={26} boven={T.td8d4cb} links={T.tb9b4a8} rechts={T.ta39e92} />
                    {(() => { const p = A(1, 0.4); return <rect x={p.x - 8} y={p.y - 30} width={16} height={4} fill={KLEUR.creme} />; })()}
                    <Blok g={g} i={2.4} j={0} di={0.7} dj={0.5} z={14} boven={T.t3a3a3a} links={T.t2b2b2b} rechts="#222" />
                    {(() => { const p = A(2.75, 0.25); return <rect x={p.x - 5} y={p.y - 17} width={10} height={3} fill={KLEUR.creme} />; })()}
                </g>
            );
        case 'keuken':
            return (
                <g>
                    <Blok g={g} i={0.2} j={0} di={3.4} dj={0.6} z={18} boven={T.tb9bcbf} links={T.t8f9296} rechts={T.t7d8084} />
                    {[0.8, 1.6].map((i) => { const p = A(i, 0.3); return <ellipse key={i} cx={p.x} cy={p.y - 19} rx={5} ry={2.4} fill="#333" />; })}
                </g>
            );
        case 'kelder':
            return (
                <g>
                    {(() => { const p = A(0.6, 0.3); return (
                        <g>
                            <rect x={p.x - 10} y={p.y - 48} width={20} height={40} rx={9} fill={T.t7b6a4d} />
                            <line x1={p.x - 10} y1={p.y - 30} x2={p.x - 22} y2={p.y - 30} stroke={KLEUR.staal} strokeWidth={3} />
                        </g>
                    ); })()}
                    <Blok g={g} i={2.2} j={0} di={1.4} dj={0.4} z={36} boven={T.t4a4f55} links={T.t3a3f44} rechts={T.t30343a} />
                    {[0, 1, 2, 3].map((n) => { const p = A(2.5 + n * 0.25, 0.2); return <circle key={n} cx={p.x} cy={p.y - 28} r={1.8} fill={[T.t6fae5b, T.te2b93b, T.t6fae5b, T.td9534f][n]} />; })}
                </g>
            );
        case 'balie':
        default:
            return (
                <g>
                    <Blok g={g} i={1} j={0.2} di={2} dj={0.5} z={20} boven={KLEUR.goud} links={KLEUR.goudAntiek} rechts={T.t8c6825} />
                    {(() => { const p = A(2, 0.45); return <rect x={p.x - 2} y={p.y - 30} width={4} height={8} fill={KLEUR.olijfLicht} />; })()}
                </g>
            );
    }
}
