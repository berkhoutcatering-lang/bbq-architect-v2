'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import Button from '@/components/Button';
import { formatEur } from '@/lib/format';
import type { Uit } from './actions';
import type { BesluitRegel, DossierBesluiten, Kaart, Lijst, Schapkaartje } from './laad';
import { OpHetSchap, Schap, SchapKaart, type SchapActies, type Schapdeel } from './Schap';
import { leesTikken, type Tikken } from './schapvelden';
import s from './besluiten.module.css';

type Actie = (invoer: unknown) => Promise<Uit>;
export type Acties = Record<'kiesLeverancier' | 'isAndere' | 'hoortBij' | 'isDubbel' | 'bewaarFactuurnummers' | 'beslis' | 'allesGoed' | 'zetKlaar' | 'wasAlIngevoerd' | 'vulFactuurIn' | 'leverancierTerug' | 'tochNiet' | 'opnieuwLezen', Actie> & SchapActies;
type Doe = (actie: Actie, invoer: unknown) => void;

const STAND: Record<Kaart['stand'], string> = {
    klopt: 'Telt op', klopt_niet: 'Telt niet op', niet_gelezen: 'Niet gelezen', fout: 'Mislukt', bezig: 'Wacht op lezen', dubbel: 'Stond er al',
};
const datum = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });

function Nummerlijst({ n }: { n: Kaart['nummers'] }) {
    return (
        <dl className={s.nummers}>
            {n.kvk && <><dt>KvK</dt><dd>{n.kvk}</dd></>}
            {n.btw && <><dt>Btw-nummer</dt><dd>{n.btw}</dd></>}
            {n.iban && <><dt>Rekening</dt><dd>{n.iban}</dd></>}
        </dl>
    );
}

function Invullen({ k, bezig, doe, acties }: { k: Kaart; bezig: boolean; doe: Doe; acties: Acties }) {
    const [w, setW] = useState<Record<string, string>>({});
    const ingevuld = Object.entries(w).filter(([, x]) => x.trim());
    return (
        <form className={s.vraag} onSubmit={(e) => { e.preventDefault(); doe(acties.vulFactuurIn, { ketenId: k.id, antwoorden: ingevuld.map(([veld, waarde]) => ({ veld, waarde })) }); }}>
            <p className={s.vraagtekst}>{k.vraagjes.length === 1 ? 'Dit kon ik niet lezen. Wat staat er?' : 'Dit kon ik niet lezen. Vul in wat er staat.'}</p>
            {k.vraagjes.map((v) => (
                <label key={v.veld} className={s.veld}>{v.tekst}
                    <input type="text" inputMode="decimal" maxLength={20} placeholder={v.soort === 'bedrag' ? '12,50' : v.soort === 'btw' ? '21' : ''} value={w[v.veld] ?? ''} onChange={(e) => setW({ ...w, [v.veld]: e.target.value })} />
                </label>
            ))}
            <p className={s.klein}>Weet je het niet? Laat het leeg.</p>
            <Button type="submit" disabled={bezig || !ingevuld.length}>Bewaar en reken na</Button>
        </form>
    );
}

/** Terugdraaien vraagt eerst nog een ja: er kan een telling mee vervallen. */
function Terug({ k, bezig, doe, acties }: { k: Kaart; bezig: boolean; doe: Doe; acties: Acties }) {
    const [zeker, setZeker] = useState(false);
    if (!zeker) return <Button type="button" variant="ghost" disabled={bezig} onClick={() => setZeker(true)}>{k.hoortBij ? 'Hoort er toch niet bij' : 'Verkeerde leverancier'}</Button>;
    return (
        <div className={s.vraag}>
            <p className={s.vraagtekst}>{k.hoortBij ? 'Deze factuur losmaken?' : `Is deze factuur niet van ${k.leverancier}?`}</p>
            <p className={s.klein}>Daarna kies je opnieuw van wie hij is.{k.telling ? ' De telling van deze levering vervalt en moet opnieuw.' : ''} De voorraad verandert niet.</p>
            <div className={s.knoppen}>
                <Button type="button" disabled={bezig} onClick={() => doe(acties.leverancierTerug, { dossierId: k.dossierId })}>Ja, draai terug</Button>
                <Button type="button" variant="ghost" onClick={() => setZeker(false)}>Laat zo</Button>
            </div>
        </div>
    );
}

function Factuur({ k, leveranciers, bezig, doe, acties }: { k: Kaart; leveranciers: Lijst['leveranciers']; bezig: boolean; doe: Doe; acties: Acties }) {
    const [lev, setLev] = useState(k.voorstel ? String(k.voorstel) : '');
    const heeftNummers = Boolean(k.nummers.kvk || k.nummers.btw || k.nummers.iban);
    return (
        <li className={s.kaart}>
            <div className={s.rij}>
                <h3 className={s.naam}>{k.leverancier ?? k.afzender}</h3>
                {k.totaalCents !== null && <strong>{formatEur(k.totaalCents / 100)}</strong>}
            </div>
            <p className={s.klein}>
                {[k.credit ? 'Creditfactuur' : 'Factuur', k.factuurnummer, k.datum && datum(k.datum)].filter(Boolean).join(' · ')}
                {' · '}<span className={k.stand === 'klopt' ? s.goed : k.stand === 'bezig' || k.stand === 'dubbel' ? undefined : s.letop}>{STAND[k.stand]}</span>
            </p>
            {k.punten.map((p) => <p key={p} className={s.letop}>{p}</p>)}
            <a className={s.papier} href={`/api/kantoor/factuur/${k.id}`} target="_blank" rel="noreferrer">Bekijk de factuur</a>
            {k.stand === 'dubbel' && <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(acties.tochNiet, { ketenId: k.id })}>Toch niet dubbel</Button>}
            {k.magOpnieuw && <div className={s.vraag}>
                <p className={s.klein}>Was het een storing? Dan leest het kantoor hem de volgende ochtend nog een keer. Dat kost hooguit een paar cent.</p>
                <Button type="button" disabled={bezig} onClick={() => doe(acties.opnieuwLezen, { ketenId: k.id })}>Opnieuw lezen</Button>
            </div>}
            {k.hoortBij && k.vraag === null && <p className={s.klein}>Hoort bij een levering die er al is. Deze factuur wordt niet nog eens geteld.</p>}
            {k.vraag === null && k.vraagjes.length > 0 && <Invullen k={k} bezig={bezig} doe={doe} acties={acties} />}

            {k.vraag === 'leverancier' && (
                <div className={s.vraag}>
                    <p className={s.vraagtekst}>Van welke leverancier is deze factuur?</p>
                    {k.teruggedraaid && <p className={s.klein}>Je hebt de vorige keuze teruggedraaid.</p>}
                    {k.vraagtekst && <>
                        <p className={s.letop}>Een factuur met dit nummer van de gekozen leverancier staat er al. Is dit dezelfde?</p>
                        <Button type="button" disabled={bezig} onClick={() => doe(acties.isDubbel, { ketenId: k.id })}>Ja, dubbel</Button>
                        <p className={s.klein}>Nee? Kies dan hieronder de goede leverancier.</p>
                    </>}
                    <p className={s.klein}>Afzender van de mail: {k.afzender}</p>
                    {heeftNummers && <Nummerlijst n={k.nummers} />}
                    {k.voorstel !== null && <p className={s.klein}>{leveranciers.find((l) => l.id === k.voorstel)?.naam} staat op het papier en al in je lijst, maar nog zonder nummers. Klopt dat? Dan herken ik hem daarna aan zijn nummers.</p>}
                    <label className={s.veld}>Leverancier
                        <select value={lev} onChange={(e) => setLev(e.target.value)}>
                            <option value="">Kies…</option>
                            {leveranciers.map((l) => <option key={l.id} value={l.id}>{l.naam}</option>)}
                        </select>
                    </label>
                    <Button type="button" variant="brand" disabled={!lev || bezig} onClick={() => doe(acties.kiesLeverancier, { dossierId: k.dossierId, leverancierId: Number(lev) })}>Dit is de leverancier</Button>
                </div>
            )}

            {k.vraag === 'dubbel' && (
                <div className={s.vraag}>
                    {k.keuzes.map((v) => (
                        <div key={v.dossier} className={s.keuze}>
                            <p className={s.vraagtekst}>{v.vraag.charAt(0).toUpperCase() + v.vraag.slice(1)}</p>
                            <div className={s.knoppen}>
                                {v.zelfdeFactuur
                                    ? <Button type="button" disabled={bezig} onClick={() => doe(acties.isDubbel, { ketenId: k.id })}>Ja, dezelfde factuur</Button>
                                    : <Button type="button" disabled={bezig} onClick={() => doe(acties.hoortBij, { ketenId: k.id, dossierId: k.dossierId, levering: v.dossier })}>Ja, dezelfde levering</Button>}
                                <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(acties.isAndere, { dossierId: k.dossierId, van: [v.dossier] })}>Nee, een andere</Button>
                            </div>
                        </div>
                    ))}
                    {k.keuzes.length === 0 && <>
                        <p className={s.vraagtekst}>De vraag bij deze factuur is vervallen.</p>
                        <Button type="button" disabled={bezig} onClick={() => doe(acties.isAndere, { dossierId: k.dossierId, van: [] })}>Ga verder</Button>
                    </>}
                </div>
            )}

            {k.vraag === null && k.nieuweNummers && (
                <div className={s.vraag}>
                    <p className={s.vraagtekst}>Horen deze nummers bij {k.leverancier}?</p>
                    {k.zelfToegevoegd && <p className={s.klein}>{k.leverancier} stond nog niet in je leverancierslijst. De naam staat op de factuur, dus ik heb hem toegevoegd.</p>}
                    <Nummerlijst n={k.nieuweNummers} />
                    <p className={s.klein}>Vergelijk het rekeningnummer met een eerdere betaling. Daarna herken ik deze leverancier vanzelf.</p>
                    <Button type="button" disabled={bezig} onClick={() => doe(acties.bewaarFactuurnummers, { ketenId: k.id })}>Ja, bewaar</Button>
                </div>
            )}

            {k.telling ? <>
                    {k.waarom.length > 0 && <div className={s.letop}>
                        {!k.alleenGekeken && <p>Alles is geteld, maar nog niet geboekt.</p>}
                        {k.waarom.map((w) => <p key={w}>{w}</p>)}
                    </div>}
                    {k.alleenGekeken && k.zelfNa?.map((i) => <Button key={i.id} type="button" disabled={bezig} onClick={() => doe(acties.hoortBij, { ketenId: k.id, dossierId: k.dossierId, levering: i.id })}>{i.tekst}</Button>)}
                    {k.alleenGekeken && <Link className={s.link} href="/voorraad/ontvangst">Zelf invoeren</Link>}
                    <Link className={s.link} href={`/m/uitpakken/${k.telling}`}>{k.tellingStand === 'geboekt' ? 'Geboekt. Bekijk de levering' : 'Naar het uitpakken'}</Link>
                </> : k.alIngevoerd ? <>
                    {k.alBesteld ? <p className={s.klein}>Deze levering zette je zelf al bij je voorraad. De factuur telt niet nog eens mee.</p>
                        : <Link className={s.link} href={`/voorraad/ontvangst/${k.alIngevoerd}`}>Zelf al ingevoerd. Bekijk de ontvangst</Link>}
                    <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(acties.tochNiet, { ketenId: k.id })}>Toch een andere levering</Button>
                </>
                : k.magKlaar ? <>
                    {k.stand === 'klopt_niet' && <p className={s.klein}>De factuur telt nog niet op, maar je kunt de levering gewoon tellen.</p>}
                    <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(acties.zetKlaar, { ketenId: k.id })}>Zet klaar om te tellen</Button>
                </> : k.zelfInvoeren && <>
                    <p className={s.klein}>Hoort hier een levering bij? Voer die dan zelf in. Je hoeft niet op de factuur te wachten.</p>
                    <Link className={s.link} href="/voorraad/ontvangst">Zelf invoeren</Link>
                </>}

            {k.regels.length > 0 && (
                <details>
                    <summary>{k.regels.length} {k.regels.length === 1 ? 'regel' : 'regels'}</summary>
                    <ul className={s.regels}>
                        {k.regels.map((r, i) => <li key={i}><span>{[r.aantal, r.eenheid].filter((x) => x !== null).join(' ')} {r.omschrijving}</span><span>{r.totaalCents === null ? '?' : formatEur(r.totaalCents / 100)}</span></li>)}
                    </ul>
                </details>
            )}
            {k.magTerug && <Terug k={k} bezig={bezig} doe={doe} acties={acties} />}
        </li>
    );
}

/** Wat de teller leest als er meer geteld is dan er op de factuur staat. */
const TE_VEEL = 'Er is meer geteld dan op de factuur staat. Tel alleen wat op de factuur staat en zet de rest apart.';

function Besluit({ b, bezig, doe, acties }: { b: BesluitRegel; bezig: boolean; doe: Doe; acties: Acties }) {
    const [reden, setReden] = useState('');
    const [nee, setNee] = useState(false);
    const kies = (keuze: string, waarom = reden) => doe(acties.beslis, { id: b.id, versie: b.versie, keuze, reden: waarom });
    return (
        <div className={s.keuze}>
            <p className={s.vraagtekst}>{b.vraag}</p>
            {b.waarschuwing && <p className={s.letop}>{b.waarschuwing}</p>}
            {b.zelfAantal && <p>Het aantal op de factuur vulde je zelf in. <Link className={s.link} href={`/m/uitpakken/${b.zelfAantal}`}>Klopt het niet? Verbeter het eerst</Link></p>}
            {!nee && <div className={s.knoppen}>
                {b.teVeel ? <Button type="button" disabled={bezig} onClick={() => kies('terugsturen', TE_VEEL)}>Opnieuw laten tellen</Button>
                    : <Button type="button" disabled={bezig} onClick={() => kies('goedkeuren')}>Goed</Button>}
                <Button type="button" variant="ghost" disabled={bezig} onClick={() => setNee(true)}>Niet goed</Button>
            </div>}
            {nee && <>
                <label className={s.veld}>Waarom niet?<textarea rows={2} maxLength={500} value={reden} onChange={(e) => setReden(e.target.value)} /></label>
                <p className={s.klein}>Bij Opnieuw laten doen leest de teller dit bij de regel.</p>
                <div className={s.knoppen}>
                    <Button type="button" disabled={bezig || !reden.trim()} onClick={() => kies('terugsturen')}>Opnieuw laten doen</Button>
                    <Button type="button" variant="ghost" disabled={bezig || !reden.trim()} onClick={() => kies('afwijzen')}>Afwijzen</Button>
                </div>
                <Button type="button" variant="ghost" onClick={() => setNee(false)}>Terug</Button>
            </>}
        </div>
    );
}

/** De verschillen van één levering. Ligt het schap van dezelfde levering er ook, dan staat dat eronder: samen één kaart. */
function Dossier({ d, bezig, doe, acties, schap, alles }: { d: DossierBesluiten; bezig: boolean; doe: Doe; acties: Acties; schap: Schapdeel | null; alles: (d: DossierBesluiten) => void }) {
    const samen = schap !== null && d.ineens.some((i) => i.besluitId === schap.x.besluitId);
    /* "Zoals voorgesteld" gaat niet over wat hij net zelf intikte. */
    const getikt = samen ? leesTikken(schap.x.voorstel.regels, schap.tikken) : null;
    const aangepast = getikt !== null && (getikt.wijzigingen.length > 0 || getikt.fout || schap?.kijk !== null);
    const knop = d.ineens.length > 1 && !aangepast && <Button type="button" variant="brand" disabled={bezig} onClick={() => alles(d)}>
        Alles zoals voorgesteld ({d.ineens.length})
    </Button>;
    return (
        <li className={s.kaart}>
            <h3 className={s.naam}>{d.titel}</h3>
            {schap && <h4 className={s.deel}>1. De telling</h4>}
            <div className={s.vraag}>{d.besluiten.map((b) => <Besluit key={`${b.id}-${b.versie}`} b={b} bezig={bezig} doe={doe} acties={acties} />)}</div>
            {!samen && knop}
            {schap && <>
                <h4 className={s.deel}>2. Naar het schap</h4>
                <Schap {...schap} inLevering={samen && !aangepast} />
                {samen && knop && <div className={s.vraag}>{knop}<p className={s.klein}>Eén ja voor de telling en het schap samen.</p></div>}
                {aangepast && <p className={s.klein}>Je hebt bij het schap iets aangepast. Zeg daar apart ja, en bij de telling ook.</p>}
            </>}
        </li>
    );
}

export default function Besluiten({ lijst, acties }: { lijst: Lijst; acties: Acties }) {
    const [bezig, start] = useTransition();
    const [uit, setUit] = useState<Uit | null>(null);
    const doe: Doe = (actie, invoer) => start(async () => {
        setUit(null);
        try {
            const u = await actie(invoer);
            setUit(u);
            if ('vraag' in u) window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch { setUit({ fout: 'Geen verbinding. Ververs de lijst en kijk of het gedaan is.' }); }
    });
    /* Wat hij bij het schap intikte, per kaart in precies die versie. Een nieuwe versie begint dus weer leeg. */
    const [tikken, setTikken] = useState<Record<string, Tikken>>({});
    const [kijk, setKijk] = useState<{ dossierId: string; tekst: string } | null>(null);
    /* Hier zei hij net ja op: dan staat wat er klaarligt bovenaan en open. */
    const [net, setNet] = useState<string | null>(null);
    const sleutel = (x: Schapkaartje) => `${x.besluitId}-${x.versie}`;
    const doeSchap: Schapdeel['doe'] = (x, wat, extra) => start(async () => {
        setUit(null); setKijk(null);
        try {
            const u = await acties[wat]({ besluitId: x.besluitId, versie: x.versie, ...extra });
            if ('fout' in u) { setUit(u); return; }
            setTikken((t) => ({ ...t, [sleutel(x)]: {} }));
            if ('kijk' in u) { setKijk({ dossierId: x.dossierId, tekst: u.kijk }); return; }
            setUit(u);
            if (wat === 'jaSchap') { setNet(x.dossierId); window.scrollTo({ top: 0, behavior: 'smooth' }); }
        } catch { setUit({ fout: 'Geen verbinding. Ververs de lijst en kijk of het gedaan is.' }); }
    });
    const alles = (d: DossierBesluiten) => { setKijk(null); setNet(d.dossierId); doe(acties.allesGoed, d.ineens.map((i) => ({ id: i.besluitId, versie: i.versie }))); };
    const voorJou = lijst.kaarten.filter((k) => k.vraag !== null || k.nieuweNummers !== null || k.vraagjes.length > 0 || k.afmaken);
    const rest = lijst.kaarten.filter((k) => !voorJou.includes(k));
    const deel = { bezig, doe, acties };
    const schap = lijst.schap ?? [], opSchap = lijst.opSchap ?? [];
    const schapdeel = (x: Schapkaartje): Schapdeel => ({ x, bezig, acties, doe: doeSchap, net: x.dossierId === net, kijk: kijk?.dossierId === x.dossierId ? kijk.tekst : null,
        tikken: tikken[sleutel(x)] ?? {}, zetTikken: (t) => setTikken((alle) => ({ ...alle, [sleutel(x)]: t })) });
    /* Het schap staat bij de verschillen van dezelfde levering. Dat is samen één ding, net als op de voordeur. */
    /* Wat na zijn ja bleef liggen, of wat het kantoor niet meer op de kassa zet, kan ook alleen hij verder brengen. Dus dat telt mee. */
    const looptNog = (x: Schapkaartje) => x.stand === 'goedgekeurd' && (!x.geboekt || x.boektZelf);
    const vragen = schap.filter((x) => !looptNog(x)), los = vragen.filter((x) => !lijst.besluiten.some((d) => d.dossierId === x.dossierId));
    const loopt = schap.filter(looptNog), klaar = opSchap.find((x) => x.dossierId === net), eerder = opSchap.filter((x) => x !== klaar);
    const n = voorJou.length + lijst.besluiten.length + los.length;
    return (
        <main className={s.pagina} aria-busy={bezig}>
            <h1 className={s.titel}>Besluiten</h1>
            <p className={s.klein}>{n === 0 ? 'Er wacht niets op jou.' : n === 1 ? 'Er wacht 1 ding op jou.' : `Er wachten ${n} dingen op jou.`} {lijst.echt ? 'Geboekt wordt er alleen na het tellen. Bij een verschil pas na jouw akkoord.' : 'Het kantoor kijkt alleen mee: de voorraad verandert hier niet.'}</p>
            <div aria-live="polite" className={s.melding}>{uit && ('fout' in uit ? <p className={s.fout}>{uit.fout}</p> : 'ok' in uit ? <p className={s.gelukt}>{uit.ok}</p> : <div className={s.kaart}>
                <p className={s.vraagtekst}>{uit.vraag}</p>
                <p className={s.klein}>Zo ja, dan zet ik de factuur niet nog eens klaar. Anders telt dezelfde doos dubbel.</p>
                {!uit.bestelling && <Link className={s.link} href={`/voorraad/ontvangst/${uit.invoerId}`}>Bekijk die ontvangst</Link>}
                <Button type="button" disabled={bezig} onClick={() => doe(acties.wasAlIngevoerd, { ketenId: uit.ketenId, invoerId: uit.invoerId })}>Ja, dezelfde levering</Button>
                <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(acties.zetKlaar, { ketenId: uit.ketenId, apart: uit.invoerId })}>Nee, zet klaar om te tellen</Button>
            </div>)}</div>
            {klaar && <ul className={s.lijst}><OpHetSchap key={klaar.dossierId} x={klaar} haal={acties.schapstukken} net /></ul>}
            {n > 0 && <ul className={s.lijst}>
                {lijst.besluiten.map((d) => { const x = vragen.find((v) => v.dossierId === d.dossierId); return <Dossier key={d.dossierId} d={d} {...deel} alles={alles} schap={x ? schapdeel(x) : null} />; })}
                {los.map((x) => <SchapKaart key={x.dossierId} {...schapdeel(x)} />)}
                {voorJou.map((k) => <Factuur key={k.id} k={k} leveranciers={lijst.leveranciers} {...deel} />)}
            </ul>}
            {loopt.length > 0 && <section className={s.blok}>
                <h2 className={s.sub}>Naar het schap, nog niet klaar</h2>
                <ul className={s.lijst}>{loopt.map((x) => <SchapKaart key={x.dossierId} {...schapdeel(x)} />)}</ul>
            </section>}
            {eerder.length > 0 && <section className={s.blok}>
                <h2 className={s.sub}>Op het schap</h2>
                <ul className={s.lijst}>{eerder.map((x) => <OpHetSchap key={x.dossierId} x={x} haal={acties.schapstukken} />)}</ul>
            </section>}
            {rest.length > 0 && <section className={s.blok}>
                <h2 className={s.sub}>Gelezen facturen</h2>
                <ul className={s.lijst}>{rest.map((k) => <Factuur key={k.id} k={k} leveranciers={lijst.leveranciers} {...deel} />)}</ul>
            </section>}
        </main>
    );
}
