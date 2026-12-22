/**
 * KvK, btw-nummer en IBAN van een leverancier lezen en bewaren (agentenkantoor).
 * Alleen de eigenaar; de database weigert het voor een ander ook zelf
 * (leveranciers_nummers_slot). Een ander rekeningnummer vraagt eerst om een ja.
 */

'use server';

import { z } from 'zod';
import { createServerSupabase } from '@/lib/supabase-server';
import type { Identiteit } from '@/lib/kantoor/dossier/plek';
import { normId } from '@/lib/kantoor/dossier/plek';
import { keurNummers, type NummerFouten } from '@/lib/kantoor/leverancier';

const GEEN_EIGENAAR = 'Alleen de eigenaar kan deze nummers invullen.';
const ONLEESBAAR = 'Ik kan de gegevens nu niet lezen. Probeer het zo nog eens.';
const GEEN_EIGEN = 'Vul eerst je eigen KvK, btw-nummer en IBAN in bij Instellingen. Anders kan ik niet zien of je per ongeluk je eigen nummer invult.';
const NIET_GEVONDEN = 'Deze leverancier is niet gevonden.';

export type BewaarUit = { data: true } | { error: string } | { fouten: NummerFouten } | { vraag: { oud: string; nieuw: string } };

async function eigenaar() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id, role').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    return data?.role === 'Admin' ? { sb, orgId: data.organization_id as string } : null;
}

/** Alle leveranciers met hun nummers; ook gearchiveerde, want die kunnen terugkomen. */
async function laad(s: NonNullable<Awaited<ReturnType<typeof eigenaar>>>): Promise<(Identiteit & { weg: boolean })[] | null> {
    const { data, error } = await s.sb.from('leveranciers').select('id, naam, kvk, btw_nummer, iban, archived_at').eq('organization_id', s.orgId);
    if (error || !data) return null;
    return data.map((l) => ({ id: String(l.id), naam: `${l.naam}${l.archived_at ? ' (gearchiveerd)' : ''}`, weg: Boolean(l.archived_at), kvk: l.kvk as string | null, btw: l.btw_nummer as string | null, iban: l.iban as string | null }));
}

export async function leesNummers(id: number): Promise<{ data: { naam: string; kvk: string; btw: string; iban: string } } | { error: string }> {
    const s = await eigenaar();
    if (!s) return { error: GEEN_EIGENAAR };
    const lijst = await laad(s);
    if (!lijst) return { error: ONLEESBAAR };
    const l = lijst.find((x) => x.id === String(id) && !x.weg);
    return l ? { data: { naam: l.naam, kvk: l.kvk ?? '', btw: l.btw ?? '', iban: l.iban ?? '' } } : { error: NIET_GEVONDEN };
}

/** Een pdf plakt soms een harde spatie mee; die wordt een gewone. */
const nummer = (max: number) => z.string().max(max).transform((v) => v.replace(/\s+/g, ' ').trim());
const Invoer = z.object({
    id: z.number().int().positive(),
    kvk: nummer(40), btw: nummer(40), iban: nummer(60),
    /** Het oude rekeningnummer dat je zag toen je de wijziging bevestigde. */
    ibanVan: z.string().max(60).optional(),
});

export async function bewaarNummers(input: unknown): Promise<BewaarUit> {
    const p = Invoer.safeParse(input);
    if (!p.success) return { error: 'Een van de nummers is te lang.' };
    const s = await eigenaar();
    if (!s) return { error: GEEN_EIGENAAR };
    const [lijst, eigen] = await Promise.all([laad(s), s.sb.from('settings').select('kvk, btw, btw_nummer, iban').eq('organization_id', s.orgId).limit(1).maybeSingle()]);
    if (!lijst || eigen.error) return { error: ONLEESBAAR };
    const deze = lijst.find((l) => l.id === String(p.data.id) && !l.weg);
    if (!deze) return { error: NIET_GEVONDEN };

    /* Instellingen bewaart ons btw-nummer in `btw`, de website in `btw_nummer`: beide zijn van ons. */
    const e = eigen.data;
    const vanOns = [{ kvk: e?.kvk, btw: e?.btw, iban: e?.iban }, { btw: e?.btw_nummer }];

    const n = { kvk: p.data.kvk || null, btw: p.data.btw || null, iban: p.data.iban || null };
    if ((['kvk', 'btw', 'iban'] as const).some((k) => n[k] && !vanOns.some((o) => normId((o as Partial<typeof n>)[k])))) return { error: GEEN_EIGEN };
    const fouten = keurNummers(n, lijst.filter((l) => l !== deze), vanOns);
    if (Object.keys(fouten).length) return { fouten };
    if (deze.iban && normId(deze.iban) !== normId(n.iban) && p.data.ibanVan !== deze.iban) return { vraag: { oud: deze.iban, nieuw: n.iban ?? '' } };

    /* Alleen als het rekeningnummer nog is wat we net lazen. */
    const q = s.sb.from('leveranciers').update({ kvk: n.kvk, btw_nummer: n.btw, iban: n.iban }).eq('id', p.data.id).eq('organization_id', s.orgId);
    const { data, error } = await (deze.iban === null || deze.iban === undefined ? q.is('iban', null) : q.eq('iban', deze.iban)).select('id');
    if (error) return { error: 'Opslaan is niet gelukt. Er is niets veranderd.' };
    if (!data?.length) return { error: 'De gegevens zijn intussen veranderd. Er is niets bewaard. Open de leverancier opnieuw.' };
    return { data: true };
}
