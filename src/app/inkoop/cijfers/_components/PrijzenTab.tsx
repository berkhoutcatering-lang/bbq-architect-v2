'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { FilterChips, Label, Leeg, Lijst, Melding, Werkbalk } from '@/components/werkblad/Werkblad';
import { margeVan } from '@/lib/kantoor/ontvangst/prijsrekenaar';
import { naarProduct, vooraf, voorstelVan, type InkoopProduct, type Voorstel, type Zonder } from '@/lib/inkoop/bonregels';
import { geenWinkelproduct, neemInkoopprijzenOver } from '../actions';
import { bedrag, dag, pct, perTekst } from './tekst';

type Filter = 'nieuw' | 'anders' | 'kiezen';
const MAX_RIJEN = 60;

export default function PrijzenTab({ voorstellen, zonder, klopt, producten, onthouden }: { voorstellen: Voorstel[]; zonder: Zonder[]; klopt: number; producten: InkoopProduct[]; onthouden: boolean }) {
    const toast = useToast();
    const router = useRouter();
    const [bezig, start] = useTransition();
    const [filter, setFilter] = useState<Filter>('nieuw');
    const [zoek, setZoek] = useState('');
    /** Producten die jij zelf bij een bonregel koos. */
    const [eigen, setEigen] = useState<Voorstel[]>([]);
    /** Alleen wat jij omzette; de rest volgt `vooraf`. */
    const [vink, setVink] = useState<Record<string, boolean>>({});
    const [weg, setWeg] = useState<Set<string>>(new Set());

    const alle = useMemo(() => {
        const zelf = new Set(eigen.map((v) => v.productId));
        return [...eigen, ...voorstellen.filter((v) => !zelf.has(v.productId))].filter((v) => !weg.has(v.sleutel));
    }, [eigen, voorstellen, weg]);
    const los = useMemo(() => { const zelf = new Set(eigen.map((v) => v.sleutel)); return zonder.filter((z) => !zelf.has(z.sleutel) && !weg.has(z.sleutel)); }, [zonder, eigen, weg]);
    const aan = (v: Voorstel) => vink[v.sleutel] ?? (vooraf(v) || v.zekerheid === 'gekoppeld' && v.huidigCents === null && v.letOp.length === 0);

    const q = zoek.trim().toLowerCase();
    const past = (...t: (string | null)[]) => !q || t.some((x) => x?.toLowerCase().includes(q));
    const nieuw = alle.filter((v) => v.huidigCents === null), anders = alle.filter((v) => v.huidigCents !== null);
    const rijen = (filter === 'anders' ? anders : nieuw).filter((v) => past(v.product, v.regel, v.leverancier));
    /* Wat al bij een product hoort staat bovenaan; de rest zijn vooral kosten en ingrediënten. */
    const losRijen = los.filter((z) => past(z.product, z.regel, z.leverancier)).sort((a, b) => Number(b.productId !== null) - Number(a.productId !== null));
    const gekozen = rijen.filter(aan);

    function overnemen() {
        const keuze = gekozen.map((v) => ({ sleutel: v.sleutel, productId: v.productId, cents: v.cents, huidigCents: v.huidigCents }));
        start(async () => {
            const r = await neemInkoopprijzenOver(keuze);
            if (r.error !== undefined) { toast(r.error, 'error'); return; }
            const { gelukt, veranderd } = r.data!;
            setEigen((e) => e.filter((v) => !gelukt.includes(v.productId)));
            toast(`${gelukt.length} ${gelukt.length === 1 ? 'inkoopprijs' : 'inkoopprijzen'} overgenomen${veranderd ? `. ${veranderd} niet: die waren intussen veranderd` : ''}`, veranderd ? 'warning' : 'success');
            router.refresh();
        });
    }

    function kies(z: Zonder, productId: string) {
        const p = producten.find((x) => x.id === productId);
        if (!p) return;
        const uit = naarProduct(z.prijs, p);
        if ('reden' in uit) { toast(`${p.naam}: ${uit.reden}.`, 'warning'); return; }
        setEigen((e) => [voorstelVan(z, p, uit, 'gekoppeld'), ...e.filter((v) => v.productId !== p.id)]);
        setFilter(p.inkoop_excl_cents === null ? 'nieuw' : 'anders');
        toast(`${p.naam}: ${bedrag(uit.cents)} ${perTekst(p.eenheid, p.prijs_per)}. Staat nu in de lijst om over te nemen.`, 'success');
    }

    function geen(z: Zonder) {
        start(async () => {
            const r = await geenWinkelproduct({ sleutel: z.sleutel });
            if (r.error !== undefined) { toast(r.error, 'error'); return; }
            setWeg((w) => new Set(w).add(z.sleutel));
        });
    }

    return (
        <>
            <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek product, bonregel of leverancier">
                <FilterChips<Filter> label="Welke prijzen" actief={filter} onKies={setFilter} opties={[
                    { id: 'nieuw', label: 'Nog leeg', aantal: nieuw.length },
                    { id: 'anders', label: 'Veranderd', aantal: anders.length },
                    { id: 'kiezen', label: 'Zelf kiezen', aantal: los.length },
                ]} />
            </Werkbalk>

            {filter !== 'kiezen' ? (
                <>
                    {rijen.length > 0 && (
                        <div className="ik-balk">
                            <span>{gekozen.length} van {rijen.length} aangevinkt</span>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVink((v) => ({ ...v, ...Object.fromEntries(rijen.map((r) => [r.sleutel, gekozen.length === 0])) }))}>{gekozen.length === 0 ? 'Alles aan' : 'Alles uit'}</button>
                            <Button onClick={overnemen} disabled={bezig || gekozen.length === 0}>{bezig ? 'Bezig…' : gekozen.length === 1 ? 'Neem 1 prijs over' : `Neem ${gekozen.length} prijzen over`}</Button>
                        </div>
                    )}
                    <Lijst kop={filter === 'nieuw' ? 'Prijs gevonden op een bon' : 'De bon zegt iets anders dan je product'} voet={klopt > 0 ? `Bij ${klopt} producten klopt de prijs al met de laatste bon.` : undefined}>
                        {rijen.length === 0 ? <Leeg icoon={<CheckCircle2 size={20} />} titel={q ? 'Niets gevonden' : 'Niets om over te nemen'} /> : rijen.map((v) => <VoorstelRij key={v.sleutel} v={v} aan={aan(v)} zet={(x) => setVink((k) => ({ ...k, [v.sleutel]: x }))} />)}
                    </Lijst>
                </>
            ) : (
                <>
                    {!onthouden && <Melding>Een regel wegzetten als “geen winkelproduct” kan pas na een aanpassing in de database. Een product kiezen kan al wel.</Melding>}
                    <Lijst kop="Bonregels zonder prijsvoorstel" voet={losRijen.length > MAX_RIJEN ? `Nog ${losRijen.length - MAX_RIJEN} regels. Zoek hierboven om ze te vinden.` : undefined}>
                        {losRijen.length === 0 ? <Leeg titel={q ? 'Niets gevonden' : 'Geen losse bonregels'} /> : losRijen.slice(0, MAX_RIJEN).map((z) => (
                            <div key={z.sleutel} className="wb-rij ik-rij">
                                <span className="wb-rij-tekst">
                                    <span className="wb-rij-titel">{z.regel}</span>
                                    <span className="wb-rij-sub">{z.leverancier ?? 'Leverancier onbekend'}, {dag(z.datum)}. {z.product ? `${z.product}: ${z.reden}` : 'Geen product gevonden'}.</span>
                                </span>
                                <span className="ik-kies">
                                    {'reden' in z.prijs && !z.prijs.doos ? <Label toon="stil">Zelf invullen bij het product</Label> : (
                                        <select className="form-select" aria-label={`Product bij ${z.regel}`} value="" onChange={(e) => kies(z, e.target.value)}>
                                            <option value="">Kies product…</option>
                                            {producten.map((p) => <option key={p.id} value={p.id}>{p.naam}</option>)}
                                        </select>
                                    )}
                                    {onthouden && <button type="button" className="btn btn-ghost btn-sm" disabled={bezig} onClick={() => geen(z)}>Geen winkelproduct</button>}
                                </span>
                            </div>
                        ))}
                    </Lijst>
                </>
            )}
        </>
    );
}

function VoorstelRij({ v, aan, zet }: { v: Voorstel; aan: boolean; zet: (aan: boolean) => void }) {
    const marge = v.verkoopCents && v.btwPct !== null ? margeVan(v.cents, v.verkoopCents, v.btwPct) : null;
    return (
        <label className="wb-rij ik-rij ik-vink">
            <input type="checkbox" checked={aan} onChange={(e) => zet(e.target.checked)} aria-label={`${v.product} overnemen`} />
            <span className="wb-rij-tekst">
                <span className="wb-rij-titel">{v.product}</span>
                <span className="wb-rij-sub">{v.regel}</span>
                <span className="wb-rij-sub">{v.leverancier ?? 'Leverancier onbekend'}, {dag(v.datum)}: {v.hoe}</span>
                {(v.zekerheid === 'waarschijnlijk' || v.letOp.length > 0) && (
                    <span className="ik-labels">
                        {v.zekerheid === 'waarschijnlijk' && <Label toon="info">Naam is niet precies gelijk</Label>}
                        {v.letOp.map((l) => <Label key={l} toon="let">{l[0].toUpperCase() + l.slice(1)}</Label>)}
                    </span>
                )}
            </span>
            <span className="ik-prijs">
                <b>{bedrag(v.cents)}</b>
                <span>{perTekst(v.eenheid, v.prijsPer)}</span>
                {v.huidigCents !== null && <span>nu {bedrag(v.huidigCents)}</span>}
                {marge !== null && <span>marge {pct(marge)}</span>}
            </span>
        </label>
    );
}
