'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { handelBundelAf } from '../actions';

/** Zoveel bonnen per keer: dan is te zien hoe ver het is en loopt één aanroep nooit te lang. */
const PER_KEER = 25;

/** Een hele groep gelijke meldingen in één keer afhandelen (alleen voor een Admin). */
export default function BundelActies({ ids }: { ids: number[] }) {
    const router = useRouter();
    const toast = useToast();
    const [klaar, setKlaar] = useState<number | null>(null);

    async function alles() {
        const reden = prompt(`Je handelt ${ids.length} bonnen in één keer af. De verkoop blijft gewoon staan. Reden:`, 'Verkocht zonder binnenmelden, gezien');
        if (reden === null) return;
        if (!reden.trim()) { toast('Geef een reden.', 'error'); return; }
        setKlaar(0);
        let gedaan = 0;
        try {
            for (let i = 0; i < ids.length; i += PER_KEER) {
                const r = await handelBundelAf({ ids: ids.slice(i, i + PER_KEER), reden });
                if ('error' in r) { toast(`${gedaan} afgehandeld, daarna ging het mis: ${r.error}`, 'error'); return; }
                gedaan += r.data.afgehandeld;
                setKlaar(gedaan);
                if (r.data.fout) { toast(`${gedaan} afgehandeld, daarna ging het mis: ${r.data.fout}`, 'error'); return; }
            }
            toast(gedaan === ids.length ? `${gedaan} bonnen afgehandeld.` : `${gedaan} van ${ids.length} bonnen afgehandeld. De rest was intussen veranderd.`, gedaan === ids.length ? 'success' : 'warning');
        } catch {
            toast(`${gedaan} afgehandeld, daarna viel de verbinding weg. Probeer de rest zo nog eens.`, 'error');
        } finally { setKlaar(null); router.refresh(); }
    }

    return <Button size="sm" loading={klaar !== null} disabled={klaar !== null} onClick={() => void alles()}>{klaar === null ? `Handel alle ${ids.length} af` : `${klaar} van ${ids.length}`}</Button>;
}
