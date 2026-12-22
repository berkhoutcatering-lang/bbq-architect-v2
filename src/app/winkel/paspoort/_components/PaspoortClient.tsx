'use client';

/**
 * Eén productpaspoort: per vakje de status (grijs leeg, oranje concept,
 * groen klaar), de waarde, de bron en wat jij ermee doet.
 * Agents leveren concepten; alleen jij zet iets op klaar.
 */
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Sparkles } from 'lucide-react';
import '@/styles/paspoort.css';
import { Werkblad, WerkbladKop, Melding } from '@/components/werkblad/Werkblad';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { VAKJES, PRODUCT_VAKJES, tel, productVolledig, type Groep, type Vakje, type Vakjes } from '@/lib/kantoor/paspoort/vakjes';

type AgentNaam = 'feitenzoeker' | 'smaakschrijver' | 'combinatiemaker' | 'cijfervoorsteller';
const AGENT_KNOPPEN: { agent: AgentNaam; label: string }[] = [
    { agent: 'feitenzoeker', label: 'Feitenzoeker' },
    { agent: 'smaakschrijver', label: 'Smaakschrijver' },
    { agent: 'combinatiemaker', label: 'Combinatiemaker' },
    { agent: 'cijfervoorsteller', label: 'Cijfervoorsteller' },
];
const GROEPEN: Groep[] = ['Product', 'Jij', 'Inkoop', 'Studio', 'Content'];
const GROEP_ZIN: Record<Groep, string> = {
    Product: 'Feiten en smaak (dit deel)',
    Jij: 'Alleen jij',
    Inkoop: 'Vult Inkoop',
    Studio: 'Vult de Studio',
    Content: 'Vult Content',
};
/** Vakjes die jij hier zelf kunt invullen. */
const ZELF: Record<string, string> = {
    alcohol: 'bv. 6,5', stijl: 'bv. saison', inhoud_cl: 'bv. 33', proefnotitie: 'wat proef je?',
    hb_cijfer: 'bv. 8,5', allergenen: 'bv. gerst, tarwe (leeg = geen)', smaaktekst: '2-3 zinnen',
};

const fmt = (n: unknown) => (typeof n === 'number' ? String(n).replace('.', ',') : String(n));

function Waarde({ k, v }: { k: string; v: Vakje }) {
    if (v.status === 'leeg') return null;
    const w = v.waarde as unknown;
    if (k === 'smaakprofiel' && w && typeof w === 'object') {
        return (
            <div className="pp-stippen pp-waarde">
                {Object.entries(w as Record<string, number>).map(([s, n]) => (
                    <span key={s} style={{ display: 'contents' }}><span>{s}</span><b>{'●'.repeat(n)}{'○'.repeat(5 - n)}</b></span>
                ))}
            </div>
        );
    }
    if (k === 'combinatie' && w && typeof w === 'object') return <div className="pp-waarde">{(w as { tekst: string }).tekst}</div>;
    if (k === 'cijfervoorstel' && w && typeof w === 'object') return <div className="pp-waarde"><b>{fmt((w as { cijfer: number }).cijfer)}</b></div>;
    if (k === 'alcohol') return <div className="pp-waarde">{fmt(w)}%</div>;
    if (k === 'inhoud_cl') return <div className="pp-waarde">{fmt(w)} cl</div>;
    if (Array.isArray(w)) return <div className="pp-waarde">{w.length ? w.join(', ') : 'geen'}</div>;
    return <div className="pp-waarde">{fmt(w)}</div>;
}

export default function PaspoortClient({ productId }: { productId: string }) {
    const toast = useToast();
    const [naam, setNaam] = useState('');
    const [vakjes, setVakjes] = useState<Vakjes | null>(null);
    const [bezig, setBezig] = useState<string | null>(null);
    const [invoer, setInvoer] = useState<Record<string, string>>({});
    const [winkel, setWinkel] = useState<{ veld: string; oud: unknown; nieuw: unknown }[] | null>(null);

    const laad = useCallback(async () => {
        const r = await fetch(`/api/kantoor/paspoort?productId=${productId}`, { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok) { toast(j.error ?? 'Laden mislukt', 'error'); return; }
        setNaam(j.product.naam);
        setVakjes(j.paspoort.vakjes);
    }, [productId, toast]);

    useEffect(() => { void laad(); }, [laad]);

    async function agent(a: AgentNaam) {
        setBezig(a);
        try {
            const r = await fetch('/api/kantoor/paspoort/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ productId, agent: a }) });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error ?? 'mislukt');
            setVakjes(j.paspoort.vakjes);
            const kosten = j.kostenCents ? ` · € ${(j.kostenCents / 100).toFixed(2).replace('.', ',')}` : '';
            toast(j.nietGedraaid ? `Niet gedraaid: ${j.nietGedraaid}` : `Klaar${kosten}`, 'success');
        } catch (e) {
            toast(e instanceof Error ? e.message : 'mislukt', 'error');
        } finally {
            setBezig(null);
        }
    }

    async function klik(key: string, actie: 'goedkeuren' | 'invullen' | 'leegmaken') {
        setBezig(key);
        try {
            const r = await fetch('/api/kantoor/paspoort', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ productId, key, actie, waarde: invoer[key] }) });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error ?? 'mislukt');
            setVakjes(j.paspoort.vakjes);
            setInvoer((i) => ({ ...i, [key]: '' }));
        } catch (e) {
            toast(e instanceof Error ? e.message : 'mislukt', 'error');
        } finally {
            setBezig(null);
        }
    }

    async function naarWinkel(schrijf: boolean) {
        setBezig('winkel');
        try {
            const r = await fetch('/api/kantoor/paspoort/naar-winkel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ productId, schrijf }) });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error ?? 'mislukt');
            setWinkel(schrijf ? null : j.wijzigingen);
            if (schrijf) toast(`${j.wijzigingen.length} velden in de winkel gezet`, 'success');
        } catch (e) {
            toast(e instanceof Error ? e.message : 'mislukt', 'error');
        } finally {
            setBezig(null);
        }
    }

    if (!vakjes) return <Werkblad maat="smal"><WerkbladKop titel="Paspoort" terug={{ label: 'Paspoorten', href: '/winkel/paspoort' }} /></Werkblad>;
    const t = tel(vakjes, PRODUCT_VAKJES);

    return (
        <Werkblad maat="smal">
            <WerkbladKop
                titel={naam}
                terug={{ label: 'Paspoorten', href: '/winkel/paspoort' }}
                zin={productVolledig(vakjes) ? 'Paspoort van Product volledig.' : `${t.klaar} klaar · ${t.concept} concept · ${t.leeg} leeg (Product en jij)`}
            />
            <div className="pp-agents">
                {AGENT_KNOPPEN.map((a) => (
                    <Button key={a.agent} variant="ghost" size="sm" icon={<Sparkles size={14} />} loading={bezig === a.agent} disabled={!!bezig} onClick={() => agent(a.agent)}>
                        {a.label}
                    </Button>
                ))}
            </div>

            {GROEPEN.map((g) => (
                <section key={g}>
                    <div className="pp-groep">{GROEP_ZIN[g]}</div>
                    {VAKJES.filter((d) => d.groep === g).map((d) => {
                        const v = vakjes[d.key] ?? { status: 'leeg' };
                        const magZelf = d.key in ZELF && (g === 'Product' || g === 'Jij');
                        return (
                            <div key={d.key} className="pp-vakje">
                                <span className={`pp-stip pp-${v.status}`} title={v.status} />
                                <div>
                                    <div className="pp-kop">
                                        <span className="pp-label">{d.label}</span>
                                        <span className="pp-wie">{v.status} · {v.door === 'jij' ? 'jij' : v.door === 'claude' ? `${d.wie} (AI)` : v.door === 'code' ? 'code' : d.wie}</span>
                                    </div>
                                    <Waarde k={d.key} v={v} />
                                    {v.melding && <div className="pp-melding">{v.melding}</div>}
                                    {v.bron?.url && (
                                        <div className="pp-bron"><a href={v.bron.url} target="_blank" rel="noreferrer">{v.bron.titel} <ExternalLink size={11} /></a></div>
                                    )}
                                    {(g === 'Product' || g === 'Jij') && (
                                        <div className="pp-knoppen">
                                            {v.status === 'concept' && (
                                                <Button variant="green" size="sm" disabled={!!bezig} onClick={() => klik(d.key, 'goedkeuren')}>Klopt, klaar</Button>
                                            )}
                                            {magZelf && (
                                                <>
                                                    <input className="pp-invoer" style={{ flex: '1 1 160px', width: 'auto' }} placeholder={ZELF[d.key]}
                                                        value={invoer[d.key] ?? ''} onChange={(e) => setInvoer((i) => ({ ...i, [d.key]: e.target.value }))} />
                                                    <Button variant="ghost" size="sm" disabled={!!bezig || (d.key !== 'allergenen' && !invoer[d.key])} onClick={() => klik(d.key, 'invullen')}>Zelf invullen</Button>
                                                </>
                                            )}
                                            {v.status !== 'leeg' && (
                                                <Button variant="ghost" size="sm" disabled={!!bezig} onClick={() => klik(d.key, 'leegmaken')}>Leegmaken</Button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </section>
            ))}

            <div className="pp-groep">Naar de winkel</div>
            <Melding>Alleen vakjes die klaar zijn: alcohol, stijl, inhoud, lekker bij en allergenen. Eerst kijken, dan zetten.</Melding>
            <div className="pp-knoppen">
                <Button variant="ghost" size="sm" disabled={!!bezig} onClick={() => naarWinkel(false)}>Wat verandert er?</Button>
                {winkel && winkel.length > 0 && (
                    <Button variant="brand" size="sm" disabled={!!bezig} onClick={() => naarWinkel(true)}>Ja, zet in de winkel</Button>
                )}
            </div>
            {winkel && (
                <div className="pp-vakje" style={{ display: 'block' }}>
                    {winkel.length === 0 ? 'Niets te veranderen.' : winkel.map((w) => (
                        <div key={w.veld}>{w.veld}: {JSON.stringify(w.oud)} → <b>{JSON.stringify(w.nieuw)}</b></div>
                    ))}
                </div>
            )}
        </Werkblad>
    );
}
