'use client';

/** De kamer Bestellen: wat het kantoor per leverancier voorstelt, wat onderweg is en op welke dag je waar bestelt. Alleen beeld. */
import { useState } from 'react';
import Link from 'next/link';
import Button from '@/components/Button';
import { Leeg, Lijst, Melding } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { DAGKORT, DAGLANG, besteltijdZin, sluitingZin } from '@/lib/kantoor/bestellen/besteltijd';
import type { Bestelblad as Blad, BladLeverancier, BladVoorstel } from '@/lib/kantoor/bestellen/blad';
import { langeDag } from '@/lib/kantoor/week/week';
import s from './werk.module.css';

export interface BesteltijdInvoer { leverancierId: number; dagen: number[]; tijd: string | null; levertijd: number | null }
/** Geeft null als het gelukt is, anders wat er misging. */
export type BewaarTijd = (i: BesteltijdInvoer) => Promise<string | null>;

const MAX = 8;
const PLEK = { keuken: 'Voor de keuken', winkel: 'Voor de winkel' } as const;
const zacht = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const tel = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

export function Voorstel({ v, vandaag }: { v: BladVoorstel; vandaag: string }) {
    return (
        <article className={s.rij}>
            <div className={s.kop}>
                <div className={s.tekst}><h3>{v.naam}</h3></div>
                {v.id !== null && <span className={s.moment} data-nu={v.sluiting?.dag === vandaag || undefined}>{v.sluiting ? sluitingZin(v.sluiting, vandaag) : 'Besteldag nog invullen'}</span>}
            </div>
            {v.lijsten.map((l) => (
                <div key={l.plek} className={s.zijde} style={{ gap: 8 }}>
                    <div className={s.tekst}><p>{PLEK[l.plek]}: {tel(l.regels.length, 'product', 'producten')}{l.totaalCents > 0 && <>, {formatEur(l.totaalCents / 100)} zonder btw</>}{l.zonderPrijs > 0 && <>, {l.zonderPrijs} zonder prijs</>}</p></div>
                    <ul className={s.regels}>
                        {l.regels.slice(0, MAX).map((r, i) => <li key={i}><span>{r.naam}</span><em>{r.hoeveel}</em></li>)}
                        {l.regels.length > MAX && <li><span>en nog {l.regels.length - MAX}</span></li>}
                    </ul>
                    <div className={s.knoppen}><Link href={l.href} className={`btn btn-brand ${s.knop} ${s.breed}`}>{v.id === null ? 'Leverancier kiezen' : 'Nakijken en bestellen'}</Link></div>
                </div>
            ))}
            {v.id !== null && !v.email && !v.telefoon && <div className={s.tekst}><p>Nog geen e-mailadres of telefoonnummer. <Link href="/leveranciers">Vul dat in bij Leveranciers</Link>.</p></div>}
        </article>
    );
}

function Besteldag({ l, bewaar }: { l: BladLeverancier; bewaar: BewaarTijd }) {
    const [open, setOpen] = useState(false);
    const [dagen, setDagen] = useState(l.tijd?.dagen ?? []);
    const [tijd, setTijd] = useState(l.tijd?.tijd ?? '');
    const [levertijd, setLevertijd] = useState(l.levertijd === null ? '' : String(l.levertijd));
    const [bezig, setBezig] = useState(false);
    const [fout, setFout] = useState<string | null>(null);

    const bewaren = async () => {
        setBezig(true); setFout(null);
        const mis = await bewaar({ leverancierId: l.id, dagen, tijd: tijd || null, levertijd: levertijd.trim() === '' ? null : Math.round(Number(levertijd)) });
        setBezig(false);
        if (mis) setFout(mis); else setOpen(false);
    };
    return (
        <div className={s.rij}>
            <div className={`${s.zijde} ${s.naast}`} style={{ gap: 8 }}>
                <div className={s.tekst}>
                    <strong>{l.naam}</strong>
                    <p>{l.tijd ? besteltijdZin(l.tijd) : 'Besteldag nog invullen'}{l.levertijd !== null && `. Komt ${l.levertijd === 0 ? 'dezelfde dag' : `na ${tel(l.levertijd, 'dag', 'dagen')}`}`}</p>
                </div>
                <div className={s.knoppen}><Button variant="ghost" className={s.knop} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Sluiten' : l.tijd ? 'Wijzigen' : 'Invullen'}</Button></div>
            </div>
            {open && <>
                <div className={s.dagen} role="group" aria-label={`Besteldagen ${l.naam}`}>
                    {DAGKORT.map((k, i) => <Button key={k} variant="ghost" className={s.dagknop} aria-label={DAGLANG[i]} aria-pressed={dagen.includes(i + 1)} onClick={() => setDagen(dagen.includes(i + 1) ? dagen.filter((d) => d !== i + 1) : [...dagen, i + 1])}>{k}</Button>)}
                </div>
                <div className={s.knoppen}>
                    <label className={s.veld}>Besteld voor <input type="time" value={tijd} onChange={(e) => setTijd(e.target.value)} /></label>
                    <label className={s.veld}>Komt na <input type="number" min={0} max={60} value={levertijd} onChange={(e) => setLevertijd(e.target.value)} /> dagen</label>
                </div>
                {fout && <p className={s.fout} role="alert">{fout}</p>}
                <div className={s.knoppen}><Button className={`${s.knop} ${s.breed}`} loading={bezig} onClick={() => void bewaren()}>Bewaren</Button></div>
            </>}
        </div>
    );
}

export default function Bestelblad({ blad, fout, vandaag, bewaar }: { blad: Blad | null; fout: boolean; vandaag: string; bewaar: BewaarTijd }) {
    const [alles, setAlles] = useState(false);
    if (!blad) return fout ? <Melding>Het bestelvoorstel kon niet gelezen worden. Ververs de pagina om het nog eens te proberen.</Melding> : <Lijst kop="Voorstellen"><p className={s.klein} role="status">Laden…</p></Lijst>;
    const vast = blad.leveranciers.filter((l) => l.vast), toon = alles || !vast.length ? blad.leveranciers : vast;
    const zonder = blad.winkelproducten - blad.metMinimum;
    return (
        <>
            {blad.ongekoppeld > 0 && <Melding actie={<Link href="/inkoop" className={`btn btn-ghost ${s.knop}`}>Bekijk ze bij Inkoop</Link>}>{tel(blad.ongekoppeld, 'ingrediënt is', 'ingrediënten zijn')} nog aan geen product gekoppeld. Wat je daarvoor nodig hebt, staat niet in deze voorstellen.</Melding>}
            <Lijst kop="Voorstellen" rechts={blad.voorstellen.length || undefined}>
                {blad.voorstellen.map((v) => <Voorstel key={v.id ?? 'geen'} v={v} vandaag={vandaag} />)}
                {blad.voorstellen.length === 0 && <Leeg titel="Niets voor te stellen" tekst={blad.ongekoppeld > 0 ? 'Van wat wel gekoppeld is, komt niets tekort.' : 'Er komt geen product onder zijn minimum en geen klus tekort.'} />}
                {zonder > 0 && <p className={s.klein}>{zonder === blad.winkelproducten ? `Geen van de ${zonder} winkelproducten heeft een minimum.` : `${zonder} van de ${blad.winkelproducten} winkelproducten hebben nog geen minimum.`} Daarvan weet het kantoor niet wanneer je moet bijbestellen. <Link href="/voorraad/winkel">Minimum invullen</Link></p>}
            </Lijst>
            {blad.onderweg.length > 0 && (
                <Lijst kop="Onderweg" rechts={blad.onderweg.length}>
                    {blad.onderweg.map((o) => (
                        <div key={o.id} className={s.rij}><div className={s.tekst}>
                            <strong>{o.naam}</strong>
                            <p>Besteld op {zacht(langeDag(o.verstuurd))}. {o.verwacht ? `Komt ${zacht(langeDag(o.verwacht))}, in de loop van de dag.` : 'Wanneer het komt is niet bekend: de levertijd is nog niet ingevuld.'}</p>
                        </div></div>
                    ))}
                </Lijst>
            )}
            <Lijst kop="Besteldagen" rechts={undefined}>
                {toon.map((l) => <Besteldag key={`${l.id}-${l.tijd?.dagen.join('')}-${l.tijd?.tijd}-${l.levertijd}`} l={l} bewaar={bewaar} />)}
                {toon.length === 0 && <Leeg titel="Nog geen leveranciers" tekst="Voeg ze toe bij Leveranciers." />}
                {toon.length < blad.leveranciers.length && <div className={s.voet}><Button variant="ghost" className={s.knop} onClick={() => setAlles(true)}>Toon alle {blad.leveranciers.length} leveranciers</Button></div>}
            </Lijst>
        </>
    );
}
