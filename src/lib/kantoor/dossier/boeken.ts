/**
 * Een getelde levering afronden: verschillen voorleggen, en boeken als er niets meer openstaat.
 *
 * Dit is de enige plek in de app die kantoor_ontvangst_boek_v2 aanroept, en alleen als
 * de levering echt is (uitpakStand). In schaduw gebeurt er niets met de voorraad. De database
 * houdt het zelf ook tegen: schaduw, geen product, een verschil zonder akkoord, meer dan de factuur.
 *
 * Boeken is één transactie met vaste sleutels. Viel het halverwege weg, dan is er niets geboekt, en
 * nog eens op "Klaar met tellen" tikken is altijd veilig: al geboekt blijft al geboekt.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { zetOpBord } from '../ontvangst/bord';
import { uitpakStand } from '../schaduw';
import { legVerschillenVoor, type Getelderegel } from './telling';

/** wacht: niet geboekt en ook niets kapot; waarom staat er in gewone taal bij. klopt: de nacontrole vond niets geks; null als die niet lukte. */
export type Boekuitslag = { stand: 'geboekt'; al: boolean; klopt: boolean | null } | { stand: 'schaduw' } | { stand: 'wacht'; waarom: string };

const WACHT: Record<string, string> = {
    WV009: 'Bij een of meer regels is nog geen product gekoppeld. Koppel ze bij Uitpakken en tik daarna op Klaar met tellen.',
    WV010: 'Nog niet alles is geteld.',
    WV011: 'Een barcode hoort al bij een ander product. Kijk bij Uitpakken welke dat is.',
    WV020: 'Er staat nog een vraag open bij de factuur. Die vind je bij Besluiten.',
    WV021: 'Van een of meer regels is niet bekend hoeveel stuks er op de factuur staan. Koppel het product bij Uitpakken, dan rekent het kantoor het na.',
    WV022: 'Er is meer geteld dan op de factuur staat. Het kantoor boekt nooit meer dan de factuur. Tel hier alleen wat op de factuur staat en vraag een factuur voor de rest.',
    WV025: 'Deze factuur hoort bij een levering die er al is. Die is daar al geteld.',
    WV026: 'Het kantoor keek bij deze levering alleen mee. De voorraad is niet veranderd.',
    WV027: 'Een verschil met de factuur heeft nog geen akkoord. Kijk bij Besluiten, of tel die regel opnieuw.',
    WV029: 'Een regel is aan een ander product gekoppeld dan eerst. Kijk bij Uitpakken of dat klopt.',
    WV030: 'Deze levering lijkt al geboekt te zijn. Beantwoord eerst de vraag bij Besluiten.',
    WV033: 'Het kantoor keek bij deze levering alleen mee. De voorraad is niet veranderd.',
};

/** Een storing gooit: dan is het niet zeker of er geboekt is, en mag het gewoon nog een keer. */
export async function boekLevering(sb: SupabaseClient, orgId: string, invoerId: string): Promise<Boekuitslag> {
    if (await uitpakStand(sb, orgId, invoerId) !== 'echt') return { stand: 'schaduw' };
    const { data, error } = await sb.rpc('kantoor_ontvangst_boek_v2', { p_org: orgId, p_invoer_id: invoerId });
    if (error) {
        const waarom = WACHT[error.code ?? ''];
        if (waarom) return { stand: 'wacht', waarom };
        throw new Error(`boeken: ${error.code ?? ''} ${error.message}`);
    }
    const al = (data as { al_geboekt?: boolean } | null)?.al_geboekt === true;
    const klopt = await naBoeken(sb, orgId, invoerId, al);
    return { stand: 'geboekt', al, klopt };
}

/** De voorraad staat er al. Wat hierna misgaat verandert dat niet; het staat dan in het logboek. */
async function naBoeken(sb: SupabaseClient, orgId: string, invoerId: string, al: boolean): Promise<boolean | null> {
    const veilig = async <T>(wat: string, doe: () => Promise<T>): Promise<T | null> => {
        try { return await doe(); } catch (e) { console.error(`[boeken] ${wat}`, e instanceof Error ? e.message : e); return null; }
    };
    const i = await veilig('levering lezen', async () => eis<{ dossier_id: string; ketting_id: string } | null>(await sb.from('voorraad_invoer').select('dossier_id, ketting_id').eq('id', invoerId).eq('organization_id', orgId).maybeSingle()));
    if (!i) return null;
    const klopt = await veilig('nacontrole', async () => {
        const c = eis<{ ok?: boolean } | null>(await sb.rpc('kantoor_ontvangst_controleer', { p_org: orgId, p_dossier_id: i.dossier_id }));
        if (c?.ok !== true) console.error('[boeken] nacontrole wijkt af', invoerId, JSON.stringify(c));
        return c?.ok === true;
    });
    await veilig('ketting afsluiten', async () => eis(await sb.from('kantoor_ketens').update({ status: 'klaar', updated_at: new Date().toISOString() }).eq('id', i.ketting_id).eq('organization_id', orgId).neq('status', 'klaar')));
    if (!al) await veilig('bord', () => zetOpBord(sb, orgId, invoerId));
    return klopt;
}
const eis = <T>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T; };

/** Wat Mathijs erover leest, overal hetzelfde. Leeg: het kantoor keek alleen mee. */
export function boekzin(b: Boekuitslag): string {
    if (b.stand === 'schaduw') return '';
    if (b.stand === 'wacht') return `De levering is nog niet geboekt. ${b.waarom}`;
    return `De levering staat in de voorraad.${b.klopt === false ? ' Maar de nacontrole klopt niet: kijk de voorraad van deze producten na.' : b.klopt === null ? ' De nacontrole lukte nu niet.' : ''}`;
}

/** "Klaar met tellen": elk verschil wordt één vraag. Is er geen vraag, dan boekt een echte levering meteen. */
export async function rondTellingAf(sb: SupabaseClient, orgId: string, dossierId: string, invoerId: string, regels: Getelderegel[]): Promise<{ verschillen: number; boeking: Boekuitslag | null }> {
    const echt = await uitpakStand(sb, orgId, invoerId) === 'echt';
    const verschillen = await legVerschillenVoor(sb, orgId, dossierId, invoerId, regels, echt);
    return { verschillen, boeking: verschillen === 0 ? await boekLevering(sb, orgId, invoerId) : null };
}
