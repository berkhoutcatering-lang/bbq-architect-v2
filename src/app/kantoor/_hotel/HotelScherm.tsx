/**
 * Het hotel: het hele kantoor in één beeld (zonder database; krijgt de stand mee).
 */
import Link from 'next/link';
import type { HotelStand } from '@/lib/kantoor/hotel/stand';
import { STATUS_WOORD, StatusIcoon } from './teken';
import s from './hotel.module.css';
import { hotelView } from '@/lib/kantoor/hotel/bezetting';
import HotelGebouw from './HotelGebouw';

const euro = (e: number) => `€ ${e.toFixed(2).replace('.', ',')}`;

export default function HotelScherm({ stand, voorbeeld, vers = true }: { stand: HotelStand; voorbeeld: boolean; vers?: boolean }) {
    const t = stand.kelder.bolletjes;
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

            <p className={s.klein}>AI vandaag: {euro(stand.kelder.vandaagEur)}. Geplande taken: {t.groen} groen, {t.oranje} oranje, {t.rood} rood.</p>
        </main>
    );
}
