/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import React, { useMemo } from 'react';
import { ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, Cell, ZAxis } from 'recharts';
import MetallicCard from '@/components/MetallicCard';
import type { Quadrant, DishAnalysis } from '@/lib/menu/bcgBerekening';
import { getGang } from './GerechtKaart';
import { formatEur } from '@/lib/format';

export const QUADRANT_CONFIG: Record<Quadrant, { label: string; icon: string; color: string; bg: string; border: string; advies: string }> = {
  star:      { label: 'Sterren',    icon: '\u2B50', color: '#4ade80', bg: 'rgba(74,222,128,.08)',  border: 'rgba(74,222,128,.25)',  advies: 'Behoud en promoot' },
  puzzle:    { label: 'Puzzels',    icon: '\uD83E\uDDE9', color: '#60a5fa', bg: 'rgba(96,165,250,.08)',  border: 'rgba(96,165,250,.25)',  advies: 'Verhoog zichtbaarheid \u2014 overweeg promotie' },
  plowhorse: { label: 'Werkpaarden', icon: '\uD83D\uDC0E', color: '#fbbf24', bg: 'rgba(251,191,36,.08)',  border: 'rgba(251,191,36,.25)',  advies: 'Vaak gekozen maar duur: kijk of het goedkoper kan' },
  dog:       { label: 'Blijven liggen', icon: '\uD83D\uDC15', color: '#f87171', bg: 'rgba(248,113,113,.08)', border: 'rgba(248,113,113,.25)', advies: 'Overweeg verwijdering of herontwerp' },
};

function CustomTooltip({ active, payload }: any) {
  if (!active || !payload || payload.length === 0) return null;
  const d: DishAnalysis = payload[0].payload;
  return (
    <div style={{
      background: 'var(--sidebar-bg-hover)', border: '1px solid var(--color-border-hover)', borderRadius: 10,
      padding: '12px 16px', boxShadow: '0 8px 24px rgba(0,0,0,.5)', maxWidth: 240
    }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 8 }}>{d.naam}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'color-mix(in srgb, var(--text) 75%, transparent)' }}>Populariteit</span>
          <span style={{ color: 'var(--text)', fontWeight: 600 }}>{d.popularity}x ingezet</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: 'color-mix(in srgb, var(--text) 75%, transparent)' }}>Kost per gast</span>
          <span style={{ color: QUADRANT_CONFIG[d.quadrant].color, fontWeight: 600 }}>{formatEur(d.foodcostPP)}</span>
        </div>
        {d.eigenMargePct !== null && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'color-mix(in srgb, var(--text) 75%, transparent)' }}>Marge op eigen prijs</span>
            <span style={{ color: 'var(--text)', fontWeight: 600 }}>{d.eigenMargePct}%</span>
          </div>
        )}
      </div>
      <div style={{
        marginTop: 8, paddingTop: 8, borderTop: '1px solid color-mix(in srgb, var(--text) 8%, transparent)',
        fontSize: 12, color: QUADRANT_CONFIG[d.quadrant].color, fontWeight: 700,
        display: 'flex', alignItems: 'center', gap: 4
      }}>
        {QUADRANT_CONFIG[d.quadrant].icon} {QUADRANT_CONFIG[d.quadrant].label}
      </div>
    </div>
  );
}

export function BCGMatrix({ dishes, grensPop, grensKost }: { dishes: DishAnalysis[]; grensPop: number; grensKost: number }) {
  if (dishes.length === 0) {
    return (
      <MetallicCard className="p-6" hover={false}>
        <div style={{ textAlign: 'center', padding: '40px 20px', color: 'color-mix(in srgb, var(--text) 60%, transparent)' }}>
          <div style={{ fontSize: 32, marginBottom: 12 }}>📊</div>
          <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Nog te weinig gegevens</div>
          <div style={{ fontSize: 12 }}>Geef je gerechten een kostprijs en zet ze op een event of offerte</div>
        </div>
      </MetallicCard>
    );
  }

  const maxPop = Math.max(...dishes.map(function (d) { return d.popularity; }), 1);
  const maxKost = Math.max(...dishes.map(function (d) { return d.foodcostPP; }), 1);

  return (
    <MetallicCard className="p-4 md:p-6" hover={false}>
      <div style={{ marginBottom: 16 }}>
        <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)', marginBottom: 4 }}>Welke gerechten leveren op?</h3>
        <p style={{ fontSize: 12, color: 'color-mix(in srgb, var(--text) 65%, transparent)' }}>
          {dishes.length} gerechten: hoe vaak ingezet en wat het per gast kost
        </p>
      </div>

      <div style={{ position: 'relative' }}>
        <ResponsiveContainer width="100%" height={420} minWidth={100} minHeight={100}>
          <ScatterChart margin={{ top: 30, right: 30, bottom: 20, left: 10 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,.06)" />
            <XAxis
              type="number"
              dataKey="popularity"
              name="Populariteit"
              allowDecimals={false}
              domain={[0, Math.ceil(maxPop * 1.15)]}
              tick={{ fill: 'rgba(255,255,255,.4)', fontSize: 11 }}
              axisLine={{ stroke: 'rgba(255,255,255,.1)' }}
              tickLine={{ stroke: 'rgba(255,255,255,.1)' }}
              label={{ value: 'Populariteit (aantal keer ingezet)', position: 'insideBottom', offset: -10, style: { fill: 'rgba(255,255,255,.35)', fontSize: 11 } }}
            />
            <YAxis
              type="number"
              dataKey="foodcostPP"
              name="Kost per gast"
              /* Weinig kosten is goed en staat dus boven. */
              reversed
              domain={[0, Math.ceil(maxKost * 1.15)]}
              tickFormatter={(v: number) => `€ ${v}`}
              tick={{ fill: 'rgba(255,255,255,.4)', fontSize: 11 }}
              axisLine={{ stroke: 'rgba(255,255,255,.1)' }}
              tickLine={{ stroke: 'rgba(255,255,255,.1)' }}
              label={{ value: 'Kost per gast', angle: -90, position: 'insideLeft', offset: 4, style: { fill: 'rgba(255,255,255,.35)', fontSize: 11 } }}
            />
            <ZAxis type="number" dataKey="popularity" range={[60, 300]} name="Populariteit" />
            <ReferenceLine
              x={grensPop}
              stroke="rgba(255,255,255,.15)"
              strokeDasharray="6 4"
              label={{ value: 'Midden', position: 'insideTopRight', style: { fill: 'rgba(255,255,255,.2)', fontSize: 10 } }}
            />
            <ReferenceLine
              y={grensKost}
              stroke="rgba(255,255,255,.15)"
              strokeDasharray="6 4"
              label={{ value: 'Midden', position: 'insideTopRight', style: { fill: 'rgba(255,255,255,.2)', fontSize: 10 } }}
            />
            <Tooltip content={<CustomTooltip />} cursor={{ strokeDasharray: '3 3', stroke: 'rgba(255,255,255,.1)' }} />
            <Scatter data={dishes} isAnimationActive={true}>
              {dishes.map(function (d, i) {
                return <Cell key={i} fill={QUADRANT_CONFIG[d.quadrant].color} fillOpacity={0.8} stroke={QUADRANT_CONFIG[d.quadrant].color} strokeWidth={1} />;
              })}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>

        <div style={{ position: 'absolute', top: 8, left: 78, fontSize: 12, color: 'rgba(96,165,250,.9)', fontWeight: 700 }}>🧩 Puzzels</div>
        <div style={{ position: 'absolute', top: 8, right: 30, fontSize: 12, color: 'rgba(74,222,128,.9)', fontWeight: 700 }}>{'\u2B50'} Sterren</div>
        <div style={{ position: 'absolute', bottom: 60, left: 78, fontSize: 12, color: 'rgba(248,113,113,.9)', fontWeight: 700 }}>🐕 <span className="hidden sm:inline">Blijven liggen</span></div>
        <div style={{ position: 'absolute', bottom: 60, right: 36, fontSize: 12, color: 'rgba(251,191,36,.9)', fontWeight: 700 }}>🐎 <span className="hidden sm:inline">Werkpaarden</span></div>
      </div>

      <div style={{ display: 'flex', gap: 16, justifyContent: 'center', marginTop: 8, flexWrap: 'wrap' }}>
        {(['star', 'puzzle', 'plowhorse', 'dog'] as Quadrant[]).map(function (q) {
          const cfg = QUADRANT_CONFIG[q];
          const count = dishes.filter(function (d) { return d.quadrant === q; }).length;
          return (
            <div key={q} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: cfg.color }} />
              <span style={{ color: 'color-mix(in srgb, var(--text) 75%, transparent)' }}>{cfg.icon} {cfg.label}</span>
              <span style={{ color: cfg.color, fontWeight: 700 }}>({count})</span>
            </div>
          );
        })}
      </div>
    </MetallicCard>
  );
}

export function QuadrantCards({ dishes }: { dishes: DishAnalysis[] }) {
  const grouped = useMemo(function () {
    const result: Record<Quadrant, DishAnalysis[]> = { star: [], puzzle: [], plowhorse: [], dog: [] };
    dishes.forEach(function (d) { result[d.quadrant].push(d); });
    result.star.sort(function (a, b) { return a.foodcostPP - b.foodcostPP; });
    result.puzzle.sort(function (a, b) { return a.foodcostPP - b.foodcostPP; });
    result.plowhorse.sort(function (a, b) { return b.popularity - a.popularity; });
    result.dog.sort(function (a, b) { return b.popularity - a.popularity; });
    return result;
  }, [dishes]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4" style={{ marginTop: 20 }}>
      {(['star', 'puzzle', 'plowhorse', 'dog'] as Quadrant[]).map(function (q) {
        const cfg = QUADRANT_CONFIG[q];
        const items = grouped[q];
        return (
          <MetallicCard key={q} hover={false} accent={cfg.color}>
            <div style={{ padding: '16px 20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 20 }}>{cfg.icon}</span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: cfg.color }}>{cfg.label}</div>
                  <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--text) 65%, transparent)' }}>{items.length} {items.length === 1 ? 'gerecht' : 'gerechten'}</div>
                </div>
              </div>
              <div style={{
                fontSize: 12, color: cfg.color, background: cfg.bg,
                border: '1px solid ' + cfg.border, borderRadius: 6,
                padding: '6px 10px', marginBottom: 12, fontWeight: 600
              }}>
                💡 {cfg.advies}
              </div>

              {items.length === 0 ? (
                <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--text) 45%, transparent)', textAlign: 'center', padding: '12px 0' }}>
                  Geen gerechten in dit vak
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
                  {items.map(function (d) {
                    const gang = getGang(d.gang_slug);
                    return (
                      <div key={d.id} style={{
                        display: 'flex', alignItems: 'center', gap: 10,
                        padding: '8px 10px', background: 'color-mix(in srgb, var(--text) 3%, transparent)',
                        borderRadius: 8, border: '1px solid color-mix(in srgb, var(--text) 5%, transparent)'
                      }}>
                        <span style={{ fontSize: 12 }}>{gang.icon}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {d.naam}
                          </div>
                          <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--text) 60%, transparent)' }}>
                            {gang.label}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, color: cfg.color }}>
                            {formatEur(d.foodcostPP)} per gast
                          </div>
                          <div style={{ fontSize: 12, color: 'color-mix(in srgb, var(--text) 60%, transparent)' }}>
                            {d.popularity}× gekozen{d.eigenMargePct !== null && ` · ${d.eigenMargePct}% marge`}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </MetallicCard>
        );
      })}
    </div>
  );
}



