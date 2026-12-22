import Link from 'next/link';
import { laadModi, modusVan } from '@/lib/kantoor/schaduw';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { formatEur } from '@/lib/format';
import '@/styles/menu-hub.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Uitpakken · BBQ Architect' };

/**
 * Uitpakken (agentenkantoor): de leveringen die klaarstaan. Elke levering
 * komt uit een factuur; de voorraad verandert pas als je hem uitpakt.
 */
export default async function UitpakkenPage() {
    const supabase = await createServerSupabase();
    const { data } = await supabase.from('voorraad_invoer')
        .select('id, leverancier_naam, datum, totaal_cents, created_at, voorraad_invoer_regels(overslaan, afgetikt_at)')
        .eq('status', 'concept').not('ketting_id', 'is', null)
        .order('created_at', { ascending: false }).limit(30);
    const levering = modusVan(await laadModi(createServiceSupabase()).catch(() => new Map()), 'levering');
    const leveringen = (data ?? []).map((l) => {
        const regels = ((l.voorraad_invoer_regels ?? []) as { overslaan: boolean; afgetikt_at: string | null }[]).filter((r) => !r.overslaan);
        return { ...l, totaal: regels.length, klaar: regels.filter((r) => r.afgetikt_at).length };
    });

    return (
        <div className="mobile-safe-bottom" style={{ padding: '20px var(--space-mobile-edge, 16px) 80px', maxWidth: 560, margin: '0 auto' }}>
            <h1 className="chassis-titel" style={{ margin: '0 0 4px' }}>Uitpakken</h1>
            <p style={{ color: 'var(--muted)', margin: '0 0 18px', fontSize: 14 }}>{levering === 'echt' ? 'Scan en tik af wat er binnen is. In de levering zie je of hij de voorraad in kan.' : 'Het kantoor kijkt nu alleen mee. Scannen en tellen kan, de voorraad verandert niet.'}</p>
            {leveringen.length === 0 && (
                <div className="kf-empty"><p>Er staat niets klaar om uit te pakken.</p></div>
            )}
            <div style={{ display: 'grid', gap: 10 }}>
                {leveringen.map((l) => (
                    <Link key={l.id as string} href={`/m/uitpakken/${l.id}`} style={{ display: 'block', textDecoration: 'none', color: 'var(--text)', background: 'var(--color-bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
                            <strong style={{ fontSize: 16 }}>{(l.leverancier_naam as string | null) ?? 'Levering'}</strong>
                            <span style={{ color: 'var(--muted)', fontSize: 13 }}>{l.datum ? new Date(`${l.datum}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : ''}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 14, color: 'var(--muted)' }}>
                            <span>{l.klaar} van {l.totaal} afgetikt</span>
                            {l.totaal_cents != null && <span>{formatEur((l.totaal_cents as number) / 100)}</span>}
                        </div>
                        <div aria-hidden style={{ height: 4, borderRadius: 2, background: 'var(--border)', marginTop: 10, overflow: 'hidden' }}>
                            <div style={{ width: `${l.totaal ? (l.klaar / l.totaal) * 100 : 0}%`, height: '100%', background: 'var(--brand)' }} />
                        </div>
                    </Link>
                ))}
            </div>
        </div>
    );
}
