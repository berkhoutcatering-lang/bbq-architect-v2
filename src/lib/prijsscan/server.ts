/** De vaste ronde van de prijsscanner: links die een week oud zijn opnieuw lezen en de uitkomst erbij schrijven. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles } from '@/lib/alles';
import { haalEen, leesLink, type Haal } from './ophalen';
import { aanDeBeurt, vreemdVerschil, type BronRij } from './webprijzen';

const KOLOMMEN = 'bier, winkel, url, prijs_cents, inhoud_cl, gezien_op';
/** De geschiedenis die we lezen: genoeg voor "vorige prijs". */
const DAGEN = 180;

/** `kanStoppen`: de kolom om een link te stoppen bestaat pas na de databaseaanpassing. */
export async function laadBronnen(sb: SupabaseClient, org: string | null, vandaag: string): Promise<{ rijen: (BronRij & { organization_id: string })[]; fout: string | null; kanStoppen: boolean }> {
    const vanaf = new Date(Date.parse(`${vandaag}T12:00:00Z`) - DAGEN * 86_400_000).toISOString().slice(0, 10);
    const vraag = (kolommen: string) => alles<BronRij & { organization_id: string }>((a, b) => {
        let q = sb.from('winkel_prijsbronnen').select(`organization_id, ${kolommen}`).gte('gezien_op', vanaf);
        if (org) q = q.eq('organization_id', org);
        return q.order('id').range(a, b) as never;
    });
    const met = await vraag(`${KOLOMMEN}, gestopt`);
    if (!met.error) return { rijen: met.data, fout: null, kanStoppen: true };
    if (met.error.code !== '42703') return { rijen: [], fout: met.error.message, kanStoppen: false };
    const zonder = await vraag(KOLOMMEN);
    return { rijen: zonder.error ? [] : zonder.data, fout: zonder.error?.message ?? null, kanStoppen: false };
}

export interface Ronde { gelezen: number; veranderd: number; nietGelukt: { winkel: string; reden: string }[] }

export async function prijsRonde(sb: SupabaseClient, vandaag: string, o: { max?: number; pauzeMs?: number; maxMs?: number; haal?: Haal } = {}): Promise<Ronde> {
    const { max = 40, pauzeMs = 2000, maxMs = 200_000, haal = haalEen } = o, start = Date.now();
    const { rijen, fout } = await laadBronnen(sb, null, vandaag);
    if (fout) throw new Error(`prijsbronnen lezen: ${fout}`);
    const perOrg = new Map<string, typeof rijen>();
    for (const r of rijen) perOrg.set(r.organization_id, [...(perOrg.get(r.organization_id) ?? []), r]);
    const beurt = [...perOrg].flatMap(([org, l]) => aanDeBeurt(l, vandaag, max).map((r) => ({ ...r, organization_id: org }))).slice(0, max);

    /* Per winkel achter elkaar met een pauze, hooguit vijf winkels tegelijk: niemand merkt dat we langskomen. */
    const perWinkel = new Map<string, typeof beurt>();
    for (const r of beurt) { const h = URL.canParse(r.url) ? new URL(r.url).hostname : r.url; perWinkel.set(h, [...(perWinkel.get(h) ?? []), r]); }
    const rijtjes = [...perWinkel.values()], uit: Ronde = { gelezen: 0, veranderd: 0, nietGelukt: [] }, robots = new Map<string, string>();
    const werk = async () => {
        for (let lijst = rijtjes.shift(); lijst; lijst = rijtjes.shift()) {
            for (const [i, r] of lijst.entries()) {
                if (Date.now() - start > maxMs) return;
                if (i) await new Promise((k) => setTimeout(k, pauzeMs));
                const p = await leesLink(r.url, r.prijs_cents, haal, robots);
                if (p.ok === false) { uit.nietGelukt.push({ winkel: r.winkel, reden: p.reden }); continue; }
                if (vreemdVerschil(r.prijs_cents, p.cents)) { uit.nietGelukt.push({ winkel: r.winkel, reden: 'de prijs wijkt te veel af van vorige keer' }); continue; }
                const f = await schrijfPrijs(sb, r.organization_id, { ...r, prijs_cents: p.cents, gezien_op: vandaag });
                if (f) { uit.nietGelukt.push({ winkel: r.winkel, reden: `opslaan mislukt: ${f}` }); continue; }
                uit.gelezen++;
                if (p.cents !== r.prijs_cents) uit.veranderd++;
            }
        }
    };
    await Promise.all(Array.from({ length: 5 }, werk));
    return uit;
}

/** Eén gelezen prijs erbij. Bestaat die van vandaag al, dan gebeurt er niets. Geeft een fout terug of null. */
export async function schrijfPrijs(sb: SupabaseClient, org: string, r: Omit<BronRij, 'gestopt'>): Promise<string | null> {
    const { error } = await sb.from('winkel_prijsbronnen').upsert(
        { organization_id: org, bier: r.bier, winkel: r.winkel, url: r.url, prijs_cents: r.prijs_cents, inhoud_cl: r.inhoud_cl, gezien_op: r.gezien_op },
        { onConflict: 'organization_id,bier,url,gezien_op', ignoreDuplicates: true },
    );
    return error?.message ?? null;
}
