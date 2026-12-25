'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import type { Weergave } from '@/lib/souschef/weergave';
import { maakBijlage, useSouschef } from '../_lib/useSouschef';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { pakVraag } from '@/lib/kantoor/vraagdoos';
import { beginschermWijze } from '@/lib/souschef/beginscherm';
import Beginscherm, { useToestel } from './Beginscherm';
import Berichten from './Berichten';
import Invoer from './Invoer';
import Strook, { type StrookGetallen } from './Strook';
import s from './souschef.module.css';
import Button from '@/components/Button';

/** Altijd zichtbaar onder de strook (spec: "ze verdwijnen niet zodra het gesprek begint"). */
const SNEL = ['Vertel me de dag', 'Vertel me de week', 'Wat staat er op het scherm?'];

/** Alleen in een leeg gesprek: om te laten zien wat je kunt vragen. */
const VOORBEELDEN = [
    'Wat is de omzet vandaag?',
    'Receptuur pulled pork',
    'Wat moet er morgen gesneden worden?',
    'Herinner me vanavond aan de bestelling bij Veerbeek',
];

function zin(strook: StrookGetallen): string {
    const ophalen = strook.ophalen === 0 ? 'Er haalt vandaag niemand iets op' : strook.ophalen === 1 ? 'Er haalt vandaag 1 klant iets op' : `Er halen vandaag ${strook.ophalen} klanten iets op`;
    const doen = strook.teDoen === 0 ? 'er staat niets op de lijst' : strook.teDoen === 1 ? 'er staat 1 ding te doen' : `er staan ${strook.teDoen} dingen te doen`;
    return `${ophalen} en ${doen}.`;
}

export default function Souschef({ dag, datum, groet, strook, begin, melding, beginscherm = false }: { dag: string; datum: string; groet: string; strook: StrookGetallen; begin: Weergave[]; melding?: string; beginscherm?: boolean }) {
    const { berichten, bezig, stuur, stuurBon } = useSouschef({ berichten: begin });
    const router = useRouter();
    const camera = useRef<HTMLInputElement>(null);
    const bonKiezer = useRef<HTMLInputElement>(null);
    const [fotoFout, setFotoFout] = useState<string | null>(null);
    const vraag = (t: string) => { void stuur(t); };
    /* Een vraag uit de vraagbalk van het kantoor: meteen stellen. Precies één keer; de doos is daarna leeg. */
    useEffect(() => {
        const v = pakVraag();
        if (v) void stuur(v.tekst, v.bijlagen);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    /* Geopend vanaf zijn eigen icoon is de souschef een losse app: dan is er geen BBQ Architect om naar terug te gaan. */
    const toestel = useToestel();
    const terug = toestel !== null && beginschermWijze({ ...toestel, prompt: false }) !== 'staat-er-al';

    /* Na middernacht (app bleef open): nieuwe dag, nieuwe strook, nieuw gesprek. */
    useEffect(() => {
        const kijk = () => { if (document.visibilityState === 'visible' && amsterdamDatum(new Date()) !== dag) router.refresh(); };
        document.addEventListener('visibilitychange', kijk);
        window.addEventListener('focus', kijk);
        return () => { document.removeEventListener('visibilitychange', kijk); window.removeEventListener('focus', kijk); };
    }, [dag, router]);

    async function briefje(e: React.ChangeEvent<HTMLInputElement>) {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setFotoFout(null);
        try { await stuur('', await maakBijlage(f)); } catch (x) { setFotoFout(x instanceof Error ? x.message : 'Deze foto kan ik niet openen.'); }
    }

    async function bonnetje(e: React.ChangeEvent<HTMLInputElement>) {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setFotoFout(null);
        try { await stuurBon(f); } catch (x) { setFotoFout(x instanceof Error ? x.message : 'Dit bestand kan ik niet openen.'); }
    }

    const leeg = (
        <div className={s.leeg}>
            <div className={s.groet}>{groet}.</div>
            <div className={s.groetSub}>
                {zin(strook)} Vraag alles, ook wat niets met de zaak te maken heeft. Stuur foto&apos;s uit je galerij of een pdf met het fototoestel onderaan: een bon gaat vanzelf het bonnenkistje in, een briefje wordt een bestelling.
            </div>
            <div className={s.voorbeelden}>
                {VOORBEELDEN.map((v) => <Button variant="ghost" key={v} type="button" className={s.voorbeeld} onClick={() => vraag(v)}>{v}</Button>)}
            </div>
        </div>
    );

    return (
        <div className={s.app}>
            <div className={s.kop}>
                {terug && <Link href="/" className={s.kopTerug} aria-label="Terug naar BBQ Architect"><ChevronLeft size={22} aria-hidden="true" /></Link>}
                <div className={s.logo}>H</div>
                <div>
                    <div className={s.kopNaam}>Souschef</div>
                    <div className={s.kopSub}>Hop &amp; Bites</div>
                </div>
                <Beginscherm meteenOpen={beginscherm} />
                <div className={s.kopDatum}>{datum}</div>
            </div>
            <Strook getallen={strook} onVraag={vraag} />
            <div className={s.snel}>
                <Button variant="ghost" type="button" className={s.snelKnop} disabled={bezig} onClick={() => bonKiezer.current?.click()}>Bonnetje</Button>
                <Button variant="ghost" type="button" className={s.snelKnop} disabled={bezig} onClick={() => camera.current?.click()}>Briefje</Button>
                {SNEL.map((v) => <Button variant="ghost" key={v} type="button" className={s.snelKnop} disabled={bezig} onClick={() => vraag(v)}>{v}</Button>)}
                <input ref={camera} className={s.verborgen} type="file" accept="image/*" capture="environment" onChange={briefje} />
                {/* Geen capture: dan kiest de telefoon zelf tussen camera, foto's en bestanden (PDF uit de mail). */}
                <input ref={bonKiezer} className={s.verborgen} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf" onChange={bonnetje} />
            </div>
            {melding && <div className={s.melding} style={{ padding: '0 16px' }}>{melding}</div>}
            {fotoFout && <div className={`${s.melding} ${s.fout}`} style={{ padding: '0 16px' }}>{fotoFout}</div>}
            <Berichten berichten={berichten} bezig={bezig} leeg={leeg} />
            <Invoer bezig={bezig} onStuur={(t, f) => { void stuur(t, f); }} />
        </div>
    );
}
