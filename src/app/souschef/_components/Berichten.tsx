'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Bubbel } from '../_lib/useSouschef';
import BonKaart from './BonKaart';
import GmailKaart from './GmailKaart';
import ReceptKaart from './ReceptKaart';
import VoorstelKaart from './VoorstelKaart';
import s from './souschef.module.css';
import Button from '@/components/Button';

function Voorlees({ tekst }: { tekst: string }) {
    const kan = useSyncExternalStore(() => () => {}, () => 'speechSynthesis' in window, () => false);
    const [praat, setPraat] = useState(false);
    if (!kan || !tekst.trim()) return null;
    function klik() {
        const synth = window.speechSynthesis;
        if (praat) { synth.cancel(); setPraat(false); return; }
        synth.cancel();
        const u = new SpeechSynthesisUtterance(tekst.replace(/[*_#`]/g, ''));
        u.lang = 'nl-NL';
        const stem = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('nl'));
        if (stem) u.voice = stem;
        u.onend = () => setPraat(false);
        u.onerror = () => setPraat(false);
        setPraat(true);
        synth.speak(u);
    }
    return <Button variant="ghost" type="button" className={s.voorlees} onClick={klik}>{praat ? '■ Stop' : '▶ Voorlees'}</Button>;
}

/** Het gesprek van vandaag. Scrolt mee naar beneden terwijl het antwoord binnenkomt. */
export default function Berichten({ berichten, bezig, leeg }: { berichten: Bubbel[]; bezig: boolean; leeg: React.ReactNode }) {
    const einde = useRef<HTMLDivElement>(null);
    const laatste = berichten.at(-1);
    useEffect(() => { einde.current?.scrollIntoView({ block: 'end' }); }, [berichten.length, laatste?.tekst, laatste?.kaarten.length]);

    return (
        <div className={s.berichten}>
            {berichten.length === 0 && leeg}
            {berichten.map((b, i) => b.rol === 'jij' ? (
                <div key={i} className={s.jij}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {b.fotoUrl ? <img className={s.fotoKlein} src={b.fotoUrl} alt="Foto" /> : b.foto ? <span className={s.fotoLabel}>Foto gestuurd</span> : null}
                    {b.tekst}
                </div>
            ) : (
                <div key={i} className={s.souschef}>
                    {b.tekst && <div className={s.antwoord}>{b.tekst}</div>}
                    {b.kaarten.map((k, j) => k.soort === 'recept'
                        ? <ReceptKaart key={`${i}-${j}`} recept={k} />
                        : k.soort === 'bon'
                            ? <BonKaart key={`${i}-${j}`} bon={k} />
                            : k.soort === 'gmail'
                            ? <GmailKaart key={`${i}-${j}`} kaart={k} />
                            : <VoorstelKaart key={k.voorstelId} kaart={k} />)}
                    {b.fout && <div className={s.fout}>{b.fout}</div>}
                    {bezig && i === berichten.length - 1 && !b.fout && (
                        <div className={s.stipjes} aria-label="De souschef denkt na"><span /><span /><span /></div>
                    )}
                    {!(bezig && i === berichten.length - 1) && <Voorlees tekst={b.tekst} />}
                </div>
            ))}
            <div ref={einde} />
        </div>
    );
}
