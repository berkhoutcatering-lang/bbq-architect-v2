'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { Melding } from '@/components/werkblad/Werkblad';

/**
 * EventSpine
 * ──────────
 * De rode draad door Voorraad / Inkoop / Leveranciers: komen we iets tekort
 * voor de events van de komende N dagen, of staat er iets onder het minimum?
 *
 * Sinds het werkblad is dit geen vaste strook meer. Zolang er niets tekort is
 * toont hij niets (de strook kostte op elk scherm een regel en zei meestal
 * niets). Bij een tekort: één regel met de weg naar de bestellijst.
 *
 * Data uit /api/voorraad/demand — RLS via createServerSupabase, geen client-side
 * tenant-check nodig (cookie session bepaalt org).
 */

interface DemandSummary {
  events_in_window: Array<{ id: number }>;
  totals: {
    items_with_shortfall: number;
  };
}

export default function EventSpine({ windowDays = 14 }: { windowDays?: number }) {
  const [summary, setSummary] = useState<DemandSummary | null>(null);

  const fetchDemand = useCallback(async function () {
    try {
      const res = await fetch(`/api/voorraad/demand?window=${windowDays}`, { credentials: 'include' });
      if (!res.ok) {
        setSummary(null);
        return;
      }
      const json = await res.json();
      setSummary(json);
    } catch {
      setSummary(null);
    }
  }, [windowDays]);

  useEffect(function () { fetchDemand(); }, [fetchDemand]);

  /* Laden, fout of niets tekort: geen regel en ook geen lege ruimte. */
  const tekort = summary?.totals?.items_with_shortfall ?? 0;
  if (!summary || tekort <= 0) return null;

  const producten = `${tekort} ${tekort === 1 ? 'product' : 'producten'}`;
  /* Zonder events is het geen tekort voor een klus maar een product dat onder
     zijn minimum is gezakt; ook dat staat op de bestellijst. */
  const tekst = (summary.events_in_window?.length ?? 0) > 0
    ? `${producten} tekort voor de komende ${windowDays} dagen`
    : `${producten} onder je minimale voorraad`;

  /* Zelfde rand als het werkblad eronder, zodat de regel er recht boven staat. */
  return (
    <div className="wb vd" style={{ paddingBottom: 0, marginBottom: -14 }}>
      <Melding
        icoon={<AlertTriangle size={16} aria-hidden />}
        actie={
          <Link href="/inkoop" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600, color: 'var(--text)' }}>
            Naar de bestellijst <ChevronRight size={14} aria-hidden />
          </Link>
        }
      >
        {tekst}
      </Melding>
    </div>
  );
}
