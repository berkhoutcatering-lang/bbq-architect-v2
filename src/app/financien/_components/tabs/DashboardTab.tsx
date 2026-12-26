'use client';
/* Dashboard van Financiën: hoe staat het jaar ervoor. Omzet, kosten en resultaat komen uit dezelfde
   resultatenrekening als Winst & verlies, zodat er nooit twee uitkomsten naast elkaar staan. */

import Link from 'next/link';
import { BarChart3, Crosshair } from 'lucide-react';
import PageSection from '@/components/PageSection';
import TransportBlock from '@/components/TransportBlock';
import { Cijfer, Cijfers, Melding } from '@/components/werkblad/Werkblad';
import type { Resultatenrekening } from '@/lib/financeAnalytics';
import { formatPercent } from '@/lib/format';
import { herkomst, type Jaaromzet } from '@/lib/jaaromzet';
import { fmt, MAANDEN_KORT } from '@/lib/utils';
import MarktPulseWidget from '../MarktPulseWidget';
import KostenAnomalieDonut from '../sections/KostenAnomalieDonut';

/** Wat er op grond van geaccepteerde offertes en gewerkte uren te verwachten was, per maand. */
export interface VerwachtMaand { omzet: number; foodcost: number; laborHours: number; laborCost: number; offerteCount: number }

interface Props {
    jaar: number;
    /** null = de kassa is nog niet gelezen of niet te lezen; dan een streepje in plaats van een half bedrag. */
    resultaat: Resultatenrekening | null;
    /** Omzet zonder btw. Die kennen we ook als de inkoopbonnen er niet zijn. */
    omzet: Jaaromzet | null;
    /** Inkoopbonnen zonder btw. Die kennen we ook als de kassa er niet is. */
    kosten: { bedrag: number; aantal: number } | null;
    wacht: string;
    verwacht: { maanden: VerwachtMaand[]; foodcost: number; uren: number };
    openstaand: { bedrag: number; aantal: number } | null;
    bonnenZonderCategorie: number;
    vergetenKlokken: number;
}

const kopje = { fontSize: 14, fontWeight: 600, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 8 } as const;

function Staaf({ naam, bedrag, deel, kleur }: { naam: string; bedrag: string; deel: number; kleur: string }) {
    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, marginBottom: 6 }}>
                <span style={{ color: 'var(--muted)' }}>{naam}</span>
                <span style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>{bedrag}</span>
            </div>
            <div style={{ height: 6, background: 'color-mix(in srgb, var(--text) 5%, transparent)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${Math.min(100, Math.max(0, deel))}%`, background: kleur }} />
            </div>
        </div>
    );
}

export default function DashboardTab({ jaar, resultaat, omzet, kosten, wacht, verwacht, openstaand, bonnenZonderCategorie, vergetenKlokken }: Props) {
    const nu = new Date().getMonth();
    const maand = resultaat?.per_maand[nu], bron = resultaat?.omzet_bron.maanden[nu], v = verwacht.maanden[nu];
    const maandNaam = new Date(jaar, nu, 1).toLocaleString('nl-NL', { month: 'long' });
    const hoogste = Math.max(1000, ...(resultaat?.per_maand ?? []).map((m) => m.omzet));
    const marge = maand && maand.omzet > 0 ? (maand.resultaat / maand.omzet) * 100 : null;

    return (
        <>
            <Cijfers>
                <Cijfer kop="Omzet" waarde={omzet ? fmt(omzet.totaal) : null} sub={omzet ? `Zonder btw${omzet.totaal > 0 ? ` · ${herkomst(omzet)}` : ''}` : wacht} />
                <Cijfer kop="Kosten" waarde={kosten ? fmt(kosten.bedrag) : null} sub={kosten ? `Zonder btw · ${kosten.aantal} ${kosten.aantal === 1 ? 'inkoopbon' : 'inkoopbonnen'}` : wacht} />
                <Cijfer kop="Resultaat" waarde={resultaat ? fmt(resultaat.resultaat) : null} sub={resultaat ? `Marge ${formatPercent(resultaat.marge_pct)} · gewerkte uren niet meegeteld` : wacht} let={!!resultaat && resultaat.resultaat < 0} />
                <Cijfer kop="Openstaand" waarde={openstaand ? fmt(openstaand.bedrag) : null} sub={openstaand ? `${openstaand.aantal} ${openstaand.aantal === 1 ? 'factuur' : 'facturen'}` : wacht} href="/facturen" />
            </Cijfers>
            {vergetenKlokken > 0 && (
                <Melding actie={<Link href="/uren">Naar Uren</Link>}>
                    {vergetenKlokken === 1 ? 'Eén dienst duurt' : `${vergetenKlokken} diensten duren`} langer dan een etmaal. Daar is vergeten uit te klokken, dus die uren tellen niet mee.
                </Melding>
            )}

            <PageSection>
                {/* Verklaart een te mooie marge: verwachte kosten tegenover geboekte kosten. */}
                {resultaat && (
                    <KostenAnomalieDonut
                        verwacht={verwacht.foodcost + verwacht.uren}
                        geboekt={resultaat.kosten_totaal}
                        margePct={resultaat.marge_pct}
                        bonnenOngecategoriseerd={bonnenZonderCategorie}
                        onToonBonnen={() => { window.location.href = '/archief'; }}
                    />
                )}
                <div style={{ marginBottom: 20 }}>
                    <TransportBlock year={jaar} />
                </div>
                <MarktPulseWidget />
            </PageSection>

            <PageSection>
                <div className="grid gap-5 grid-cols-1 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" style={{ alignItems: 'flex-start' }}>
                    <div className="panel uren-glass" style={{ padding: 24, overflow: 'hidden' }}>
                        <h3 style={kopje}><BarChart3 size={14} style={{ color: 'var(--brand)' }} /> Omzet en resultaat per maand</h3>
                        {!resultaat ? <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>{wacht}</p> : <><div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 260, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                            {MAANDEN_KORT.map((naam, i) => {
                                const m = resultaat.per_maand[i];
                                const hoog = (n: number) => `${Math.max(0, (n / hoogste) * 100)}%`;
                                const tekst = `${naam}: omzet ${fmt(m.omzet)}, resultaat ${fmt(m.resultaat)}`;
                                return (
                                    <div key={naam} title={tekst} aria-label={tekst} role="img" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                                        <div style={{ width: '100%', height: 200, position: 'relative' }}>
                                            <div style={{ position: 'absolute', bottom: 0, left: '10%', right: '10%', height: hoog(m.omzet), background: 'color-mix(in srgb, var(--text) 14%, transparent)', borderRadius: '6px 6px 0 0' }} />
                                            <div style={{ position: 'absolute', bottom: 0, left: '10%', right: '10%', height: hoog(m.resultaat), background: 'var(--green)', borderRadius: '6px 6px 0 0' }} />
                                        </div>
                                        <span style={{ fontSize: 'clamp(9px, 2.4vw, 12px)', fontWeight: 700, color: m.resultaat < 0 ? 'var(--red)' : 'var(--muted)' }}>{naam}</span>
                                    </div>
                                );
                            })}
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px 24px', marginTop: 16, fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><div style={{ width: 12, height: 12, background: 'color-mix(in srgb, var(--text) 14%, transparent)', borderRadius: 2 }} /> Omzet</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><div style={{ width: 12, height: 12, background: 'var(--green)', borderRadius: 2 }} /> Wat ervan overblijft</div>
                            <div><span style={{ color: 'var(--red)' }}>Rode maand</span>: meer kosten dan omzet</div>
                        </div></>}
                    </div>

                    <div className="panel uren-glass" style={{ padding: 24 }}>
                        <h3 style={kopje}><Crosshair size={14} style={{ color: 'var(--brand)' }} /> {maandNaam.charAt(0).toUpperCase() + maandNaam.slice(1)} {jaar}</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                            <Staaf naam={bron && bron.totaal > 0 ? `Omzet (${(['kassa', 'webshop', 'facturen'] as const).filter((k) => bron[k] !== 0).join(', ')})` : 'Omzet'} bedrag={maand ? fmt(maand.omzet) : '—'} deel={maand?.omzet ? 100 : 0} kleur="var(--text)" />
                            <Staaf naam="Inkoop (bonnen)" bedrag={maand ? `− ${fmt(maand.kosten)}` : '—'} deel={maand?.omzet ? (maand.kosten / maand.omzet) * 100 : 0} kleur="var(--red)" />
                            <div style={{ marginTop: 10, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Resultaat</span>
                                    <span style={{ fontSize: 24, fontWeight: 800, color: maand && maand.resultaat > 0 ? 'var(--green)' : 'var(--text)' }}>{maand ? fmt(maand.resultaat) : '—'}</span>
                                </div>
                                {marge !== null && <div style={{ textAlign: 'right', fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>Marge {formatPercent(marge)}</div>}
                            </div>
                            {v && (v.laborHours > 0 || v.offerteCount > 0) && (
                                <p style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: 'var(--muted)' }}>
                                    {v.laborHours > 0 && <>Gewerkt: {v.laborHours.toFixed(0)} uur, {fmt(v.laborCost)}. </>}
                                    {v.offerteCount > 0 && <>Uit {v.offerteCount} geaccepteerde {v.offerteCount === 1 ? 'offerte' : 'offertes'}: {fmt(v.omzet)}, verwachte foodcost {fmt(v.foodcost)}. </>}
                                    Dit zit niet in het resultaat.
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </PageSection>
        </>
    );
}
