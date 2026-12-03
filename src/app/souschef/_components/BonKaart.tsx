'use client';
import Link from 'next/link';
import type { BonKaart as Bon } from '@/lib/souschef/kaarten';
import { formatEur } from '@/lib/format';
import s from './souschef.module.css';

function datumTekst(d: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
    if (!m) return d;
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Bonnetje in het bonnenkistje: wat erop stond, wat je nog moet nakijken, en de weg ernaartoe. */
export default function BonKaart({ bon }: { bon: Bon }) {
    const regels: [string, string][] = [];
    if (bon.datum) regels.push(['Datum', datumTekst(bon.datum)]);
    if (bon.totaal !== null) regels.push(['Bedrag', formatEur(bon.totaal)]);
    return (
        <div className={s.kaart}>
            <div className={s.kaartTitel}>{bon.winkel ?? 'Bonnetje'}</div>
            <div className={s.uitslag}>
                <span className={s.vinkje}>✓</span>
                <span>{bon.staat === 'bewaard' ? 'In het bonnenkistje' : 'Stond al in het bonnenkistje'}</span>
            </div>
            {regels.length > 0 && (
                <div className={s.regels}>
                    {regels.map(([l, w]) => <span key={l} style={{ display: 'contents' }}><span className={s.label}>{l}</span><span className={s.waarde}>{w}</span></span>)}
                </div>
            )}
            {bon.nakijken.length > 0 && <div className={s.kaartKop}>Nakijken</div>}
            {bon.nakijken.map((w) => <div key={w} className={s.waarschuwing}>{w}</div>)}
            {bon.bonId !== null && (
                <div className={s.knoppen}>
                    <Link className={s.knop} href={`/archief?bon=${bon.bonId}`}>Bekijk in het bonnenkistje</Link>
                </div>
            )}
        </div>
    );
}
