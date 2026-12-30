/**
 * Het gebouw: het penthouse als dak, daaronder elf kamers als een raat. Elke
 * kamer is een link. Het lampje in de punt is goud met een getal (hier ligt
 * iets voor jou), rood (loopt vast) of uit. Wat er staat komt uit
 * lib/kantoor/gebouw.ts, dus elk scherm zegt hetzelfde.
 *
 * De vorm is alleen CSS: breed 4-3-4, smal 3-2-3-2-1, met dezelfde volgorde in
 * de code, zodat de tabtoets en een schermlezer gewoon van kamer naar kamer gaan.
 */
import type { CSSProperties } from 'react';
import Link from 'next/link';
import type { Cel } from '@/lib/kantoor/gebouw';
import { ruimteHref, type RuimteId } from '@/lib/kantoor/ruimtes';
import Overgang from './Overgang';
import s from './gebouw.module.css';

/** Een poppetje uit het vaste stel van acht; `actief` wisselt tussen zijn twee houdingen. */
export function Poppetje({ wie, actief, className = '' }: { wie: number; actief?: boolean; className?: string }) {
    return <i aria-hidden className={`${s.pop} ${className}`} data-actief={actief || undefined} style={{ '--p': wie, '--d': `${(wie * 0.37) % 2}s` } as CSSProperties} />;
}

/** Het hele gebouw als twaalf lampjes, voor bovenaan op de telefoon. */
export function Strook({ cellen }: { cellen: readonly Cel[] }) {
    return (
        <nav className={s.strook} aria-label="Lampjes van alle kamers">
            <ul>
                {cellen.map(({ kamer, beeld }) => (
                    <li key={kamer.id} data-lamp={beeld.lamp} data-uit={beeld.uit}>
                        <Link href={ruimteHref(kamer.id)} aria-label={beeld.zin ? `${kamer.naam}: ${beeld.zin}` : kamer.naam}>
                            <span style={{ backgroundImage: `url(/beeld/voordeur/${kamer.id}.webp)` }}>{beeld.lamp !== 'rustig' && <b>{beeld.lamp === 'voor_jou' ? beeld.getal : '!'}</b>}</span>
                        </Link>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

export default function Gebouw({ cellen, href = ruimteHref }: { cellen: readonly Cel[]; href?: (id: RuimteId) => string }) {
    return (
        <nav className={s.gebouw} aria-label="De kamers van het kantoor">
            <ul className={s.raat}>
                {cellen.map(({ kamer, beeld }) => (
                    <li key={kamer.id} className={s.cel} data-kamer={kamer.id} data-lamp={beeld.lamp} data-licht={beeld.licht} data-uit={beeld.uit}>
                        <Overgang kamer={kamer.id}><Link href={href(kamer.id)} className={s.vorm} aria-label={beeld.zin ? `${kamer.naam}: ${beeld.zin}` : kamer.naam}>
                            <span className={s.binnen}>
                                <span className={s.beeld} style={{ backgroundImage: `url(/beeld/voordeur/${kamer.id}.webp)` }}>
                                    {kamer.pop !== null && !beeld.uit && <Poppetje wie={kamer.pop} actief={beeld.lamp === 'voor_jou' || beeld.bezig} className={s.bewoner} />}
                                </span>
                                <span className={s.bord}><strong>{kamer.naam}</strong><small>{beeld.zin || '\u00a0'}</small></span>
                                <i className={s.lamp}>{beeld.lamp === 'voor_jou' ? beeld.getal : beeld.lamp === 'vast' ? '!' : ''}</i>
                            </span>
                        </Link></Overgang>
                    </li>
                ))}
            </ul>
        </nav>
    );
}
