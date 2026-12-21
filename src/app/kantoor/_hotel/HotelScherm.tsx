/**
 * Het hotel: het hele kantoor in één beeld (zonder database; krijgt de stand mee).
 */
import Link from 'next/link';
import { KAMERS, type Kamer } from '@/lib/kantoor/hotel/register';
import type { HotelStand, KamerStand } from '@/lib/kantoor/hotel/stand';
import { KLEUR, Poppetje, STATUS_KLEUR, STATUS_WOORD, StatusIcoon } from './teken';
import s from './hotel.module.css';
import { PandOverzicht, Pix, heeftPandKamer } from './Pand';
import { T } from '@/app/kantoor/_hotel/palet';


const B = 336; // breedte van het gebouw
const X0 = 12;
const VERDIEPING = 92;

const euro = (e: number) => `€ ${e.toFixed(2).replace('.', ',')}`;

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

            <PandOverzicht stand={stand} voorbeeld={voorbeeld} />
            {(() => {
                const uit = KAMERS.filter((k) => !heeftPandKamer(k.slug) && !stand.kamers.find((x) => x.slug === k.slug)?.open).map((k) => ({ kamer: k, st: stand.kamers.find((x) => x.slug === k.slug)! }));
                const aan = KAMERS.filter((k) => !heeftPandKamer(k.slug) && stand.kamers.find((x) => x.slug === k.slug)?.open);
                return (
                    <>
                        {aan.length > 0 && <p className={s.klein}>Aangezet buiten het pand: {aan.map((k) => k.naam).join(', ')}. Zie de lijst hieronder.</p>}
                        {uit.length > 0 && (
                            <svg viewBox={`0 0 360 ${hoogteBijgebouw(uit.length) + 4}`} className={s.gebouw} role="img" aria-label="Bijgebouw: kamers die klaar zijn maar uit staan">
                                <Bijgebouw kamers={uit} y={2} voorbeeld={voorbeeld} />
                            </svg>
                        )}
                    </>
                );
            })()}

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
                    {([['robot', 'Software'], ['ai', 'AI'], ['manager', 'Manager'], ['reviewer', 'Reviewer']] as const).map(([soort, woord]) => (
                        <li key={soort}><svg width="26" height="34" viewBox="-22 -60 44 64" aria-hidden><Pix soort={soort} status="klaar" zit={false} /></svg>{woord}</li>
                    ))}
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
