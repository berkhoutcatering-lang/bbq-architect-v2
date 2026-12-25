'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { resizeImage } from '@/lib/utils';
import { useToast } from '@/components/Toast';

interface Antwoord {
    ok?: boolean; message?: string; error?: string; duplicate_bon_id?: number | string;
    items_with_suggestions?: unknown[]; bon_preview?: { leverancier_naam?: string };
}

function leesAlsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const lezer = new FileReader();
        lezer.onload = () => resolve(String(lezer.result));
        lezer.onerror = () => reject(lezer.error);
        lezer.readAsDataURL(file);
    });
}

/**
 * Bon scannen met de camera: foto → uitlezen → /bonnen, waar je hem bevestigt.
 *
 * Dit was een zwevende knop over de lijst heen (ScanFab). Onderin staat nu op
 * elke pagina de vraagbalk met een eigen camera, dus het scannen zit voortaan
 * onder de drie puntjes van Voorraad en Leveranciers. Inkoop heeft er al een
 * eigen knop voor (Factuur naar voorraad).
 */
export function useBonScan() {
    const router = useRouter();
    const toast = useToast();
    const [bezig, setBezig] = useState(false);

    async function verwerk(file: File) {
        setBezig(true);
        toast('Bon wordt uitgelezen…', 'info');
        try {
            const foto = await resizeImage(await leesAlsDataUrl(file), 1920, 2560, 0.9);
            const res = await fetch('/api/bonnen/extract', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ source_type: 'camera', file_data_url: foto, filename: file.name || `camera-${Date.now()}.jpg` }),
            });
            const json = (await res.json()) as Antwoord;
            /* Al eens ingelezen: niet nog een keer, wel de weg naar de bestaande bon. */
            if (res.status === 409) {
                toast({ message: 'Deze bon staat al in je archief.', type: 'warning', action: { label: 'Open', onClick: () => router.push(`/archief?bon=${json.duplicate_bon_id}`) } });
                return;
            }
            if (!res.ok || !json.ok) throw new Error(json.message || json.error || 'Uploaden mislukt');
            const regels = (json.items_with_suggestions ?? []).length;
            toast(`${json.bon_preview?.leverancier_naam || 'Bon'}: ${regels} ${regels === 1 ? 'regel' : 'regels'} uitgelezen.`, 'success');
            router.push('/bonnen');
        } catch (e) {
            toast(`Scannen is niet gelukt: ${e instanceof Error ? e.message : 'onbekende fout'}`, 'error');
        } finally {
            setBezig(false);
        }
    }

    /** Opent meteen de camera (of de bestandskiezer op de pc). */
    function scan() {
        if (bezig) return;
        const invoer = document.createElement('input');
        invoer.type = 'file';
        invoer.accept = 'image/*';
        invoer.setAttribute('capture', 'environment');
        invoer.style.display = 'none';
        /* In de pagina hangen: iPhone gooit een los invoerveld soms weg voordat de foto er is. */
        document.body.appendChild(invoer);
        invoer.addEventListener('change', () => { const f = invoer.files?.[0]; invoer.remove(); if (f) void verwerk(f); });
        invoer.addEventListener('cancel', () => invoer.remove());
        invoer.click();
    }

    return { scan, bezig };
}
