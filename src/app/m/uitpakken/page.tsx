import Link from 'next/link';
import { laadModi, modusVan } from '@/lib/kantoor/schaduw';
import { leesHertellingen, nogTellen } from '@/lib/kantoor/dossier/telling';
import { createServiceSupabase } from '@/lib/supabase-server';
import { formatEur } from '@/lib/format';
import LogUit from './LogUit';
import Melding from './Melding';
import { telSessie } from './toegang';
import '@/styles/menu-hub.css';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Uitpakken · BBQ Architect' };

interface Levering { id: string; dossier_id: string | null; leverancier_naam: string | null; datum: string | null; totaal_cents?: number | null; voorraad_invoer_regels: { volgorde: number; overslaan: boolean; afgetikt_at: string | null }[] | null }

/**
 * Uitpakken (agentenkantoor): de leveringen die klaarstaan. Elke levering
 * komt uit een factuur; de voorraad verandert pas als je hem uitpakt.
 * Het bedrag van de factuur vraagt en toont alleen de eigenaar op.
 */
export default async function UitpakkenPage() {
    const s = await telSessie();
    if (!s) return <Melding tekst="Je kunt hier nu niet tellen. Ververs de pagina, of vraag het aan de eigenaar." />;
    const vraag = s.lees.from('voorraad_invoer')
        .select(`id, dossier_id, leverancier_naam, datum, ${s.eigenaar ? 'totaal_cents, ' : ''}created_at, voorraad_invoer_regels(volgorde, overslaan, afgetikt_at)`)
        .eq('organization_id', s.orgId).eq('status', 'concept').not('ketting_id', 'is', null);
    const { data, error } = await (s.alleenTellen ? vraag.not('dossier_id', 'is', null) : vraag)
        .order('created_at', { ascending: false }).limit(30).overrideTypes<Levering[], { merge: false }>();
    if (error) return <Melding tekst="De leveringen zijn nu niet te lezen. Ververs de pagina." />;
    const levering = modusVan(await laadModi(createServiceSupabase()).catch(() => new Map()), 'levering');
    const terug = await leesHertellingen(createServiceSupabase(), s.orgId, (data ?? []).map((l) => l.dossier_id).filter((x): x is string => Boolean(x))).catch(() => []);
    const leveringen = (data ?? []).map((l) => {
        const regels = (l.voorraad_invoer_regels ?? []).filter((r) => !r.overslaan);
        return { ...l, totaal: regels.length, klaar: regels.filter((r) => r.afgetikt_at).length, opnieuw: l.dossier_id ? regels.filter((r) => nogTellen(terug, l.dossier_id!, r) !== null).length : 0 };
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
                    <Link key={l.id} href={`/m/uitpakken/${l.id}`} style={{ display: 'block', textDecoration: 'none', color: 'var(--text)', background: 'var(--color-bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
                            <strong style={{ fontSize: 16 }}>{l.leverancier_naam ?? 'Levering'}</strong>
                            <span style={{ color: 'var(--muted)', fontSize: 13 }}>{l.datum ? new Date(`${l.datum}T12:00:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : ''}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 14, color: 'var(--muted)' }}>
                            <span>{l.klaar} van {l.totaal} afgetikt</span>
                            {s.eigenaar && l.totaal_cents != null && <span>{formatEur(l.totaal_cents / 100)}</span>}
                        </div>
                        {l.opnieuw > 0 && <div style={{ marginTop: 6, fontSize: 14, color: 'var(--warning)' }}>{l.opnieuw} {l.opnieuw === 1 ? 'regel' : 'regels'} opnieuw tellen</div>}
                        <div aria-hidden style={{ height: 4, borderRadius: 2, background: 'var(--border)', marginTop: 10, overflow: 'hidden' }}>
                            <div style={{ width: `${l.totaal ? (l.klaar / l.totaal) * 100 : 0}%`, height: '100%', background: 'var(--brand)' }} />
                        </div>
                    </Link>
                ))}
            </div>
            {s.alleenTellen && <LogUit />}
        </div>
    );
}
