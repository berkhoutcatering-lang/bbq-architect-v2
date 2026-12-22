/** /kantoor/bibliotheek — jouw regels, op één plek, voor elke kamer. */
import Link from 'next/link';
import { BIBLIOTHEEK } from '@/lib/kantoor/hotel/bibliotheek';
import { hotelStand } from '../_hotel/toegang';
import s from '../_hotel/hotel.module.css';

export const dynamic = 'force-dynamic';

export default async function Bibliotheek({ searchParams }: { searchParams: Promise<{ voorbeeld?: string }> }) {
    const voorbeeld = (await searchParams).voorbeeld === '1';
    await hotelStand('/kantoor/bibliotheek', true); // alleen voor de inlogcontrole; de regels zelf staan in de code
    return (
        <main className={`${s.pagina} ${s.breed} ${s.boekvlak}`} data-kantoor>
            <header className={s.kop}>
                <Link href={`/kantoor${voorbeeld ? '?voorbeeld=1' : ''}`} className={s.terug}>← HET HOTEL</Link>
                <h1 className={s.titel}>De bibliotheek</h1>
                <p className={s.zin}>Jouw regels, op één plek. Elke kamer werkt hiernaar. Verandert er een regel, dan verandert hij hier.</p>
            </header>
            {BIBLIOTHEEK.map((p) => (
                <section key={p.titel} className={s.blok}>
                    <h2 className={s.sub}>{p.titel}</h2>
                    <ul className={s.regels}>{p.regels.map((r) => <li key={r}>{r}</li>)}</ul>
                </section>
            ))}
        </main>
    );
}
