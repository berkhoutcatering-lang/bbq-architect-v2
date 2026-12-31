'use client';
import { useEffect, useRef, useState } from 'react';
import type { KaartWeergave } from '@/lib/souschef/weergave';
import type { VoorstelKaart as Voorstel } from '@/lib/souschef/kaarten';
import { pasKeuzesToe, type Gekozen, type Keuze } from '@/lib/souschef/keuzes';
import { weekdag } from '@/lib/souschef/tijd';
import { prijsUitGewicht } from '@/lib/winkel/opGewicht';
import { BRON_LABEL, BRONNEN } from '@/lib/winkel/handmatig';
import { formatEur } from '@/lib/format';
import type { Uitslag } from '@/lib/souschef/uitvoeren';
import { bevestigVoorstel } from '../acties';
import s from './souschef.module.css';
import Link from 'next/link';
import Button from '@/components/Button';

/** Staat van een kaartje voor "Alles klopt": open, aan het aanpassen, of klaar. */
export type KaartStaat = 'open' | 'bewerken' | 'klaar';

type Props = {
    kaart: Extract<KaartWeergave, { soort: 'voorstel' }>;
    /** Uitslag van "Alles klopt", van buiten dit kaartje: bezig, of wat de server zei. */
    extern?: 'bezig' | Uitslag;
    onStaat?: (id: string, staat: KaartStaat) => void;
    /** Ja, uitgevoerd op de server; het proefscherm geeft een nep mee. */
    bevestig?: (invoer: { id: string; velden?: unknown }) => Promise<Uitslag>;
    /** Boven het kaartje, in plaats van "Klopt dit?". */
    kop?: string;
    /** Extra knoppen naast Ja, bv. "Geen bestelling". */
    extra?: React.ReactNode;
};
type Velden = Record<string, unknown>;

/** Welke velden je bij Aanpassen kunt wijzigen, met hun naam en soort vakje. */
const BEWERK: Record<Voorstel['type'], [sleutel: string, label: string, soort: 'tekst' | 'datum' | 'tijd' | 'getal' | 'lang' | 'moment' | 'bron'][]> = {
    bestelling: [['naam', 'Naam', 'tekst'], ['telefoon', 'Telefoon', 'tekst'], ['ophaaldag', 'Ophaaldag', 'datum'], ['tijd', 'Tijd', 'tijd'], ['bron', 'Binnen via', 'bron'], ['wens', 'Opmerking', 'lang']],
    klus: [['naam', 'Wat', 'tekst'], ['datum', 'Datum', 'datum'], ['start_tijd', 'Begint', 'tijd'], ['eind_tijd', 'Eindigt', 'tijd'], ['adres', 'Waar', 'tekst'], ['klant', 'Klant', 'tekst'], ['gasten', 'Gasten', 'getal'], ['notitie', 'Notitie', 'lang']],
    notitie: [['tekst', 'Tekst', 'lang'], ['moment', 'Herinnering', 'moment']],
    scherm: [['code', 'Code', 'tekst'], ['naam', 'Naam van het scherm', 'tekst']],
    mailbon: [],
    productfoto: [],
};

type Regel = { soort?: 'stuk' | 'gewicht' | 'op-maat'; slug?: string | null; omschrijving?: string; naam?: string; toelichting?: string; aantal?: number; gram?: number; stukCenten?: number | null };

/** 2350 → "23,50"; null → "". */
const euroVeld = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
/** "23,50", "€ 23", "" → centen of null (leeg = prijs volgt); undefined als het geen bedrag is. */
function leesCenten(t: string): number | null | undefined {
    const s = t.replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
    if (!s) return null;
    if (!/^\d+(\.\d{1,2})?$/.test(s)) return undefined;
    return Math.round(Number(s) * 100);
}

const JA: Record<Voorstel['type'], string> = { bestelling: 'Ja, zet erin', klus: 'Ja, zet erin', notitie: 'Ja, noteer', scherm: 'Ja, koppel', mailbon: 'Ja, zet in kistje', productfoto: 'Ja, zet erbij' };
const MOMENTEN: [string, string][] = [['geen', 'Geen'], ['vanavond', 'Vanavond'], ['morgenochtend', 'Morgenochtend']];

/** "8 × € 8,25 = € 66,00", zodra er een product gekozen is. */
function bedragTekst(r: Regel | undefined, o: Keuze['opties'][number]): string {
    const euro = (c: number) => formatEur(c / 100);
    if (o.perKg) return `Ongeveer ${euro(prijsUitGewicht(r?.gram ?? 0, o.centen))}, afrekenen na wegen.`;
    const n = r?.aantal ?? 1;
    return `${n} × ${euro(o.centen)} = ${euro(n * o.centen)}.${n < o.minimum ? ` Let op: vanaf ${o.minimum}.` : ''}`;
}

/** "Staat in het systeem. Is het deze?" Eén tik per product; de prijs staat erbij. */
function KiesProduct({ keuze, regel, gekozen, kies, vast }: { keuze: Keuze; regel: Regel | undefined; gekozen: string | null | undefined; kies: (slug: string | null) => void; vast: boolean }) {
    const optie = keuze.opties.find((o) => o.slug === gekozen);
    return (
        <div className={s.kies} role="group" aria-label={`Welk product is ${keuze.tekst}`} data-open={gekozen === undefined || undefined}>
            <p className={s.kiesVraag}>Is ‘{keuze.tekst}’ {keuze.opties.length > 1 ? 'een van deze' : 'deze'}?</p>
            {keuze.opties.map((o) => (
                <Button key={o.slug} variant="ghost" type="button" className={s.optie} disabled={vast} aria-pressed={gekozen === o.slug} onClick={() => kies(o.slug)}>
                    <span className={s.optieRij}><span>{o.naam}</span> <span className={s.optiePrijs}>{o.prijs}</span></span>
                </Button>
            ))}
            <Button variant="ghost" type="button" className={s.optie} disabled={vast} aria-pressed={gekozen === null} onClick={() => kies(null)}>
                <span className={s.optieRij}><span>Nee, op maat</span> <span className={s.optiePrijs}>prijs volgt</span></span>
            </Button>
            {optie && <div className={s.melding}>{bedragTekst(regel, optie)}</div>}
        </div>
    );
}

/** "Klopt dit?" — er gebeurt pas iets na Ja. */
export default function VoorstelKaart({ kaart, extern, onStaat, bevestig = bevestigVoorstel, kop = 'Klopt dit?', extra }: Props) {
    const [status, setStatus] = useState(kaart.status);
    const [uitslag, setUitslag] = useState<string | undefined>(kaart.uitslag);
    /* Bij een eerder mislukte poging staat de fout in uitslag. */
    const [fout, setFout] = useState<string | null>(kaart.status === 'mislukt' ? kaart.uitslag ?? null : null);
    const [bezig, setBezig] = useState(false);
    const [velden, setVelden] = useState<Velden | null>(null);

    /* Los van Aanpassen: de gekozen producten en de dag die op het briefje ontbrak. */
    const [gekozen, setGekozen] = useState<Gekozen>({});
    const [dag, setDag] = useState('');
    const rauw = velden ?? (kaart.velden as Velden);
    const rauweRegels = (rauw?.regels as Regel[] | undefined) ?? [];
    const keuzes = kaart.type === 'bestelling' ? kaart.keuzes ?? [] : [];
    /* Zelf een prijs ingevuld bij Aanpassen: dan is er niets meer te kiezen. */
    const kiesbaar = keuzes.filter((k) => !(rauweRegels[k.regel]?.soort === 'op-maat' && rauweRegels[k.regel]?.stukCenten != null));
    const nogKiezen = kiesbaar.some((k) => gekozen[k.regel] === undefined);
    const dagMist = kaart.type === 'bestelling' && !!kaart.dagOntbreekt && !dag && !rauw?.ophaaldag;
    const geraakt = velden !== null || dag !== '' || Object.keys(gekozen).length > 0;
    /** Wat er naar de server gaat: zijn aanpassingen, met de dag en de gekozen producten erin. */
    const samen = (): Velden => ({
        ...rauw,
        ...(dag && !rauw?.ophaaldag ? { ophaaldag: dag } : {}),
        ...(kiesbaar.length ? { regels: pasKeuzesToe(rauweRegels, Object.fromEntries(kiesbaar.map((k) => [k.regel, gekozen[k.regel] ?? null]))) } : {}),
    });

    const zet = (k: string, v: unknown) => setVelden((o) => ({ ...(o ?? {}), [k]: v }));
    const zetRegel = (i: number, k: keyof Regel, v: Regel[keyof Regel]) => setVelden((o) => {
        const regels = [...((o?.regels as Regel[]) ?? [])];
        regels[i] = { ...regels[i], [k]: v };
        return { ...(o ?? {}), regels };
    });
    /* Wat er in de prijsvakjes getypt is, per regel; pas bij een geldig bedrag gaat het in velden. */
    const [prijzen, setPrijzen] = useState<Record<number, string>>({});
    const prijsFout = Object.values(prijzen).some((t) => leesCenten(t) === undefined);

    /* "Alles klopt" bevestigt dit kaartje van buitenaf: bijwerken zodra die uitslag verandert. */
    const [vorigExtern, setVorigExtern] = useState(extern);
    if (extern !== vorigExtern) {
        setVorigExtern(extern);
        if (extern === 'bezig') { setBezig(true); setFout(null); }
        else if (extern) {
            setBezig(false);
            if (extern.ok === false) { setStatus((oud) => (oud === 'uitgevoerd' ? oud : 'mislukt')); setFout(extern.fout); }
            else { setStatus('uitgevoerd'); setUitslag(extern.tekst); setVelden(null); }
        }
    }

    const id = kaart.voorstelId;
    useEffect(() => {
        onStaat?.(id, status === 'uitgevoerd' ? 'klaar' : geraakt ? 'bewerken' : 'open');
    }, [onStaat, id, status, geraakt]);

    const loopt = useRef(false);
    async function ja() {
        if (loopt.current) return;
        loopt.current = true;
        setBezig(true);
        setFout(null);
        const uit = await bevestig({ id: kaart.voorstelId, ...(geraakt ? { velden: samen() } : {}) }).catch((): Uitslag => ({ ok: false, fout: 'Geen verbinding. Probeer het opnieuw.' }));
        setBezig(false);
        loopt.current = false;
        if (uit.ok === false) { setStatus((oud) => (oud === 'uitgevoerd' ? oud : 'mislukt')); setFout(uit.fout); return; }
        setStatus('uitgevoerd');
        setUitslag(uit.tekst);
        setVelden(null);
    }

    if (status === 'uitgevoerd') {
        return (
            <div className={s.kaart}>
                <div className={s.kaartTitel}>{kaart.titel}</div>
                <div className={s.uitslag}><span className={s.vinkje}>✓</span><span>{uitslag ?? 'Gedaan.'}</span></div>
                {kaart.type === 'mailbon' && <div className={s.knoppen}><Link className={s.knop} href="/archief">Bekijk in het bonnenkistje</Link></div>}
                {kaart.type === 'productfoto' && <div className={s.knoppen}><Link className={s.knop} href="/voorraad/winkel">Bekijk in de winkelvoorraad</Link></div>}
            </div>
        );
    }

    /* Na Aanpassen mag Ja weer: de server controleert alles opnieuw. Een regel zonder product gaat op maat. */
    const kan = (kaart.kanBevestigen || velden !== null) && !prijsFout && !bezig && !nogKiezen && !dagMist;
    return (
        <div className={s.kaart}>
            <div className={s.kaartKop} style={{ marginTop: 0 }}>{kop}</div>
            <div className={s.kaartTitel}>{kaart.titel}</div>
            {velden ? (
                <div>
                    {BEWERK[kaart.type].map(([k, label, soort]) => (
                        <label key={k} className={s.veld}>
                            {label}
                            {soort === 'moment'
                                ? (
                                    <select value={typeof velden[k] === 'string' ? String(velden[k]) : 'geen'} onChange={(e) => zet(k, e.target.value)}>
                                        {typeof velden[k] === 'object' && velden[k] !== null && <option value="geen" disabled>{`${(velden[k] as { datum: string }).datum} ${(velden[k] as { tijd: string }).tijd}`}</option>}
                                        {MOMENTEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
                                    </select>
                                )
                                : soort === 'bron'
                                ? <select value={String(velden[k] ?? 'anders')} onChange={(e) => zet(k, e.target.value)}>{BRONNEN.map((b) => <option key={b} value={b}>{BRON_LABEL[b]}</option>)}</select>
                                : soort === 'lang'
                                ? <textarea rows={2} value={String(velden[k] ?? '')} onChange={(e) => zet(k, e.target.value)} />
                                : <input
                                    type={soort === 'datum' ? 'date' : soort === 'tijd' ? 'time' : soort === 'getal' ? 'number' : 'text'}
                                    inputMode={soort === 'getal' || k === 'code' ? 'numeric' : undefined}
                                    value={velden[k] == null ? '' : String(velden[k])}
                                    onChange={(e) => zet(k, soort === 'getal' ? Number(e.target.value) : soort === 'tijd' && !e.target.value ? null : e.target.value)} />}
                        </label>
                    ))}
                    {kaart.type === 'bestelling' && ((velden.regels as Regel[]) ?? []).map((r, i) => r.soort === 'op-maat' ? (
                        <fieldset key={i} className={s.regelVak}>
                            <legend>Regel {i + 1}</legend>
                            <label className={s.veld}>
                                Naam
                                <input type="text" value={r.naam ?? ''} onChange={(e) => zetRegel(i, 'naam', e.target.value)} />
                            </label>
                            <label className={s.veld}>
                                Aantal
                                <input type="number" inputMode="numeric" min={1} value={r.aantal ?? ''} onChange={(e) => zetRegel(i, 'aantal', Number(e.target.value))} />
                            </label>
                            <label className={s.veld}>
                                Toelichting
                                <textarea rows={2} value={r.toelichting ?? ''} onChange={(e) => zetRegel(i, 'toelichting', e.target.value)} />
                            </label>
                            <label className={s.veld}>
                                Prijs per stuk (leeg = prijs volgt)
                                <input type="text" inputMode="decimal" placeholder="prijs volgt" value={prijzen[i] ?? euroVeld(r.stukCenten)}
                                    onChange={(e) => {
                                        const t = e.target.value;
                                        setPrijzen((p) => ({ ...p, [i]: t }));
                                        const c = leesCenten(t);
                                        if (c !== undefined) zetRegel(i, 'stukCenten', c);
                                    }} />
                            </label>
                            {leesCenten(prijzen[i] ?? '') === undefined && <div className={`${s.melding} ${s.fout}`}>Vul een bedrag in, bijvoorbeeld 23,50, of laat het leeg.</div>}
                        </fieldset>
                    ) : (
                        <label key={i} className={s.veld}>
                            {r.omschrijving}{r.gram != null ? ' (gram)' : ' (aantal)'}
                            <input type="number" inputMode="numeric" min={1} value={r.gram ?? r.aantal ?? ''}
                                onChange={(e) => zetRegel(i, r.gram != null ? 'gram' : 'aantal', Number(e.target.value))} />
                        </label>
                    ))}
                    {kaart.type === 'bestelling' && (
                        <label className={s.vinkVeld}>
                            <input type="checkbox" checked={velden.aantalOnzeker === true} onChange={(e) => zet('aantalOnzeker', e.target.checked)} />
                            Aantal nog niet zeker
                        </label>
                    )}
                </div>
            ) : (
                <div className={s.regels}>
                    {kaart.regels.map((r, i) => <span key={i} style={{ display: 'contents' }}><span className={s.label}>{r.label}</span><span className={s.waarde}>{r.waarde}</span></span>)}
                </div>
            )}
            {kaart.dagOntbreekt && !rauw?.ophaaldag && !velden && (
                <label className={s.dagMist} data-mist={dagMist || undefined}>
                    <b>{dagMist ? 'De ophaaldag ontbreekt' : 'Ophalen op'}</b>
                    <input type="date" value={dag} onChange={(e) => setDag(e.target.value)} disabled={bezig} />
                    {dag && weekdag(dag) < 3 && <span>Ophalen kan wo t/m za.</span>}
                </label>
            )}
            {kiesbaar.map((k) => <KiesProduct key={k.regel} keuze={k} regel={rauweRegels[k.regel]} gekozen={gekozen[k.regel]} vast={bezig} kies={(slug) => setGekozen((o) => ({ ...o, [k.regel]: slug }))} />)}
            {kaart.waarschuwingen.map((w, i) => <div key={i} className={s.waarschuwing}>{w}</div>)}
            <div className={s.knoppen}>
                <Button variant="ghost" type="button" className={`${s.knop} ${s.knopHoofd}`} disabled={!kan} onClick={ja}>{bezig ? 'Bezig…' : JA[kaart.type]}</Button>
                {!velden && BEWERK[kaart.type].length > 0 && <Button variant="ghost" type="button" className={s.knop} disabled={bezig} onClick={() => setVelden({ ...structuredClone(kaart.velden) as Velden, ...(dag ? { ophaaldag: dag } : {}) })}>Aanpassen</Button>}
                {velden && <Button variant="ghost" type="button" className={s.knop} disabled={bezig} onClick={() => { setVelden(null); setPrijzen({}); }}>Terug</Button>}
                {extra}
            </div>
            {!bezig && (dagMist || nogKiezen) && <div className={s.melding}>{[dagMist ? 'vul de dag in' : '', nogKiezen ? 'kies het product' : ''].filter(Boolean).join(' en ').replace(/^./, (c) => c.toUpperCase())}. Daarna kan het erin.</div>}
            {bezig && kaart.type === 'mailbon' && <div className={s.melding}>Ik haal de bijlage uit de mail en lees hem. Dat duurt even.</div>}
            {fout && <div className={`${s.melding} ${s.fout}`}>{fout}</div>}
            {status === 'bezig' && !bezig && !fout && <div className={s.melding}>Dit wordt al uitgevoerd.</div>}
        </div>
    );
}
