'use client';

/** Aanvragen met wat er al klaarligt, en de offertes die wachten. Alleen beeld; versturen doet Mathijs in de mail. */
import { useState } from 'react';
import Link from 'next/link';
import Button from '@/components/Button';
import { Leeg, Lijst, Rij } from '@/components/werkblad/Werkblad';
import type { Aanvraag } from '@/lib/kantoor/klant/aanvragen';
import type { KlantStand } from '@/lib/kantoor/kamerblad/laden';
import s from './werk.module.css';

/** Elke knop geeft null als het gelukt is, anders wat er misging. */
export interface KlantActies {
    zet: (leadId: number, status: 'verloren' | 'in_gesprek' | 'nieuw') => Promise<string | null>;
    offerte: (leadId: number) => void;
}

const STAND: Record<Aanvraag['stand'], { tekst: string; toon?: 'goed' | 'let'; knop?: string }> = {
    antwoord: { tekst: 'Antwoord ligt klaar', toon: 'goed', knop: 'Antwoord nalezen' },
    mail: { tekst: 'Nog geen antwoord', toon: 'let', knop: 'Mail openen' },
    vragen: { tekst: 'Bericht met vragen ligt klaar', toon: 'goed', knop: 'Bericht nalezen' },
    bellen: { tekst: 'Geen mailadres, bel even', toon: 'let' },
    niets: { tekst: 'Geen mailadres en geen telefoonnummer', toon: 'let' },
    beantwoord: { tekst: '' },
};
const enLijst = (w: string[]) => (w.length > 1 ? `${w.slice(0, -1).join(', ')} en ${w.at(-1)}` : w[0]);

function Kaart({ a, acties }: { a: Aanvraag; acties: KlantActies }) {
    const [weg, setWeg] = useState<'verloren' | 'in_gesprek' | null>(null);
    const [bezig, setBezig] = useState(false);
    const [fout, setFout] = useState<string | null>(null);
    const zet = async (status: 'verloren' | 'in_gesprek' | 'nieuw') => {
        setBezig(true);
        const f = await acties.zet(a.leadId!, status);
        setBezig(false); setFout(f);
        if (!f) setWeg(status === 'nieuw' ? null : status);
    };
    const stand = STAND[a.stand];
    if (weg) return (
        <div className={`${s.rij} ${s.naast}`}>
            <div className={s.tekst}><strong>{a.naam}</strong><p>{weg === 'verloren' ? 'Weggelegd, deze gaat niet door.' : 'Je hebt gebeld. Hij staat nu bij beantwoord.'}</p>{fout && <p className={s.fout}>{fout}</p>}</div>
            <div className={s.knoppen}><Button variant="ghost" className={s.knop} loading={bezig} onClick={() => zet(a.stand === 'beantwoord' ? 'in_gesprek' : 'nieuw')}>Terugzetten</Button></div>
        </div>
    );
    return (
        <article className={s.rij}>
            <div className={s.kop}><div className={s.tekst}><h3>{a.naam}</h3></div>{stand.tekst && <span className={s.toon} data-toon={stand.toon}>{stand.tekst}</span>}</div>
            <div className={s.tekst}>
                <p className={s.wat}>{a.wat}</p>
                {a.bericht && <p className={s.citaat}>{a.bericht}</p>}
                <p>{[`${a.sinds}.`, a.dag, a.prijs && `${a.prijs}.`, a.ontbreekt.length > 0 && `Nog niet bekend: ${enLijst(a.ontbreekt)}.`].filter(Boolean).join(' ')}</p>
                {fout && <p className={s.fout}>{fout}</p>}
            </div>
            <div className={s.knoppen}>
                {a.href && stand.knop && <Link href={a.href} className={`btn btn-ghost ${s.knop}`}>{stand.knop}</Link>}
                {a.stand === 'bellen' && <a href={`tel:${a.telefoon!.replace(/[^\d+]/g, '')}`} className={`btn btn-ghost ${s.knop}`}>Bel {a.telefoon}</a>}
                {a.stand === 'bellen' && a.leadId && <Button variant="ghost" className={s.knop} loading={bezig} onClick={() => zet('in_gesprek')}>Al gebeld</Button>}
                {a.leadId && <Button variant="ghost" className={s.knop} onClick={() => acties.offerte(a.leadId!)}>Offerte maken</Button>}
                {a.leadId && <Button variant="ghost" className={s.stil} disabled={bezig} onClick={() => zet('verloren')} aria-label={`Gaat niet door: ${a.naam}`}>Gaat niet door</Button>}
            </div>
        </article>
    );
}

export default function AanvraagBlad({ klant, fout, acties }: { klant: KlantStand | null; fout: boolean; acties: KlantActies }) {
    if (!klant) return <p role="status">{fout ? 'De aanvragen konden niet gelezen worden. Vernieuw de pagina om het nog eens te proberen.' : 'Laden…'}</p>;
    const wacht = klant.aanvragen.filter((a) => a.stand !== 'beantwoord'), gedaan = klant.aanvragen.filter((a) => a.stand === 'beantwoord');
    return (
        <div className={s.zijde}>
            <Lijst kop="Wacht op antwoord" rechts={wacht.length || undefined}>
                {wacht.map((a) => <Kaart key={a.id} a={a} acties={acties} />)}
                {!wacht.length && <Leeg titel="Iedereen heeft antwoord" tekst="Een nieuwe aanvraag komt hier vanzelf bij, met een antwoord dat je kunt nalezen." />}
                {klant.voorbij > 0 && <Rij titel={klant.voorbij === 1 ? '1 aanvraag was voor een dag die voorbij is' : `${klant.voorbij} aanvragen waren voor een dag die voorbij is`} sub="Leg ze weg als er niets meer van komt" href="/verkoop/leads" pijl />}
                {klant.aanmeldingen > 0 && <Rij titel={klant.aanmeldingen === 1 ? '1 aanmelding, geen aanvraag' : `${klant.aanmeldingen} aanmeldingen, geen aanvraag`} sub="Alleen een mailadres achtergelaten. Daar hoeft geen antwoord naartoe." href="/verkoop/leads" pijl />}
            </Lijst>
            {gedaan.length > 0 && <Lijst kop="Al beantwoord" rechts={gedaan.length}>{gedaan.map((a) => <Kaart key={a.id} a={a} acties={acties} />)}</Lijst>}
            {klant.offertes.length > 0 && <Lijst kop="Offertes" rechts={klant.offertes.length}>{klant.offertes.map((o) => <Rij key={o.id} titel={o.naam} sub={o.zin} href={o.href} pijl />)}</Lijst>}
        </div>
    );
}
