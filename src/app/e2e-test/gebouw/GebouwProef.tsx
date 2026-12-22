'use client';

import { useState } from 'react';
import Button from '@/components/Button';
import HotelGebouw from '@/app/kantoor/_hotel/HotelGebouw';
import type { KamerView } from '@/lib/kantoor/hotel/bezetting';
import h from '@/app/kantoor/_hotel/hotel.module.css';

export default function GebouwProef({ stappen }: { stappen: { titel: string; views: KamerView[] }[] }) {
    const [n, setN] = useState(0);
    const [avond, setAvond] = useState(false);
    return (
        <main className={h.pagina}>
            <header className={h.kop}>
                <h1 className={h.titel}>TEST: HET GEBOUW</h1>
                <p className={h.zin}>Verzonnen taken. Stap {n + 1} van {stappen.length}: {stappen[n].titel}.</p>
                <div className={h.knoppen}>
                    <Button type="button" variant="gold" onClick={() => setN((x) => (x + 1) % stappen.length)}>Volgende stap</Button>
                    <Button type="button" variant="ghost" onClick={() => setAvond((x) => !x)}>{avond ? 'Dag' : 'Avond'}</Button>
                </div>
            </header>
            <HotelGebouw views={stappen[n].views} voorbeeld avond={avond} />
        </main>
    );
}
