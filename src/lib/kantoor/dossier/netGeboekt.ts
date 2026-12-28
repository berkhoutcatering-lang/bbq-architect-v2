/**
 * Zet je iets los bij de voorraad, zonder bestelling, dan is er niets om "is dat deze?" bij te vragen.
 * Boekte het kantoor hetzelfde product net al na het tellen, dan kan het dezelfde doos zijn. Deze vraag
 * komt dan eerst op het scherm. Ja of nee zegt Mathijs; het kantoor gokt niet.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadLeveringstand } from '@/lib/kantoor/schaduw';
import { hoeveelheidKort } from '@/lib/winkel/voorraad';
import { DAGEN } from './zelfingevoerd';

interface Mutatie { hoeveelheid: number | string; created_at: string; idempotency_key: string | null; winkel_producten: { naam: string; eenheid: string } | null }

const stuks = (n: number, p: Mutatie['winkel_producten']) => (p ? `${hoeveelheidKort(n, p.eenheid as 'stuk' | 'gram')} van ${p.naam}` : 'dit product');

/**
 * De vraag, of null als het kantoor deze producten de laatste veertien dagen niet boekte. Niet te lezen: een fout, nooit stil doorgaan.
 * beantwoord: leveringen waar hij bij deze bestelling al over zei dat het een andere is.
 */
export async function netDoorKantoor(sb: SupabaseClient, orgId: string, producten: string[], beantwoord: string[] = [], nu = new Date()): Promise<string | null> {
    if (!producten.length) return null;
    const { data, error } = await sb.from('winkel_voorraad_mutaties').select('hoeveelheid, created_at, idempotency_key, winkel_producten(naam, eenheid)')
        .eq('organization_id', orgId).eq('type', 'ontvangst').in('winkel_product_id', producten).like('idempotency_key', 'kantoor:%')
        .gte('created_at', new Date(nu.getTime() - DAGEN * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(1_000);
    if (error) throw error;
    /* De sleutel eindigt op de levering: kantoor:<dossier>:r1:p<product>:o<levering>. */
    const net = ((data ?? []) as unknown as Mutatie[]).filter((x) => !beantwoord.some((id) => x.idempotency_key?.endsWith(`:o${id}`)))
        .map((m) => ({ dag: new Date(m.created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' }), wat: stuks(Number(m.hoeveelheid), m.winkel_producten) }));
    if (!net.length) return null;
    if (net.length === 1) return `Op ${net[0].dag} is ${net[0].wat} al geteld en geboekt bij Uitpakken. Is dit een andere doos? Dan komt hij er nu bij.`;
    /* Eén antwoord geldt voor alles. Dan moet ook alles er staan, anders zegt hij ja op iets wat hij niet zag. */
    /* De vraag staat bovenaan en een lange lijst wordt korter: de browser kapt een venster na een regel of 24 af. */
    const rest = net.slice(15).map((x) => x.wat).join(', ');
    return `Zijn dit allemaal andere dozen dan wat je nu boekt? Dan komt alles er nu bij.\nAl geteld en geboekt bij Uitpakken:\n${net.slice(0, 15).map((x) => `- ${x.dag}: ${x.wat}`).join('\n')}${rest && `\n- en eerder: ${rest}`}`;
}

type Wacht = { afgetikt_at: string | null; ontvangen_aantal: number | string | null; gefactureerd_aantal: number | string | null; winkel_producten: Mutatie['winkel_producten']; voorraad_invoer: { kantoor_echt_periode: string | null; kantoor_dossiers: { modus: string } | null; kantoor_ketens: { modus: string } | null } | null };
/**
 * Telt hij het schap terwijl er nog een levering klaarstaat bij Uitpakken, geteld of niet, dan komt die doos er daarna nog bij.
 * Staat hij al op het schap, dan telt hij dubbel. Alleen voor leveringen die het kantoor echt gaat boeken.
 */
export async function wachtBijKantoor(sb: SupabaseClient, orgId: string, productId: string): Promise<string | null> {
    const { data, error } = await sb.from('voorraad_invoer_regels').select('afgetikt_at, ontvangen_aantal, gefactureerd_aantal, winkel_producten(naam, eenheid), voorraad_invoer!inner(kantoor_echt_periode, kantoor_dossiers(modus), kantoor_ketens(modus))')
        .eq('organization_id', orgId).eq('winkel_product_id', productId).eq('overslaan', false)
        .eq('voorraad_invoer.status', 'concept').not('voorraad_invoer.dossier_id', 'is', null).limit(50);
    if (error) throw error;
    /* Nog niet geteld: dan telt wat er op de factuur staat, als dat bekend is. */
    const rijen = ((data ?? []) as unknown as Wacht[]).map((r) => ({ ...r, n: r.afgetikt_at ? Number(r.ontvangen_aantal ?? 0) : r.gefactureerd_aantal === null ? null : Number(r.gefactureerd_aantal) })).filter((r) => r.n !== 0);
    if (!rijen.length) return null;
    const { boektZelf } = await laadLeveringstand(sb);
    const echt = rijen.filter((r) => boektZelf({ periode: r.voorraad_invoer?.kantoor_echt_periode, ketting: r.voorraad_invoer?.kantoor_ketens?.modus, dossier: r.voorraad_invoer?.kantoor_dossiers?.modus }));
    if (!echt.length) return null;
    const p = echt[0].winkel_producten, wat = echt.some((r) => r.n === null) ? p?.naam ?? 'dit product' : stuks(echt.reduce((n, r) => n + (r.n ?? 0), 0), p);
    return `Bij Uitpakken staat nog een levering met ${wat} die nog niet geboekt is. Die komt er straks vanzelf bij. Heb je die nu meegeteld? Annuleer dan, maak eerst die levering af en tel daarna opnieuw. Niet meegeteld? Dan kun je dit aantal bewaren.`;
}
