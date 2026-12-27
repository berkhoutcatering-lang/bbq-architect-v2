'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Herinnering } from '@/lib/mail/herinnering';
import Button from '@/components/Button';
import { getRegistration } from '@/lib/pushNotifications';
import s from './vandaag.module.css';

export interface KeuzeKaart {
    id: string;
    ketenId: string;
    positie: number;
    vraag: string;
    opties: { letter: 'A' | 'B' | 'C'; tekst: string }[];
    gekozen: 'A' | 'B' | 'C' | null;
    soort: string;
    reden: string | null;
    regels: { naam: string; actie: string; prijs: number | null; letOp: string[] }[];
}
export interface SchaduwRegel { id: string; soort: string; vraag: string }

type PushStand = 'onbekend' | 'kan_niet' | 'uit' | 'aan' | 'bezig' | 'geweigerd' | 'geen_sleutel';

function sleutelNaarBytes(b64: string): Uint8Array {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;

export default function Vandaag(props: {
    datum: string;
    kaarten: KeuzeKaart[];
    doorgeschoven: number;
    /** Betalingsherinneringen uit je eigen mail; null = niet te lezen. */
    herinneringen: Herinnering[] | null;
    /** Waarom het lijstje leeg is. */
    leeg: string;
    /** Staat onbekende mail aan? Los van de andere proefstanden. */
    onbekendeMail: boolean;
    /** Geeft een foutzin terug, of null als het lukte. */
    zetOnbekendeMail: (aan: boolean) => Promise<string | null>;
    schaduw: SchaduwRegel[];
    vapidPublic: string;
}) {
    const [kaarten, setKaarten] = useState(props.kaarten);
    const [open, setOpen] = useState<string | null>(null);
    const [fout, setFout] = useState<string | null>(null);
    const [mailAan, setMailAan] = useState(props.onbekendeMail);
    const [mailBezig, setMailBezig] = useState(false);
    const [push, setPush] = useState<PushStand>('onbekend');

    useEffect(() => {
        (async () => {
            if (!props.vapidPublic) return setPush('geen_sleutel');
            if (!('serviceWorker' in navigator) || !('PushManager' in window)) return setPush('kan_niet');
            if (Notification.permission === 'denied') return setPush('geweigerd');
            const reg = await getRegistration();
            const abo = await reg?.pushManager.getSubscription();
            setPush(abo ? 'aan' : 'uit');
        })().catch(() => setPush('kan_niet'));
    }, [props.vapidPublic]);

    async function zetPushAan() {
        setPush('bezig');
        setFout(null);
        try {
            const toestemming = await Notification.requestPermission();
            if (toestemming !== 'granted') return setPush(toestemming === 'denied' ? 'geweigerd' : 'uit');
            const reg = await getRegistration();
            if (!reg) throw new Error('Geen service worker (alleen in de echte app, niet lokaal).');
            const abo = (await reg.pushManager.getSubscription())
                ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: sleutelNaarBytes(props.vapidPublic) as BufferSource }));
            const r = await fetch('/api/kantoor/push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...abo.toJSON(), apparaat: navigator.userAgent.slice(0, 120) }),
            });
            if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Opslaan mislukt');
            setPush('aan');
        } catch (e) {
            setFout(e instanceof Error ? e.message : String(e));
            setPush('uit');
        }
    }

    async function zetMail(aan: boolean) {
        setFout(null);
        setMailBezig(true);
        const mis = await props.zetOnbekendeMail(aan).catch(() => 'Dat lukte niet. Er is niets veranderd.');
        setMailBezig(false);
        if (mis) setFout(mis); else setMailAan(aan);
    }

    async function proef() {
        setFout(null);
        const r = await fetch('/api/kantoor/push?test=1', { method: 'POST' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) setFout(j.error ?? 'Proefmelding kwam niet aan');
    }

    async function kies(k: KeuzeKaart, letter: 'A' | 'B' | 'C') {
        setFout(null);
        const vorige = kaarten;
        setKaarten((ks) => ks.map((x) => (x.id === k.id ? { ...x, gekozen: letter } : x)));
        if (letter === 'B' && k.regels.length) setOpen(k.id);
        const r = await fetch('/api/kantoor/keuze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: k.id, letter }),
        });
        if (!r.ok) {
            setKaarten(vorige);
            setFout((await r.json().catch(() => ({}))).error ?? 'Keuze opslaan mislukt');
        }
    }

    const nogTeDoen = kaarten.filter((k) => !k.gekozen).length;

    return (
        <main className={s.pagina}>
            <header className={s.kop}>
                <p className={s.klein}>Kantoor · {new Date(`${props.datum}T12:00:00Z`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' })}</p>
                <h1 className={s.titel}>
                    {kaarten.length === 0 ? 'Niets te kiezen' : nogTeDoen === 0 ? 'Alles gekozen' : `${nogTeDoen} ${nogTeDoen === 1 ? 'keuze' : 'keuzes'} voor jou`}
                </h1>
                {kaarten.length === 0 && <p className={s.klein}>{props.leeg}</p>}
                {props.doorgeschoven > 0 && <p className={s.klein}>{props.doorgeschoven} schuift door naar morgen.</p>}
            </header>

            {fout && <p className={s.fout} role="alert">{fout}</p>}

            {props.herinneringen === null && <p className={s.fout} role="alert">Je mail is nu niet te lezen. Er kan een betalingsherinnering liggen die hier niet staat.</p>}
            {!!props.herinneringen?.length && (
                <section className={s.eerst} aria-labelledby="herinneringen">
                    <h2 id="herinneringen" className={s.sub}>{props.herinneringen.length === 1 ? 'Betalingsherinnering' : 'Betalingsherinneringen'}</h2>
                    <ul className={s.lijst}>
                        {props.herinneringen.map((h) => (
                            <li key={h.mailId}><Link href={`/mailbox?mail=${h.mailId}`} className={s.herinnering}><strong>{h.titel}</strong><span className={s.klein}>{h.onder}</span></Link></li>
                        ))}
                    </ul>
                </section>
            )}

            <ol className={s.lijst}>
                {kaarten.map((k) => (
                    <li key={k.id} id={k.ketenId} className={`${s.kaart} ${k.gekozen ? s.gedaan : ''}`}>
                        <p className={s.vraag}>{k.vraag}</p>
                        {k.reden && <p className={s.klein}>{k.reden}</p>}
                        <div className={s.knoppen}>
                            {k.opties.map((o) => (
                                <Button
                                    key={o.letter}
                                    type="button"
                                    variant="ghost"
                                    size="touch"
                                    className={`${s.knop} ${k.gekozen === o.letter ? s.gekozen : ''}`}
                                    icon={<span className={s.letter}>{o.letter}</span>}
                                    onClick={() => kies(k, o.letter)}
                                    aria-pressed={k.gekozen === o.letter}
                                >
                                    {o.tekst}
                                </Button>
                            ))}
                        </div>
                        {k.regels.length > 0 && (
                            <>
                                <Button type="button" variant="ghost" size="sm" className={s.link} onClick={() => setOpen(open === k.id ? null : k.id)}>
                                    {open === k.id ? 'Verberg' : `Bekijk ${k.regels.length} regels`}
                                </Button>
                                {open === k.id && (
                                    <ul className={s.regels}>
                                        {k.regels.map((r, i) => (
                                            <li key={i}>
                                                <span>{r.naam}</span>
                                                <span className={s.klein}>{r.actie}{r.prijs !== null ? ` · ${euro(r.prijs)}` : ''}</span>
                                                {r.letOp.map((l) => <span key={l} className={s.letop}>{l}</span>)}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </>
                        )}
                    </li>
                ))}
            </ol>

            <section className={s.blok}>
                <h2 className={s.sub}>Vragen over onbekende mail</h2>
                <p className={s.klein}>{mailAan
                    ? 'Staat aan. Schrijft een nieuwe afzender je, dan vraag ik één keer of die telt. Er wordt niets verstuurd en niets geboekt.'
                    : 'Staat uit. Zet je dit aan, dan vraag ik bij elke nieuwe afzender één keer of die telt. Er wordt niets verstuurd en niets geboekt.'}</p>
                <Button type="button" variant="ghost" size="touch" onClick={() => zetMail(!mailAan)} loading={mailBezig}>{mailAan ? 'Uitzetten' : 'Aanzetten'}</Button>
            </section>

            <section className={s.blok}>
                <h2 className={s.sub}>Meldingen op deze telefoon</h2>
                {push === 'aan' && (
                    <>
                        <p className={s.klein}>Staan aan op deze telefoon.</p>
                        <Button type="button" variant="ghost" size="sm" onClick={proef}>Stuur een proefmelding</Button>
                    </>
                )}
                {(push === 'uit' || push === 'bezig') && (
                    <Button type="button" variant="brand" size="touch" onClick={zetPushAan} loading={push === 'bezig'}>
                        Meldingen aanzetten
                    </Button>
                )}
                {push === 'geen_sleutel' && <p className={s.klein}>Meldingen zijn op de server nog niet ingesteld. Aan je telefoon ligt het niet.</p>}
                {push === 'geweigerd' && <p className={s.klein}>Meldingen staan uit in je browser. Zet ze aan bij de instellingen van deze site.</p>}
                {push === 'kan_niet' && (
                    <p className={s.klein}>Deze browser kan geen meldingen ontvangen. Op een iPhone: open BBQ Architect in Safari, kies Deel → Zet op beginscherm, en open hem vanaf daar.</p>
                )}
            </section>

            {props.schaduw.length > 0 && (
                <section className={s.blok}>
                    <h2 className={s.sub}>In schaduw (ter info)</h2>
                    <p className={s.klein}>Deze kettingen draaien op proef: ze maken concepten maar sturen geen melding en tellen niet mee in je drie keuzes.</p>
                    <ul className={s.schaduw}>
                        {props.schaduw.map((r) => <li key={r.id}>{r.vraag}</li>)}
                    </ul>
                </section>
            )}
        </main>
    );
}
