'use client';

// Mail bij een klant: de laatste gesprekken, met een link naar het mailscherm.
// De database laat alleen de eigenaar van de Gmail-koppeling zijn mail zien; een ander ziet hier niets.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Mail } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { laatsteGesprekken, wanneerKort } from '@/lib/mail/scherm';

interface Rij { id: string; thread_id: string; onderwerp: string; ontvangen_at: string; map: string; status: string }

export default function KlantMail({ klantId }: { klantId: number }) {
    const [rijen, setRijen] = useState<Rij[]>([]);

    useEffect(() => {
        let weg = false;
        void supabase.from('mail_berichten').select('id, thread_id, onderwerp, ontvangen_at, map, status')
            .eq('klant_id', klantId).order('ontvangen_at', { ascending: false }).limit(25)
            .then(({ data }) => { if (!weg) setRijen(laatsteGesprekken((data ?? []) as Rij[], 5)); });
        return () => { weg = true; };
    }, [klantId]);

    if (rijen.length === 0) return null;
    const nu = new Date();
    return (
        <div style={{ marginTop: 24, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)', textTransform: 'uppercase', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Mail size={14} /> Mail
            </h4>
            {rijen.map((r) => (
                <Link key={r.id} href={`/mailbox?mail=${r.id}`} className="klant-mail-rij"
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '7px 8px', margin: '0 -8px', borderRadius: 8, borderBottom: '1px solid var(--border)', fontSize: 12, color: 'inherit', textDecoration: 'none' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.map === 'verstuurd' ? 'Jij: ' : ''}{r.onderwerp || '(geen onderwerp)'}
                    </span>
                    <span style={{ color: 'var(--muted)', flex: 'none' }}>
                        {r.status !== 'afgehandeld' && r.map !== 'verstuurd' ? 'Wacht op jou · ' : ''}{wanneerKort(r.ontvangen_at, nu)}
                    </span>
                </Link>
            ))}
        </div>
    );
}
