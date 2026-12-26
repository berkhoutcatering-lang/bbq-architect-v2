'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Thermometer } from 'lucide-react';

import Button from '@/components/Button';
import { Label, Leeg, Lijst, Rij } from '@/components/werkblad/Werkblad';
import { archiefUitMetingen, klusRegel, klusUitEvent, maakDossier, type ArchiefDossier, type HaccpMeting, type KlusRij } from '@/lib/haccp/metingen';

/** Wat er echt gemeten is, per klus. Losse metingen staan per dag bij elkaar. */
export default function ArchiefLijst({ onOpen }: { onOpen: (d: ArchiefDossier) => void }) {
    const [dossiers, setDossiers] = useState<ArchiefDossier[] | null>(null);
    const [mislukt, setMislukt] = useState(false);

    const laad = useCallback(async (signal?: AbortSignal) => {
        try {
            const res = await fetch('/api/haccp/archief', { signal });
            if (!res.ok) throw new Error(`API ${res.status}`);
            const { metingen, klussen } = (await res.json()) as { metingen: HaccpMeting[]; klussen: KlusRij[] };
            setDossiers(archiefUitMetingen(metingen, klussen.map(klusUitEvent)));
        } catch {
            if (!signal?.aborted) setMislukt(true);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        void laad(controller.signal);
        return () => controller.abort();
    }, [laad]);

    if (mislukt) {
        const opnieuw = () => {
            setMislukt(false);
            void laad();
        };
        return <Leeg titel="Het archief laden is niet gelukt" actie={<Button variant="ghost" size="sm" onClick={opnieuw}>Opnieuw proberen</Button>} />;
    }
    if (!dossiers) return <Leeg titel="Archief laden…" />;
    if (dossiers.length === 0) return <Leeg titel="Er zijn nog geen metingen bewaard" />;

    return (
        <Lijst>
            {dossiers.map((d) => {
                const { ingevuld, afwijkingen } = maakDossier(d.checks, d.logEntries);
                return (
                    <Rij
                        key={d.id}
                        voor={afwijkingen > 0 ? <AlertTriangle size={16} /> : <Thermometer size={16} />}
                        titel={d.event.title}
                        sub={[d.event.dayLabel, klusRegel(d.event), `${ingevuld} ${ingevuld === 1 ? 'meting' : 'metingen'}`].filter(Boolean).join(' · ')}
                        rechts={afwijkingen > 0 ? <Label toon="let">{afwijkingen} {afwijkingen === 1 ? 'afwijking' : 'afwijkingen'}</Label> : undefined}
                        onClick={() => onOpen(d)}
                    />
                );
            })}
        </Lijst>
    );
}
