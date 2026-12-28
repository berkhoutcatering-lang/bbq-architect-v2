'use client';

/**
 * Lade: hoe je bij deze leverancier bestelt. E-mailadres, telefoon, besteldagen
 * en levertijd. Een adres uit je eigen mail is een voorstel met de vindplaats
 * erbij: overnemen vult alleen het vak, bewaren doe je zelf.
 */
import { useEffect, useRef, useState } from 'react';
import '@/styles/menu-hub.css';
import Button from '@/components/Button';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import { DAGKORT, DAGLANG } from '@/lib/kantoor/bestellen/besteltijd';
import type { BladLeverancier } from '@/lib/kantoor/bestellen/blad';
import type { GevondenAdres } from '@/lib/kantoor/bestellen/gegevens';
import w from '../_werk/werk.module.css';
import s from './bestellen.module.css';

export interface BestelGegevens { leverancierId: number; email: string | null; telefoon: string | null; dagen: number[]; tijd: string | null; levertijd: number | null }
/** Geeft null als het gelukt is, anders wat er misging. */
export type BewaarGegevens = (g: BestelGegevens) => Promise<string | null>;
export type ZoekAdres = (leverancierId: number) => Promise<{ adressen: GevondenAdres[] } | { error: string }>;

interface Props { l: BladLeverancier; bewaar: BewaarGegevens; zoek?: ZoekAdres; onClose: () => void; /** Bewaren en meteen door naar de volgende die nog niet compleet is. */ volgende?: (() => void) | null }

export default function LeverancierLade({ l, bewaar, zoek, onClose, volgende }: Props) {
    const [email, setEmail] = useState(l.email ?? '');
    const [telefoon, setTelefoon] = useState(l.telefoon ?? '');
    const [dagen, setDagen] = useState(l.tijd?.dagen ?? []);
    const [tijd, setTijd] = useState(l.tijd?.tijd ?? '');
    const [levertijd, setLevertijd] = useState(l.levertijd === null ? '' : String(l.levertijd));
    const [gevonden, setGevonden] = useState<Awaited<ReturnType<ZoekAdres>> | null>(null);
    const [bezig, setBezig] = useState<'dicht' | 'volgende' | null>(null);
    const [fout, setFout] = useState<string | null>(null);
    const zoeker = useRef(zoek);

    useEffect(() => {
        let weg = false;
        if (l.email || !zoeker.current) return;
        zoeker.current(l.id).then((r) => { if (!weg) setGevonden(r); }).catch(() => { if (!weg) setGevonden({ error: 'Je mail kon niet doorzocht worden.' }); });
        return () => { weg = true; };
    }, [l.id, l.email]);

    const bewaren = async (daarna: 'dicht' | 'volgende') => {
        setBezig(daarna); setFout(null);
        const mis = await bewaar({ leverancierId: l.id, email: email.trim() || null, telefoon: telefoon.trim() || null, dagen, tijd: tijd || null, levertijd: levertijd.trim() === '' ? null : Number(levertijd) });
        setBezig(null);
        if (mis) { setFout(mis); return; }
        if (daarna === 'volgende' && volgende) volgende(); else onClose();
    };
    const zoekt = !l.email && zoek && !gevonden;
    return (
        <Drawer title={l.naam} onClose={onClose} width={500} footer={
            <div className={s.voet}>
                {volgende && <Button type="button" variant="ghost" loading={bezig === 'volgende'} disabled={bezig !== null} onClick={() => void bewaren('volgende')}>Bewaren en volgende</Button>}
                <Button type="submit" form="bestelgegevens" loading={bezig === 'dicht'} disabled={bezig !== null}>Bewaren</Button>
            </div>
        }>
            <form id="bestelgegevens" className={s.formulier} onSubmit={(e) => { e.preventDefault(); void bewaren('dicht'); }}>
                <p className={s.uitleg}>Weet je iets niet, laat het dan leeg. Het kantoor vult niets zelf in.</p>
                <div>
                    <label htmlFor="lev-email">E-mailadres voor bestellingen</label>
                    <input id="lev-email" className="kf-input" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
                    {zoekt && <p className={s.uitleg} role="status">Zoeken in je mail…</p>}
                    {gevonden && 'error' in gevonden && <p className={s.uitleg}>{gevonden.error}</p>}
                    {gevonden && 'adressen' in gevonden && (gevonden.adressen.length ? (
                        <div className={s.vondst}>
                            <strong>Gevonden in je mail. Klopt dit?</strong>
                            {gevonden.adressen.map((a) => (
                                <div key={a.email} className={s.adres}>
                                    <div><span>{a.email}</span><small>{a.vindplaats}</small></div>
                                    <Button type="button" variant="ghost" aria-label={`Neem ${a.email} over`} disabled={email === a.email} onClick={() => setEmail(a.email)}>{email === a.email ? 'Overgenomen' : 'Overnemen'}</Button>
                                </div>
                            ))}
                        </div>
                    ) : <p className={s.uitleg}>In je mail staat geen adres dat duidelijk van deze leverancier is.</p>)}
                </div>
                <div>
                    <label htmlFor="lev-tel">Telefoon</label>
                    <input id="lev-tel" className="kf-input" type="tel" autoComplete="off" value={telefoon} onChange={(e) => setTelefoon(e.target.value)} />
                </div>
                <div>
                    <span className={s.label} id="lev-dagen">Op welke dagen bestel je?</span>
                    <div className={w.dagen} role="group" aria-labelledby="lev-dagen">
                        {DAGKORT.map((k, i) => <Button key={k} type="button" variant="ghost" className={w.dagknop} aria-label={DAGLANG[i]} aria-pressed={dagen.includes(i + 1)} onClick={() => setDagen(dagen.includes(i + 1) ? dagen.filter((d) => d !== i + 1) : [...dagen, i + 1])}>{k}</Button>)}
                    </div>
                </div>
                <div className={s.naast}>
                    <div><label htmlFor="lev-tijd">Besteld voor</label><input id="lev-tijd" className="kf-input" type="time" value={tijd} onChange={(e) => setTijd(e.target.value)} /></div>
                    <div><label htmlFor="lev-levertijd">Komt na hoeveel dagen</label><input id="lev-levertijd" className="kf-input" type="number" inputMode="numeric" min={0} max={60} step={1} value={levertijd} onChange={(e) => setLevertijd(e.target.value)} /></div>
                </div>
                {fout && <p className={w.fout} role="alert">{fout}</p>}
            </form>
        </Drawer>
    );
}
