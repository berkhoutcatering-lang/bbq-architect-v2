import type { GmailKaart as Gmail } from '@/lib/souschef/kaarten';
import s from './souschef.module.css';

/** Gmail nog niet (of niet meer) gekoppeld: één knop naar Google, daarna terug in de souschef. */
export default function GmailKaart({ kaart }: { kaart: Gmail }) {
    return (
        <div className={s.kaart}>
            <div className={s.kaartTitel}>{kaart.reden === 'verlopen' ? 'Gmail opnieuw koppelen' : 'Gmail koppelen'}</div>
            <div className={s.melding} style={{ marginTop: 0 }}>
                De souschef kan dan facturen in je mail opzoeken. Hij kan alleen lezen: geen mail versturen of weggooien. Er gaat pas iets naar het bonnenkistje als jij Ja zegt.
            </div>
            <div className={s.knoppen}>
                {/* Gewone link: dit gaat naar Google en weer terug, geen pagina binnen de app. */}
                <a className={`${s.knop} ${s.knopHoofd}`} href="/api/google/koppel?terug=/souschef">Koppel Gmail</a>
            </div>
        </div>
    );
}
