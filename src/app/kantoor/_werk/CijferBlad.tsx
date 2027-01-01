'use client';

/** Het weekrapport en de btw. Alleen beeld; er wordt hier niets ingediend of vastgezet. */
import Link from 'next/link';
import { Check, Clock } from 'lucide-react';
import { Lijst, Melding, Rij } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { BTW_SCHERM, dagMaand, type BtwStand } from '@/lib/kantoor/cijfers/btw';
import type { CijferStand } from '@/lib/kantoor/cijfers/laden';
import { verschilZin, verschovenZin, type Weekrapport } from '@/lib/kantoor/cijfers/rapport';
import { openKassadagZin } from '@/lib/toonbank/verkoopdag';
import s from './werk.module.css';

const euro = (cents: number) => formatEur(cents / 100);
const DAG = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long' });
const dagNaam = (dag: string) => { const t = DAG.format(new Date(`${dag}T12:00:00Z`)); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Eén kleur, elk bedrag staat erbij: de balk is de vergelijking, het getal is het antwoord. */
function Staven({ rijen }: { rijen: { naam: string; cents: number }[] }) {
    const top = Math.max(1, ...rijen.map((r) => r.cents));
    return <ul className={s.staven}>{rijen.map((r) => <li key={r.naam}><span>{r.naam}</span><i style={{ width: `${Math.max(0, r.cents) / top * 100}%` }} aria-hidden /><em>{r.cents ? euro(r.cents) : 'Geen omzet'}</em></li>)}</ul>;
}

export function WeekrapportKaart({ week: w }: { week: Weekrapport }) {
    return (
        <Lijst kop={`Week van ${dagMaand(w.van)} tot en met ${dagMaand(w.tot)}`}>
            <dl className={s.strook}>
                <div><dt>Omzet met btw</dt><dd>{euro(w.cents)}</dd><small>{verschilZin(w.cents, w.vorigeCents)}</small></div>
                {w.beste && <div><dt>Beste dag</dt><dd>{dagNaam(w.beste.dag)}</dd><small>{euro(w.beste.cents)}</small></div>}
                {w.perBonCents !== null && <div><dt>Gemiddeld per bon</dt><dd>{euro(w.perBonCents)}</dd><small>{w.bonnen} {w.bonnen === 1 ? 'bon' : 'bonnen'} in de winkel</small></div>}
            </dl>
            <div className={s.vakken}>
                <section><h3>Per dag</h3><Staven rijen={w.dagen.map((d) => ({ naam: dagNaam(d.dag), cents: d.cents }))} /></section>
                {w.best.length > 0 && <section><h3>Best verkocht</h3><Staven rijen={w.best} /></section>}
            </div>
            {verschovenZin(w) && <p className={s.klein}>{verschovenZin(w)}</p>}
            {(w.voorlopig || w.onlineCents > 0 || w.facturen.aantal > 0) && <p className={s.klein}>
                {w.voorlopig && 'Morgen is deze week helemaal af. '}
                {w.onlineCents > 0 && `${euro(w.onlineCents)} hiervan is vooraf online betaald. `}
                {w.facturen.aantal > 0 && (w.facturen.aantal === 1 ? `Daarnaast ging er 1 factuur van ${euro(w.facturen.cents)} de deur uit.` : `Daarnaast gingen er ${w.facturen.aantal} facturen de deur uit, samen ${euro(w.facturen.cents)}.`)}
                {w.facturen.bijKassabon > 0 && ` ${w.facturen.bijKassabon < w.facturen.aantal ? `Op ${w.facturen.bijKassabon} daarvan staat een kassabon` : w.facturen.aantal === 1 ? 'Er staat een kassabon op' : 'Op allemaal staat een kassabon'}: tel ${w.facturen.bijKassabon === 1 ? 'die' : 'ze'} niet nog eens op bij de kassa.`}
            </p>}
        </Lijst>
    );
}

const btwZin = (b: BtwStand) => b.fase === 'vastgezet' ? 'Vastgezet. Deze cijfers veranderen niet meer.'
    : b.fase === 'loopt' ? `Loopt tot en met ${dagMaand(b.tot)}. Het bedrag verandert dus nog.`
    : `${b.punten.length ? 'Het kwartaal is voorbij; dit moet je nog nakijken.' : 'Klaar om na te kijken.'} Uiterlijk ${dagMaand(b.deadline)} indienen${b.dagenOver >= 0 ? `, nog ${b.dagenOver} ${b.dagenOver === 1 ? 'dag' : 'dagen'}` : ''}.`;

export function BtwKaart({ btw: b }: { btw: BtwStand }) {
    return (
        <Lijst kop={`Btw ${b.naam}`} rechts={b.punten.length || undefined}>
            <dl className={s.strook}>
                <div><dt>{b.saldoCents >= 0 ? 'Te betalen' : 'Terug te krijgen'}{b.fase !== 'vastgezet' && ' tot nu toe'}</dt><dd>{euro(Math.abs(b.saldoCents))}</dd></div>
                <div><dt>Over je omzet</dt><dd>{euro(b.verschuldigdCents)}</dd></div>
                <div><dt>Terug van je inkoop</dt><dd>{euro(b.voorbelastingCents)}</dd></div>
            </dl>
            <p className={s.klein}>{btwZin(b)}</p>
            {b.punten.map((p) => <Rij key={p.id} titel={p.titel} sub={p.zin} href={p.href} pijl />)}
            {b.fase !== 'vastgezet' && !b.punten.length && <p className={s.gedaan}><Check aria-hidden />Er wacht niets meer op je.</p>}
            <div className={s.voet}><div className={s.knoppen}><Link href={BTW_SCHERM} className={`btn ${b.fase === 'klaarzetten' ? 'btn-brand' : 'btn-ghost'} ${s.knop} ${s.breed}`}>{b.fase === 'klaarzetten' ? 'Nakijken en vastzetten' : 'Bekijk de cijfers'}</Link></div></div>
            <p className={s.klein}>Indienen doe je zelf bij de Belastingdienst.</p>
        </Lijst>
    );
}

export default function CijferBlad({ cijfers, fout }: { cijfers: CijferStand | null; fout: boolean }) {
    if (!cijfers) return <p role="status">{fout ? 'De cijfers konden niet gelezen worden. Vernieuw de pagina om het nog eens te proberen.' : 'De cijfers worden opgeteld…'}</p>;
    /* Is de btw aan de beurt, dan staat die bovenaan. */
    const week = cijfers.week && <WeekrapportKaart key="week" week={cijfers.week} />, btw = cijfers.btw && <BtwKaart key="btw" btw={cijfers.btw} />;
    const open = cijfers.openKassadag && <Melding key="kassadag" icoon={<Clock size={15} aria-hidden />}>{openKassadagZin(cijfers.openKassadag)}</Melding>;
    return <div className={s.zijde}>{open}{cijfers.btw?.fase === 'klaarzetten' && cijfers.btw.dagenOver <= 14 ? [btw, week] : [week, btw]}</div>;
}
