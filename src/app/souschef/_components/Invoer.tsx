'use client';
import { useEffect, useRef, useState } from 'react';
import { useVoiceSearch } from '@/app/m/gerechten/_components/useVoiceSearch';
import { verkleinFoto, type Foto } from '../_lib/useSouschef';
import s from './souschef.module.css';
import Button from '@/components/Button';

/** Onderaan: foto, typen of inspreken, en de ronde olijfgroene knop. */
export default function Invoer({ bezig, onStuur }: { bezig: boolean; onStuur: (tekst: string, foto?: Foto) => void }) {
    const [tekst, setTekst] = useState('');
    const [foto, setFoto] = useState<Foto | null>(null);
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
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setFotoFout(null);
        try { setFoto(await verkleinFoto(f)); } catch { setFotoFout('Deze foto kan ik niet openen.'); }
    }

    function verstuur() {
        if (bezig || (!tekst.trim() && !foto)) return;
        if (spraak.listening) spraak.stop();
        onStuur(tekst, foto ?? undefined);
        setTekst('');
        setFoto(null);
        spraak.reset();
    }

    return (
        <div className={s.invoer}>
            {foto && (
                <div className={s.voorbeeldFoto}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={foto.url} alt="" />
                    <span>Foto klaar</span>
                    <Button variant="ghost" type="button" className={s.voorlees} onClick={() => setFoto(null)}>Weghalen</Button>
                </div>
            )}
            {fotoFout && <div className={`${s.voorbeeldFoto} ${s.fout}`}>{fotoFout}</div>}
            {spraak.error && <div className={s.voorbeeldFoto}>{spraak.error}</div>}
            <div className={s.balk}>
                <Button variant="ghost" type="button" className={s.ikoon} aria-label="Foto" onClick={() => kiezer.current?.click()}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
                </Button>
                <input ref={kiezer} className={s.verborgen} type="file" accept="image/*" capture="environment" onChange={kies} />
                <textarea
                    ref={vak} className={s.tekstvak} rows={1} value={tekst} placeholder="Vraag de souschef…"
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
                <Button variant="ghost" type="button" className={s.stuur} aria-label="Versturen" disabled={bezig || (!tekst.trim() && !foto)} onClick={verstuur}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
                </Button>
            </div>
        </div>
    );
}
