'use client';
// Het gesprek op de telefoon: versturen, het antwoord binnen laten stromen, kaartjes tonen.
import { useCallback, useRef, useState } from 'react';
import { knipStroom } from '@/lib/souschef/stroom';
import type { BonKaart } from '@/lib/souschef/kaarten';
import type { Weergave } from '@/lib/souschef/weergave';

/** Verkleinde foto voor Claude (1600 px). */
export interface Foto { mediaType: 'image/jpeg'; data: string; url: string }
/** Wat je meestuurt: een foto of een pdf. `bestand` is het origineel; dat gaat naar de bonnenlezer als het een bon blijkt. */
export interface Bijlage { soort: 'foto' | 'pdf'; data: string; url: string; naam: string; bestand: File }
export type Bubbel = Weergave & { fotoUrl?: string; fout?: string };

/** Groter dan dit past een pdf niet in één verzoek. */
const MAX_PDF_BYTES = 3_500_000;
const isPdf = (b: File) => b.type === 'application/pdf' || /\.pdf$/i.test(b.name);

/** Een gekozen bestand klaarmaken om mee te sturen. Gooit een fout met een zin die je kunt tonen. */
export async function maakBijlage(bestand: File): Promise<Bijlage> {
    if (isPdf(bestand)) {
        if (bestand.size > MAX_PDF_BYTES) throw new Error('Deze pdf is te groot (meer dan 3,5 MB).');
        const url = await leesAlsDataUrl(bestand);
        return { soort: 'pdf', data: url.slice(url.indexOf(',') + 1), url, naam: bestand.name || 'bestand.pdf', bestand };
    }
    try {
        const foto = await verkleinFoto(bestand);
        return { soort: 'foto', data: foto.data, url: foto.url, naam: bestand.name || 'foto.jpg', bestand };
    } catch {
        throw new Error('Deze foto kan ik niet openen.');
    }
}

type BonAntwoord = { kaart: BonKaart; tekst: string } | { fout: string };

/** Foto of pdf → bonnenlezer → bonnenkistje. Het origineel, een foto tot 2400 px. */
async function naarBonnenkistje(bestand: File, stil: boolean): Promise<BonAntwoord> {
    let dataUrl: string;
    try { dataUrl = isPdf(bestand) ? await leesAlsDataUrl(bestand) : (await verkleinFoto(bestand, 2400, 0.85)).url; } catch {
        return { fout: 'Dit bestand kan ik niet openen.' };
    }
    try {
        const res = await fetch('/api/souschef/bon', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bestand: dataUrl, naam: bestand.name || undefined, ...(stil ? { stil: true } : {}) }),
        });
        const j = await res.json().catch(() => null) as { kaart?: BonKaart; tekst?: string; error?: string } | null;
        if (!res.ok || !j?.kaart) return { fout: j?.error ?? 'Er ging iets mis. Probeer het opnieuw.' };
        return { kaart: j.kaart, tekst: j.tekst ?? '' };
    } catch {
        return { fout: 'Geen verbinding. De bon is misschien niet bewaard; kijk in het bonnenkistje of probeer het opnieuw.' };
    }
}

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

    /** Eén bericht met hooguit één bijlage: versturen en het antwoord binnen laten stromen. */
    const eenBeurt = useCallback(async (tekst: string, bijlage?: Bijlage) => {
        setBerichten((oud) => [...oud,
            { rol: 'jij', tekst: [tekst, bijlage?.soort === 'pdf' ? `(${bijlage.naam})` : ''].filter(Boolean).join('\n'), foto: bijlage?.soort === 'foto', fotoUrl: bijlage?.soort === 'foto' ? bijlage.url : undefined, kaarten: [] },
            { rol: 'souschef', tekst: '', foto: false, kaarten: [] }]);
        let isBon = false;
        try {
            const res = await fetch('/api/souschef', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tekst,
                    ...(bijlage?.soort === 'foto' ? { foto: { mediaType: 'image/jpeg', data: bijlage.data } } : {}),
                    ...(bijlage?.soort === 'pdf' ? { pdf: { data: bijlage.data, naam: bijlage.naam } } : {}),
                }),
            });
            if (!res.ok || !res.body) {
                const j = await res.json().catch(() => null) as { error?: string } | null;
                metLaatste((b) => ({ ...b, fout: j?.error ?? (res.status === 413 ? 'Dit bestand is te groot om mee te sturen.' : 'Er ging iets mis. Probeer het opnieuw.') }));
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
                    else if (g.type === 'bon') isBon = true;
                    else if (g.type === 'zoekt') metLaatste((b) => ({ ...b, zoekt: g.naam }));
                    else if (g.type === 'fout') metLaatste((b) => ({ ...b, fout: g.bericht }));
                }
            }
        } catch {
            metLaatste((b) => ({ ...b, fout: 'Geen verbinding. Probeer het opnieuw.' }));
            return;
        }
        /* De souschef zag dat het een bon is: het origineel gaat nu naar de bonnenlezer, het kaartje komt onder zijn antwoord. */
        if (isBon && bijlage) {
            const uit = await naarBonnenkistje(bijlage.bestand, true);
            if ('fout' in uit) metLaatste((b) => ({ ...b, fout: uit.fout }));
            else metLaatste((b) => ({ ...b, tekst: [b.tekst, uit.tekst].filter(Boolean).join('\n\n'), kaarten: [...b.kaarten, uit.kaart] }));
        }
    }, []);

    /** Tekst met nul, één of meer bijlagen. Meer bijlagen gaan één voor één: elk krijgt zijn eigen antwoord. */
    const stuur = useCallback(async (tekst: string, bijlagen?: Bijlage | Bijlage[]) => {
        const schoon = tekst.trim();
        const lijst = !bijlagen ? [] : Array.isArray(bijlagen) ? bijlagen : [bijlagen];
        if ((!schoon && lijst.length === 0) || bezigRef.current) return;
        bezigRef.current = true;
        setBezig(true);
        try {
            if (lijst.length === 0) await eenBeurt(schoon);
            for (let i = 0; i < lijst.length; i++) await eenBeurt(i === 0 ? schoon : '', lijst[i]);
        } finally {
            bezigRef.current = false;
            setBezig(false);
        }
    }, [eenBeurt]);

    /** Bonnetje: foto of PDF → bonnenlezer → bonnenkistje. Geen Claude-gesprek, wel een kaartje. */
    const stuurBon = useCallback(async (bestand: File) => {
        if (bezigRef.current) return;
        bezigRef.current = true;
        setBezig(true);
        const pdf = isPdf(bestand);
        let voorbeeld: string | undefined;
        if (!pdf) {
            try { voorbeeld = (await verkleinFoto(bestand, 400, 0.7)).url; } catch {
                bezigRef.current = false;
                setBezig(false);
                throw new Error('Dit bestand kan ik niet openen.');
            }
        }
        setBerichten((oud) => [...oud,
            { rol: 'jij', tekst: pdf ? `Bonnetje (${bestand.name})` : 'Bonnetje', foto: !pdf, fotoUrl: voorbeeld, kaarten: [] },
            { rol: 'souschef', tekst: 'Ik lees de bon en zet hem in het bonnenkistje…', foto: false, kaarten: [] }]);
        try {
            const uit = await naarBonnenkistje(bestand, false);
            if ('fout' in uit) metLaatste((b) => ({ ...b, tekst: '', fout: uit.fout }));
            else metLaatste((b) => ({ ...b, tekst: uit.tekst, kaarten: [uit.kaart] }));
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
