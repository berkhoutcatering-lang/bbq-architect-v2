'use client';
// Het gesprek op de telefoon: versturen, het antwoord binnen laten stromen, kaartjes tonen.
import { useCallback, useRef, useState } from 'react';
import { knipStroom } from '@/lib/souschef/stroom';
import type { BonKaart } from '@/lib/souschef/kaarten';
import type { Weergave } from '@/lib/souschef/weergave';

export interface Foto { mediaType: 'image/jpeg'; data: string; url: string }
export type Bubbel = Weergave & { fotoUrl?: string; fout?: string };

export function useSouschef(begin: { berichten: Weergave[] }) {
    const [berichten, setBerichten] = useState<Bubbel[]>(begin.berichten);
    const [bezig, setBezig] = useState(false);
    const bezigRef = useRef(false);

    /** Werk de laatste bubbel van de souschef bij (die van deze beurt). */
    const metLaatste = (f: (b: Bubbel) => Bubbel) => setBerichten((oud) => {
        const kopie = oud.slice();
        kopie[kopie.length - 1] = f(kopie[kopie.length - 1]);
        return kopie;
    });

    const stuur = useCallback(async (tekst: string, foto?: Foto) => {
        const schoon = tekst.trim();
        if ((!schoon && !foto) || bezigRef.current) return;
        bezigRef.current = true;
        setBezig(true);
        setBerichten((oud) => [...oud,
            { rol: 'jij', tekst: schoon, foto: !!foto, fotoUrl: foto?.url, kaarten: [] },
            { rol: 'souschef', tekst: '', foto: false, kaarten: [] }]);
        try {
            const res = await fetch('/api/souschef', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tekst: schoon, ...(foto ? { foto: { mediaType: foto.mediaType, data: foto.data } } : {}) }),
            });
            if (!res.ok || !res.body) {
                const j = await res.json().catch(() => null) as { error?: string } | null;
                metLaatste((b) => ({ ...b, fout: j?.error ?? 'Er ging iets mis. Probeer het opnieuw.' }));
                return;
            }
            const lezer = res.body.pipeThrough(new TextDecoderStream()).getReader();
            let buffer = '';
            for (;;) {
                const { value, done } = await lezer.read();
                if (done) break;
                const { gebeurtenissen, rest } = knipStroom(buffer + value);
                buffer = rest;
                for (const g of gebeurtenissen) {
                    if (g.type === 'tekst') metLaatste((b) => ({ ...b, tekst: b.tekst + g.tekst }));
                    else if (g.type === 'kaart') metLaatste((b) => ({ ...b, kaarten: [...b.kaarten, g.kaart.soort === 'voorstel' ? { ...g.kaart, status: 'open' as const } : g.kaart] }));
                    else if (g.type === 'fout') metLaatste((b) => ({ ...b, fout: g.bericht }));
                }
            }
        } catch {
            metLaatste((b) => ({ ...b, fout: 'Geen verbinding. Probeer het opnieuw.' }));
        } finally {
            bezigRef.current = false;
            setBezig(false);
        }
    }, []);

    /** Bonnetje: foto of PDF → bonnenlezer → bonnenkistje. Geen Claude-gesprek, wel een kaartje. */
    const stuurBon = useCallback(async (bestand: File) => {
        if (bezigRef.current) return;
        bezigRef.current = true;
        setBezig(true);
        const pdf = bestand.type === 'application/pdf';
        let dataUrl: string;
        try { dataUrl = pdf ? await leesAlsDataUrl(bestand) : (await verkleinFoto(bestand, 2400, 0.85)).url; } catch {
            bezigRef.current = false;
            setBezig(false);
            throw new Error('Dit bestand kan ik niet openen.');
        }
        setBerichten((oud) => [...oud,
            { rol: 'jij', tekst: pdf ? `Bonnetje (${bestand.name})` : 'Bonnetje', foto: !pdf, fotoUrl: pdf ? undefined : dataUrl, kaarten: [] },
            { rol: 'souschef', tekst: 'Ik lees de bon en zet hem in het bonnenkistje…', foto: false, kaarten: [] }]);
        try {
            const res = await fetch('/api/souschef/bon', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ bestand: dataUrl, naam: bestand.name || undefined }),
            });
            const j = await res.json().catch(() => null) as { kaart?: BonKaart; tekst?: string; error?: string } | null;
            if (!res.ok || !j?.kaart) metLaatste((b) => ({ ...b, tekst: '', fout: j?.error ?? 'Er ging iets mis. Probeer het opnieuw.' }));
            else metLaatste((b) => ({ ...b, tekst: j.tekst ?? '', kaarten: [j.kaart!] }));
        } catch {
            metLaatste((b) => ({ ...b, tekst: '', fout: 'Geen verbinding. De bon is misschien niet bewaard; kijk in het bonnenkistje of probeer het opnieuw.' }));
        } finally {
            bezigRef.current = false;
            setBezig(false);
        }
    }, []);

    return { berichten, bezig, stuur, stuurBon };
}

function leesAlsDataUrl(bestand: File): Promise<string> {
    return new Promise((ok, mis) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => mis(r.error);
        r.readAsDataURL(bestand);
    });
}

/** Foto verkleinen in de browser: standaard hooguit 1600 px, JPEG 0,8. Een bon mag scherper. */
export async function verkleinFoto(bestand: File, max = 1600, kwaliteit = 0.8): Promise<Foto> {
    const beeld = await createImageBitmap(bestand);
    const schaal = Math.min(1, max / Math.max(beeld.width, beeld.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(beeld.width * schaal);
    canvas.height = Math.round(beeld.height * schaal);
    canvas.getContext('2d')!.drawImage(beeld, 0, 0, canvas.width, canvas.height);
    beeld.close();
    const url = canvas.toDataURL('image/jpeg', kwaliteit);
    return { mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), url };
}
