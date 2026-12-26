'use client';
/* De twee kaarten boven Winst & verlies: wat er overbleef, en wat er nog open staat. */

import { Calculator, Coins } from 'lucide-react';
import MetallicCard from '@/components/MetallicCard';
import type { Balans, Resultatenrekening } from '@/lib/financeAnalytics';
import { formatPercent } from '@/lib/format';
import { fmt } from '@/lib/utils';

export function ResultaatKaart({ resultaat, jaar, noot = '' }: { resultaat: Resultatenrekening; jaar: number; noot?: string }) {
    const { kassa, webshop, facturen, aantalFacturen, bijKassabon, kassabonVragen } = resultaat.omzet_bron;
    const bijBon = bijKassabon.aantal;
    const bronnen = [
        { naam: 'Kassa', bedrag: kassa },
        { naam: 'Webshop', bedrag: webshop },
        { naam: aantalFacturen ? `${aantalFacturen} ${aantalFacturen === 1 ? 'factuur' : 'facturen'}` : 'Facturen bij een kassabon, verschil', bedrag: facturen },
    ].filter((b) => b.bedrag !== 0);
    return (
        <MetallicCard hover={false}>
            <div className="panel-head">
                <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Calculator size={12} style={{ color: 'var(--brand)' }} /> Resultatenrekening {jaar}
                </h3>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>excl. BTW</span>
            </div>
            <div style={{ padding: '4px 18px 18px' }}>
                {/* Waar de omzet vandaan komt; bij één bron zegt het totaal genoeg. */}
                {bronnen.length > 1 && bronnen.map((b) => (
                    <div key={b.naam} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 0 9px 16px', borderBottom: '1px solid var(--border)' }}>
                        <span style={{ fontSize: 13, color: 'var(--muted)' }}>{b.naam}</span>
                        <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums', color: 'var(--green)' }}>{fmt(b.bedrag)}</span>
                    </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>Omzet{bronnen.length === 1 && <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 12 }}> · {bronnen[0].naam.toLowerCase()}</span>}</span>
                    <span style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--green)' }}>{fmt(resultaat.omzet)}</span>
                </div>
                {/* Kosten per categorie */}
                {resultaat.kosten_per_categorie.length === 0 ? (
                    <div style={{ padding: '12px 0', fontSize: 12, color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>Nog geen kosten geboekt in {jaar}.</div>
                ) : (
                    resultaat.kosten_per_categorie.map(c => (
                        <div key={c.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 0 9px 16px', borderBottom: '1px solid var(--border)' }}>
                            <span style={{ fontSize: 13, color: 'var(--muted)' }}>{c.label}</span>
                            <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums', color: 'var(--red)' }}>−{fmt(c.bedrag)}</span>
                        </div>
                    ))
                )}
                {/* Totale kosten */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ fontSize: 14, fontWeight: 600 }}>Totale kosten <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 12 }}>· {resultaat.kosten_bonnen} bonnen</span></span>
                    <span style={{ fontSize: 15, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--red)' }}>−{fmt(resultaat.kosten_totaal)}</span>
                </div>
                {/* Resultaat */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 0 4px', marginTop: 4 }}>
                    <span style={{ fontSize: 16, fontWeight: 800 }}>Resultaat</span>
                    <span style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: resultaat.marge_pct >= 30 ? 'var(--green)' : resultaat.marge_pct >= 0 ? 'var(--brand)' : 'var(--red)' }}>{formatPercent(resultaat.marge_pct)} marge</span>
                        <span style={{ fontSize: 22, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: resultaat.resultaat >= 0 ? 'var(--green)' : 'var(--red)' }}>{fmt(resultaat.resultaat)}</span>
                    </span>
                </div>
                {kassabonVragen.length > 0 && (
                    <div style={{ fontSize: 13, color: 'var(--brand)', marginTop: 8, lineHeight: 1.5 }}>Kijk {kassabonVragen.length === 1 ? 'deze factuur' : 'deze facturen'} na. {kassabonVragen.join('; ')}.</div>
                )}
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8, lineHeight: 1.5 }}>
                    Omzet = kassa, webshop en verstuurde facturen (een concept telt niet mee). Kosten = verwerkte inkoopbonnen; gewerkte uren zitten er niet in. Alles zonder btw, dezelfde telling als de BTW-aangifte.{bijBon > 0 && ` ${bijBon === 1 ? 'Eén factuur hoort' : `${bijBon} facturen horen`} bij een kassabon: die verkoop is op de dag van de bon al geteld en telt niet nog eens mee. Rekende de factuur de btw anders dan de kassa, dan telt alleen dat verschil.`}{noot}
                </div>
            </div>
        </MetallicCard>
    );
}

export function VermogenKaart({ balans, jaar }: { balans: Balans; jaar: number }) {
    return (
        <div style={{ marginTop: 16 }}>
            <MetallicCard hover={false}>
                <div className="panel-head">
                    <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Coins size={12} style={{ color: 'var(--brand)' }} /> Vermogenspositie {jaar}
                    </h3>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>momentopname</span>
                </div>
                <div style={{ padding: '4px 18px 18px', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 24 }}>
                    {/* Bezittingen */}
                    <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--green)', textTransform: 'uppercase', letterSpacing: '.03em', paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>Nog te ontvangen</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                            <span style={{ fontSize: 13, color: 'var(--muted)' }}>Debiteuren <span style={{ fontSize: 11 }}>· {balans.debiteuren_count} open facturen</span></span>
                            <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{fmt(balans.debiteuren)}</span>
                        </div>
                        {balans.btw_vordering > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                                <span style={{ fontSize: 13, color: 'var(--muted)' }}>BTW terug te vorderen</span>
                                <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{fmt(balans.btw_vordering)}</span>
                            </div>
                        )}
                    </div>
                    {/* Schulden */}
                    <div>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--red)', textTransform: 'uppercase', letterSpacing: '.03em', paddingBottom: 8, borderBottom: '1px solid var(--border)' }}>Nog te betalen</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                            <span style={{ fontSize: 13, color: 'var(--muted)' }}>Crediteuren</span>
                            <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{fmt(balans.crediteuren)}</span>
                        </div>
                        {balans.btw_schuld > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                                <span style={{ fontSize: 13, color: 'var(--muted)' }}>BTW af te dragen{balans.btw_onbevestigd > 0 && <span style={{ fontSize: 11 }}> · er staat nog {fmt(balans.btw_onbevestigd)} op bonnen die je niet bevestigd hebt</span>}</span>
                                <span style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{fmt(balans.btw_schuld)}</span>
                            </div>
                        )}
                    </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 18px', borderTop: '1px solid var(--border)', background: 'rgba(234,183,80,.03)' }}>
                    <span style={{ fontSize: 14, fontWeight: 800 }}>Netto positie</span>
                    <span style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: balans.netto >= 0 ? 'var(--green)' : 'var(--red)' }}>{fmt(balans.netto)}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', padding: '8px 18px 16px', lineHeight: 1.5 }}>
                    Dit is je werkkapitaal-positie: openstaande facturen + de btw over heel {jaar}, ook wat al betaald is. Een volledige formele balans (met bank, kas en eigen vermogen) hoort bij de jaarafsluiting en vraagt beginbalansen.
                </div>
            </MetallicCard>
        </div>
    );
}
