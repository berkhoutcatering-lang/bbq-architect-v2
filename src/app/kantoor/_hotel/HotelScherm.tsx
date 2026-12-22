/**
 * Het hotel: het hele kantoor in één beeld (zonder database; krijgt de stand mee).
 */
import Link from 'next/link';
import { KAMERS } from '@/lib/kantoor/hotel/register';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { STATUS_KLEUR, STATUS_WOORD, StatusIcoon } from './teken';
import s from './hotel.module.css';
import { hotelView } from '@/lib/kantoor/hotel/bezetting';
import { isHotelKamer } from '@/lib/kantoor/hotel/plaatsen';
import HotelGebouw from './HotelGebouw';
import { heeftPandKamer } from './Pand';
import p from './pand.module.css';


const euro = (e: number) => `€ ${e.toFixed(2).replace('.', ',')}`;

export default function HotelScherm({ stand, voorbeeld, vers = true }: { stand: HotelStand; voorbeeld: boolean; vers?: boolean }) {
    const t = stand.kelder.bolletjes;
    const openKamers = stand.kamers.filter((k) => k.open && !isHotelKamer(k.slug));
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

            <HotelGebouw views={hotelView(stand)} voorbeeld={voorbeeld} vers={vers} />
            {(() => {
                const uit = KAMERS.filter((k) => !heeftPandKamer(k.slug) && !stand.kamers.find((x) => x.slug === k.slug)?.open).map((k) => ({ kamer: k, st: stand.kamers.find((x) => x.slug === k.slug)! }));
                const aan = KAMERS.filter((k) => !heeftPandKamer(k.slug) && stand.kamers.find((x) => x.slug === k.slug)?.open);
                return (
                    <>
                        {aan.length > 0 && <p className={s.klein}>Aangezet buiten het pand: {aan.map((k) => k.naam).join(', ')}. Zie de lijst hieronder.</p>}
                        {uit.length > 0 && (
                            <section aria-label="Bijgebouw: kamers die klaar zijn maar uit staan" style={{ marginTop: 18 }}>
                                <h2 className={s.sub}>BIJGEBOUW · KLAAR, STAAT UIT</h2>
                                <ul className={p.bijgebouw}>
                                    {uit.map(({ kamer }) => (
                                        <li key={kamer.slug}><Link href={`/kantoor/kamer/${kamer.slug}${voorbeeld ? '?voorbeeld=1' : ''}`} className={p.bijkamer}>{kamer.naam}</Link></li>
                                    ))}
                                </ul>
                            </section>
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
                            {k === 'vrij' ? 'In de rij' : STATUS_WOORD[k]}
                        </li>
                    ))}
                </ul>
                <ul className={s.legenda}>
                    <li>Robot: software</li>
                    <li>Poppetje met naam: AI</li>
                    <li>Klembord: manager</li>
                    <li>Bril: controle</li>
                    <li>Schoudertas: post</li>
                    <li>Kroon: jij</li>
                </ul>
            </section>

            <section className={s.blok} aria-label="Andere kamers">
                <h2 className={s.sub}>ANDERE KAMERS</h2>
                <ul className={s.kamerlijst}>
                    {openKamers.map((k) => {
                        const kamer = KAMERS.find((x) => x.slug === k.slug)!;
                        return (
                            <li key={k.slug}>
                                <Link href={`/kantoor/kamer/${k.slug}${voorbeeld ? '?voorbeeld=1' : ''}`} className={s.kamerregel}>
                                    <span className={s.lampje} style={{ background: STATUS_KLEUR[k.lampje] }} />
                                    <span className={s.kamerregelnaam}>{kamer.naam}</span>
                                    <span className={s.kamerregelstand}>{`${STATUS_WOORD[k.lampje]}${k.lopend ? ` · ${k.lopend} lopend` : ''}`}</span>
                                </Link>
                            </li>
                        );
                    })}
                    <li>
                        <Link href={`/kantoor/bibliotheek${voorbeeld ? '?voorbeeld=1' : ''}`} className={s.kamerregel}>
                            <span className={s.lampje} style={{ background: STATUS_KLEUR.vrij }} />
                            <span className={s.kamerregelnaam}>Bibliotheek</span>
                            <span className={s.kamerregelstand}>Jouw regels</span>
                        </Link>
                    </li>
                </ul>
                <p className={s.klein}>Deze kamers staan nog niet getekend in de app. AI vandaag: {euro(stand.kelder.vandaagEur)}. Onderhoud: {t.groen} groen, {t.oranje} oranje, {t.rood} rood.</p>
            </section>
        </main>
    );
}
