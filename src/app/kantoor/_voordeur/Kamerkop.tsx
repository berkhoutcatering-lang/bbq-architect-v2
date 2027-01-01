/** De kop van een kamer: de tekening, met de mensen erin als die bekend zijn, en de naam. */
import type { ReactNode } from 'react';
import Image from 'next/image';
import Overgang from '@/components/kantoor/Overgang';
import type { Ruimte } from '@/lib/kantoor/ruimtes';
import s from './ruimte.module.css';

export default function Kamerkop({ ruimte: r, children }: { ruimte: Ruimte; children?: ReactNode }) {
    return (
        <header className={s.kop}>
            <Overgang kamer={r.id}>
                <div className={s.decor}>
                    <Image src={`/beeld/voordeur/${r.id}.webp`} alt="" width={1020} height={680} unoptimized priority />
                    <div className={s.vloer}>{children}</div>
                </div>
            </Overgang>
            <div className={s.titel}><h1>{r.naam}</h1><p>{r.doet}</p></div>
        </header>
    );
}
