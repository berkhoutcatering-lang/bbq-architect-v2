/** Server-only: de rijen achter het weekrapport en de btw. Alleen lezen, geen AI: het kost niets en staat dus altijd klaar. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, laadAangifteBronnen } from '@/lib/btwAangifteBronnen';
import { kassabonVragen } from '@/lib/factuurBijKassabon';
import { computeBtwAangifte } from '@/lib/financeAnalytics';
import { KASSABON_KOLOMMEN, ONLINE_KOLOMMEN, amsterdamDag, kassabonVanaf, omzetOverzicht, omzetStart, onlineVanaf, plusDagen, type KassaBon, type OmzetOverzicht, type OnlineBetaling } from '@/lib/today/vandaagBlokken';
import { laadOpenKassadag, type OpenKassadag } from '@/lib/toonbank/verkoopdag';
import { btwKwartaal, btwStand, type BtwStand } from './btw';
import { rapportWeek, weekrapport, type FactuurRij, type VerkoopRegel, type Weekrapport } from './rapport';

export interface CijferStand {
    vandaag: string;
    /** null = niet te lezen. */
    week: Weekrapport | null; btw: BtwStand | null;
    /** Staat er nog een kassadag van eerder open? null = nee, of niet te lezen (dan staat hij bij `mist`). */
    openKassadag?: OpenKassadag | null;
    mist: string[];
}

type Rijen<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;
const goed = <T,>(r: { data: T[]; error: { message: string } | null }): T[] => { if (r.error) throw new Error(r.error.message); return r.data; };

/** De omzet van gisteren, deze week en deze maand, geteld zoals op de voordeur. */
export async function laadOmzetStand(sb: SupabaseClient, orgId: string, nu: Date): Promise<OmzetOverzicht> {
    const vandaag = amsterdamDag(nu), start = omzetStart(vandaag);
    const [bonnen, online] = await Promise.all([
        alles<KassaBon>((a, b) => sb.from('toonbank_bonnen').select(KASSABON_KOLOMMEN).eq('organization_id', orgId)
            .or(kassabonVanaf(start)).lte('bedrijfsdag', vandaag).order('id').range(a, b) as unknown as Rijen<KassaBon>),
        alles<OnlineBetaling>((a, b) => sb.from('winkel_orders').select(ONLINE_KOLOMMEN).eq('organization_id', orgId)
            .or(onlineVanaf(`${plusDagen(start, -1)}T00:00:00Z`)).order('id').range(a, b) as unknown as Rijen<OnlineBetaling>),
    ]);
    return omzetOverzicht(goed(bonnen), goed(online), vandaag);
}

export async function laadWeekrapport(sb: SupabaseClient, orgId: string, nu: Date): Promise<Weekrapport> {
    const vandaag = amsterdamDag(nu), { van, tot } = rapportWeek(vandaag), start = plusDagen(van, -7);
    const [bonnen, online, regels, facturen] = await Promise.all([
        alles<KassaBon>((a, b) => sb.from('toonbank_bonnen').select(KASSABON_KOLOMMEN).eq('organization_id', orgId)
            .gte('bedrijfsdag', start).lte('bedrijfsdag', tot).order('id').range(a, b) as unknown as Rijen<KassaBon>),
        /* Ook wat bij het ophalen is afgerekend; wat buiten de week valt, telt de rekenregel zelf niet mee. */
        alles<OnlineBetaling>((a, b) => sb.from('winkel_orders').select(ONLINE_KOLOMMEN).eq('organization_id', orgId)
            .or(onlineVanaf(`${plusDagen(start, -1)}T00:00:00Z`)).order('id').range(a, b) as unknown as Rijen<OnlineBetaling>),
        alles<{ naam: string | null; bedrag_cents: number; toonbank_bonnen: { bedrijfsdag: string } }>((a, b) => sb.from('toonbank_bon_regels').select('naam, bedrag_cents, toonbank_bonnen!inner(bedrijfsdag, status)')
            .eq('organization_id', orgId).eq('soort', 'verkoop').eq('toonbank_bonnen.status', 'afgerond').gte('toonbank_bonnen.bedrijfsdag', van).lte('toonbank_bonnen.bedrijfsdag', tot)
            .order('id').range(a, b) as unknown as Rijen<{ naam: string | null; bedrag_cents: number; toonbank_bonnen: { bedrijfsdag: string } }>),
        alles<FactuurRij>((a, b) => sb.from('facturen').select('status, datum, items').eq('organization_id', orgId).gte('datum', van).lte('datum', tot).order('id').range(a, b) as unknown as Rijen<FactuurRij>),
    ]);
    const verkocht: VerkoopRegel[] = goed(regels).map((r) => ({ naam: r.naam, bedrag_cents: Number(r.bedrag_cents), bedrijfsdag: r.toonbank_bonnen.bedrijfsdag }));
    return weekrapport({ bonnen: goed(bonnen), online: goed(online), regels: verkocht, facturen: goed(facturen) }, vandaag);
}

async function laadBtwStand(sb: SupabaseClient, orgId: string, vandaag: string): Promise<BtwStand> {
    const k = btwKwartaal(vandaag);
    const [bron, vast, zonder] = await Promise.all([
        laadAangifteBronnen(sb, orgId, k.start_date, k.end_date),
        sb.from('btw_aangiftes').select('rubrieken').eq('organization_id', orgId).eq('jaar', k.year).eq('kwartaal', k.quarter).maybeSingle(),
        sb.from('bonnen').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).is('datum', null).gte('created_at', `${k.start_date}T00:00:00Z`),
    ]);
    const fout = bron.fout ?? vast.error?.message ?? zonder.error?.message;
    if (fout) throw new Error(fout);
    /* Vastgezet = de cijfers die toen zijn vastgelegd, ook als er later nog een bon bij kwam. */
    const r = (vast.data?.rubrieken as ReturnType<typeof computeBtwAangifte> | undefined) ?? computeBtwAangifte(bron.facturen, bron.bonnen, k, bron.kassa);
    return btwStand(k, r, { zonderDatum: zonder.count ?? 0, concepten: bron.facturen.filter((f) => f.status === 'concept').length, kassaFout: bron.kassa_fout, kassabonVragen: kassabonVragen(bron.facturen), vastgezet: !!vast.data }, vandaag);
}

export async function laadCijfers(sb: SupabaseClient, orgId: string, nu: Date): Promise<CijferStand> {
    const vandaag = amsterdamDag(nu), mist: string[] = [];
    const veilig = <T,>(naam: string, werk: Promise<T>) => werk.catch((e: unknown): T | null => {
        console.error(`[cijfers] ${naam}:`, e instanceof Error ? e.message : e);
        mist.push(naam);
        return null;
    });
    const [week, btw, openKassadag] = await Promise.all([
        veilig('de omzet', laadWeekrapport(sb, orgId, nu)), veilig('de btw', laadBtwStand(sb, orgId, vandaag)), veilig('de kassadagen', laadOpenKassadag(sb, orgId, nu)),
    ]);
    return { vandaag, week, btw, openKassadag, mist };
}
