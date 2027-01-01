/* ═══════════════════════════════════════════════════════════════
   /gerechten/analyse — Client Component
   Tab-toggle Performance (BCG) ↔ Health (insights-grid).
   URL ?view=performance|health sync'd via router.replace.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useCallback } from 'react';
import { AlertTriangle, HeartPulse, Target } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import type { Gerecht } from '@/types';
import { BcgMatrix } from '@/components/menu/analyse/BcgMatrix';
import { HealthView } from '@/components/menu/analyse/HealthView';
import { MREyebrow } from '@/components/menu/atoms';

import Button from '@/components/Button';
import { Melding, WerkbladKop } from '@/components/werkblad/Werkblad';
type View = 'performance' | 'health';

interface Props {
    initialView: View;
    gerechten: Gerecht[];
    /** De gegevens waren niet te lezen: dan geen cijfers. */
    fout?: boolean;
    /** Wat elk gerecht per gast kost; 0 = onbekend. */
    kosten: Record<string, number>;
    /** Null = niet te tellen. */
    componentCount: number | null;
    /** Componenten die nog op 100% opbrengst staan — zie de gezondheidsweergave. */
    componentenZonderVerlies?: number | null;
    /** Echte populariteit per gerecht-id, geteld uit events en offertes. */
    populariteit?: Record<string, number>;
}

export default function AnalyseClient({ initialView, fout, gerechten, kosten, componentCount, componentenZonderVerlies, populariteit }: Props) {
    const router = useRouter();
    const pathname = usePathname();
    /* Server doet de eerste split, hier alleen UI-state. We schrijven URL
       zodat back/forward + shareable links blijven werken (geen client-state
       als source of truth). */
    const view = initialView;

    const setView = useCallback((next: View) => {
        const qs = next === 'performance' ? '?view=performance' : '?view=health';
        router.replace(`${pathname}${qs}`, { scroll: false });
    }, [router, pathname]);

    return (
        <div className="mr-content" style={{ padding: '24px 32px 80px', maxWidth: 1500, width: '100%', margin: '0 auto' }}>
            <div className="wb vd wb-breed wb-alleenkop"><WerkbladKop titel="Analyse" zin="Wat er gekozen wordt en wat het per gast kost." /></div>

            {/* Sub-tabs */}
            <div className="mr-analyse-tabs" role="tablist" aria-label="Analyse weergave">
                <button
                    role="tab"
                    aria-selected={view === 'performance'}
                    className={`mr-analyse-tab ${view === 'performance' ? 'active' : ''}`}
                    onClick={() => setView('performance')}
                >
                    <Target size={14} /> Prestatie
                </button>
                <button
                    role="tab"
                    aria-selected={view === 'health'}
                    className={`mr-analyse-tab ${view === 'health' ? 'active' : ''}`}
                    onClick={() => setView('health')}
                >
                    <HeartPulse size={14} /> Gezondheid
                </button>
            </div>

            <div style={{ marginTop: 20 }}>
                {fout ? (
                    <div className="wb vd"><Melding icoon={<AlertTriangle size={15} />} actie={<Button size="sm" onClick={() => router.refresh()}>Opnieuw proberen</Button>}>De gerechten, offertes of voorraad konden niet geladen worden. Daarom staan hier geen cijfers.</Melding></div>
                ) : view === 'performance' ? (
                    <div>
                        <MREyebrow style={{ marginBottom: 16 }}>Hoe vaak gekozen en wat het per gast kost</MREyebrow>
                        <BcgMatrix gerechten={gerechten} kosten={kosten} popularity={populariteit} />
                    </div>
                ) : (
                    <HealthView gerechten={gerechten} kosten={kosten} componentCount={componentCount} componentenZonderVerlies={componentenZonderVerlies} />
                )}
            </div>
        </div>
    );
}
