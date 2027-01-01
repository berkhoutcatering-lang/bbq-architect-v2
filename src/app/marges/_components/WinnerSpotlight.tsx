'use client';

import { Trophy, ArrowUpRight } from 'lucide-react';

import { formatEur } from '@/lib/format';

interface Props {
  naam: string;
  beschrijving?: string;
  glyph?: string;
  categorie?: string;
  /** Alleen met een eigen verkoopprijs. */
  margePct?: number | null;
  kostprijsPp?: number;
  popularity?: number;
  href?: string;
}

export default function WinnerSpotlight({
  naam,
  beschrijving,
  glyph = '🏆',
  categorie,
  margePct,
  kostprijsPp,
  popularity,
  href,
}: Props) {
  const inner = (
    <div
      className="winner-spotlight-card"
      style={{
        position: 'relative',
        borderRadius: 16,
        background: 'var(--card)',
        border: '1px solid var(--border)',
        overflow: 'hidden',
        marginBottom: 22,
        padding: '22px 26px',
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        gap: 20,
        alignItems: 'center',
        cursor: href ? 'pointer' : 'default',
        textDecoration: 'none',
        color: 'var(--text)',
        transition: 'border-color .15s',
      }}
    >
      <div style={{ position: 'relative', minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginBottom: 8,
            fontSize: 10,
            letterSpacing: '.22em',
            textTransform: 'uppercase',
            color: 'var(--muted)',
            fontWeight: 700,
          }}
        >
          <Trophy size={12} color="#22c55e" fill="currentColor" />
          <span>Beste gerecht</span>
        </div>
        <h2
          style={{
            margin: 0,
            fontWeight: 400,
            fontSize: 30,
            letterSpacing: '-.02em',
            lineHeight: 1.1,
            textWrap: 'balance',
          }}
        >
          {naam}
        </h2>
        {beschrijving && (
          <div
            style={{
              marginTop: 6,
              fontSize: 13.5,
              color: 'var(--muted)',
              fontStyle: 'italic',
              maxWidth: 460,
            }}
          >
            {beschrijving}
          </div>
        )}

        <div
          style={{
            marginTop: 16,
            display: 'flex',
            gap: 22,
            flexWrap: 'wrap',
            alignItems: 'baseline',
          }}
        >
          {categorie && <Stat label="Categorie" value={categorie} />}
          {kostprijsPp !== undefined && kostprijsPp > 0 && (
            <Stat label="Kostprijs" value={`${formatEur(kostprijsPp)}`} sub="per gast" />
          )}
          {margePct != null && <Stat label="Marge" value={`${Math.round(margePct)}%`} tone="green" />}
          {popularity !== undefined && popularity > 0 && (
            <Stat label="Gekozen" value={`${popularity}×`} sub="op menu of offerte" />
          )}
        </div>

        {href && (
          <div
            style={{
              marginTop: 14,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              color: 'var(--muted)',
              fontWeight: 600,
              letterSpacing: '.1em',
              textTransform: 'uppercase',
            }}
          >
            Bekijk bij Gerechten <ArrowUpRight size={12} />
          </div>
        )}
      </div>

      <div
        style={{
          position: 'relative',
          width: 120,
          height: 120,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        className="winner-glyph-wrap"
      >
        <div
          style={{
            fontSize: 80,
            filter: 'drop-shadow(0 4px 10px rgba(0,0,0,.35))',
          }}
        >
          {glyph}
        </div>
      </div>

      <style jsx>{`
        @media (max-width: 800px) {
          :global(.winner-spotlight-card) {
            grid-template-columns: 1fr !important;
          }
          :global(.winner-glyph-wrap) {
            width: 100% !important;
            height: 100px !important;
          }
        }
      `}</style>
    </div>
  );

  if (href) {
    return (
      <a href={href} style={{ textDecoration: 'none' }}>
        {inner}
      </a>
    );
  }
  return inner;
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'green' | 'default';
}) {
  return (
    <div>
      <div
        style={{
          fontSize: 9,
          letterSpacing: '.2em',
          textTransform: 'uppercase',
          color: 'var(--muted)',
          fontWeight: 700,
          marginBottom: 2,
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: 18,
          fontWeight: 500,
          color: tone === 'green' ? '#22c55e' : 'var(--text)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
        {sub && <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 4 }}>{sub}</span>}
      </div>
    </div>
  );
}
