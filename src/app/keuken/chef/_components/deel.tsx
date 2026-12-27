'use client';

import { useCallback, useEffect, useId, useRef, useState, useTransition, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useRouter } from 'next/navigation';
import { WifiOff } from 'lucide-react';
import '@/styles/menu-hub.css';
import '@/styles/chef.css';
import Button from '@/components/Button';
import { Leeg, Melding, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { useToast } from '@/components/Toast';
import { gooiWeg, lees, verstuurAlles, zetErbij, type Wachtend } from '@/lib/chef/wachtrij';
import { beoordeel, bewaarMeting, meldAfwijking, type Actie } from '../actions';

export const nieuweSleutel = () => crypto.randomUUID();
export const TERUG = { label: 'Chef', href: '/keuken/chef' };

/* ── Velden ──────────────────────────────────────────────────────────────── */

type VeldBasis = { label: ReactNode; hulp?: ReactNode; breed?: boolean };
export function Veld({ label, hulp, breed, ...rest }: VeldBasis & InputHTMLAttributes<HTMLInputElement>) {
    return <label className={`ch-veld${breed ? ' ch-breed' : ''}`}><span>{label}</span><input className="kf-input" autoComplete="off" {...rest} />{hulp && <small>{hulp}</small>}</label>;
}
export function GroteVeld({ label, hulp, breed = true, ...rest }: VeldBasis & TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <label className={`ch-veld${breed ? ' ch-breed' : ''}`}><span>{label}</span><textarea className="kf-input" {...rest} />{hulp && <small>{hulp}</small>}</label>;
}
export function KiesVeld({ label, hulp, breed, children, ...rest }: VeldBasis & SelectHTMLAttributes<HTMLSelectElement>) {
    return <label className={`ch-veld${breed ? ' ch-breed' : ''}`}><span>{label}</span><select className="kf-input" {...rest}>{children}</select>{hulp && <small>{hulp}</small>}</label>;
}
/** Grote keuzeknoppen, voor natte handen. */
export function Keuzes<T extends string | number>({ label, opties, waarde, onKies, score }: { label: string; opties: { id: T; naam: ReactNode }[]; waarde: T | null; onKies: (v: NoInfer<T>) => void; score?: boolean }) {
    return (
        <fieldset className="ch-keuzes ch-breed" style={score ? { display: 'block' } : undefined}>
            <legend>{label}</legend>
            {score ? <div className="ch-keuzes ch-score">{knoppen()}</div> : knoppen()}
        </fieldset>
    );
    function knoppen() { return opties.map((o) => <button key={o.id} type="button" className="ch-keuze" aria-pressed={o.id === waarde} onClick={() => onKies(o.id)}>{o.naam}</button>); }
}
export function Vink({ label, aan, onZet }: { label: ReactNode; aan: boolean; onZet: (v: boolean) => void }) {
    return <button type="button" className="ch-keuze" aria-pressed={aan} onClick={() => onZet(!aan)}>{aan ? '✓ ' : ''}{label}</button>;
}

/* ── Bewaren ─────────────────────────────────────────────────────────────── */

const GEEN_NET = 'Geen verbinding. Er is niets bewaard; probeer het zo nog een keer.';
/** Eén actie uitvoeren: knop op slot, melding, scherm verversen. Geeft de data terug, of null als het niet lukte. */
export function useBewaar() {
    const router = useRouter();
    const toast = useToast();
    const [verversen, start] = useTransition();
    const [bezig, setBezig] = useState(false);
    const bewaar = useCallback(async <T,>(werk: () => Promise<Actie<T>>, gelukt?: string): Promise<{ data: T } | null> => {
        setBezig(true);
        try {
            const uit = await werk();
            if ('error' in uit) { toast(uit.error, 'error'); return null; }
            if (gelukt) toast(gelukt, 'success');
            start(() => router.refresh());
            return uit;
        } catch { toast(GEEN_NET, 'error'); return null; } finally { setBezig(false); }
    }, [router, toast]);
    return { bewaar, bezig: bezig || verversen };
}

/** Hoe lang duurde het invullen: vanaf de eerste aanraking tot bewaren. */
export function useKlok() {
    const begin = useRef<number | null>(null);
    return { raak: () => { begin.current ??= Date.now(); }, stop: () => { const s = begin.current === null ? null : Math.min(86400, Math.round((Date.now() - begin.current) / 1000)); begin.current = null; return s; } };
}

const VERSTUUR = { meting: bewaarMeting, oordeel: beoordeel, afwijking: meldAfwijking } as const;
const verstuur = (w: Wachtend) => (VERSTUUR[w.soort] as (i: unknown) => Promise<Actie<unknown>>)(w.invoer);
let ronde: Promise<unknown> = Promise.resolve();
/** Eén ronde tegelijk, ook als twee onderdelen het tegelijk vragen. */
const rondeStarten = () => { const r = ronde.then(() => verstuurAlles(window.localStorage, verstuur)); ronde = r.catch(() => {}); return r; };
const SEIN = 'chef-wachtrij';

/** Zet invoer op het toestel en probeer hem meteen te versturen. Zonder verbinding blijft hij staan. */
export function useInvoer() {
    const router = useRouter();
    const toast = useToast();
    const [bezig, setBezig] = useState(false);
    const invoeren = useCallback(async (items: Wachtend[]): Promise<boolean> => {
        setBezig(true);
        try {
            const vak = window.localStorage;
            items.forEach((w) => zetErbij(vak, w));
            const { over } = await rondeStarten();
            const van = over.filter((o) => items.some((w) => w.invoer.sleutel === o.invoer.sleutel));
            const fout = van.find((o) => o.fout && !o.later);
            if (fout) { van.filter((o) => o.fout && !o.later).forEach((o) => gooiWeg(vak, o.invoer.sleutel)); toast(fout.fout!, 'error'); router.refresh(); return false; }
            toast(van.length ? `${van.find((o) => o.fout)?.fout ?? 'Geen verbinding.'} Het staat op dit toestel en gaat straks mee.` : 'Bewaard', 'success');
            if (!van.length) router.refresh();
            return true;
        } catch { toast('Bewaren op dit toestel lukte niet.', 'error'); return false; } finally { setBezig(false); window.dispatchEvent(new Event(SEIN)); }
    }, [router, toast]);
    return { invoeren, bezig };
}

/** Wat er nog op dit toestel wacht. Probeert het vanzelf opnieuw zodra er weer verbinding is. */
export function WachtMelding() {
    const router = useRouter();
    const [rij, setRij] = useState<Wachtend[]>([]);
    const kijk = useCallback(() => setRij(lees(window.localStorage)), []);
    const nu = useCallback(async () => { const { gelukt } = await rondeStarten(); kijk(); if (gelukt) router.refresh(); }, [kijk, router]);
    useEffect(() => {
        const t = setTimeout(() => { if (lees(window.localStorage).length) void nu(); }, 0);
        window.addEventListener('online', nu); window.addEventListener(SEIN, kijk);
        return () => { clearTimeout(t); window.removeEventListener('online', nu); window.removeEventListener(SEIN, kijk); };
    }, [nu, kijk]);
    if (rij.length === 0) return null;
    const fout = rij.find((w) => w.fout);
    return (
        <Melding icoon={<WifiOff size={16} aria-hidden="true" />} actie={
            <span className="ch-knoppen">
                <Button size="sm" variant="ghost" onClick={nu}>Nu versturen</Button>
                {fout && <Button size="sm" variant="ghost" onClick={() => { gooiWeg(window.localStorage, fout.invoer.sleutel); kijk(); }}>Weggooien</Button>}
            </span>}>
            {fout ? `Niet verstuurd: ${fout.wat}. ${fout.fout}` : `${rij.length} ${rij.length === 1 ? 'invoer staat' : 'keer invoer staat'} nog op dit toestel.`}
        </Melding>
    );
}

export function NogNiet() {
    return <Werkblad maat="smal"><WerkbladKop titel="Chef" /><div className="wb-lijst"><Leeg titel="De chef staat nog niet aan" tekst="Zijn dossier wordt nog klaargezet. Je hoeft niets te doen." /></div></Werkblad>;
}
export function Uitvouw({ titel, children, open }: { titel: ReactNode; children: ReactNode; open?: boolean }) {
    const id = useId();
    return <details className="ch-stuk" open={open} aria-labelledby={id}><summary id={id} style={{ cursor: 'pointer', minHeight: 32 }}>{titel}</summary><div style={{ paddingTop: 10 }}>{children}</div></details>;
}
