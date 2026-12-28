'use client';

/**
 * De kaart "Naar het schap" op Besluiten, één per levering. Hij ziet een rustige lijst en één grote knop.
 * Aanpassen zit ingeklapt; alleen wat nog mist staat meteen open. Rekenen en keuren doet de server.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, Clock, Minus } from 'lucide-react';
import Button from '@/components/Button';
import { formatEur } from '@/lib/format';
import { siteVerandert, type Kaartregel, type Schapregel } from '@/lib/kantoor/dossier/schap';
import type { SchapUit } from './actions';
import type { OpSchap, Schapkaartje, Schapstuk } from './laad';
import { beginwaarde, leesTikken, leesVak, losseWaarschuwing, openPerVak, type Tikken, type Vak } from './schapvelden';
import b from './besluiten.module.css';
import s from './schap.module.css';

type SchapActie = (invoer: unknown) => Promise<SchapUit>;
export type SchapActies = Record<'jaSchap' | 'neeSchap' | 'kijkOpnieuw' | 'sluitKaart', SchapActie> & { schapstukken: (invoer: unknown) => Promise<{ data: Schapstuk[] } | { fout: string }> };
export type Haal = SchapActies['schapstukken'];

const euro = (c: number) => formatEur(c / 100);
const en = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} en ${xs.at(-1)}`);
const producten = (n: number) => (n === 1 ? '1 product' : `${n} producten`);

/* ---------- Eén product ---------- */

/** Wat mist en hier in te vullen is. De rest (welk kassa-artikel, de site) kan alleen bij Winkel. */
const VAK: Record<string, Vak> = { prijs: 'prijs_cents', btw: 'btw_pct', statiegeld: 'statiegeld_cents', plek: 'afdeling_id', alcoholpercentage: 'alcohol_pct' };
const LABEL: Record<Vak, string> = { prijs_cents: 'Prijs met btw, zonder statiegeld', btw_pct: 'Btw', statiegeld_cents: 'Statiegeld per stuk', afdeling_id: 'Plek in de winkel', alcohol_pct: 'Alcoholpercentage' };

function Invulvak({ r, vak, tekst, zet, afdelingen }: { r: Schapregel; vak: Vak; tekst: string | undefined; zet: (t: string) => void; afdelingen: Schapkaartje['afdelingen'] }) {
    const begin = beginwaarde(r, vak), nu = tekst ?? begin, gelezen = leesVak(vak, nu), eigen = r.zelf?.[vak] !== undefined;
    if (vak === 'btw_pct') return (
        <fieldset className={s.keuzes}><legend>{LABEL[vak]}</legend>
            {['9', '21'].map((p) => <label key={p} className={nu === p ? s.gekozen : undefined}><input type="radio" name={`btw-${r.regel}`} checked={nu === p} onChange={() => zet(p)} />{p}%</label>)}
        </fieldset>
    );
    if (vak === 'afdeling_id') return (
        <label className={b.veld}>{LABEL[vak]}
            <select value={nu} onChange={(e) => zet(e.target.value)}>
                {(!begin || eigen) && <option value="">{begin ? 'Laat het kantoor kiezen' : 'Kies…'}</option>}
                {afdelingen.map((a) => <option key={a.id} value={a.id}>{a.naam}</option>)}
            </select>
        </label>
    );
    const isBedrag = vak !== 'alcohol_pct', anders = tekst !== undefined && tekst !== begin;
    const hint = gelezen === undefined ? (isBedrag ? 'Vul een bedrag in, zoals 12,50.' : 'Vul een percentage in, zoals 6,5.')
        : anders && gelezen === null && begin ? (eigen ? 'Leeg: dan geldt weer wat het kantoor voorstelt.' : `Leeg laten kan niet. Dan blijft ${isBedrag ? `€ ${begin}` : `${begin}%`} staan.`)
        : anders && isBedrag && gelezen !== null ? (gelezen === 0 ? 'Er zit geen statiegeld op.' : `Wordt ${euro(Number(gelezen))}.`)
        : vak === 'statiegeld_cents' ? 'Geen statiegeld? Vul 0 in.' : vak === 'alcohol_pct' && !begin ? 'Weet je het niet? Laat het leeg.' : null;
    return (
        <label className={b.veld}>{LABEL[vak]}
            <input type="text" inputMode="decimal" autoComplete="off" maxLength={10} value={nu} aria-invalid={gelezen === undefined} onChange={(e) => zet(e.target.value)} />
            {hint && <span className={gelezen === undefined ? b.letop : s.hint}>{hint}</span>}
        </label>
    );
}

function Cel({ naam, was, toon, children }: { naam: string; was?: string | null; toon?: string; children: ReactNode }) {
    return <div><dt>{naam}</dt><dd className={toon ?? (children === 'onbekend' || children === 'nog geen' ? s.leeg : undefined)}>{children}{was && <small>was {was}</small>}</dd></div>;
}

function Product({ r, k, vast, bleef, tikken, zet, afdelingen }: { r: Schapregel; k: Kaartregel; vast: boolean; bleef: string[]; tikken: Tikken[number]; zet: (vak: Vak, t: string) => void; afdelingen: Schapkaartje['afdelingen'] }) {
    const nodig = r.mist.flatMap((m) => VAK[m] ?? []);
    const rest = (['prijs_cents', 'statiegeld_cents', 'btw_pct', 'alcohol_pct', 'afdeling_id'] as Vak[]).filter((v) => !nodig.includes(v) && (v !== 'alcohol_pct' || k.alcohol !== null));
    const veld = (vak: Vak) => <Invulvak key={vak} r={r} vak={vak} tekst={tikken[vak]} zet={(t) => zet(vak, t)} afdelingen={afdelingen} />;
    const wasPrijs = r.oud?.prijs_cents && r.oud.prijs_cents !== r.prijs_cents ? euro(r.oud.prijs_cents) : null;
    const wasInkoop = r.oud?.inkoop_cents && r.inkoop_cents !== null && r.oud.inkoop_cents !== r.inkoop_cents ? euro(r.oud.inkoop_cents) : null;
    const margeOud = tikken.prijs_cents !== undefined || tikken.btw_pct !== undefined;
    /* De database liet hem liggen, en wat er toen miste is er nu wel. */
    const nuWel = k.gaat_mee && bleef.length > 0;
    /* Op gewicht: het kantoor zet deze prijs niet. Alleen wat er veranderde, en de weg naar Winkel. */
    if (k.per) return (
        <li className={s.product}>
            <div className={b.rij}>
                <h5 className={s.naam}>{k.naam}</h5>
                <p className={k.prijs ? s.prijs : `${s.prijs} ${s.leeg}`}>{k.prijs ?? 'geen prijs'}<small>per {k.per}</small></p>
            </div>
            <dl className={s.cijfers}>
                <Cel naam="Inkoop" was={wasInkoop}>{r.inkoop_cents === null ? 'onbekend' : euro(r.inkoop_cents)}</Cel>
                <Cel naam="Marge" toon={k.kleur ? s[k.kleur] : undefined}>{k.marge === null ? 'onbekend' : `${Math.round(k.marge * 100)}%`}</Cel>
            </dl>
            {k.let_op.map((t) => <p key={t} className={s.letop}><AlertTriangle size={16} aria-hidden /><span>{t}</span></p>)}
            <Link className={b.link} href="/voorraad/winkel">Pas de prijs aan bij Winkel</Link>
        </li>
    );
    return (
        <li className={s.product}>
            <div className={b.rij}>
                <h5 className={s.naam}>{k.naam}</h5>
                <p className={k.prijs ? s.prijs : `${s.prijs} ${s.leeg}`}>{k.prijs ?? 'geen prijs'}{wasPrijs && <small>was {wasPrijs}</small>}</p>
            </div>
            <p className={s.merken}>
                <span className={k.soort === 'nieuw' ? s.nieuw : undefined}>{k.soort === 'nieuw' ? 'Nieuw' : 'Bekend'}</span>
                {(k.achttien_plus || k.alcohol !== null) && <span>{k.achttien_plus ? '18+' : 'geen 18+'}</span>}
                {!k.gaat_mee && <span className={s.wacht}>Wacht</span>}
            </p>
            <dl className={s.cijfers}>
                <Cel naam="Inkoop" was={wasInkoop}>{r.inkoop_cents === null ? 'onbekend' : euro(r.inkoop_cents)}</Cel>
                <Cel naam="Marge" toon={margeOud || !k.kleur ? undefined : s[k.kleur]}>{margeOud ? 'na narekenen' : k.marge === null ? 'onbekend' : `${Math.round(k.marge * 100)}%`}</Cel>
                <Cel naam="Statiegeld" was={k.statiegeld_was}>{k.statiegeld}</Cel>
                <Cel naam="Btw" was={k.btw_was}>{k.btw}</Cel>
                {k.alcohol !== null && <Cel naam="Alcohol" was={k.alcohol_was}>{k.alcohol}</Cel>}
                <Cel naam="Plek">{k.plek}</Cel>
            </dl>
            {k.let_op.map((t) => <p key={t} className={s.letop}><AlertTriangle size={16} aria-hidden /><span>{t}</span></p>)}
            {k.andere.map((t) => <p key={t} className={s.hint}>{t}</p>)}
            {nuWel && <p className={s.hint}>Bleef liggen door: {en(bleef)}. Dat staat er nu wel.</p>}
            {!vast && nodig.length > 0 && <div className={s.nodig}>{nodig.map(veld)}</div>}
            {!vast && r.mist.some((m) => !VAK[m]) && <Link className={b.link} href="/voorraad/winkel">Regel dit bij Winkel</Link>}
            {!vast && <details className={s.meer}>
                <summary>Aanpassen</summary>
                <p className={s.hint}>{k.prijszin}</p>
                <div className={s.nodig}>{rest.map(veld)}</div>
            </details>}
        </li>
    );
}

/* ---------- Wat er klaarstaat ---------- */

const STUK: Record<Schapstuk['stuk'], string> = { kaartje: 'Prijskaartje', site: 'Site', foto: 'Foto', printvel: 'Printen' };
const ICOON: Record<Schapstuk['stand'], ReactNode> = { klaar: <Check size={18} aria-hidden />, mist: <AlertTriangle size={18} aria-hidden />, nog_niet: <Clock size={18} aria-hidden />, niet_nodig: <Minus size={18} aria-hidden /> };

function Stuk({ x }: { x: Schapstuk }) {
    return (
        <li className={s.stuk} data-stand={x.stand}>
            {ICOON[x.stand]}
            <div>
                <strong>{STUK[x.stuk]}</strong>
                {x.stuk === 'site' && x.voorbeeld && <p>De conceptpagina staat klaar bij Webshop, nog niet live.</p>}
                <p>{x.zin}</p>
                {x.stuk === 'site' && x.voorbeeld && <Link className={b.link} href="/verkoop/webshop">Naar Webshop</Link>}
                {x.link && <a className={b.link} href={x.link} target="_blank" rel="noreferrer">{x.stuk === 'printvel' ? 'Open om te printen' : `Bekijk ${x.stuk === 'kaartje' ? 'het kaartje' : x.stuk === 'site' ? 'de tekst' : 'de foto'}`}</a>}
            </div>
        </li>
    );
}

/** Per product: kassa, site, kaartje en foto. Het printvel is van de hele levering en staat bovenaan, want daar moet hij iets mee. */
export function Klaar({ stukken, gedaan = [] }: { stukken: Schapstuk[]; gedaan?: Schapkaartje['gedaan'] }) {
    const namen = new Map([...gedaan.map((g) => [g.product_id, g.naam] as const), ...stukken.flatMap((x) => (x.product_id ? [[x.product_id, x.naam] as const] : []))]);
    const vel = stukken.filter((x) => x.product_id === null);
    return (
        <div className={s.klaar}>
            {vel.length > 0 && <ul className={s.stukken}>{vel.map((x) => <Stuk key={x.stuk} x={x} />)}</ul>}
            {[...namen].map(([id, naam]) => {
                const eigen = stukken.filter((x) => x.product_id === id), prijs = gedaan.find((g) => g.product_id === id)?.prijs_cents ?? null;
                const open = eigen.filter((x) => x.stand === 'mist' || x.stand === 'nog_niet').length;
                return (
                    <details key={id} open={namen.size <= 2}>
                        <summary><span className={s.naam}>{naam}</span><span className={open ? b.letop : b.goed}>{open ? `${open} nog open` : 'Klaar'}</span></summary>
                        <ul className={s.stukken}>
                            <li className={s.stuk} data-stand="klaar">{ICOON.klaar}<div><strong>Kassa</strong><p>Op de kassa gezet{prijs === null ? '' : ` voor ${euro(prijs)}`}.</p></div></li>
                            {eigen.map((x) => <Stuk key={x.stuk} x={x} />)}
                        </ul>
                    </details>
                );
            })}
        </div>
    );
}

/** Een levering die helemaal op het schap staat. net: hij zei er net ja op, dus meteen open. */
export function OpHetSchap({ x, haal, net = false }: { x: OpSchap; haal: Haal; net?: boolean }) {
    const [uit, setUit] = useState<{ data: Schapstuk[] } | { fout: string } | null>(null);
    const vraag = useCallback(() => haal({ dossierId: x.dossierId }).catch(() => ({ fout: 'Geen verbinding.' })), [haal, x.dossierId]);
    useEffect(() => { if (net) void vraag().then(setUit); }, [net, vraag]);
    const laad = async () => setUit(await vraag());
    const binnen = uit === null ? <p className={b.klein}>Ophalen…</p>
        : 'fout' in uit ? <><p className={b.letop}>{uit.fout}</p><Button type="button" variant="ghost" onClick={() => void laad()}>Probeer nog eens</Button></>
        : uit.data.length ? <Klaar stukken={uit.data} /> : <p className={b.klein}>De kassa is klaar. De kaartjes maakt het kantoor nog.</p>;
    if (net) return <li className={`${b.kaart} ${s.net}`}><p className={s.stap}>Klaargezet</p><h3 className={b.naam}>{x.titel}</h3>{binnen}</li>;
    return (
        <li className={b.kaart}>
            <details className={s.meer} onToggle={(e) => { if (e.currentTarget.open && uit === null) void laad(); }}>
                <summary><span className={s.naam}>{x.titel}</span><small className={s.hint}>{new Date(x.op).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' })}</small></summary>
                {binnen}
            </details>
        </li>
    );
}

/* ---------- De kaart ---------- */

export interface Schapdeel {
    x: Schapkaartje; bezig: boolean; acties: SchapActies; tikken: Tikken; zetTikken: (t: Tikken) => void;
    /** De server vroeg hem om nog een keer te kijken, en waarom. */
    kijk: string | null;
    doe: (x: Schapkaartje, wat: 'jaSchap' | 'neeSchap' | 'kijkOpnieuw' | 'sluitKaart', extra?: object) => void;
    /** Net ja gezegd: dan staat wat er klaar is open. */
    net: boolean;
}

/** De inhoud zonder rand. inLevering: hij staat onder de verschillen van dezelfde levering, met daaronder één knop voor alles. */
export function Schap({ x, bezig, tikken, zetTikken, kijk, doe, net, inLevering = false }: Schapdeel & { inLevering?: boolean }) {
    const [nee, setNee] = useState(false);
    const [jaGezegd, setJaGezegd] = useState(false);
    const [reden, setReden] = useState('');
    const boven = useRef<HTMLDivElement>(null);
    useEffect(() => { if (kijk) boven.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [kijk]);

    const regels = x.voorstel.regels, vast = x.veranderd || x.stand === 'goedgekeurd';
    const { wijzigingen, fout, eerstNarekenen } = leesTikken(regels, tikken);
    const kaart = (regel: number) => x.kaart.regels.find((k) => k.regel === regel)!;
    const mee = x.kaart.regels.filter((k) => k.gaat_mee), wacht = x.kaart.regels.filter((k) => !k.gaat_mee && !k.per);
    const alleenGewicht = x.kaart.regels.every((k) => k.per), twijfel = regels.some((r) => r.bestaat || r.open.includes('verpakking'));
    /* Geboekt terwijl leveringen op echt stonden, en daarna ging de schakelaar om: dit ja voert niemand meer uit. */
    const nooit = x.stand === 'goedgekeurd' && x.geboekt && !x.boektZelf;
    const siteOok = regels.some((r) => siteVerandert(r) && kaart(r.regel).gaat_mee);
    const los = mee.length ? losseWaarschuwing(x.kaart.waarschuwing, x.kaart.regels) : null;
    const open = openPerVak(regels, (r, i) => kaart(r.regel).open[i]);
    const naarUitpakken = !x.geboekt && twijfel;
    /* Wat bleef liggen en niet meer in de lijst staat. */
    const kwijt = x.bleef.filter((z) => !regels.some((r) => r.regel === z.regel));
    const magJa = x.stand === 'vraag' && !x.veranderd && (x.kanJa || wijzigingen.length > 0);
    const narekenen = () => doe(x, 'kijkOpnieuw', { wijzigingen });

    return (
        <div className={s.schap} ref={boven}>
            {kijk && <p role="alert" className={s.kijk}><AlertTriangle size={18} aria-hidden /><span>{kijk}</span></p>}
            {x.stand === 'goedgekeurd' && <p className={b.klein}>{nooit ? 'Je hebt ja gezegd en de levering staat in de voorraad, maar het kantoor zet deze prijzen niet meer op de kassa. Pas ze zelf aan bij Winkel en sluit dan deze kaart.' : !x.boektZelf ? 'Je hebt ja gezegd. Het kantoor kijkt bij deze levering alleen mee: er gaat niets naar de kassa.' : x.geboekt ? 'Je hebt ja gezegd. Het staat nog niet op de kassa. Het kantoor probeert dat vanzelf opnieuw.' : 'Je hebt ja gezegd. Het gaat naar de kassa zodra de levering geboekt is.'}</p>}
            {nooit && <Link className={b.link} href="/voorraad/winkel">Naar Winkel</Link>}
            {x.stand === 'wacht' && <p className={b.klein}>Dit bleef liggen.{x.gedaan.length > 0 && ' De rest van deze levering staat op het schap.'}</p>}

            {!x.veranderd && (wacht.length > 0 || open.length > 0) && <div className={s.mist}>
                {wacht.length > 0 && <><p className={s.mistkop}>Dit mist nog. Zolang blijft het wachten</p>
                    <ul>{wacht.map((k) => <li key={k.regel}><strong>{k.naam}</strong>: {en(k.mist)}</li>)}</ul></>}
                {open.length > 0 && <><p className={s.mistkop}>Blijft nog leeg</p>
                    <ul>{open.map((o) => <li key={o.vak}><strong>{o.wat}</strong>{o.namen && ` (${o.namen})`}</li>)}</ul></>}
            </div>}
            {los && <p className={s.letop}><AlertTriangle size={16} aria-hidden /><span>{los}</span></p>}

            {x.veranderd && x.stand !== 'goedgekeurd' ? <>
                <p className={b.letop}>Het voorstel is intussen veranderd.</p>
                <Button type="button" disabled={bezig} onClick={() => doe(x, 'kijkOpnieuw')}>Laat het nieuwe voorstel zien</Button>
            </> : <ul className={s.lijst}>
                {regels.map((r) => <Product key={r.regel} r={r} k={kaart(r.regel)} vast={vast} afdelingen={x.afdelingen} tikken={tikken[r.regel] ?? {}} bleef={x.bleef.find((z) => z.regel === r.regel)?.waarom ?? []}
                    zet={(vak, t) => zetTikken({ ...tikken, [r.regel]: { ...tikken[r.regel], [vak]: t } })} />)}
            </ul>}
            {kwijt.map((z) => <p key={z.regel} className={s.letop}><AlertTriangle size={16} aria-hidden /><span>{z.naam} bleef liggen: {en(z.waarom)}.</span></p>)}
            {x.meldingen.map((m) => <p key={m} className={b.klein}>{m}</p>)}
            {naarUitpakken && <Link className={b.link} href={`/m/uitpakken/${x.invoerId}`}>Ander product? Naar Uitpakken</Link>}
            {x.geboekt && twijfel && x.stand === 'vraag' && <>
                <p className={b.klein}>Is het toch een ander product, of staat het er al? Kies dan Niet naar het schap. De levering staat al in de voorraad, dus zet het aantal zelf goed bij Winkel.</p>
                <Link className={b.link} href="/voorraad/winkel">Naar Winkel</Link>
            </>}

            {!vast && <div className={s.knoppen}>
                {fout && <p role="status" className={b.letop}>Er staat iets ingevuld wat niet kan. Kijk bij de oranje regel onder het vak.</p>}
                {wijzigingen.length > 0 && !fout && <p className={b.klein}>{eerstNarekenen ? 'Laat het eerst narekenen. Dan zie je wat het wordt.' : 'Je hebt iets aangepast.'}</p>}
                {magJa && !eerstNarekenen && <>
                    <Button type="button" variant={inLevering && !wijzigingen.length && !kijk ? 'ghost' : 'brand'} className={s.ja} disabled={bezig || fout} loading={bezig && jaGezegd} onClick={() => { setJaGezegd(true); doe(x, 'jaSchap', { wijzigingen }); }}>{bezig && jaGezegd ? 'Bezig met klaarzetten' : kijk ? 'Ja, het klopt zo. Zet klaar' : inLevering ? 'Alleen het schap: ja, zet klaar' : 'Ja, zet klaar'}</Button>
                    {!wijzigingen.length && !fout && !inLevering && <p className={s.gevolg}>{!x.boektZelf ? 'Het kantoor kijkt bij deze levering alleen mee: er gaat niets naar de kassa.' : `${producten(mee.length)} naar de kassa${x.geboekt ? '' : ' zodra de levering geboekt is'}${wacht.length ? `, ${wacht.length} ${wacht.length === 1 ? 'blijft' : 'blijven'} wachten` : ''}${siteOok ? '. Op de site verandert de prijs ook.' : '. Op de site gaat niets live.'}`}</p>}
                </>}
                {(wijzigingen.length > 0 || (x.stand === 'wacht' && !alleenGewicht)) && <Button type="button" variant={eerstNarekenen || x.stand === 'wacht' ? 'brand' : 'ghost'} className={s.ja} disabled={bezig || fout || (!wijzigingen.length && !mee.length)} onClick={narekenen}>{x.stand === 'wacht' ? 'Bewaar en vraag opnieuw' : 'Bewaar en reken na'}</Button>}
                {alleenGewicht && x.stand === 'vraag' && !x.veranderd && <Button type="button" className={s.ja} disabled={bezig} onClick={() => doe(x, 'neeSchap', { gezien: true })}>Gezien</Button>}
                {!magJa && !fout && !alleenGewicht && x.stand === 'vraag' && <p className={b.klein}>Vul eerst in wat er mist.</p>}
                {x.stand === 'vraag' && !alleenGewicht && !nee && <Button type="button" variant="ghost" disabled={bezig} onClick={() => setNee(true)}>Niet naar het schap</Button>}
                {x.stand === 'vraag' && nee && <div className={b.keuze}>
                    <label className={b.veld}>Waarom niet?<textarea rows={2} maxLength={500} value={reden} onChange={(e) => setReden(e.target.value)} /></label>
                    <p className={b.klein}>Dit geldt voor alles op deze kaart.{x.geboekt && ' Het kantoor vraagt het niet nog een keer.'}</p>
                    <div className={b.knoppen}>
                        <Button type="button" disabled={bezig || !reden.trim()} onClick={() => doe(x, 'neeSchap', { reden: reden.trim() })}>Zet niets klaar</Button>
                        <Button type="button" variant="ghost" onClick={() => setNee(false)}>Terug</Button>
                    </div>
                </div>}
            </div>}

            {(x.stand === 'wacht' || x.stand === 'goedgekeurd') && <div className={s.knoppen}>
                {x.stand === 'goedgekeurd' && !x.geboekt && <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(x, 'kijkOpnieuw')}>Toch aanpassen</Button>}
                {(x.stand === 'wacht' || !x.boektZelf) && <Button type="button" variant="ghost" disabled={bezig} onClick={() => doe(x, 'sluitKaart')}>{x.stand === 'wacht' ? 'Laat dit zo, sluit de kaart' : 'Sluit deze kaart'}</Button>}
            </div>}

            {x.gedaan.length > 0 && <details className={s.meer} open={net || undefined}>
                <summary>Al op het schap: {producten(x.gedaan.length)}</summary>
                <Klaar stukken={x.stukken ?? []} gedaan={x.gedaan} />
                {x.stukken === null && <p className={b.letop}>De kaartjes en foto&apos;s zijn nu niet te lezen. Ververs de lijst straks nog eens.</p>}
            </details>}
        </div>
    );
}

export function SchapKaart(deel: Schapdeel) {
    return <li className={b.kaart}><p className={s.stap}>Naar het schap</p><h3 className={b.naam}>{deel.x.titel}</h3><Schap {...deel} /></li>;
}
