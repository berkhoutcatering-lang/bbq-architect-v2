'use client';
import { useEffect, useRef, useState } from 'react';
import { useVoiceSearch } from '@/app/m/gerechten/_components/useVoiceSearch';
import { maakBijlage, type Bijlage } from '../_lib/useSouschef';
import s from './souschef.module.css';
import Button from '@/components/Button';

/** Zoveel foto's of pdf's tegelijk; ze gaan één voor één naar de souschef. */
const MAX_BIJLAGEN = 8;

/** Onderaan: foto's of een pdf (galerij, camera of bestanden), typen of inspreken, en de ronde olijfgroene knop. */
export default function Invoer({ bezig, onStuur, tekstje = 'Vraag de souschef…' }: { bezig: boolean; onStuur: (tekst: string, bijlagen?: Bijlage[]) => void; tekstje?: string }) {
    const [tekst, setTekst] = useState('');
    const [bijlagen, setBijlagen] = useState<Bijlage[]>([]);
    const [fotoFout, setFotoFout] = useState<string | null>(null);
    const kiezer = useRef<HTMLInputElement>(null);
    const vak = useRef<HTMLTextAreaElement>(null);
    const spraak = useVoiceSearch('nl-NL');

    /* Wat je inspreekt komt in het vak; je ziet het eerst en verstuurt zelf. */
    const [gehoord, setGehoord] = useState('');
    if (spraak.transcript !== gehoord) {
        setGehoord(spraak.transcript);
        if (spraak.transcript) setTekst(spraak.transcript);
    }
    useEffect(() => {
        const el = vak.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    }, [tekst]);

    async function kies(e: React.ChangeEvent<HTMLInputElement>) {
        const gekozen = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (gekozen.length === 0) return;
        setFotoFout(null);
        const ruimte = MAX_BIJLAGEN - bijlagen.length;
        if (gekozen.length > ruimte) setFotoFout(`Hooguit ${MAX_BIJLAGEN} tegelijk; de rest kun je daarna sturen.`);
        const nieuw: Bijlage[] = [];
        for (const f of gekozen.slice(0, Math.max(0, ruimte))) {
            try { nieuw.push(await maakBijlage(f)); } catch (x) { setFotoFout(x instanceof Error ? x.message : 'Dit bestand kan ik niet openen.'); }
        }
        if (nieuw.length) setBijlagen((oud) => [...oud, ...nieuw].slice(0, MAX_BIJLAGEN));
    }

    function verstuur() {
        if (bezig || (!tekst.trim() && bijlagen.length === 0)) return;
        if (spraak.listening) spraak.stop();
        onStuur(tekst, bijlagen.length ? bijlagen : undefined);
        setTekst('');
        setBijlagen([]);
        setFotoFout(null);
        spraak.reset();
    }

    return (
        <div className={s.invoer}>
            {bijlagen.length > 0 && (
                <div className={s.bijlagen}>
                    {bijlagen.map((b, i) => (
                        <div key={i} className={s.bijlage}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {b.soort === 'foto' ? <img src={b.url} alt="" /> : <span className={s.bijlagePdf} title={b.naam}>PDF</span>}
                            <Button variant="ghost" type="button" className={s.bijlageWeg} aria-label={`${b.soort === 'foto' ? 'Foto' : b.naam} weghalen`} onClick={() => setBijlagen((oud) => oud.filter((_, j) => j !== i))}>×</Button>
                        </div>
                    ))}
                    <span>{bijlagen.length === 1 ? 'Klaar om te sturen' : `${bijlagen.length} klaar om te sturen`}</span>
                </div>
            )}
            {fotoFout && <div className={`${s.voorbeeldFoto} ${s.fout}`}>{fotoFout}</div>}
            {spraak.error && <div className={s.voorbeeldFoto}>{spraak.error}</div>}
            <div className={s.balk}>
                <Button variant="ghost" type="button" className={s.ikoon} aria-label="Foto of bestand toevoegen" onClick={() => kiezer.current?.click()}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                </Button>
                {/* Geen capture: dan kiest de telefoon zelf tussen fotobibliotheek, camera en bestanden. */}
                <input ref={kiezer} className={s.verborgen} type="file" accept="image/*,application/pdf" multiple onChange={kies} />
                <textarea
                    ref={vak} className={s.tekstvak} rows={1} value={tekst} placeholder={tekstje} aria-label={tekstje}
                    enterKeyHint="send"
                    onChange={(e) => setTekst(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); verstuur(); } }}
                />
                {spraak.supported && (
                    <Button variant="ghost" type="button" className={`${s.ikoon} ${spraak.listening ? s.ikoonAan : ''}`} aria-label={spraak.listening ? 'Stop met luisteren' : 'Inspreken'}
                        onClick={() => (spraak.listening ? spraak.stop() : spraak.start())}>
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                    </Button>
                )}
                <Button variant="ghost" type="button" className={s.stuur} aria-label="Versturen" disabled={bezig || (!tekst.trim() && bijlagen.length === 0)} onClick={verstuur}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                </Button>
            </div>
        </div>
    );
}
