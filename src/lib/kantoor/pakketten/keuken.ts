import type { SupabaseClient } from '@supabase/supabase-js';
import { vandaagISO } from '@/lib/websiteBijsturing';
import { plus } from './pakket';

interface Taak {
    id: number; status: string | null; done: boolean | null; dagen: number | null;
    duration_min: number | null; batch_key: string | null;
    scheduled_at?: string | null; recipe_step_id?: string | null;
    events?: { date: string }; components?: { prep_minutes: number | null } | null;
}

type Blad = { data: unknown; count: number | null; error: unknown };
async function taken(signaal: AbortSignal, haal: (van: number, tot: number) => PromiseLike<Blad>) {
    const rijen: Taak[] = [];
    let totaal: number | undefined;
    do {
        if (signaal.aborted) throw Error('Tijd verstreken');
        const { data, error, count } = await haal(rijen.length, rijen.length + 499);
        if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count)
            || (totaal !== undefined && totaal !== count) || (!data.length && count > 0) || rijen.length + data.length > count) {
            throw Error('Onvolledige takenlijst');
        }
        totaal = count;
        rijen.push(...data);
    } while (rijen.length < totaal);
    return rijen;
}

/**
 * Alleen opgeslagen, nog open voorbereiding en losse keukenklussen van één of twee productiedagen.
 * Zoals Planning. We lezen geen bestelling of taaktekst. Een achtergebleven klus telt
 * dus mee tot hij afgevinkt is. Voorstellen, winkeluren en ander werk komen hier nog bij.
 */
export async function laadKeukenDagen(sb: SupabaseClient, orgId: string, dagen: string[]): Promise<Array<{ bekend: number; onbekend: number }> | null> {
    if (!orgId || dagen.length < 1 || dagen.length > 2 || new Set(dagen).size !== dagen.length
        || dagen.some(d => !d || plus(d, 0) !== d)) return null;
    const vanaf = [...dagen].sort()[0];
    const perDag = new Map(dagen.map(d => [d, { bekend: 0, onbekend: 0 }]));
    // Eén tijdslimiet voor beide bronnen samen, inclusief eventuele vervolgpagina's.
    const stop = new AbortController();
    const eind = new Promise<null>(resolve => stop.signal.addEventListener('abort', () => resolve(null), { once: true }));
    const klok = setTimeout(() => stop.abort(), 6000);
    try {
        const bronnen = Promise.all([
            taken(stop.signal, (van, tot) => sb.from('prep_tasks')
                .select('id, status, done, dagen, duration_min, batch_key, scheduled_at, recipe_step_id, events!inner(date), components(prep_minutes)', { count: 'exact' })
                .eq('organization_id', orgId).eq('events.organization_id', orgId).eq('components.organization_id', orgId)
                .or('status.is.null,status.not.in.(done,skipped)').not('done', 'is', true)
                .gte('events.date', vanaf).is('events.winkel_moment_id', null)
                .or('status.is.null,status.not.in.(geannuleerd,cancelled)', { referencedTable: 'events' })
                .order('id').range(van, tot).abortSignal(stop.signal)),
            taken(stop.signal, (van, tot) => sb.from('prep_tasks')
                .select('id, status, done, dagen, duration_min, batch_key', { count: 'exact' })
                .eq('organization_id', orgId).is('event_id', null).like('batch_key', 'bestelling:%')
                .or('status.is.null,status.not.in.(done,skipped)')
                .order('id').range(van, tot).abortSignal(stop.signal)),
        ]);
        const gelezen = await Promise.race([bronnen, eind]);
        if (!gelezen) return null;
        const [prep, los] = gelezen;
        const gezien = new Set<number>();
        function open(t: Taak) {
            if (!Number.isSafeInteger(t.id) || gezien.has(t.id)) throw Error('Onbetrouwbare taak');
            gezien.add(t.id);
            return !t.done && t.status !== 'done' && t.status !== 'skipped';
        }
        function tel(op: string, min: number | null) {
            const dag = perDag.get(op);
            if (!dag) return;
            if (min != null && Number.isFinite(min) && min > 0) dag.bekend += Math.ceil(min);
            else dag.onbekend++;
        }
        for (const t of prep) {
            if (!open(t) || /^(bestelling|bestelronde|allergie):/.test(t.batch_key ?? '')) continue;
            const datum = t.events?.date?.slice(0, 10);
            if (!datum || plus(datum, 0) !== datum || (t.dagen != null && !Number.isSafeInteger(t.dagen))) return null;
            // Opdrachten kunnen verschuiven. De huidige opdrachtdatum gaat voor op de oude planning.
            const op = t.dagen != null ? plus(datum, -Math.abs(t.dagen)) : t.scheduled_at ? vandaagISO(new Date(t.scheduled_at)) : null;
            if (op != null && (!op || plus(op, 0) !== op)) return null;
            if (!op) continue;
            // De standaardduur van de oude planner is geen gemeten keukentijd.
            tel(op, t.recipe_step_id || t.components?.prep_minutes === t.duration_min ? t.duration_min : null);
        }
        for (const t of los) {
            if (!open(t)) continue;
            const m = /^bestelling:\d+:(\d{4}-\d{2}-\d{2})(?::(\d{1,3}))?$/.exec(t.batch_key ?? '');
            if (!m || plus(m[1], 0) !== m[1] || !Number.isSafeInteger(t.dagen ?? 0)) return null;
            tel(plus(m[1], -Math.max(0, t.dagen ?? 0)), m[2] ? t.duration_min : null);
        }
        const uit = [...perDag.values()];
        return uit.every(d => Number.isSafeInteger(d.bekend)) ? uit : null;
    } catch {
        return null;
    } finally {
        clearTimeout(klok);
        stop.abort();
    }
}
