'use client';

import Link from 'next/link';
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { ChefHat } from 'lucide-react';
import Button from '@/components/Button';
import Berichten from '@/app/souschef/_components/Berichten';
import Invoer from '@/app/souschef/_components/Invoer';
import s from '@/app/souschef/_components/souschef.module.css';
import { useSouschef } from '@/app/souschef/_lib/useSouschef';

/** De vraag achter de knop Briefing: dezelfde als "Vertel me de dag" in de souschef op de telefoon. */
export const BRIEFING_VRAAG = 'Vertel me de dag';

const SNEL: [string, string][] = [
    ['Briefing', BRIEFING_VRAAG],
    ['De week', 'Vertel me de week'],
    ['Omzet', 'Wat is de omzet vandaag?'],
];

export interface SouschefChatHandvat { vraag: (tekst: string) => void }

/**
 * De souschef als blok op Vandaag: dezelfde chat als op de telefoon, met
 * dezelfde kaartjes. Het gesprek van vandaag loopt door; het hele gesprek staat
 * in de souschef zelf.
 */
const SouschefChat = forwardRef<SouschefChatHandvat>(function SouschefChat(_props, ref) {
    const { berichten, bezig, stuur } = useSouschef({ berichten: [] });
    const blok = useRef<HTMLElement>(null);

    useImperativeHandle(ref, () => ({
        vraag(tekst: string) {
            blok.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            void stuur(tekst);
        },
    }), [stuur]);

    return (
        <section ref={blok} className="vd-blok vd-chat" aria-label="Souschef">
            <div className="vd-blokkop">
                <span><ChefHat size={14} aria-hidden="true" /> Souschef</span>
                <Link href="/souschef" className="vd-koplink">Groot</Link>
            </div>
            <div className="vd-snel">
                {SNEL.map(([naam, vraag]) => (
                    <Button key={naam} variant="ghost" size="sm" disabled={bezig} onClick={() => { void stuur(vraag); }}>{naam}</Button>
                ))}
            </div>
            <div className={s.ingebed}>
                <Berichten ingebed berichten={berichten} bezig={bezig} leeg={<div className="vd-sub">Vraag iets, of tik op Briefing.</div>} />
                <Invoer bezig={bezig} onStuur={(t, f) => { void stuur(t, f); }} />
            </div>
        </section>
    );
});

export default SouschefChat;
