'use client';
import { useState } from 'react';
import type { KaartWeergave } from '@/lib/souschef/weergave';
import type { VoorstelKaart as Voorstel } from '@/lib/souschef/kaarten';
import { bevestigVoorstel } from '../acties';
import s from './souschef.module.css';

type Props = { kaart: Extract<KaartWeergave, { soort: 'voorstel' }> };
type Velden = Record<string, unknown>;

/** Welke velden je bij Aanpassen kunt wijzigen, met hun naam en soort vakje. */
const BEWERK: Record<Voorstel['type'], [sleutel: string, label: string, soort: 'tekst' | 'datum' | 'tijd' | 'getal' | 'lang'][]> = {
    bestelling: [['naam', 'Naam', 'tekst'], ['telefoon', 'Telefoon', 'tekst'], ['ophaaldag', 'Ophaaldag', 'datum'], ['tijd', 'Tijd', 'tijd'], ['wens', 'Wens', 'lang']],
    klus: [['naam', 'Wat', 'tekst'], ['datum', 'Datum', 'datum'], ['start_tijd', 'Begint', 'tijd'], ['eind_tijd', 'Eindigt', 'tijd'], ['adres', 'Waar', 'tekst'], ['klant', 'Klant', 'tekst'], ['gasten', 'Gasten', 'getal'], ['notitie', 'Notitie', 'lang']],
    notitie: [['tekst', 'Tekst', 'lang']],
    scherm: [['code', 'Code', 'tekst'], ['naam', 'Naam van het scherm', 'tekst']],
};

type Regel = { omschrijving?: string; aantal?: number; gram?: number };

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

    async function ja() {
        setBezig(true);
        setFout(null);
        const uit = await bevestigVoorstel({ id: kaart.voorstelId, ...(velden ? { velden } : {}) });
        setBezig(false);
        if (uit.ok === false) { setStatus('mislukt'); setFout(uit.fout); return; }
        setStatus('uitgevoerd');
        setUitslag(uit.tekst);
        setVelden(null);
    }

    if (status === 'uitgevoerd') {
        return (
            <div className={s.kaart}>
                <div className={s.kaartTitel}>{kaart.titel}</div>
                <div className={s.uitslag}><span className={s.vinkje}>✓</span><span>{uitslag ?? 'Gedaan.'}</span></div>
            </div>
        );
    }

    /* Na Aanpassen mag Ja weer: de server controleert alles opnieuw. */
    const kan = (kaart.kanBevestigen || velden !== null) && !bezig;
    return (
        <div className={s.kaart}>
            <div className={s.kaartKop} style={{ marginTop: 0 }}>Klopt dit?</div>
            <div className={s.kaartTitel}>{kaart.titel}</div>
            {velden ? (
                <div>
                    {BEWERK[kaart.type].map(([k, label, soort]) => (
                        <label key={k} className={s.veld}>
                            {label}
                            {soort === 'lang'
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
                <button type="button" className={`${s.knop} ${s.knopHoofd}`} disabled={!kan} onClick={ja}>{bezig ? 'Bezig…' : 'Ja, zet erin'}</button>
                {!velden && <button type="button" className={s.knop} disabled={bezig} onClick={() => setVelden(structuredClone(kaart.velden) as Velden)}>Aanpassen</button>}
                {velden && <button type="button" className={s.knop} disabled={bezig} onClick={() => setVelden(null)}>Terug</button>}
            </div>
            {fout && <div className={`${s.melding} ${s.fout}`}>{fout}</div>}
            {status === 'bezig' && !bezig && !fout && <div className={s.melding}>Dit wordt al uitgevoerd.</div>}
        </div>
    );
}
