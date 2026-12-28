'use client';

/**
 * De kamer Bestellen: wat er klaarstaat, wat het kantoor per leverancier
 * voorstelt, wat onderweg is en hoe je waar bestelt. Alleen beeld; er wordt
 * hier niets verstuurd.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { Leeg, Lijst, Melding } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { besteltijdZin, sluitingZin } from '@/lib/kantoor/bestellen/besteltijd';
import { LIJST_HREF, leveringTekst, type Bestelblad as Blad, type BladKlaar, type BladLeverancier, type BladLijst, type BladOnderweg, type BladRegelKort, type BladVoorstel, type Plek } from '@/lib/kantoor/bestellen/blad';
import { mailRegel } from '@/lib/kantoor/bestellen/mail';
import { MIST_TEKST, type Mist } from '@/lib/kantoor/bestellen/voorstel';
import { langeDag } from '@/lib/kantoor/week/week';
import LeverancierLade, { type BewaarGegevens, type ZoekAdres } from '../bestellen/LeverancierLade';
import b from '../bestellen/bestellen.module.css';
import s from './werk.module.css';

/** Elke actie geeft null als het gelukt is, anders wat er misging. */
type Uitslag = Promise<string | null>;
export interface BestelActies {
    zetKlaar: (leverancierId: number, plek: Plek) => Uitslag;
    haalWeg: (id: string) => Uitslag;
    besteld: (k: BladKlaar) => Uitslag;
    tochNiet: (id: string) => Uitslag;
    binnen: (id: string) => Uitslag;
    levering: (id: string, leveringId: string, ja: boolean) => Uitslag;
    zoekAdres: ZoekAdres;
}

const MAX = 8;
const PLEK = { keuken: 'Voor de keuken', winkel: 'Voor de winkel' } as const;
const zacht = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const tel = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;
const som = (w: readonly string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} en ${w.at(-1)}`);

/** Eén knop tegelijk, en wat er misging onder de knoppen. Is de kaart intussen weg, dan als melding in beeld. */
function useDoen() {
    const [bezig, setBezig] = useState<string | null>(null);
    const [fout, setFout] = useState<string | null>(null);
    const toast = useToast(), inBeeld = useRef(false);
    useEffect(() => { inBeeld.current = true; return () => { inBeeld.current = false; }; }, []);
    const doe = async (naam: string, werk: () => Uitslag) => {
        setBezig(naam); setFout(null);
        const mis = await werk();
        if (inBeeld.current) { setFout(mis); setBezig(null); } else if (mis) toast(mis, 'error');
    };
    return { bezig, fout, doe };
}
const Fout = ({ children }: { children: string | null }) => (children ? <p className={s.fout} role="alert">{children}</p> : null);

function Regels({ regels }: { regels: (BladRegelKort & { waarom?: string | null; mist?: Mist[] })[] }) {
    const [alles, setAlles] = useState(false);
    const toon = alles ? regels : regels.slice(0, MAX);
    return (
        <>
            <ul className={b.lijst}>
                {toon.map((r, i) => (
                    <li key={i}>
                        <span>{r.naam}</span><em>{r.hoeveel}</em>
                        {r.waarom && <small>{r.waarom}</small>}
                        {!!r.mist?.length && <small className={b.mist}>Mist nog: {som(r.mist.map((m) => MIST_TEKST[m]))}</small>}
                    </li>
                ))}
            </ul>
            {toon.length < regels.length && <div className={s.knoppen}><Button variant="ghost" className={`${s.knop} ${s.stil}`} onClick={() => setAlles(true)}>Toon alle {regels.length}</Button></div>}
        </>
    );
}

function Bedrag({ l }: { l: BladLijst }) {
    if (!l.zonderPrijs) return <>, {formatEur(l.totaalCents / 100)} zonder btw</>;
    if (l.zonderPrijs === l.regels.length) return <>. De prijs is niet bekend</>;
    return <>, minstens {formatEur(l.totaalCents / 100)} zonder btw. Van {tel(l.zonderPrijs, 'product', 'producten')} is de prijs niet bekend</>;
}

function VoorstelLijst({ v, l, acties }: { v: BladVoorstel; l: BladLijst; acties?: BestelActies }) {
    const { bezig, fout, doe } = useDoen();
    const nakijken = (hoofd: boolean, tekst: string) => <Link href={l.href} className={`btn ${hoofd ? 'btn-brand' : 'btn-ghost'} ${s.knop} ${hoofd ? s.breed : ''}`}>{tekst}</Link>;
    const id = v.id;
    return (
        <div className={s.zijde} style={{ gap: 10 }}>
            <div className={s.tekst}><p>{PLEK[l.plek]}: {tel(l.regels.length, 'product', 'producten')}<Bedrag l={l} />.</p></div>
            {l.klaar && !l.klaar.anders ? <div className={s.tekst}><p>Deze staat klaar om te versturen, hierboven.</p></div> : <Regels regels={l.regels} />}
            {l.klaar?.anders && <p className={b.vraag}>Dit is veranderd sinds je hem klaarzette.</p>}
            <div className={s.knoppen}>
                {id === null ? nakijken(true, 'Leverancier kiezen') : !acties ? nakijken(true, 'Nakijken en bestellen') : <>
                    {(!l.klaar || l.klaar.anders) && <Button className={`${s.knop} ${s.breed}`} loading={bezig !== null} onClick={() => void doe('klaar', () => acties.zetKlaar(id, l.plek))}>{l.klaar ? 'Opnieuw klaarzetten' : 'Klaarzetten'}</Button>}
                    {nakijken(false, 'Aantallen aanpassen')}
                </>}
            </div>
            <Fout>{fout}</Fout>
        </div>
    );
}

export function Voorstel({ v, vandaag, acties, vulIn }: { v: BladVoorstel; vandaag: string; acties?: BestelActies; vulIn?: (id: number) => void }) {
    const id = v.id;
    return (
        <article className={s.rij}>
            <div className={s.kop}>
                <div className={s.tekst}><h3>{v.naam}</h3></div>
                {v.sluiting && <span className={s.moment} data-nu={v.sluiting.dag === vandaag || undefined}>{sluitingZin(v.sluiting, vandaag)}</span>}
            </div>
            {v.teLaag && acties && <p className={b.vraag}>Dit kan te weinig zijn. Zeg eerst bij Onderweg of de geboekte levering jouw bestelling was.</p>}
            {v.lijsten.map((l) => <VoorstelLijst key={l.plek} v={v} l={l} acties={acties} />)}
            {id !== null && vulIn && v.ontbreekt.length > 0 && <div className={s.knoppen}><div className={s.tekst}><p>Nog niet bekend: {som(v.ontbreekt)}.</p></div><Button variant="ghost" className={`${s.knop} ${s.stil}`} aria-label={`Gegevens van ${v.naam} invullen`} onClick={() => vulIn(id)}>Invullen</Button></div>}
        </article>
    );
}

function Klaar({ k, vandaag, acties, vulIn }: { k: BladKlaar; vandaag: string; acties?: BestelActies; vulIn: (id: number) => void }) {
    const { bezig, fout, doe } = useDoen();
    const lijst = k.regels.map(mailRegel).join('\n');
    const [gekopieerd, setGekopieerd] = useState<string | null>(null);
    const kopieer = async () => {
        try { await navigator.clipboard.writeText(lijst); setGekopieerd(lijst); return null; } catch { return 'Kopiëren lukte niet op dit apparaat.'; }
    };
    return (
        <article className={s.rij}>
            <div className={s.kop}><div className={s.tekst}><h3>{k.naam}</h3><p>{PLEK[k.plek]}, klaargezet {k.op === vandaag ? 'vandaag' : `op ${zacht(langeDag(k.op))}`}. Nog niet verstuurd.</p></div></div>
            <Regels regels={k.regels.map((r) => ({ naam: r.naam, hoeveel: r.hoeveel, waarom: r.nu && (r.nu === 'niets' ? 'Nu niet meer nodig' : `Nu nodig: ${r.nu}`) }))} />
            {k.mail === 'bezig' && <p className={b.vraag}>Deze wordt net gemaild.</p>}
            {k.mail === 'onzeker' && <p className={b.vraag}>Het mailen is begonnen, maar het is niet zeker of de mail weg is. Kijk in je mailbox bij Verstuurd, of vraag het na bij de leverancier. Is hij weg, druk dan op Ik heb dit besteld.</p>}
            {k.stand === 'niets' && <p className={b.vraag}>Let op: hier is nu niets meer voor nodig. Er is na het klaarzetten geteld, geleverd of besteld.</p>}
            {k.stand === 'anders' && <p className={b.vraag}>Let op: sinds het klaarzetten is er iets veranderd.{k.erbij.length > 0 && ` Erbij gekomen: ${som(k.erbij.map((r) => `${r.hoeveel} ${r.naam}`))}.`} Zet hem hieronder opnieuw klaar voor de aantallen van nu.</p>}
            <div className={s.knoppen}>
                {k.email ? <Link href={`/mailbox?bestelling=${k.id}`} className={`btn btn-brand ${s.knop} ${s.breed}`}>Mail nalezen</Link>
                    : k.leverancier_id !== null && <Button className={`${s.knop} ${s.breed}`} onClick={() => vulIn(k.leverancier_id!)}>E-mailadres invullen</Button>}
                {k.telefoon && <a href={`tel:${k.telefoon.replace(/[^\d+]/g, '')}`} className={`btn btn-ghost ${s.knop}`}>Bellen</a>}
                {acties && <Button variant="ghost" className={s.knop} loading={bezig === 'besteld'} disabled={bezig !== null} onClick={() => void doe('besteld', () => acties.besteld(k))}>Ik heb dit besteld</Button>}
                <Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={bezig !== null} onClick={() => void doe('kopie', kopieer)}>{gekopieerd === lijst ? 'Gekopieerd' : 'Lijst kopiëren'}</Button>
                {acties && <Button variant="ghost" className={`${s.knop} ${s.stil}`} loading={bezig === 'weg'} disabled={bezig !== null} onClick={() => void doe('weg', () => acties.haalWeg(k.id))}>Niet meer klaarzetten</Button>}
            </div>
            <Fout>{fout}</Fout>
        </article>
    );
}

function Onderweg({ o, acties }: { o: BladOnderweg; acties?: BestelActies }) {
    const { bezig, fout, doe } = useDoen();
    const knop = (naam: string, tekst: string, werk: () => Uitslag, stil = false) => <Button variant="ghost" className={`${s.knop} ${stil ? s.stil : ''}`} loading={bezig === naam} disabled={bezig !== null} onClick={() => void doe(naam, werk)}>{tekst}</Button>;
    const l = o.levering;
    return (
        <div className={s.rij}>
            <div className={s.tekst}>
                <strong>{o.naam}</strong>
                <p>{PLEK[o.plek]}, {tel(o.regels, 'product', 'producten')}. Besteld op {zacht(langeDag(o.verstuurd))}. {o.verwacht ? `${o.oud ? 'Zou komen op' : 'Komt'} ${zacht(langeDag(o.verwacht))}${o.oud ? '' : ', in de loop van de dag'}.` : 'Wanneer het komt is niet bekend: de levertijd is nog niet ingevuld.'}{o.deels && ' Een deel is al binnen.'}</p>
                {o.wat && <p>{o.wat}</p>}
            </div>
            {acties && l && <>
                <p className={b.vraag}>{leveringTekst(l, o.naam)}</p>
                <div className={s.tekst}><p>Bij ja gaat de bestelling van deze lijst. De voorraad is bij het tellen al bijgewerkt en verandert niet nog eens.</p></div>
            </>}
            {acties && !l && o.oud && <p className={b.vraag}>Is deze al binnen?</p>}
            {acties && <div className={s.knoppen}>
                {l ? <>{knop('ja', l.samen ? 'Ja, zat erbij' : 'Ja, dat is deze', () => acties.levering(o.id, l.id, true))}{knop('nee', l.samen ? 'Nee, andere levering' : 'Nee, een andere', () => acties.levering(o.id, l.id, false))}</>
                    : o.oud && <Link href={`${LIJST_HREF[o.plek]}#onderweg`} className={`btn btn-ghost ${s.knop}`}>Ontvangst invoeren</Link>}
                {o.oud && knop('binnen', l ? 'Al binnen en verwerkt' : 'Ja, en al verwerkt', () => acties.binnen(o.id))}
                {!o.deels && knop('niet', 'Toch niet besteld', () => acties.tochNiet(o.id), true)}
            </div>}
            <Fout>{fout}</Fout>
        </div>
    );
}

function Leverancier({ l, vulIn }: { l: BladLeverancier; vulIn: (id: number) => void }) {
    const weten = [l.tijd && besteltijdZin(l.tijd), l.levertijd !== null && (l.levertijd === 0 ? 'Komt dezelfde dag' : `Komt na ${tel(l.levertijd, 'dag', 'dagen')}`), l.email].filter(Boolean);
    return (
        <div className={s.rij}>
            <div className={`${s.zijde} ${s.naast}`} style={{ gap: 8 }}>
                <div className={s.tekst}>
                    <strong>{l.naam}</strong>
                    {weten.length > 0 && <p>{weten.join('. ')}</p>}
                    {l.ontbreekt.length > 0 && <p>Nog nodig: {som(l.ontbreekt)}</p>}
                </div>
                <div className={s.knoppen}><Button variant="ghost" className={s.knop} aria-label={`Gegevens van ${l.naam} ${weten.length ? 'wijzigen' : 'invullen'}`} onClick={() => vulIn(l.id)}>{l.ontbreekt.length ? 'Invullen' : 'Wijzigen'}</Button></div>
            </div>
        </div>
    );
}

function ZonderAantal({ groepen }: { groepen: Blad['zonderAantal'] }) {
    if (!groepen.length) return null;
    const heeft = (plek: Plek) => groepen.some((g) => g.producten.some((p) => p.plek === plek));
    return (
        <Lijst kop="Hier staat geen aantal bij" rechts={groepen.reduce((n, g) => n + g.producten.length, 0)} voet={<p className={s.klein}>Het kantoor gokt geen aantal. Tel het product, of vul bij de winkel een minimum in, dan komt het vanzelf bij de voorstellen.{heeft('winkel') && <> <Link href="/voorraad/winkel">Naar de winkelvoorraad</Link></>}{heeft('keuken') && <> <Link href="/voorraad/nulmeting">Keuken tellen</Link> <Link href="/inkoop#zonder-aantal">Zelf een aantal invullen</Link></>}</p>}>
            {groepen.map((g) => (
                <details key={g.id ?? 'geen'} className={b.groep}>
                    <summary>{g.naam}<span>{tel(g.producten.length, 'product', 'producten')}</span></summary>
                    <ul className={b.lijst}>{g.producten.map((p, i) => <li key={i}><span>{p.naam}</span><small>{p.uitleg}</small></li>)}</ul>
                </details>
            ))}
        </Lijst>
    );
}

interface Props { blad: Blad | null; fout: boolean; vandaag: string; bewaar: BewaarGegevens; /** Zonder acties alleen kijken. */ acties?: BestelActies }

export default function Bestelblad({ blad, fout, vandaag, bewaar, acties }: Props) {
    const [alles, setAlles] = useState(false);
    const [lade, setLade] = useState<number | null>(null);
    if (!blad) return fout ? <Melding>Het bestelvoorstel kon niet gelezen worden. Ververs de pagina om het nog eens te proberen.</Melding> : <Lijst kop="Voorstellen"><p className={s.klein} role="status">Laden…</p></Lijst>;
    const vast = blad.leveranciers.filter((l) => l.vast), toon = alles || !vast.length ? blad.leveranciers : vast;
    const zonder = blad.winkelproducten - blad.metMinimum, open = lade === null ? undefined : blad.leveranciers.find((l) => l.id === lade);
    const volgende = open && toon.slice(toon.findIndex((l) => l.id === open.id) + 1).find((l) => l.ontbreekt.length);
    const dubbel = acties ? [...new Set(blad.onderweg.filter((o) => o.levering).map((o) => o.naam))] : [];
    const uitleg: ReactNode[] = [
        blad.decemberTelt && 'Aantallen uit de verkoop gaan over de laatste vier weken. Daar zit december in, en dan verkoop je meer dan normaal. Kijk ze dus extra na.',
        zonder > 0 && <>{zonder === blad.winkelproducten ? `Geen van de ${zonder} winkelproducten heeft een minimum.` : `${zonder} van de ${blad.winkelproducten} winkelproducten hebben nog geen minimum.`} Daarvan rekent het kantoor met de verkoop, als het product geteld is. <Link href="/voorraad/winkel">Minimum invullen</Link></>,
    ].filter(Boolean);
    return (
        <>
            {fout && <Melding>Verversen lukte niet. Wat hier staat kan verouderd zijn.</Melding>}
            {dubbel.length > 0 && <Melding actie={<a href="#onderweg" className={`btn btn-ghost ${s.knop}`}>Naar Onderweg</a>}>Er is een levering geboekt die bij je bestelling van {som(dubbel)} kan horen. Zeg of dat zo is. Tot dan telt hij dubbel, en stelt het kantoor misschien te weinig of niets voor.</Melding>}
            {blad.ongekoppeld > 0 && <Melding actie={<Link href="/inkoop" className={`btn btn-ghost ${s.knop}`}>Bekijk ze bij Inkoop</Link>}>{tel(blad.ongekoppeld, 'ingrediënt is', 'ingrediënten zijn')} nog aan geen product gekoppeld. Wat je daarvoor nodig hebt, staat niet in deze voorstellen.</Melding>}
            {blad.klaar.length > 0 && <Lijst kop="Klaar om te versturen" rechts={blad.klaar.length}>{blad.klaar.map((k) => <Klaar key={k.id} k={k} vandaag={vandaag} acties={acties} vulIn={setLade} />)}</Lijst>}
            <Lijst kop="Voorstellen" rechts={blad.voorstellen.length || undefined}>
                {blad.voorstellen.map((v) => <Voorstel key={v.id ?? 'geen'} v={v} vandaag={vandaag} acties={acties} vulIn={setLade} />)}
                {blad.voorstellen.length === 0 && <Leeg titel="Niets voor te stellen" tekst={blad.ongekoppeld > 0 ? 'Van wat wel gekoppeld is, komt niets tekort.' : blad.zonderAantal.length ? 'Van wat te berekenen is, komt niets tekort.' : 'Er komt geen product onder zijn minimum en geen klus tekort.'} />}
                {uitleg.map((u, i) => <p key={i} className={s.klein}>{u}</p>)}
            </Lijst>
            {blad.onderweg.length > 0 && <div id="onderweg" className={s.stap}><Lijst kop="Onderweg" rechts={blad.onderweg.length}>{blad.onderweg.map((o) => <Onderweg key={o.id} o={o} acties={acties} />)}</Lijst></div>}
            <ZonderAantal groepen={blad.zonderAantal} />
            <Lijst kop="Zo bestel je bij je leveranciers" rechts={toon.length ? `${toon.filter((l) => !l.ontbreekt.length).length} van ${toon.length} compleet` : undefined}>
                {toon.map((l) => <Leverancier key={l.id} l={l} vulIn={setLade} />)}
                {toon.length === 0 && <Leeg titel="Nog geen leveranciers" tekst="Voeg ze toe bij Leveranciers." />}
                {toon.length < blad.leveranciers.length && <div className={s.voet}><Button variant="ghost" className={s.knop} onClick={() => setAlles(true)}>Toon alle {blad.leveranciers.length} leveranciers</Button></div>}
            </Lijst>
            {open && <LeverancierLade key={open.id} l={open} bewaar={bewaar} zoek={acties?.zoekAdres} onClose={() => setLade(null)} volgende={volgende ? () => setLade(volgende.id) : null} />}
        </>
    );
}
