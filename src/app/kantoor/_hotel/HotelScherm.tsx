/**
 * Het hotel: het hele kantoor in één beeld (zonder database; krijgt de stand mee).
 */
import Link from 'next/link';
import { KAMERS, type Kamer } from '@/lib/kantoor/hotel/register';
import type { HotelStand, KamerStand } from '@/lib/kantoor/hotel/stand';
import { KLEUR, Poppetje, STATUS_KLEUR, STATUS_WOORD, StatusIcoon } from './teken';
import s from './hotel.module.css';
import { T } from '@/app/kantoor/_hotel/palet';


const B = 336; // breedte van het gebouw
const X0 = 12;
const VERDIEPING = 92;

const euro = (e: number) => `€ ${e.toFixed(2).replace('.', ',')}`;

function Kamervak({ kamer, st, x, y, w, h, voorbeeld }: { kamer: Kamer; st: KamerStand; x: number; y: number; w: number; h: number; voorbeeld: boolean }) {
    const href = `/kantoor/kamer/${kamer.slug}${voorbeeld ? '?voorbeeld=1' : ''}`;
    const kleur = STATUS_KLEUR[st.lampje];
    const wacht = st.lampje === 'wacht_op_jou' || st.lampje === 'vast';
    const cx = x + w / 2;
    const cy = y + h / 2 + 4;
    /* Eén groot lampje per kamer: de kleur is de zwaarste status, het getal wat er loopt. De poppetjes staan in de kamer zelf. */
    return (
        <a href={href} aria-label={`${kamer.naam}: ${STATUS_WOORD[st.lampje]}${st.lopend ? `, ${st.lopend} lopend` : ''}`}>
            <g className={s.kamer}>
                <rect x={x} y={y} width={w} height={h} fill={T.t3a3122} stroke={KLEUR.goudAntiek} strokeWidth={1} />
                <rect x={x + 1} y={y + 1} width={w - 2} height={h * 0.55} fill={T.t4a3d27} opacity={0.6} />
                <rect x={x + 1} y={y + h - 12} width={w - 2} height={11} fill={KLEUR.olijf} opacity={0.8} />
                <text x={x + 6} y={y + 14} className={s.kamernaam} fill={KLEUR.creme}>{kamer.naam.toUpperCase()}</text>
                {wacht && <circle cx={cx} cy={cy} r={22} fill={kleur} opacity={0.18} />}
                <circle cx={cx} cy={cy} r={14} fill={kleur} stroke={T.t141311} strokeWidth={1.5} />
                {st.lopend > 0
                    ? <text x={cx} y={cy + 5} textAnchor="middle" className={s.lampgetal}>{st.lopend}</text>
                    : <StatusIcoon status={st.lampje} x={cx} y={cy} r={9} />}
                <text x={cx} y={y + h - 3} textAnchor="middle" className={s.lampwoord}>{STATUS_WOORD[st.lampje].toUpperCase()}</text>
            </g>
        </a>
    );
}

/** De kamers die gebouwd zijn maar uit staan: één smalle rij onder de kelder. */
function Bijgebouw({ kamers, y, voorbeeld }: { kamers: { kamer: Kamer; st: KamerStand }[]; y: number; voorbeeld: boolean }) {
    if (!kamers.length) return null;
    const per = 3;
    const w = B / per;
    return (
        <g>
            <text x={X0} y={y + 10} className={s.kamernaam} fill={KLEUR.goudAntiek}>BIJGEBOUW · KLAAR, STAAT UIT</text>
            {kamers.map(({ kamer }, i) => {
                const kx = X0 + (i % per) * w;
                const ky = y + 16 + Math.floor(i / per) * 26;
                return (
                    <a key={kamer.slug} href={`/kantoor/kamer/${kamer.slug}${voorbeeld ? '?voorbeeld=1' : ''}`} aria-label={`${kamer.naam}: gebouwd, staat uit`}>
                        <g className={s.kamer}>
                            <rect x={kx + 1} y={ky} width={w - 2} height={22} fill={T.t1f1d1a} stroke={T.t3a3833} />
                            <circle cx={kx + 10} cy={ky + 11} r={3.5} fill={T.t4b4840} />
                            <text x={kx + 19} y={ky + 14.5} className={s.kamernaam} fill={T.ta39e92}>{kamer.naam.toUpperCase()}</text>
                        </g>
                    </a>
                );
            })}
        </g>
    );
}

const hoogteBijgebouw = (n: number) => (n ? 16 + Math.ceil(n / 3) * 26 + 6 : 0);

function Gebouw({ stand, voorbeeld }: { stand: HotelStand; voorbeeld: boolean }) {
    const st = new Map(stand.kamers.map((k) => [k.slug, k]));
    const rij = (slugs: string[], y: number, extra?: (x: number, w: number) => React.ReactNode) => {
        const n = slugs.length + (extra ? 1 : 0);
        const w = B / n;
        return (
            <g>
                {slugs.map((slug, i) => {
                    const kamer = KAMERS.find((k) => k.slug === slug)!;
                    return <Kamervak key={slug} kamer={kamer} st={st.get(slug)!} x={X0 + i * w} y={y} w={w} h={VERDIEPING} voorbeeld={voorbeeld} />;
                })}
                {extra?.(X0 + slugs.length * w, w)}
            </g>
        );
    };

    /* Bovenaan wat werkt. Een kamer van fase 2 of 3 gaat naar boven zodra er een klus op haar bord staat. */
    const aanNieuw = KAMERS.filter((k) => k.fase > 1 && st.get(k.slug)?.open).map((k) => k.slug);
    const nieuweRijen: string[][] = [];
    for (let i = 0; i < aanNieuw.length; i += 3) nieuweRijen.push(aanNieuw.slice(i, i + 3));
    const uit = KAMERS.filter((k) => !st.get(k.slug)?.open).map((k) => ({ kamer: k, st: st.get(k.slug)! }));

    const yDak = 8;
    const yPent = 34;
    const yNieuw = yPent + 96;
    const yV2 = yNieuw + nieuweRijen.length * VERDIEPING;
    const yV1 = yV2 + VERDIEPING;
    const yLobby = yV1 + VERDIEPING;
    const yGrond = yLobby + VERDIEPING;
    const yKelder = yGrond + 10;
    const yBij = yKelder + VERDIEPING + 14;
    const H = yBij + hoogteBijgebouw(uit.length) + 10;
    const ceo = stand.penthouse;
    const open = ceo.keuzes.filter((k) => !k.gekozen).length;
    const kelder = st.get('onderhoud')!;
    const secr = st.get('secretariaat')!;
    const vb = voorbeeld ? '?voorbeeld=1' : '';

    return (
        <svg viewBox={`0 0 360 ${H}`} className={s.gebouw} role="img" aria-label="Het kantoor als hotel: penthouse, kamers, lobby en kelder">
            <rect x={0} y={0} width={360} height={H} fill={KLEUR.grond} />
            {/* dak met lichtreclame */}
            <polygon points={`${X0 - 6},${yPent} ${X0 + B + 6},${yPent} ${X0 + B - 20},${yDak + 6} ${X0 + 20},${yDak + 6}`} fill={T.t2a2621} stroke={KLEUR.goudAntiek} />
            <text x={180} y={yDak + 22} textAnchor="middle" className={s.reclame}>HOP &amp; BITES · KANTOOR</text>

            {/* penthouse: de CEO */}
            <a href="/kantoor/vandaag" aria-label={`Penthouse: ${open} keuze(s) voor jou`}>
                <g className={s.kamer}>
                    <rect x={X0} y={yPent} width={B} height={96} fill={T.t2e2619} stroke={KLEUR.goud} strokeWidth={1.5} />
                    <rect x={X0 + 1} y={yPent + 1} width={B - 2} height={60} fill={T.t3e3220} opacity={0.7} />
                    <rect x={X0 + 1} y={yPent + 82} width={B - 2} height={13} fill={T.t5a4626} />
                    <text x={X0 + 8} y={yPent + 16} className={s.kamernaam} fill={KLEUR.goud}>PENTHOUSE · JIJ, DE CEO</text>
                    <Poppetje x={X0 + 46} y={yPent + 90} soort="ceo" status={open > 0 ? 'wacht_op_jou' : 'klaar'} schaal={1} />
                    {/* bureau van de CEO */}
                    <rect x={X0 + 64} y={yPent + 66} width={44} height={6} fill={KLEUR.houtLicht} />
                    <rect x={X0 + 68} y={yPent + 72} width={4} height={18} fill={KLEUR.hout} />
                    <rect x={X0 + 100} y={yPent + 72} width={4} height={18} fill={KLEUR.hout} />
                    {/* het lijstje */}
                    <rect x={X0 + 122} y={yPent + 24} width={B - 134} height={58} rx={2} fill={KLEUR.creme} />
                    <text x={X0 + 130} y={yPent + 40} className={s.lijstkop}>VANDAAG {open > 0 ? `${open} KEUZE${open === 1 ? '' : 'S'}` : 'NIETS'} VOOR JOU</text>
                    {ceo.keuzes.slice(0, 3).map((k, i) => (
                        <text key={i} x={X0 + 130} y={yPent + 54 + i * 11} className={s.lijstregel}>
                            {k.gekozen ? '✓ ' : `${'ABC'[i]}. `}{k.vraag.length > 44 ? `${k.vraag.slice(0, 43)}…` : k.vraag}
                        </text>
                    ))}
                    {ceo.keuzes.length === 0 && <text x={X0 + 130} y={yPent + 56} className={s.lijstregel}>Om 07:00 komt hier je lijstje.</text>}
                </g>
            </a>

            {nieuweRijen.map((r, i) => <g key={r.join()}>{rij(r, yNieuw + i * VERDIEPING)}</g>)}
            {rij(['bierkenner', 'studio', 'etalage'], yV2)}
            {rij(['factuur-prijs', 'ontvangst'], yV1, (x, w) => (
                <a href={`/kantoor/bibliotheek${vb}`} aria-label="De bibliotheek: jouw regels">
                    <g className={s.kamer}>
                        <rect x={x} y={yV1} width={w} height={VERDIEPING} fill={T.t2c2418} stroke={KLEUR.goudAntiek} />
                        <text x={x + 6} y={yV1 + 14} className={s.kamernaam} fill={KLEUR.creme}>BIBLIOTHEEK</text>
                        {[0, 1, 2].map((r) => (
                            <g key={r}>
                                <rect x={x + 8} y={yV1 + 32 + r * 20} width={w - 16} height={3} fill={KLEUR.hout} />
                                {Array.from({ length: Math.floor((w - 20) / 7) }, (_, n) => (
                                    <rect key={n} x={x + 10 + n * 7} y={yV1 + 19 + r * 20} width={5} height={13} fill={[T.t6b3b2a, T.t3f4c22, T.ta47b2c, T.t4a3a55, T.t2f4a5a][(n + r) % 5]} />
                                ))}
                            </g>
                        ))}
                    </g>
                </a>
            ))}

            {/* lobby: het Secretariaat */}
            <Kamervak kamer={KAMERS.find((k) => k.slug === 'secretariaat')!} st={secr} x={X0} y={yLobby} w={B} h={VERDIEPING} voorbeeld={voorbeeld} />
            {/* voordeur */}
            <rect x={X0 + B - 44} y={yGrond - 34} width={32} height={34} fill={T.t1a1713} stroke={KLEUR.goud} />
            <line x1={X0 + B - 28} y1={yGrond - 34} x2={X0 + B - 28} y2={yGrond} stroke={KLEUR.goud} />
            <text x={X0 + B - 28} y={yGrond - 38} textAnchor="middle" className={s.meterklein}>INGANG</text>

            {/* maaiveld */}
            <rect x={0} y={yGrond} width={360} height={10} fill={T.t3b3a35} />

            {/* kelder: Onderhoud + de meter */}
            <a href={`/kantoor/kamer/onderhoud${vb}`} aria-label={`Kelder, Onderhoud: ${euro(stand.kelder.vandaagEur)} vandaag`}>
                <g className={s.kamer}>
                    <rect x={X0} y={yKelder} width={B} height={VERDIEPING} fill={T.t1f1d1a} stroke={KLEUR.goudAntiek} />
                    <text x={X0 + 6} y={yKelder + 14} className={s.kamernaam} fill={KLEUR.creme}>KELDER · ONDERHOUD</text>
                    <circle cx={X0 + 62} cy={yKelder + 50} r={14} fill={STATUS_KLEUR[kelder.lampje]} stroke={T.t141311} strokeWidth={1.5} />
                    {kelder.lopend > 0
                        ? <text x={X0 + 62} y={yKelder + 55} textAnchor="middle" className={s.lampgetal}>{kelder.lopend}</text>
                        : <StatusIcoon status={kelder.lampje} x={X0 + 62} y={yKelder + 50} r={9} />}
                    <text x={X0 + 62} y={yKelder + VERDIEPING - 5} textAnchor="middle" className={s.lampwoord}>{STATUS_WOORD[kelder.lampje].toUpperCase()}</text>
                    {/* de meter */}
                    <rect x={X0 + B - 150} y={yKelder + 22} width={140} height={60} rx={3} fill={T.t121110} stroke={KLEUR.goud} />
                    <text x={X0 + B - 142} y={yKelder + 36} className={s.meterkop}>AI-METER</text>
                    <text x={X0 + B - 142} y={yKelder + 54} className={s.meter}>{euro(stand.kelder.vandaagEur)}</text>
                    <text x={X0 + B - 70} y={yKelder + 54} className={s.meterklein}>vandaag</text>
                    <text x={X0 + B - 142} y={yKelder + 70} className={s.meterklein}>{euro(stand.kelder.veertienEur)} / 14 dagen</text>
                    {(['groen', 'oranje', 'rood'] as const).map((k, n) => (
                        <g key={k}>
                            <circle cx={X0 + B - 60 + n * 18} cy={yKelder + 67} r={3} fill={k === 'groen' ? T.t6fae5b : k === 'oranje' ? T.te2b93b : T.td9534f} />
                            <text x={X0 + B - 55 + n * 18} y={yKelder + 70} className={s.meterklein}>{stand.kelder.bolletjes[k]}</text>
                        </g>
                    ))}
                </g>
            </a>
            <Bijgebouw kamers={uit} y={yBij} voorbeeld={voorbeeld} />
        </svg>
    );
}

export default function HotelScherm({ stand, voorbeeld }: { stand: HotelStand; voorbeeld: boolean }) {
    const t = stand.kelder.bolletjes;
    const openKamers = stand.kamers.filter((k) => k.open || k.gebouwd);
    return (
        <main className={s.pagina}>
            <header className={s.kop}>
                <p className={s.boventitel}>HOP &amp; BITES</p>
                <h1 className={s.titel}>HET KANTOOR</h1>
                <p className={s.zin}>Jij bent de CEO. Software stuurt de kamers; AI doet alleen de klussen die software niet kan.</p>
                <div className={s.knoppen}>
                    <Link href="/kantoor/vandaag" className={s.goudknop}>Mijn lijstje</Link>
                    <Link href={voorbeeld ? '/kantoor' : '/kantoor?voorbeeld=1'} className={s.knop}>{voorbeeld ? 'Echte stand' : 'Voorbeeld'}</Link>
                </div>
                {voorbeeld && <p className={s.melding}>Dit is voorbeelddata. Niets hiervan is echt gebeurd.</p>}
            </header>

            <Gebouw stand={stand} voorbeeld={voorbeeld} />

            <section className={s.blok} aria-label="Legenda">
                <h2 className={s.sub}>WAT JE ZIET</h2>
                <ul className={s.legenda}>
                    {(['bezig', 'klaar', 'vast', 'wacht_op_jou', 'vrij'] as const).map((k) => (
                        <li key={k}>
                            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden><StatusIcoon status={k} x={9} y={9} r={7.5} /></svg>
                            {STATUS_WOORD[k]}
                        </li>
                    ))}
                </ul>
                <ul className={s.legenda}>
                    <li><svg width="22" height="30" viewBox="0 0 22 30" aria-hidden><Poppetje x={11} y={29} soort="software" status="klaar" schaal={0.7} /></svg>Software</li>
                    <li><svg width="22" height="30" viewBox="0 0 22 30" aria-hidden><Poppetje x={11} y={29} soort="ai" status="klaar" schaal={0.7} /></svg>AI</li>
                    <li><svg width="26" height="30" viewBox="0 0 26 30" aria-hidden><Poppetje x={11} y={29} soort="manager" status="klaar" schaal={0.7} /></svg>Manager</li>
                    <li><svg width="26" height="30" viewBox="0 0 26 30" aria-hidden><Poppetje x={11} y={29} soort="reviewer" status="klaar" schaal={0.7} /></svg>Reviewer</li>
                </ul>
            </section>

            <section className={s.blok} aria-label="Kamers">
                <h2 className={s.sub}>KAMERS</h2>
                <ul className={s.kamerlijst}>
                    {openKamers.map((k) => {
                        const kamer = KAMERS.find((x) => x.slug === k.slug)!;
                        return (
                            <li key={k.slug}>
                                <Link href={`/kantoor/kamer/${k.slug}${voorbeeld ? '?voorbeeld=1' : ''}`} className={s.kamerregel}>
                                    <span className={s.lampje} style={{ background: STATUS_KLEUR[k.lampje] }} />
                                    <span className={s.kamerregelnaam}>{kamer.naam}</span>
                                    <span className={s.kamerregelstand}>{k.open ? `${STATUS_WOORD[k.lampje]}${k.lopend ? ` · ${k.lopend} lopend` : ''}` : 'Gebouwd, staat uit'}</span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
                <p className={s.klein}>Het getal in een lampje: zoveel klussen lopen er of wachten op jou. Tik een kamer aan voor de poppetjes. Onderhoud: {t.groen} groen, {t.oranje} oranje, {t.rood} rood.</p>
            </section>
        </main>
    );
}
