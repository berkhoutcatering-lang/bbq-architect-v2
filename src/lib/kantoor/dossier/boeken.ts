/**
 * Een getelde levering afronden: verschillen voorleggen, en boeken als er niets meer openstaat.
 *
 * Dit is de enige plek in de app die een getelde levering boekt (kantoor_levering_boek, die kantoor_ontvangst_boek_v2 roept),
 * en alleen als de levering echt is (uitpakStand). In schaduw gebeurt er niets met de voorraad. De database
 * houdt het zelf ook tegen: schaduw, geen product, een verschil zonder akkoord, meer dan de factuur.
 *
 * Boeken is één transactie met vaste sleutels, en een nieuw product is daarna meteen bekend: hetzelfde bier op een andere
 * levering telt er dan bij op. Viel het halverwege weg, dan is er niets geboekt, en
 * nog eens op "Klaar met tellen" tikken is altijd veilig: al geboekt blijft al geboekt.
 *
 * Vóór het boeken ligt de vraag voor het schap er al; na het boeken gaat een ja daarop naar de kassa. Mislukt dat laatste,
 * dan staat de voorraad gewoon goed en probeert de dagelijkse ronde het opnieuw.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { zetOpBord } from '../ontvangst/bord';
import { uitpakStand } from '../schaduw';
import { OpslagFout } from './opslag';
import { legSchapVoor, zetSchap, type Zetuitslag } from './schapServer';
import { maakSchapstukken } from './schapStukken';
import { legVerschillenVoor, type Getelderegel } from './telling';

/**
 * wacht: niet geboekt en ook niets kapot; waarom staat er in gewone taal bij. klopt: de nacontrole vond niets geks; null als die niet lukte.
 * schap: wat er met het schap gebeurde; null als dat nu niet lukte.
 */
export type Boekuitslag = { stand: 'geboekt'; al: boolean; klopt: boolean | null; schap: Zetuitslag | null } | { stand: 'schaduw' } | { stand: 'wacht'; waarom: string };

const WACHT: Record<string, string> = {
    WV009: 'Bij een of meer regels is nog geen product gekoppeld. Koppel ze bij Uitpakken en tik daarna op Klaar met tellen.',
    WV010: 'Nog niet alles is geteld.',
    WV011: 'Een barcode hoort al bij een ander product. Kijk bij Uitpakken welke dat is.',
    WV020: 'Er staat nog een vraag open bij de factuur. Die vind je bij Besluiten.',
    WV021: 'Van een of meer regels is niet bekend hoeveel stuks er op de factuur staan. Open die regel bij Uitpakken en vul in wat er op de factuur staat. Tik daarna op Klaar met tellen.',
    WV022: 'Er is meer geteld dan op de factuur staat. Het kantoor boekt nooit meer dan de factuur. Tel hier alleen wat op de factuur staat en vraag een factuur voor de rest.',
    WV025: 'Deze factuur hoort bij een levering die er al is. Die is daar al geteld.',
    WV026: 'Het kantoor keek bij deze levering alleen mee. De voorraad is niet veranderd.',
    WV027: 'Een verschil met de factuur heeft nog geen akkoord. Kijk bij Besluiten, of tel die regel opnieuw.',
    WV029: 'Een regel is aan een ander product gekoppeld dan eerst. Kijk bij Uitpakken of dat klopt.',
    WV030: 'Deze levering lijkt al geboekt te zijn. Beantwoord eerst de vraag bij Besluiten.',
    WV033: 'Het kantoor keek bij deze levering alleen mee. De voorraad is niet veranderd.',
};

/** Klaargezet toen het kantoor alleen meekeek, terwijl leveringen nu op echt staan. Die boekt het kantoor nooit. */
export const ALLEEN_GEKEKEN = 'Het kantoor keek bij deze levering alleen mee en boekt hem niet. Voer hem zelf in bij Ontvangst.';

/** Wanneer de prijskaartjes getekend worden: dat kan seconden duren. Gewoon meteen, of na het antwoord aan wie er tikt. */
export type Later = (doe: () => Promise<unknown>) => unknown;
const meteen: Later = (doe) => doe();

const fout = (wat: string, e: unknown) => console.error(`[boeken] ${wat}`, e instanceof Error ? e.message : e);
const veilig = async <T>(wat: string, doe: () => Promise<T>): Promise<T | null> => { try { return await doe(); } catch (e) { fout(wat, e); return null; } };

/** Een weigering van de database in gewone taal. Kent hij de code niet, dan is het een storing. */
const alsWacht = (e: { code?: string | null } | null): Boekuitslag | null => { const waarom = WACHT[e?.code ?? '']; return waarom ? { stand: 'wacht', waarom } : null; };
/** Een vraag voorleggen kan stuiten op een factuur waar nog iets over openstaat. Dat is geen storing. */
async function ofWacht<T>(doe: () => Promise<T>): Promise<T | Boekuitslag> {
    try { return await doe(); } catch (e) { const w = e instanceof OpslagFout ? alsWacht(e) : null; if (w) return w; throw e; }
}

/** Een storing gooit: dan is het niet zeker of er geboekt is, en mag het gewoon nog een keer. */
export async function boekLevering(sb: SupabaseClient, orgId: string, invoerId: string, later: Later = meteen): Promise<Boekuitslag> {
    if (await uitpakStand(sb, orgId, invoerId) !== 'echt') return { stand: 'schaduw' };
    for (let keer = 1; ; keer++) {
        const i = eis<{ status: string; dossier_id: string; ketting_id: string } | null>(await sb.from('voorraad_invoer').select('status, dossier_id, ketting_id').eq('id', invoerId).eq('organization_id', orgId).maybeSingle());
        let gezien: { regel: number; product: string | null; factor: number | null }[] = [];
        if (i?.status === 'concept') {
            /* Eerst lezen, dan vragen: de vraag gaat zo over deze producten, of over nieuwere. Dan houdt de database het boeken tegen. */
            gezien = eis<{ volgorde: number; winkel_product_id: string | null; omrekening: number | null }[]>(await sb.from('voorraad_invoer_regels').select('volgorde, winkel_product_id, omrekening').eq('invoer_id', invoerId).eq('organization_id', orgId).order('volgorde').order('id'))
                .map((r) => ({ regel: r.volgorde, product: r.winkel_product_id, factor: r.omrekening }));
            /* Boeken zet de nieuwe inkoopprijs over de oude heen. Lukt de vraag voor het schap niet, dan boeken we dus ook niet. */
            const w = await ofWacht(() => legSchapVoor(sb, orgId, i.dossier_id, invoerId, true));
            if (typeof w === 'object') return w;
        }
        const { data, error } = await sb.rpc('kantoor_levering_boek', { p_org: orgId, p_invoer: invoerId, p_gezien: gezien });
        /* Er is net iets aan een ander product gehangen, bijvoorbeeld door een andere levering met hetzelfde nieuwe bier. Kijk opnieuw. */
        if (error?.code === 'WV055') { if (keer < 5) continue; return { stand: 'wacht', waarom: 'Er veranderde net iets aan de koppelingen. Tik zo nog eens op Klaar met tellen.' }; }
        const w = alsWacht(error);
        if (w) return w;
        if (error) throw new Error(`boeken: ${error.code ?? ''} ${error.message}`);
        const al = (data as { al_geboekt?: boolean } | null)?.al_geboekt === true;
        return { stand: 'geboekt', al, ...await naBoeken(sb, orgId, invoerId, i!, later) };
    }
}

/** De voorraad staat er al. Wat hierna misgaat verandert dat niet; het staat dan in het logboek. */
async function naBoeken(sb: SupabaseClient, orgId: string, invoerId: string, i: { dossier_id: string; ketting_id: string }, later: Later): Promise<{ klopt: boolean | null; schap: Zetuitslag | null }> {
    const klopt = await veilig('nacontrole', async () => {
        const c = eis<{ ok?: boolean } | null>(await sb.rpc('kantoor_ontvangst_controleer', { p_org: orgId, p_dossier_id: i.dossier_id }));
        if (c?.ok !== true) console.error('[boeken] nacontrole wijkt af', invoerId, JSON.stringify(c));
        return c?.ok === true;
    });
    /* Eerst het bord, dan pas de ketting dicht. Valt er iets weg, dan blijft de ketting open en maakt de dagelijkse ronde het af. */
    await veilig('ketting afsluiten', async () => {
        const k = eis<{ status: string } | null>(await sb.from('kantoor_ketens').select('status').eq('id', i.ketting_id).eq('organization_id', orgId).maybeSingle());
        if (!k || k.status === 'klaar') return;
        await zetOpBord(sb, orgId, invoerId);
        eis(await sb.from('kantoor_ketens').update({ status: 'klaar', updated_at: new Date().toISOString() }).eq('id', i.ketting_id).eq('organization_id', orgId).neq('status', 'klaar'));
    });
    return { klopt, schap: await veilig('schap', () => naarSchap(sb, orgId, i.dossier_id, invoerId, later)) };
}

/** Een ja op het schap uitvoeren, en daarna kaartje, sitetekst en foto klaarleggen. Een mislukt kaartje maakt het schap niet mislukt. */
async function naarSchap(sb: SupabaseClient, orgId: string, dossierId: string, invoerId: string, later: Later): Promise<Zetuitslag> {
    const z = await zetSchap(sb, orgId, invoerId);
    if (z.stand === 'klaar') await veilig('schapstukken', async () => later(() => veilig('schapstukken', () => maakSchapstukken(sb, orgId, dossierId))));
    return z;
}
const eis = <T>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T; };

/**
 * De dagelijkse ronde maakt af wat bleef liggen, hooguit zestig dagen terug: leveringen die geboekt zijn maar waarvan het
 * afsluiten wegviel, een ja op het schap dat nog niet uitgevoerd is, en kaartjes, siteteksten en foto's die nog niet lukten.
 * De voorraad verandert er niet door: al geboekt blijft al geboekt. Mislukt er een, dan gaat de rest door; pas daarna gooit hij.
 */
export async function maakLeveringenAf(sb: SupabaseClient, nu = new Date()): Promise<number> {
    const grens = new Date(nu.getTime() - 60 * 86_400_000).toISOString();
    let n = 0, mislukt = 0;
    const probeer = async (wat: string, doe: () => Promise<unknown>) => { try { await doe(); } catch (e) { mislukt++; fout(`afmaken ${wat}`, e); } };

    const geboekt = eis<{ id: string; organization_id: string; ketting_id: string | null }[]>(await sb.from('voorraad_invoer').select('id, organization_id, ketting_id').eq('status', 'geboekt').not('dossier_id', 'is', null)
        .gte('created_at', grens).order('created_at', { ascending: false }).limit(200));
    const ids = geboekt.map((g) => g.ketting_id).filter((x): x is string => Boolean(x));
    const open = new Set(ids.length ? eis<{ id: string }[]>(await sb.from('kantoor_ketens').select('id').in('id', ids).neq('status', 'klaar')).map((k) => k.id) : []);
    const net = new Set<string>();
    for (const g of geboekt.filter((x) => x.ketting_id && open.has(x.ketting_id))) await probeer(g.id, async () => { if ((await boekLevering(sb, g.organization_id, g.id)).stand === 'geboekt') { n++; net.add(g.id); } });

    /* Alleen waar al een ja op is. Een oude levering waar nooit iets over het schap gevraagd is, krijgt zo geen vraag achteraf. */
    const schap = eis<{ dossier_id: string }[]>(await sb.from('kantoor_opdrachten').select('dossier_id').eq('taak_id', 'SCHAP-01').in('taakstatus', ['goedgekeurd', 'uitgevoerd', 'bevestigd'])
        .gte('updated_at', grens).order('updated_at', { ascending: false }).limit(200));
    const dossiers = [...new Set(schap.map((t) => t.dossier_id))];
    const staat = dossiers.length ? eis<{ id: string; organization_id: string; dossier_id: string }[]>(await sb.from('voorraad_invoer').select('id, organization_id, dossier_id').eq('status', 'geboekt').in('dossier_id', dossiers)) : [];
    for (const g of staat.filter((x) => !net.has(x.id))) await probeer(g.id, () => naarSchap(sb, g.organization_id, g.dossier_id, g.id, meteen));

    if (mislukt) throw new Error(`afmaken lukte ${mislukt} keer niet`);
    return n;
}

/** Wat er met het schap gebeurde. Leeg: er valt niets te melden. */
function schapzin(z: Zetuitslag | null): string {
    if (!z) return ' Het schap bijwerken lukte nu niet. Het kantoor probeert het vanzelf opnieuw.';
    if (z.stand === 'wacht') return ` ${z.waarom}`;
    if (z.stand !== 'klaar') return '';
    return `${z.gezet ? ` Er ${z.gezet === 1 ? 'staat 1 product' : `staan ${z.gezet} producten`} klaar op de kassa.` : ''}${z.vragen ? ' Kijk bij Besluiten wat er naar het schap mag.' : ''}`;
}

/** Wat Mathijs erover leest, overal hetzelfde. Leeg: het kantoor keek alleen mee. */
export function boekzin(b: Boekuitslag): string {
    if (b.stand === 'schaduw') return '';
    if (b.stand === 'wacht') return `De levering is nog niet geboekt. ${b.waarom}`;
    return `De levering staat in de voorraad.${b.klopt === false ? ' Maar de nacontrole klopt niet: kijk de voorraad van deze producten na.' : b.klopt === null ? ' De nacontrole lukte nu niet.' : ''}${schapzin(b.schap)}`;
}

/** "Klaar met tellen": elk verschil wordt één vraag, en wat er naar het schap kan ook. Is er geen verschil, dan boekt een echte levering meteen. schapvraag: er ligt een voorstel voor het schap te wachten. */
export async function rondTellingAf(sb: SupabaseClient, orgId: string, dossierId: string, invoerId: string, regels: Getelderegel[], later: Later = meteen): Promise<{ verschillen: number; boeking: Boekuitslag | null; schapvraag: boolean }> {
    const echt = await uitpakStand(sb, orgId, invoerId) === 'echt';
    const vragen = await ofWacht(async () => {
        const verschillen = await legVerschillenVoor(sb, orgId, dossierId, invoerId, regels, echt);
        /* Boekt hij zo meteen, dan legt boekLevering de vraag zelf neer, vlak vóór het boeken. */
        return [verschillen, verschillen || !echt ? await legSchapVoor(sb, orgId, dossierId, invoerId, echt) : 0];
    });
    if (!Array.isArray(vragen)) return { verschillen: 0, boeking: vragen, schapvraag: false };
    const [verschillen, schap] = vragen;
    return { verschillen, boeking: verschillen === 0 ? await boekLevering(sb, orgId, invoerId, later) : null, schapvraag: schap > 0 };
}
