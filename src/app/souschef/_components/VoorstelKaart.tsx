'use client';
import { useRef, useState } from 'react';
import type { KaartWeergave } from '@/lib/souschef/weergave';
import type { VoorstelKaart as Voorstel } from '@/lib/souschef/kaarten';
import { bevestigVoorstel } from '../acties';
import s from './souschef.module.css';
import Link from 'next/link';
import Button from '@/components/Button';

type Props = { kaart: Extract<KaartWeergave, { soort: 'voorstel' }> };
type Velden = Record<string, unknown>;

/** Welke velden je bij Aanpassen kunt wijzigen, met hun naam en soort vakje. */
const BEWERK: Record<Voorstel['type'], [sleutel: string, label: string, soort: 'tekst' | 'datum' | 'tijd' | 'getal' | 'lang' | 'moment'][]> = {
    bestelling: [['naam', 'Naam', 'tekst'], ['telefoon', 'Telefoon', 'tekst'], ['ophaaldag', 'Ophaaldag', 'datum'], ['tijd', 'Tijd', 'tijd'], ['wens', 'Wens', 'lang']],
    klus: [['naam', 'Wat', 'tekst'], ['datum', 'Datum', 'datum'], ['start_tijd', 'Begint', 'tijd'], ['eind_tijd', 'Eindigt', 'tijd'], ['adres', 'Waar', 'tekst'], ['klant', 'Klant', 'tekst'], ['gasten', 'Gasten', 'getal'], ['notitie', 'Notitie', 'lang']],
    notitie: [['tekst', 'Tekst', 'lang'], ['moment', 'Herinnering', 'moment']],
    scherm: [['code', 'Code', 'tekst'], ['naam', 'Naam van het scherm', 'tekst']],
    mailbon: [],
};

type Regel = { slug?: string | null; omschrijving?: string; aantal?: number; gram?: number };

const JA: Record<Voorstel['type'], string> = { bestelling: 'Ja, zet erin', klus: 'Ja, zet erin', notitie: 'Ja, noteer', scherm: 'Ja, koppel', mailbon: 'Ja, zet in kistje' };
const MOMENTEN: [string, string][] = [['geen', 'Geen'], ['vanavond', 'Vanavond'], ['morgenochtend', 'Morgenochtend']];

/** "Klopt dit?" — er gebeurt pas iets na Ja. */
export default function VoorstelKaart({ kaart }: Props) {
    const [status, setStatus] = useState(kaart.status);
    const [uitslag, setUitslag] = useState<string | undefined>(kaart.uitslag);
    /* Bij een eerder mislukte poging staat de fout in uitslag. */
    const [fout, setFout] = useState<string | null>(kaart.status === 'mislukt' ? kaart.uitslag ?? null : null);
    const [bezig, setBezig] = useState(false);
    const [velden, setVelden] = useState<Velden | null>(null);

    const zet = (k: string, v: unknown) => setVelden((o) => ({ ...(o ?? {}), [k]: v }));
    const zetRegel = (i: number, k: 'aantal' | 'gram', v: number) => setVelden((o) => {
        const regels = [...((o?.regels as Regel[]) ?? [])];
        regels[i] = { ...regels[i], [k]: v };
        return { ...(o ?? {}), regels };
    });

    const loopt = useRef(false);
    async function ja() {
        if (loopt.current) return;
        loopt.current = true;
        setBezig(true);
        setFout(null);
        const uit = await bevestigVoorstel({ id: kaart.voorstelId, ...(velden ? { velden } : {}) });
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
            </div>
        );
    }

    /* Een regel zonder gekozen product kan nooit door; dat los je op in het gesprek. */
    const regels = ((velden ?? (kaart.velden as Velden | null))?.regels as Regel[] | undefined) ?? [];
    const productOntbreekt = kaart.type === 'bestelling' && regels.some((r) => !r.slug);
    /* Na Aanpassen mag Ja weer: de server controleert alles opnieuw. */
    const kan = (kaart.kanBevestigen || velden !== null) && !productOntbreekt && !bezig;
    return (
        <div className={s.kaart}>
            <div className={s.kaartKop} style={{ marginTop: 0 }}>Klopt dit?</div>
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
                                : soort === 'lang'
                                ? <textarea rows={2} value={String(velden[k] ?? '')} onChange={(e) => zet(k, e.target.value)} />
                                : <input
                                    type={soort === 'datum' ? 'date' : soort === 'tijd' ? 'time' : soort === 'getal' ? 'number' : 'text'}
                                    inputMode={soort === 'getal' || k === 'code' ? 'numeric' : undefined}
                                    value={velden[k] == null ? '' : String(velden[k])}
                                    onChange={(e) => zet(k, soort === 'getal' ? Number(e.target.value) : soort === 'tijd' && !e.target.value ? null : e.target.value)} />}
                        </label>
                    ))}
                    {kaart.type === 'bestelling' && ((velden.regels as Regel[]) ?? []).map((r, i) => (
                        <label key={i} className={s.veld}>
                            {r.omschrijving}{r.gram != null ? ' (gram)' : ' (aantal)'}
                            <input type="number" inputMode="numeric" min={1} value={r.gram ?? r.aantal ?? ''}
                                onChange={(e) => zetRegel(i, r.gram != null ? 'gram' : 'aantal', Number(e.target.value))} />
                        </label>
                    ))}
                </div>
            ) : (
                <div className={s.regels}>
                    {kaart.regels.map((r, i) => <span key={i} style={{ display: 'contents' }}><span className={s.label}>{r.label}</span><span className={s.waarde}>{r.waarde}</span></span>)}
                </div>
            )}
            {kaart.waarschuwingen.map((w, i) => <div key={i} className={s.waarschuwing}>{w}</div>)}
            <div className={s.knoppen}>
                <Button variant="ghost" type="button" className={`${s.knop} ${s.knopHoofd}`} disabled={!kan} onClick={ja}>{bezig ? 'Bezig…' : JA[kaart.type]}</Button>
                {!velden && BEWERK[kaart.type].length > 0 && <Button variant="ghost" type="button" className={s.knop} disabled={bezig} onClick={() => setVelden(structuredClone(kaart.velden) as Velden)}>Aanpassen</Button>}
                {velden && <Button variant="ghost" type="button" className={s.knop} disabled={bezig} onClick={() => setVelden(null)}>Terug</Button>}
            </div>
            {bezig && kaart.type === 'mailbon' && <div className={s.melding}>Ik haal de bijlage uit de mail en lees hem. Dat duurt even.</div>}
            {productOntbreekt && <div className={s.melding}>Zeg in het gesprek welk product je bedoelt; dan komt er een nieuw kaartje.</div>}
            {fout && <div className={`${s.melding} ${s.fout}`}>{fout}</div>}
            {status === 'bezig' && !bezig && !fout && <div className={s.melding}>Dit wordt al uitgevoerd.</div>}
        </div>
    );
}
