'use client';

/**
 * De bon zelf in beeld: een foto, of alle bladzijden van een pdf onder elkaar.
 * De pdf-lezer komt uit onze eigen build, zodat hij altijd bij de versie past en niets van buiten ophaalt.
 */
import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { blobLink } from '@/lib/losOpenen';
import s from './BonPapier.module.css';

export interface Papier { url: string; mime: string | null }
/** Meer bladzijden dan dit is een contract of catalogus; die opent hij los. */
const MAX_BLADEN = 12;

async function tekenPdf(url: string, doel: HTMLElement, gestopt: () => boolean): Promise<number> {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    const doc = await pdfjs.getDocument({ url }).promise;
    try {
        const breed = Math.min(1400, Math.max(320, doel.clientWidth) * Math.min(2.5, window.devicePixelRatio || 1));
        for (let nr = 1; nr <= Math.min(MAX_BLADEN, doc.numPages); nr++) {
            if (gestopt()) return doc.numPages;
            const blad = await doc.getPage(nr);
            const viewport = blad.getViewport({ scale: breed / blad.getViewport({ scale: 1 }).width });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            canvas.setAttribute('role', 'img');
            canvas.setAttribute('aria-label', `Bladzijde ${nr} van ${doc.numPages}`);
            await blad.render({ canvas, viewport }).promise;
            if (gestopt()) return doc.numPages;
            doel.appendChild(canvas);
        }
        return doc.numPages;
    } finally {
        await doc.loadingTask.destroy();
    }
}

export default function BonPapier({ papier, naam, bijFout }: { papier: Papier; naam: string; /** Hij is hier niet te zien: laat de gebruiker hem dan zelf pakken. */ bijFout?: () => void }) {
    const doel = useRef<HTMLDivElement>(null);
    const [stand, setStand] = useState<'laden' | 'klaar' | 'fout'>('laden');
    const [bladen, setBladen] = useState(0);
    const pad = papier.url.split('?')[0];
    const pdf = papier.mime ? papier.mime.includes('pdf') : /\.pdf$/i.test(pad) || papier.url.startsWith('data:application/pdf');
    const plaatje = !pdf && (papier.mime ? papier.mime.startsWith('image/') : /\.(png|jpe?g|webp|gif)$/i.test(pad) || papier.url.startsWith('data:image/'));

    useEffect(() => {
        const vak = doel.current;
        if (!pdf || !vak) return;
        let weg = false;
        vak.replaceChildren();
        tekenPdf(papier.url, vak, () => weg).then((n) => { if (!weg) { setBladen(n); setStand('klaar'); } }, () => { if (!weg) setStand('fout'); });
        return () => { weg = true; };
    }, [papier.url, pdf]);

    /* Een foto die in de rij zelf zit: van de data-link een echte link maken, en die weer opruimen. */
    const inRij = papier.url.startsWith('data:');
    const [los, setLos] = useState<string | null>(null);
    useEffect(() => {
        if (!inRij) return;
        const link = blobLink(papier.url);
        void Promise.resolve(link).then(setLos);
        return () => { if (link) URL.revokeObjectURL(link); };
    }, [papier.url, inRij]);
    const link = inRij ? los : papier.url;

    const onzichtbaar = stand === 'fout' || (!pdf && !plaatje);
    useEffect(() => { if (onzichtbaar) bijFout?.(); }, [onzichtbaar, bijFout]);

    return (
        <figure className={s.papier}>
            <div className={s.vel}>
                {pdf && <div ref={doel} className={s.bladen} />}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {plaatje && <img src={papier.url} alt={`Bon van ${naam}`} onLoad={() => setStand('klaar')} onError={() => setStand('fout')} />}
                {(pdf || plaatje) && stand === 'laden' && <p role="status">De bon wordt geopend…</p>}
                {(pdf || plaatje) && stand === 'fout' && <p role="status">De bon kon hier niet getoond worden.{link && ' Open hem los.'}</p>}
                {!pdf && !plaatje && <p>Dit bestand heeft geen plaatje.{link && ' Open het los om het te bekijken.'}</p>}
            </div>
            <figcaption>
                {bladen > 1 && <span>{bladen > MAX_BLADEN ? `De eerste ${MAX_BLADEN} van ${bladen} bladzijden` : `${bladen} bladzijden`}</span>}
                {link && <a href={link} target="_blank" rel="noreferrer">Groot openen<ExternalLink size={15} aria-hidden /></a>}
            </figcaption>
        </figure>
    );
}
