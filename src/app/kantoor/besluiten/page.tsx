import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import * as acties from './actions';
import Besluiten from './Besluiten';
import { laadLijst } from './laad';
import s from './besluiten.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Besluiten · BBQ Architect' };

/** Gelezen facturen en open besluiten. Alleen de eigenaar: er staan prijzen en rekeningnummers op. */
export default async function BesluitenPagina() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) redirect('/login?redirect=/kantoor/besluiten');
    const { data: lid } = await sb.from('organization_members').select('organization_id, role')
        .eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
    if (!lid) redirect('/');
    if (lid.role !== 'Admin') return <main className={s.pagina}><h1 className={s.titel}>Besluiten</h1><p className={s.klein}>Alleen de eigenaar beslist hier.</p><Link href="/kantoor">Naar het kantoor</Link></main>;
    return <Besluiten lijst={await laadLijst(createServiceSupabase(), lid.organization_id as string)} acties={{ ...acties }} />;
}
