'use client';
/** Kies zelf de kassabon waarop deze bestelling al is afgerekend. Er wordt nooit vanzelf een bon gekozen. */
import { useEffect, useRef, useState } from 'react';
import Button from '@/components/Button';
import type { Kandidaat } from '@/lib/winkel/bonKoppelen';
import { euro } from '@/lib/winkel/ophalen';
import s from './afsluiten.module.css';

type Uitkomst<T> = { data: T } | { error: string };
interface Props {
    naam: string; nummer: string; open: number;
    kassabon: { nummer: string; dag: string; natellen: string[] } | null;
    zoek: (nummer: string) => Promise<Uitkomst<Kandidaat[]>>;
    koppel: (bon: string) => Promise<Uitkomst<string>>;
    los: () => Promise<Uitkomst<string>>;
    /** Gelukt: de melding hoort buiten deze kaart, want de bestelling kan nu uit de lijst vallen. */
    klaar: (tekst: string) => void;
}
const wanneer = (iso: string) => new Date(iso).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function KassabonKoppelen({ naam, nummer, open, kassabon, zoek, koppel, los, klaar }: Props) {
    const [uit, toon] = useState(false);
    const [lijst, zet] = useState<Kandidaat[] | null>(null);
    const [alle, toonAlle] = useState(false);
    const [invoer, vraag] = useState('');
    const [gekozen, kies] = useState<Kandidaat | null>(null);
    const [bezig, wacht] = useState(false);
    const [melding, meld] = useState<string | null>(null);
    const slot = useRef(false), beurt = useRef(0), bevestig = useRef<HTMLDivElement>(null);
    useEffect(() => { if (gekozen) bevestig.current?.focus(); }, [gekozen]);

    async function laad(bonnummer = '') {
        const ik = ++beurt.current;
        zet(null); kies(null); meld(null);
        const r = await zoek(bonnummer).catch(() => ({ error: 'De kassabonnen zijn niet te laden. Probeer het opnieuw.' }));
        if (ik !== beurt.current) return;
        if ('error' in r) { zet([]); meld(r.error); return; }
        zet(r.data); toonAlle(!!bonnummer || !r.data.some((k) => k.zelfde));
    }
    async function doe(actie: () => Promise<Uitkomst<string>>) {
        if (slot.current) return;
        slot.current = true; wacht(true);
        try {
            const r = await actie().catch(() => ({ error: 'Geen bevestiging ontvangen. Ververs en kijk of de bestelling al gekoppeld is.' }));
            kies(null);
            if ('error' in r) meld(r.error);
            else { meld(null); toon(false); klaar(r.data); }
        } finally { slot.current = false; wacht(false); }
    }
    const zelfde = lijst?.filter((k) => k.zelfde) ?? [], zichtbaar = alle ? lijst ?? [] : zelfde;

    return <section className={s.koppel} aria-label={'Kassabon bij ' + nummer}>
        {melding && <p role="alert">{melding}</p>}
        {kassabon ? <>
            {!!kassabon.natellen.length && <p>Voorraad niet aangepast. Tel na: {kassabon.natellen.join(', ')}.</p>}
            {uit ? <div className={s.balk}><span>{nummer} weer openzetten?</span>
                <Button loading={bezig} onClick={() => void doe(los)}>Ja, maak los</Button>
                <Button variant="ghost" disabled={bezig} onClick={() => toon(false)}>Annuleer</Button></div>
                : <div><Button variant="ghost" onClick={() => toon(true)}>Kassabon losmaken</Button></div>}
        </> : !uit ? <div><Button variant="brand" onClick={() => { toon(true); void laad(); }}>Kassabon koppelen</Button></div> : <>
            <div className={s.balk}><strong>Welke kassabon hoort bij {euro(open)} van {naam}?</strong>
                <Button variant="ghost" disabled={bezig} onClick={() => { toon(false); kies(null); meld(null); }}>Annuleer</Button></div>
            {lijst === null ? <p role="status">Kassabonnen zoeken…</p> : <>
                {!melding && <p>{zelfde.length === 0 ? `Geen bon met precies ${euro(open)}. Hieronder staan bonnen die groot genoeg zijn.`
                    : zelfde.length === 1 ? 'Eén bon heeft precies dit bedrag. Kijk of de dag en de producten kloppen.'
                    : `${zelfde.length} bonnen hebben precies dit bedrag. Kijk naar de dag, de tijd en de producten.`} Weet je het niet zeker, laat de bestelling dan open.</p>}
                <ul className={s.bonnen}>{zichtbaar.map((k) => <li key={k.bon_id} aria-current={gekozen?.bon_id === k.bon_id || undefined}>
                    <div><strong>{wanneer(k.gebeurd_at)} · {euro(k.omzet_cents)}</strong>{k.zelfde && <b className={s.zelfde}>zelfde bedrag</b>}
                        <div>Bon {k.bonnummer} · {k.betaald}{k.ruimte_cents !== k.omzet_cents && ` · nog ${euro(k.ruimte_cents)} vrij`}</div>
                        <div>{k.regels.map((r) => `${r.naam} ${euro(r.bedrag_cents)}`).join(', ')}</div></div>
                    {gekozen?.bon_id === k.bon_id
                        ? <div ref={bevestig} tabIndex={-1} role="group" aria-label={'Bon ' + k.bonnummer + ' bevestigen'} className={s.zeker}>
                            <span>{nummer} afsluiten met deze bon? Er komt geen omzet bij en de voorraad verandert niet.</span>
                            <Button variant="brand" loading={bezig} onClick={() => void doe(() => koppel(k.bon_id))}>Ja, koppel</Button>
                            <Button variant="ghost" disabled={bezig} onClick={() => kies(null)}>Nee</Button></div>
                        : <Button variant="ghost" disabled={bezig} aria-label={'Kies bon ' + k.bonnummer} onClick={() => kies(k)}>Kies</Button>}
                </li>)}</ul>
                {!alle && lijst.length > zelfde.length && <div><Button variant="ghost" onClick={() => toonAlle(true)}>Andere bonnen ({lijst.length - zelfde.length})</Button></div>}
                <form className={s.balk} onSubmit={(e) => { e.preventDefault(); void laad(invoer.trim()); }}>
                    <input type="search" aria-label="Zoek op bonnummer" placeholder="Bonnummer" value={invoer} onChange={(e) => vraag(e.target.value)} />
                    <Button type="submit" variant="ghost" disabled={bezig}>Zoek bon</Button>
                </form>
            </>}
        </>}
    </section>;
}
