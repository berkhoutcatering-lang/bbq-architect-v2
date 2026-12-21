/**
 * Het pand: Mathijs' tekening van het kantoor met levende pixelpoppetjes erop.
 * Wie aan het werk is, typt of loopt; wie vrij is, slaapt; wie op jou wacht,
 * steekt zijn hand op; wie vastzit, krijgt een rood kruis. Alles komt uit de
 * echte stand (stand.ts): de tekening zelf verandert niet.
 *
 * Twee standen: het hele pand (hotel, elke kamer is een link) en één kamer
 * ingezoomd (poppetjes zijn aan te tikken).
 */
import { KAMERS } from '@/lib/kantoor/hotel/register';
import type { HotelStand, KamerStand, PoppetjeStand, Status } from '@/lib/kantoor/hotel/stand';
import { PAND, PAND_KAMERS, bezetting, zeshoek, type PandKamer, type Plek } from '@/lib/kantoor/hotel/pand';
import { STATUS_WOORD } from './teken';
import { PIX } from './palet';
import s from './pand.module.css';

export type PixSoort = 'mens' | 'robot' | 'ai' | 'manager' | 'reviewer' | 'ceo';
export type Tik = (wat: { soort: 'agent'; index: number } | { soort: 'manager' } | { soort: 'reviewer' }) => void;

const KLEUR_STATUS: Record<Status, string> = { bezig: PIX.bezig, klaar: PIX.klaar, vast: PIX.vast, wacht_op_jou: PIX.wacht, vrij: PIX.vrij };

/** Een pixel (4,2 beeldpixels groot). */
const P = 4.2;

function px(x: number, y: number, w: number, h: number, fill: string, key?: string | number) {
    return <rect key={key ?? `${x}.${y}.${w}.${h}`} x={x * P} y={y * P} width={w * P} height={h * P} fill={fill} shapeRendering="crispEdges" />;
}

/** Ballon boven het hoofd, met per status een eigen teken en beweging. */
function Ballon({ status, hoog }: { status: Status; hoog: number }) {
    const y = -hoog - 22;
    if (status === 'klaar') return null; // klaar: gewoon rustig staan, geen ballon
    if (status === 'vrij') {
        return (
            <g className={s.zz} aria-hidden>
                <text x={10} y={y + 10} className={s.zztekst}>z</text>
                <text x={18} y={y + 2} className={s.zztekst} style={{ fontSize: 13 }}>Z</text>
            </g>
        );
    }
    const kleur = KLEUR_STATUS[status];
    const klasse = status === 'wacht_op_jou' ? s.stuiter : status === 'vast' ? s.schud : status === 'bezig' ? s.denk : undefined;
    return (
        <g className={klasse} aria-hidden>
            <rect x={-10} y={y} width={20} height={16} rx={2} fill={PIX.bubbel} stroke={PIX.rand} strokeWidth={1.5} />
            <polygon points={`-3,${y + 16} 3,${y + 16} 0,${y + 21}`} fill={PIX.bubbel} stroke={PIX.rand} strokeWidth={1.5} />
            {status === 'bezig' && [-5, 0, 5].map((dx, i) => <rect key={dx} x={dx - 1.5} y={y + 6.5} width={3} height={3} fill={kleur} className={s[`punt${i}`]} />)}
            {status === 'vast' && <g stroke={kleur} strokeWidth={2.6}><line x1={-4} y1={y + 4} x2={4} y2={y + 12} /><line x1={4} y1={y + 4} x2={-4} y2={y + 12} /></g>}
            {status === 'wacht_op_jou' && <><rect x={-1.5} y={y + 3} width={3} height={7} fill={kleur} /><rect x={-1.5} y={y + 11.5} width={3} height={2.5} fill={kleur} /></>}
        </g>
    );
}

/**
 * Eén pixelpoppetje, met de voeten op (0,0). Zittend: alleen het bovenlijf,
 * want de stoel en het bureau staan er al.
 */
export function Pix({ soort, status, zit, fase = 0 }: { soort: PixSoort; status: Status; zit: boolean; fase?: number }) {
    const hoog = zit ? 11 : 14; // in pixels
    const top = -hoog;
    const robot = soort === 'robot';
    const slaapt = status === 'vrij';
    const handOp = status === 'wacht_op_jou';
    const loopt = status === 'bezig' && !zit;
    const typt = status === 'bezig' && zit;
    const delen: React.ReactNode[] = [];
    const g = (x: number, y: number, w: number, h: number, f: string) => delen.push(px(x - 5, top + y, w, h, f, delen.length));

    // hoofd
    if (robot) {
        g(4.5, -1.5, 1, 1.5, PIX.robotDonker);
        g(2, 0, 6, 4, PIX.robot);
        g(3, 1.5, 1, 1, slaapt ? PIX.robotDonker : PIX.oog);
        g(6, 1.5, 1, 1, slaapt ? PIX.robotDonker : PIX.oog);
        g(2, 3.5, 6, 0.5, PIX.robotDonker);
    } else {
        g(2, 0, 6, 1.5, soort === 'ceo' ? PIX.haarLicht : PIX.haar);
        g(2, 1.5, 6, 3, PIX.huid);
        g(2, 1.5, 1, 1.5, soort === 'ceo' ? PIX.haarLicht : PIX.haar);
        if (slaapt) { g(3, 3, 1.5, 0.5, PIX.huidDonker); g(5.5, 3, 1.5, 0.5, PIX.huidDonker); }
        else { g(3.5, 2.6, 1, 1, PIX.rand); g(5.5, 2.6, 1, 1, PIX.rand); }
    }
    if (soort === 'ceo') { g(2.5, -1.5, 5, 1.5, PIX.goud); g(2.5, -2.5, 1, 1, PIX.goud); g(4.5, -2.5, 1, 1, PIX.goud); g(6.5, -2.5, 1, 1, PIX.goud); }
    // lijf: shirt + schort met gouden streep
    const lijfKleur = robot ? PIX.robotDonker : PIX.shirt;
    g(1, 4.5, 8, 5, lijfKleur);
    if (!robot) { g(2.5, 5, 5, 4.5, PIX.schort); g(2.5, 6, 5, 0.6, PIX.streep); }
    // armen
    if (handOp) { g(8.5, 1, 1.5, 4, lijfKleur); g(8.5, 0, 1.5, 1, robot ? PIX.robot : PIX.huid); }
    if (soort === 'manager') { g(7.5, 6, 3, 3.5, PIX.papier); g(8, 5.5, 2, 0.6, PIX.goudDonker); }
    if (soort === 'reviewer') { delen.push(<circle key="loep" cx={4.2 * P} cy={(top + 6) * P} r={1.6 * P} fill="none" stroke={PIX.goud} strokeWidth={P * 0.7} />); g(9.8, 7.4, 0.8, 2, PIX.goudDonker); }
    // benen
    if (!zit) { g(2.5, 9.5, 2, 3.5, PIX.broek); g(5.5, 9.5, 2, 3.5, PIX.broek); g(2, 13, 2.5, 1, PIX.schoen); g(5.5, 13, 2.5, 1, PIX.schoen); }

    const vertraging = { animationDelay: `${(fase % 7) * -0.37}s` };
    return (
        <g>
            {soort === 'ai' && !slaapt && <circle cx={0} cy={(top + 2.5) * P} r={5.4 * P} fill={PIX.goud} opacity={0.22} className={s.gloed} style={vertraging} />}
            <g className={loopt ? s.lopen : undefined} style={vertraging}>
                <g className={typt ? s.typen : loopt ? s.stap : slaapt ? s.adem : handOp ? s.zwaai : undefined} style={vertraging}>
                    {/* schaduw */}
                    {!zit && <ellipse cx={0} cy={1} rx={5 * P} ry={1.4 * P} fill={PIX.rand} opacity={0.35} />}
                    {delen}
                </g>
                <Ballon status={status} hoog={hoog * P} />
            </g>
        </g>
    );
}

function Naambord({ x, y, naam, st }: { x: number; y: number; naam: string; st?: KamerStand }) {
    const b = naam.length * 14.6 + (st ? 52 : 24);
    const kleur = st ? KLEUR_STATUS[st.lampje] : PIX.goud;
    return (
        <g pointerEvents="none">
            <rect x={x - b / 2} y={y - 18} width={b} height={34} rx={3} fill={PIX.rand} opacity={0.86} stroke={PIX.goudDonker} strokeWidth={2} />
            <text x={x - b / 2 + 12} y={y + 7} className={s.naam}>{naam.toUpperCase()}</text>
            {st && (
                <g>
                    <circle cx={x + b / 2 - 20} cy={y - 1} r={11} fill={kleur} className={st.lampje === 'wacht_op_jou' || st.lampje === 'vast' ? s.knipper : undefined} />
                    {st.lopend > 0 && <text x={x + b / 2 - 20} y={y + 5} textAnchor="middle" className={s.getal}>{st.lopend}</text>}
                </g>
            )}
        </g>
    );
}

/** De bewoners van één kamer. */
function Bewoners({ k, st, tik }: { k: PandKamer; st: KamerStand; tik?: Tik }) {
    const kamer = KAMERS.find((x) => x.slug === k.slug);
    if (!kamer) return null;
    const bez = bezetting(k, kamer.agents.length);
    const rijen: { key: string; plek: Plek; zit: boolean; soort: PixSoort; ps: PoppetjeStand; label: string; wat: Parameters<Tik>[0] }[] = [
        ...kamer.agents.map((a, n) => ({ key: a.id, plek: bez.agents[n].plek, zit: bez.agents[n].zit, soort: (a.ai ? 'ai' : 'robot') as PixSoort, ps: st.agents[n], label: a.naam, wat: { soort: 'agent' as const, index: n } })),
        { key: 'manager', plek: bez.manager, zit: false, soort: 'manager', ps: st.manager, label: 'Manager', wat: { soort: 'manager' } },
        { key: 'reviewer', plek: bez.reviewer, zit: false, soort: 'reviewer', ps: st.reviewer, label: kamer.reviewer.naam, wat: { soort: 'reviewer' } },
    ];
    /* Van achter naar voor tekenen. */
    rijen.sort((a, b) => a.plek.y - b.plek.y);
    return (
        <g>
            {rijen.map((r, i) => {
                const status: Status = st.open ? r.ps.status : 'vrij';
                const inhoud = <Pix soort={r.soort} status={status} zit={r.zit} fase={i * 3 + r.plek.x} />;
                if (!tik) return <g key={r.key} transform={`translate(${r.plek.x} ${r.plek.y})`}>{inhoud}</g>;
                return (
                    <g key={r.key} transform={`translate(${r.plek.x} ${r.plek.y})`} role="button" tabIndex={0} className={s.tikbaar}
                        aria-label={`${r.label}: ${STATUS_WOORD[status]}`}
                        onClick={() => tik(r.wat)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tik(r.wat); } }}>
                        <rect x={-26} y={-76} width={52} height={80} fill="transparent" />
                        {inhoud}
                    </g>
                );
            })}
        </g>
    );
}

const NAMEN: Record<string, string> = { penthouse: 'Penthouse · jij', bibliotheek: 'Bibliotheek' };

/** Het hele pand: elke kamer is een link. */
export function PandOverzicht({ stand, voorbeeld }: { stand: HotelStand; voorbeeld: boolean }) {
    const st = new Map(stand.kamers.map((k) => [k.slug, k]));
    const vb = voorbeeld ? '?voorbeeld=1' : '';
    const open = stand.penthouse.keuzes.filter((k) => !k.gekozen).length;
    return (
        <svg viewBox={`0 0 ${PAND.breed} ${PAND.hoog}`} className={s.pand} role="img" aria-label="Het kantoor: alle kamers met hun poppetjes">
            <image href={PAND.beeld} x={0} y={0} width={PAND.breed} height={PAND.hoog} className={s.beeld} />
            {PAND_KAMERS.map((k) => {
                const kamer = KAMERS.find((x) => x.slug === k.slug);
                const ks = st.get(k.slug);
                const href = k.slug === 'penthouse' ? '/kantoor/vandaag' : k.slug === 'bibliotheek' ? `/kantoor/bibliotheek${vb}` : `/kantoor/kamer/${k.slug}${vb}`;
                const naam = kamer?.naam ?? NAMEN[k.slug] ?? k.slug;
                return (
                    <a key={k.slug} href={href} aria-label={ks ? `${naam}: ${STATUS_WOORD[ks.lampje]}` : naam}>
                        <rect x={k.vak.x} y={k.vak.y} width={k.vak.w} height={k.vak.h} className={s.vak} />
                        {ks && <Bewoners k={k} st={ks} />}
                        {k.slug === 'penthouse' && (
                            <g transform={`translate(${k.zit[0].x} ${k.zit[0].y})`}>
                                <Pix soort="ceo" status={open > 0 ? 'wacht_op_jou' : 'klaar'} zit fase={1} />
                            </g>
                        )}
                        <Naambord x={k.naam.x} y={k.naam.y} naam={k.slug === 'penthouse' ? `Jij · ${open} keuze${open === 1 ? '' : 's'}` : naam} st={ks} />
                    </a>
                );
            })}
            {/* de AI-meter bij de grote klok in de kelder */}
            <g pointerEvents="none">
                <rect x={588} y={1156} width={152} height={34} rx={3} fill={PIX.rand} opacity={0.88} stroke={PIX.goud} strokeWidth={2} />
                <text x={664} y={1180} textAnchor="middle" className={s.meter}>AI € {stand.kelder.vandaagEur.toFixed(2).replace('.', ',')}</text>
            </g>
        </svg>
    );
}

/** Eén kamer, ingezoomd: de poppetjes zijn aan te tikken. */
export function PandKamerBeeld({ slug, st, tik }: { slug: string; st: KamerStand; tik: Tik }) {
    const k = PAND_KAMERS.find((x) => x.slug === slug);
    if (!k) return null;
    const { x, y, w, h } = k.vak;
    return (
        <svg viewBox={`${x} ${y} ${w} ${h}`} className={s.kamer} role="group" aria-label="De kamer met de poppetjes; tik er een aan">
            <defs><clipPath id={`vak-${slug}`}><polygon points={zeshoek(k)} /></clipPath></defs>
            <g clipPath={`url(#vak-${slug})`}>
                <image href={PAND.beeld} x={0} y={0} width={PAND.breed} height={PAND.hoog} className={s.beeld} />
                <Bewoners k={k} st={st} tik={tik} />
            </g>
        </svg>
    );
}

export const heeftPandKamer = (slug: string) => PAND_KAMERS.some((k) => k.slug === slug);
