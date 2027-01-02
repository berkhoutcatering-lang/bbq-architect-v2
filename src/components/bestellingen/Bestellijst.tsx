'use client';

/**
 * De bestellijst: wat klanten komen halen, vandaag en morgen open, later achter
 * een knop. Klaarzetten, meegeven en een ontbrekende tijd invullen doe je in de
 * rij zelf; een tik op de bestelling opent hem.
 *
 * Zonder database: de lijst en de drie handelingen komen van buiten
 * (BestellijstLive). Een handeling geeft een foutmelding terug, of null.
 */
import { useId, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Clock, ShoppingBag, TriangleAlert } from 'lucide-react';
import Button from '@/components/Button';
import { formatEur } from '@/lib/format';
import { kort, type Bestellijst as Lijst, type Bestelling } from '@/lib/bestellingen/bestellijst';
import { dagNaam } from '@/lib/planning/planning';
import { welkeStapNodig, type OphaalKeuze } from '@/lib/winkel/ophalen';
import s from './bestellijst.module.css';

/** Oude bestellingen afsluiten met de kassabon die er al is. */
const AFSLUITEN = '/verkoop/toonbank/afsluiten';

export interface BestelActies {
    /** Geeft terug wat er eerst nagekeken moet worden (allergieslot), of null als het gelukt is. */
    zetKlaar: (b: Bestelling, klaar: boolean, nagekeken?: boolean) => Promise<string[] | null>;
    /** Meegeven; geeft terug wat er alsnog gevraagd moet worden, of null als het klaar is. */
    geefMee: (b: Bestelling, keuze: OphaalKeuze) => Promise<OphaalKeuze | null>;
    zetTijd: (b: Bestelling, tijd: string | null) => Promise<boolean>;
}

function Tijd({ b, zet }: { b: Bestelling; zet: BestelActies['zetTijd'] }) {
    const [open, setOpen] = useState(false);
    const [tijd, setTijd] = useState('');
    const [bezig, setBezig] = useState(false);
    const id = useId();
    if (!b.tijdZelf) return <span className={b.tijd ? s.tijd : s.geentijd}>{b.tijd || (b.opgehaald ? '' : 'geen tijd')}</span>;
    const bewaar = async (nieuw: string | null) => {
        setBezig(true);
        try { if (await zet(b, nieuw)) setOpen(false); } finally { setBezig(false); }
    };
    return (
        <>
            <Button variant="ghost" className={b.tijd ? s.tijdknop : s.tijdleeg} aria-expanded={open} aria-controls={id}
                aria-label={b.tijd ? `Ophaaltijd ${b.tijd} wijzigen voor ${b.naam}` : `Ophaaltijd invullen voor ${b.naam}`}
                onClick={() => { setTijd(b.tijd.slice(0, 5)); setOpen(!open); }}>
                {b.tijd || <><Clock aria-hidden />Tijd</>}
            </Button>
            {open && (
                <form id={id} className={s.tijdvak} onSubmit={(e) => { e.preventDefault(); if (tijd) void bewaar(tijd); }}>
                    <label>Hoe laat haalt {b.naam} het op?<input type="time" required value={tijd} autoFocus onChange={(e) => setTijd(e.target.value)} /></label>
                    <Button type="submit" className={s.doe} loading={bezig} disabled={!tijd}>Bewaar</Button>
                    {b.tijd && <Button variant="ghost" className={s.stil} disabled={bezig} onClick={() => void bewaar(null)}>Tijd weghalen</Button>}
                    <Button variant="ghost" className={s.stil} disabled={bezig} onClick={() => setOpen(false)}>Annuleer</Button>
                </form>
            )}
        </>
    );
}

/** De stappen bij het meegeven: leeftijd, betalen, meegeven. Dezelfde volgorde als in de webshop. */
function Meegeven({ b, acties, eerder, dicht }: { b: Bestelling; acties: BestelActies; eerder?: boolean; dicht: () => void }) {
    const [keuze, setKeuze] = useState<OphaalKeuze>({});
    const [bezig, setBezig] = useState(false);
    const stap = welkeStapNodig(b.ophaal, keuze);
    const doe = async (k: OphaalKeuze) => {
        setBezig(true);
        try {
            const nog = await acties.geefMee(b, k);
            if (nog) setKeuze(nog); else dicht();
        } finally { setBezig(false); }
    };
    const verder = (k: OphaalKeuze) => { if (welkeStapNodig(b.ophaal, k) === 'ophalen') void doe(k); else setKeuze(k); };
    return (
        <div className={s.stap} role="group" aria-label={`${b.naam} meegeven`}>
            {stap === 'leeftijd' || stap === 'geweigerd' ? (
                <>
                    <span><b>18 jaar of ouder?</b> Kijk naar het identiteitsbewijs.</span>
                    <Button className={s.doe} disabled={bezig} onClick={() => verder({ ...keuze, leeftijd: 'vastgesteld' })}>Gezien</Button>
                    <Button variant="ghost" className={s.stil} disabled={bezig} onClick={() => void doe({ leeftijd: 'geweigerd' })}>Niet meegeven</Button>
                </>
            ) : stap === 'rest' ? (
                <>
                    <span><b>{formatEur(b.ophaal.rest_cents / 100)} betalen.</b> {eerder ? 'Al op de kassa aangeslagen? Kies dan niet Pin of Contant: dat telt dubbel.' : 'Reken je af op de kassa? Doe het daar, dan staat hij hier vanzelf op opgehaald.'}</span>
                    <Button className={s.doe} loading={bezig} onClick={() => verder({ ...keuze, restMethode: 'pin' })}>Pin</Button>
                    <Button className={s.doe} disabled={bezig} onClick={() => verder({ ...keuze, restMethode: 'contant' })}>Contant</Button>
                    {eerder && b.ophaal.betaalwijze === 'bij_afhalen' && <Link className={s.prijs} href={`${AFSLUITEN}?zoek=${encodeURIComponent(b.nummer)}`}>Staat al op een kassabon</Link>}
                </>
            ) : (
                <>
                    <span>{b.staatKlaar ? 'Alles is meegegeven?' : 'Nog niet alles stond klaar. Alles is meegegeven?'}</span>
                    <Button className={s.doe} loading={bezig} onClick={() => void doe(keuze)}>Ja, opgehaald</Button>
                </>
            )}
            <Button variant="ghost" className={s.stil} disabled={bezig} onClick={dicht}>Annuleer</Button>
        </div>
    );
}

/** Het allergieslot: pas klaar als iemand gekeken heeft. De server vraagt het ook zelf. */
function Nakijken({ b, punten, bezig, ja, dicht }: { b: Bestelling; punten: string[]; bezig: boolean; ja: () => void; dicht: () => void }) {
    return (
        <div className={s.stap} role="group" aria-label={`Allergie nakijken voor ${b.naam}`}>
            <span><b>Eerst nakijken:</b> {punten.join('; ')}. Kijk op het etiket van alles wat erin zit. We bewaren wie dit nakeek en wanneer.</span>
            <Button className={s.doe} loading={bezig} onClick={ja}>Nagekeken, zet klaar</Button>
            <Button variant="ghost" className={s.stil} disabled={bezig} onClick={dicht}>Annuleer</Button>
        </div>
    );
}

function Rij({ b, acties, eerder, vandaag }: { b: Bestelling; acties: BestelActies; eerder?: boolean; vandaag: string }) {
    const [bezig, setBezig] = useState(false);
    const [mee, setMee] = useState(false);
    const [alles, setAlles] = useState(false);
    const { tekst, rest } = kort(b.regels), id = useId();
    const [nakijken, setNakijken] = useState<string[] | null>(null);
    const zet = async (klaar: boolean, nagekeken = false) => { setBezig(true); try { setNakijken(await acties.zetKlaar(b, klaar, nagekeken)); } finally { setBezig(false); } };
    /* Een order met regels op twee dagen, een zending of een kassabestelling geef je niet hier mee. */
    const meegeven = !b.opgehaald && !b.viaKassa && !b.versturen && !b.meerDagen && b.dag <= vandaag && (b.staatKlaar || eerder);
    return (
        <li className={s.rij} data-weg={b.opgehaald || undefined} data-klaar={b.staatKlaar || undefined}>
            <Tijd b={b} zet={acties.zetTijd} />
            <Link href={b.href} className={s.tekst}>
                {rest > 0 && alles ? <ul id={id} className={s.wat}>{b.regels.map((r) => <li key={r.id}>{r.tekst}</li>)}</ul> : <b className={s.wat}>{tekst}</b>}
                <span className={s.wie}>
                    <span>{b.naam}{eerder && <> · {dagNaam(b.dag, vandaag)}</>}{b.meerDagen && ' · ook op een andere dag'}</span>
                    <span className={s.geld} data-open={b.geldOpen || undefined}>{b.geld}</span>
                </span>
                {b.letOp.length > 0 && <span className={s.letop}><TriangleAlert aria-hidden />{b.letOp.join(', ')}</span>}
                {b.wensen.length > 0 && <span className={s.klein}>{b.wensen.join(', ')}</span>}
                {b.opmerking && !b.opgehaald && (b.leesOpmerking
                    ? <span className={s.letop}><TriangleAlert aria-hidden />{b.opmerking}</span>
                    : <span className={`${s.klein} ${s.opmerking}`}>{b.opmerking}</span>)}
            </Link>
            {rest > 0 && (
                <Button variant="ghost" className={s.nog} aria-expanded={alles} aria-controls={alles ? id : undefined} aria-label={alles ? `Minder tonen van ${b.naam}` : `En nog ${rest} producten van ${b.naam} tonen`} onClick={() => setAlles(!alles)}>
                    {alles ? 'Minder' : `en nog ${rest}`}<ChevronDown aria-hidden data-open={alles || undefined} />
                </Button>
            )}
            <span className={s.knoppen}>
                {b.opgehaald ? <span className={s.stand}><Check aria-hidden />Opgehaald</span>
                    : b.viaKassa ? <span className={s.stand}>Via de kassa</span>
                    : (
                        <>
                            {!eerder && (b.staatKlaar
                                ? <Button variant="ghost" className={s.klaar} loading={bezig} aria-pressed="true" title="Tik om terug te zetten" onClick={() => void zet(false)} icon={<Check />}>Klaar</Button>
                                /* Goud is voor vandaag. Morgen en later mag, maar roept niet. */
                                : <Button variant={b.dag <= vandaag ? 'brand' : 'ghost'} className={b.dag <= vandaag ? s.doe : s.stil} loading={bezig} onClick={() => void zet(true)}>Zet klaar{b.klaar > 0 ? ` (${b.klaar}/${b.regels.length})` : ''}</Button>)}
                            {b.prijsNodig ? <Link href={b.href} className={s.prijs}>Vul prijs in</Link>
                                : meegeven && !mee && <Button variant="ghost" className={s.stil} onClick={() => setMee(true)}>Opgehaald</Button>}
                        </>
                    )}
            </span>
            {nakijken && !b.staatKlaar && <Nakijken b={b} punten={nakijken} bezig={bezig} ja={() => void zet(true, true)} dicht={() => setNakijken(null)} />}
            {mee && <Meegeven b={b} acties={acties} eerder={eerder} dicht={() => setMee(false)} />}
        </li>
    );
}

export interface BestellijstProps {
    /** null = nog aan het laden. */
    lijst: Lijst | null;
    vandaag: string;
    /** Het lezen lukte niet: dan staat er nooit "geen bestellingen". */
    fout?: boolean;
    /** Er zijn er meer dan er in één keer gelezen worden. */
    vol?: boolean;
    acties: BestelActies;
    opnieuw?: () => void;
    /** Donker voor het kantoor op de pc, licht voor Vandaag op de telefoon. */
    vorm: 'donker' | 'licht';
}

export default function Bestellijst({ lijst, vandaag, fout, vol, acties, opnieuw, vorm }: BestellijstProps) {
    const [later, setLater] = useState(false);
    const [eerder, setEerder] = useState(false);
    const dagen = lijst?.dagen.filter((d) => d.open || later) ?? [];
    return (
        <section className={`${s.lijst} ${vorm === 'donker' ? s.donker : s.licht}`} aria-label="Bestellingen">
            <div className={s.kop}><ShoppingBag aria-hidden /><h2>Bestellingen</h2><Link href="/verkoop/webshop" className={s.alle}>Alles</Link></div>
            {fout && (
                <div className={s.mist} role="alert">
                    <span>{lijst ? 'Verversen lukte niet. Dit is de laatste stand.' : 'De bestellingen konden niet geladen worden.'}</span>
                    {opnieuw && <Button variant="ghost" className={s.stil} onClick={opnieuw}>Probeer opnieuw</Button>}
                </div>
            )}
            {vol && <p className={s.mist} role="alert">Er zijn meer bestellingen dan hier passen. Kijk ook bij Alles.</p>}
            {!lijst && !fout && <p className={s.leeg}>Laden…</p>}
            {dagen.map((d) => (
                <div key={d.dag} className={s.dag}>
                    <h3 className={s.dagkop}><span>{dagNaam(d.dag, vandaag)}</span>{d.bestellingen.length > 0 && <small>{d.klaar} van {d.bestellingen.length} klaar</small>}</h3>
                    {d.bestellingen.length === 0 ? <p className={s.leeg}>Geen bestellingen.</p>
                        : <ul>{d.bestellingen.map((b) => <Rij key={b.sleutel} b={b} acties={acties} vandaag={vandaag} />)}</ul>}
                </div>
            ))}
            {lijst && lijst.later > 0 && (
                <Button variant="ghost" className={s.meer} aria-expanded={later} onClick={() => setLater(!later)}>
                    {later ? 'Later inklappen' : `Nog ${lijst.later} later`}<ChevronDown aria-hidden data-open={later || undefined} />
                </Button>
            )}
            {lijst && lijst.eerder.length > 0 && (
                <>
                    <Button variant="ghost" className={s.meer} aria-expanded={eerder} onClick={() => setEerder(!eerder)}>
                        {lijst.eerder.length} van afgelopen week niet afgevinkt<ChevronDown aria-hidden data-open={eerder || undefined} />
                    </Button>
                    {eerder && <ul>{lijst.eerder.map((b) => <Rij key={b.sleutel} b={b} acties={acties} eerder vandaag={vandaag} />)}</ul>}
                    {eerder && <Link href={AFSLUITEN} className={s.prijs}>Alle oude bestellingen die nog open staan</Link>}
                </>
            )}
        </section>
    );
}
