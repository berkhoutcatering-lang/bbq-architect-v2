'use client';

/** "Vraag het kantoor": typen, praten of een foto of pdf afgeven. Wat ermee gebeurt, bepaalt het scherm eromheen. */
import Invoer from '@/app/souschef/_components/Invoer';
import type { Bijlage } from '@/app/souschef/_lib/useSouschef';
import s from '@/app/souschef/_components/souschef.module.css';

export default function Vraagbalk({ bezig = false, onStuur }: { bezig?: boolean; onStuur: (tekst: string, bijlagen?: Bijlage[]) => void }) {
    return <div className={`${s.ingebed} ${s.vraagbalk}`}><Invoer bezig={bezig} onStuur={onStuur} tekstje="Vraag het kantoor" /></div>;
}
