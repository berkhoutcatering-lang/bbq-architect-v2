/** Server-only: de best verkochte gerechten met per gerecht een voorstel voor de stappen. Alleen lezen, altijd binnen de eigen organisatie. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { BESTELLING_STATUSSEN } from '@/lib/bestellingen/bestellijst';
import { amsterdamDag, plusDagen } from '@/lib/today/vandaagBlokken';
import { bouwstenenVan, inStukken } from './gerechtStappen';
import { stappenVoorstel, type GelezenStap } from './tekstlezer';
import { menuVan, receptNummers, topTien, type NietGekoppeld, type TopGerecht } from './topTien';

/** Over zoveel dagen tellen we de verkoop. */
export const TOP_DAGEN = 365;
/** Deze opdrachten zijn nooit doorgegaan. */
const NIET_DOORGEGAAN = new Set(['geannuleerd', 'cancelled', 'afgewezen', 'concept']);

export type StappenStatus = 'voorstel' | 'heeft' | 'geen';
export interface GerechtVoorstel { id: string; naam: string; porties: number | null; status: StappenStatus; /** Zoveel stappen staan er al bij dit gerecht. */ aantal: number; stappen: GelezenStap[]; verkoop: Pick<TopGerecht, 'winkel' | 'opdrachten'> | null }
export interface StappenStand { van: string; tot: string; gerechten: GerechtVoorstel[]; nietGekoppeld: NietGekoppeld; /** Wat niet te lezen was; dan is de volgorde niet compleet. */ mist: string[] }

type Sb = SupabaseClient;
type Kop = { id: string; naam: string };
type Event = { id: number; date: string; status: string | null; guests: number | null; menu: unknown; menu_gasten: unknown; offerte_id: number | null };
const eis = <T>(r: { data: T[]; error: { message: string } | null }): T[] => { if (r.error) throw new Error(r.error.message); return r.data; };
const rijen = async <T>(bouw: (a: number, b: number) => unknown): Promise<T[]> => eis(await alles<T>((a, b) => bouw(a, b) as Antwoord<T>));

async function winkelRegels(sb: Sb, orgId: string, van: string, vandaag: string) {
    type Regel = { artikel_id: string | null; naam: string | null; aantal: number | string | null };
    const [bestellingen, kassa, artikelen] = await Promise.all([
        rijen<Regel>((a, b) => sb.from('winkel_order_regels').select('artikel_id, naam, aantal, winkel_orders!inner(status)').eq('organization_id', orgId).in('winkel_orders.status', [...BESTELLING_STATUSSEN]).gte('klaar_op', van).lte('klaar_op', vandaag).order('id').range(a, b)),
        /* Een bestelling die aan de kassa wordt opgehaald staat al bij de bestellingen; hier alleen losse verkoop. */
        rijen<Regel>((a, b) => sb.from('toonbank_bon_regels').select('artikel_id, naam, aantal, toonbank_bonnen!inner(bedrijfsdag, status)').eq('organization_id', orgId).eq('soort', 'verkoop').is('order_id', null).eq('toonbank_bonnen.status', 'afgerond').gte('toonbank_bonnen.bedrijfsdag', van).order('id').range(a, b)),
        rijen<{ id: string; naam: string; gerecht_id: string | null }>((a, b) => sb.from('winkel_artikelen').select('id, naam, gerecht_id').eq('organization_id', orgId).order('id').range(a, b)),
    ]);
    return { regels: [...bestellingen, ...kassa], artikelen };
}

async function opdrachten(sb: Sb, orgId: string, van: string, vandaag: string) {
    const events = (await rijen<Event>((a, b) => sb.from('events').select('id, date, status, guests, menu, menu_gasten, offerte_id').eq('organization_id', orgId).is('winkel_moment_id', null).gte('date', van).lt('date', vandaag).order('id').range(a, b)))
        .filter((e) => !NIET_DOORGEGAAN.has((e.status ?? '').toLowerCase()));
    type Offerte = { id: number; event_id: number | null; menu_selectie: unknown };
    const [viaEvent, viaOfferte] = await Promise.all([
        inStukken<Offerte, number>(events.map((e) => e.id), (d, a, b) => sb.from('offertes').select('id, event_id, menu_selectie').eq('organization_id', orgId).in('event_id', d).order('id').range(a, b) as unknown as Antwoord<Offerte>),
        inStukken<Offerte, number>([...new Set(events.flatMap((e) => (e.offerte_id ? [e.offerte_id] : [])))], (d, a, b) => sb.from('offertes').select('id, event_id, menu_selectie').eq('organization_id', orgId).in('id', d).order('id').range(a, b) as unknown as Antwoord<Offerte>),
    ]);
    const nummers = [...new Set([...events.map((e) => e.menu), ...viaEvent.map((o) => o.menu_selectie), ...viaOfferte.map((o) => o.menu_selectie)].flatMap(receptNummers))];
    const recepten = await inStukken<{ id: number; naam: string | null }, number>(nummers, (d, a, b) => sb.from('recepten').select('id, naam').eq('organization_id', orgId).in('id', d).order('id').range(a, b) as unknown as Antwoord<{ id: number; naam: string | null }>);
    const receptNaam = new Map(recepten.flatMap((r) => (r.naam ? [[r.id, r.naam] as const] : [])));
    return events.map((e) => {
        const uitOfferte = [...viaEvent.filter((o) => o.event_id === e.id), ...viaOfferte.filter((o) => o.id === e.offerte_id)].map((o) => menuVan(o.menu_selectie, receptNaam)).find((m) => m.length);
        return { id: e.id, guests: e.guests, menu_gasten: e.menu_gasten, menu: uitOfferte ?? menuVan(e.menu, receptNaam) };
    });
}

/** De tekst en de stappen bij deze gerechten. `heeft` = er staan al stappen bij het gerecht of bij een bouwsteen die eruit ontstaan is; daar blijven we af. */
export async function laadVoorstellen(sb: Sb, orgId: string, gerechtIds: readonly string[]): Promise<Map<string, Omit<GerechtVoorstel, 'verkoop'>>> {
    type Gerecht = Kop & { porties: number | null; bereidingswijze: string | null; battle_plan_steps: unknown };
    type Bouwsteen = { id: number; name: string; preparation_steps: unknown; uit_gerecht_id: string | null };
    const [gerechten, bouw, al] = await Promise.all([
        inStukken<Gerecht, string>(gerechtIds, (d, a, b) => sb.from('gerechten').select('id, naam, porties, bereidingswijze, battle_plan_steps').eq('organization_id', orgId).in('id', d).order('id').range(a, b) as unknown as Antwoord<Gerecht>),
        bouwstenenVan(sb, orgId, gerechtIds),
        inStukken<{ gerecht_id: string }, string>(gerechtIds, (d, a, b) => sb.from('recipe_steps').select('id, gerecht_id').eq('organization_id', orgId).in('gerecht_id', d).order('id').range(a, b) as unknown as Antwoord<{ gerecht_id: string }>),
    ]);
    const componentIds = [...new Set([...bouw.values()].flat())];
    const [componenten, metStappen] = await Promise.all([
        inStukken<Bouwsteen, number>(componentIds, (d, a, b) => sb.from('components').select('id, name, preparation_steps, uit_gerecht_id').eq('organization_id', orgId).in('id', d).order('id').range(a, b) as unknown as Antwoord<Bouwsteen>),
        inStukken<{ component_id: number }, number>(componentIds, (d, a, b) => sb.from('recipe_steps').select('id, component_id').eq('organization_id', orgId).in('component_id', d).order('id').range(a, b) as unknown as Antwoord<{ component_id: number }>),
    ]);
    /* Een gekoppelde bouwsteen met eigen stappen komt vanzelf mee; die nemen we hier niet nog eens over. Is hij uit dit gerecht ontstaan, dan is het
       recept al uitgewerkt en zou de tekst van het gerecht hetzelfde werk er nog eens bij zetten. */
    const klaar = new Set(metStappen.map((r) => r.component_id));
    return new Map(gerechten.map((g) => {
        const eigen = new Set(componenten.flatMap((c) => (c.uit_gerecht_id === g.id ? [c.id] : [])));
        const aantal = al.filter((r) => r.gerecht_id === g.id).length + metStappen.filter((r) => eigen.has(r.component_id)).length;
        const bouwstenen = (bouw.get(g.id) ?? []).flatMap((id) => { const c = componenten.find((x) => x.id === id); return c && !klaar.has(id) ? [{ naam: c.name, stappen: c.preparation_steps }] : []; });
        const stappen = aantal ? [] : stappenVoorstel({ naam: g.naam, porties: g.porties, bereidingswijze: g.bereidingswijze, battlePlan: g.battle_plan_steps, bouwstenen });
        return [g.id, { id: g.id, naam: g.naam, porties: g.porties, status: aantal ? 'heeft' : stappen.length ? 'voorstel' : 'geen', aantal, stappen } satisfies Omit<GerechtVoorstel, 'verkoop'>];
    }));
}

/** De top tien; `gerecht` = één gerecht dat er sowieso bij moet, ook als het niet in de top staat. */
export async function laadStappenStand(sb: Sb, orgId: string, nu: Date, gerecht: string | null = null): Promise<StappenStand> {
    const vandaag = amsterdamDag(nu), van = plusDagen(vandaag, -TOP_DAGEN), mist: string[] = [];
    const veilig = <T>(naam: string, werk: Promise<T>, leeg: T) => werk.catch((e: unknown) => { console.error(`[stappen] ${naam}:`, e instanceof Error ? e.message : e); mist.push(naam); return leeg; });
    const [gerechten, winkel, menus] = await Promise.all([
        rijen<Kop>((a, b) => sb.from('gerechten').select('id, naam').eq('organization_id', orgId).order('id').range(a, b)),
        veilig('de verkoop in de winkel', winkelRegels(sb, orgId, van, vandaag), { regels: [], artikelen: [] }),
        veilig('de opdrachten', opdrachten(sb, orgId, van, vandaag), []),
    ]);
    const top = topTien({ ...winkel, opdrachten: menus, gerechten });
    const ids = [...new Set([...(gerecht && gerechten.some((g) => g.id === gerecht) ? [gerecht] : []), ...top.lijst.map((g) => g.id)])];
    const voorstellen = await laadVoorstellen(sb, orgId, ids);
    return {
        van, tot: vandaag, nietGekoppeld: top.nietGekoppeld, mist,
        gerechten: ids.flatMap((id) => { const v = voorstellen.get(id), t = top.lijst.find((g) => g.id === id); return v ? [{ ...v, verkoop: t ? { winkel: t.winkel, opdrachten: t.opdrachten } : null }] : []; }),
    };
}
