/**
 * bulkScheduleEventPrep — server-side prep-task generator.
 *
 * Pure functie (Supabase-client meegeleverd) zodat zowel de
 * `/api/prep/bulk-schedule` route als `acceptance-workflow.ts` dezelfde
 * logica gebruiken. Voorkomt dat we 2× dezelfde prep-taken aanmaken
 * (de oude D-3..D-0 simpele tasks + mijn nieuwe phase-DAG).
 *
 * Werkt met:
 *  - phase-aware DAG-templates (zie recipeTemplates.ts) als event.start_time bekend is
 *  - server-derived target_qty via productionQty.ts
 *  - course_id-koppeling via gerechten.id ↔ courses.gerecht_id (migration 20260511160000)
 *  - station-routing via kitchen_stations.type ↔ recipe-step.station_type
 *
 * Hard rules (per orchestrator):
 *  - target_qty NOOIT AI-derived → komt uit calculateProductionPlan()
 *  - allergens N/A in prep_tasks
 *  - alle inserts org-scoped + tenant-aware
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { calculateProductionPlan } from './productionQty';
import { componentHoeveelheidVoorGasten } from '@/lib/gerecht-kosten';
import { gastenVoorGerecht } from '@/lib/menuGasten';
import { alles } from '@/lib/alles';
import { amsterdamDatum, amsterdamIso, dagenTussen, isDatum, isTijd } from '@/lib/souschef/tijd';
import { takenUitReceptuur, type ReceptStap } from './uitReceptuur';
import { teVeel } from './vroegste';

/** Alles wat de planner van een receptstap moet weten om er een taak van te maken. */
const STAP_KOLOMMEN = 'id, step_order, tekst, gerecht_id, component_id, bewerking_code, duur_actief_min, duur_passief_min, temp_doel_c, kern_temp_c, materieel_id, station_id, kunde, toezicht_nodig, herhaal_interval_min, herhaal_duur_min, hangt_af_van_stap_id, prep_group, plaats';
import { scheduledAtForPhase, PHASE_DURATION_MINUTES } from './prepTaskScheduler';
import {
    findTemplateForDish,
    resolveOffsetMinutes,
    type RecipePhaseStep,
} from './recipeTemplates';
import type {
    PrepTaskPhase,
    GerechIngredientCost,
    KitchenStationType,
} from '@/types/database.types';

interface DishRow {
    id: string;
    naam: string;
    porties?: number | null;
    ingredient_costs?: GerechIngredientCost[] | null;
}

interface CourseRow {
    id: number;
    event_id: number;
    gerecht_id: string | null;
}

interface MenuSelectionItem {
    naam?: string;
    gerecht_naam?: string;
    gerecht_id?: string;
}

export interface BulkScheduleOptions {
    /** Force re-insert: verwijder eerst alle bestaande prep_tasks met qty_source='server_recipe' voor dit event. */
    force?: boolean;
    /** Alleen specifieke gerechten schedulen (UUID-strings). */
    onlyGerechtIds?: string[] | null;
    /** Default start-time (HH:MM:SS) als event.start_time ontbreekt — voor offerte-acceptance-flow. */
    defaultStartTime?: string;
    /** dryRun = preview zonder DB-writes. */
    dryRun?: boolean;
    /** Wie initieert (voor audit-log + last_edited fields). */
    userId?: string | null;
    /**
     * Niets verzinnen; de week gebruikt dit. Een duur die niet bij het gerecht staat blijft leeg in plaats van de vaste 10 of 30 minuten, een
     * gerecht zonder stappen krijgt één taak en geen ingebouwd sjabloon, en zonder begintijd wordt er niets gepland.
     */
    alleenBekendeTijden?: boolean;
}

export interface BulkScheduleResult {
    ok: boolean;
    reason?:
        | 'event_not_found'
        | 'no_org_match'
        | 'no_date'
        | 'no_start_time'
        | 'no_guests'
        | 'no_dishes'
        | 'no_gerechten_match'
        | 'db_error';
    error?: string;
    /** Hoeveel taken zouden ingevoerd zijn (dryRun) of geïnsert (echt). */
    taskCount: number;
    /** Hoeveel gerechten matched op een DAG-template (vs. fallback generic). */
    matchedTemplates: number;
    /** Hoeveel gerechten kregen een fallback generic-task (geen DAG-match). */
    fallbackCount: number;
    /** Hoeveel component-taken gegenereerd zijn (kookbord v2, gebundeld per event). */
    componentCount?: number;
    /** Server_recipe-tasks die verwijderd zijn (force-mode). */
    deletedCount: number;
    tasks: ScheduledTaskRow[];
}

export interface ScheduledTaskRow {
    event_id: number;
    organization_id: string;
    text: string;
    phase: PrepTaskPhase;
    scheduled_at: string;
    station_id: number | null;
    gerecht_id: string | null;
    course_id: number | null;
    target_qty: number | null;
    target_unit: string | null;
    qty_source: 'server_recipe';
    priority: number;
    status: 'planned';
    dagen: number;
    /* Component-gestuurde taken (kookbord v2). NULL voor template/fallback. */
    component_id: number | null;
    duration_min: number | null;
    batch_key: string | null;
    /* Uit de receptuur (kookbord v3). NULL voor de oudere bronnen — die kennen
       geen stap, geen apparaat en geen splitsing tussen werk en wachten, en dat
       is precies waarom de planner er niets mee kon. */
    recipe_step_id?: string | null;
    /* Waar het leren op hangt. `batch_key` is voor het bundelen op het bord,
       `bewerking_code` is de sleutel waaronder de meting wordt opgeslagen —
       leren gebeurt op de bewerking, niet op de losse stap. Alleen batch_key
       vullen betekent dat er nooit iets geleerd wordt, en dat merk je pas als
       je je afvraagt waarom alles na een half jaar nog "geschat" is. */
    bewerking_code?: string | null;
    materieel_id?: number | null;
    duur_actief_min?: number | null;
    duur_passief_min?: number | null;
    toezicht_nodig?: boolean | null;
    kunde?: string | null;
    plaats?: string | null;
}

/**
 * De main entry point. Roept aan vanuit:
 *  - `/api/prep/bulk-schedule/route.ts` (interactief, force-mode optioneel)
 *  - `acceptance-workflow.ts` (auto-trigger bij offerte-acceptatie, idempotent default)
 */
export async function bulkScheduleEventPrep(
    supabase: SupabaseClient,
    eventId: number,
    orgId: string,
    options: BulkScheduleOptions = {},
): Promise<BulkScheduleResult> {
    const force = options.force === true;

    // 1. Event check
    const { data: event, error: eventErr } = await supabase
        .from('events')
        .select('id, organization_id, name, date, start_time, guests, offerte_id, menu, menu_gasten')
        .eq('id', eventId)
        .maybeSingle();
    if (eventErr) {
        return emptyResult({ ok: false, reason: 'db_error', error: eventErr.message });
    }
    if (!event) {
        return emptyResult({ ok: false, reason: 'event_not_found' });
    }
    if (event.organization_id !== orgId) {
        return emptyResult({ ok: false, reason: 'no_org_match' });
    }
    if (!event.date) {
        return emptyResult({ ok: false, reason: 'no_date' });
    }
    if (!event.guests || event.guests <= 0) {
        return emptyResult({ ok: false, reason: 'no_guests' });
    }

    /* Elke dag en tijd wordt teruggerekend vanaf het begin. Staat dat er niet, dan is er niets om vanaf te rekenen. */
    if (options.alleenBekendeTijden && !event.start_time) {
        return emptyResult({ ok: false, reason: 'no_start_time' });
    }

    // Compose event-start ISO. Als start_time ontbreekt, gebruik de default
    // (16:00 voor offerte-flow, undefined voor handmatige bulk-schedule).
    const startTimeRaw = event.start_time || options.defaultStartTime || '16:00:00';
    const eventStartISO = composeEventStart(event.date, startTimeRaw);
    if (!eventStartISO) {
        return emptyResult({ ok: false, reason: 'no_date' });
    }

    // 2. Idempotency / force handling
    let deletedCount = 0;
    if (!force) {
        // Idempotent: als er al server_recipe-tasks bestaan voor dit event, niets doen.
        const { count: existingCount, error: telErr } = await supabase
            .from('prep_tasks')
            .select('id', { count: 'exact', head: true })
            .eq('event_id', eventId)
            .eq('qty_source', 'server_recipe');
        /* Weten we niet of ze er al staan, dan niets doen: anders staat alles dubbel. */
        if (telErr) return emptyResult({ ok: false, reason: 'db_error', error: telErr.message });
        if ((existingCount ?? 0) > 0) {
            return {
                ok: true,
                taskCount: 0,
                matchedTemplates: 0,
                fallbackCount: 0,
                deletedCount: 0,
                tasks: [],
            };
        }
    }
    /* Opnieuw plannen gooit de oude taken pas weg als de nieuwe klaarliggen. Lukt het lezen onderweg niet, dan blijft alles staan. */
    const ruimOp = async (): Promise<BulkScheduleResult | null> => {
        if (!force || options.dryRun) return null;
        const { count: delCount, error: delErr } = await supabase
            .from('prep_tasks')
            .delete({ count: 'exact' })
            .eq('event_id', eventId)
            .eq('qty_source', 'server_recipe');
        if (delErr) return emptyResult({ ok: false, reason: 'db_error', error: delErr.message });
        deletedCount = delCount ?? 0;
        return null;
    };

    // 3. Resolve dish-ids voor dit event (uit offerte.menu_selectie of event.menu).
    const menu = await resolveDishIdsForEvent(
        supabase,
        orgId,
        event as { id: number; offerte_id?: number | null; menu?: unknown },
        options.onlyGerechtIds ?? null,
    );
    /* Een offerte die niet te lezen is, is geen opdracht zonder menu: dan blijft alles staan. */
    if (menu.error !== null) return emptyResult({ ok: false, reason: 'db_error', error: menu.error });
    const dishIds = menu.ids;
    if (dishIds.length === 0) {
        return (await ruimOp()) ?? emptyResult({ ok: true, reason: 'no_dishes' });
    }

    // 4. Load gerechten (org-scoped)
    const { data: dishes, error: dishErr } = await supabase
        .from('gerechten')
        .select('id, naam, porties, ingredient_costs')
        .in('id', dishIds)
        .eq('organization_id', orgId);
    if (dishErr) {
        return emptyResult({ ok: false, reason: 'db_error', error: dishErr.message });
    }
    if (!dishes || dishes.length === 0) {
        return (await ruimOp()) ?? emptyResult({ ok: true, reason: 'no_gerechten_match' });
    }

    // 5. Production-plan (qty per ingredient per gerecht)
    const productionPlan = calculateProductionPlan({
        guests: event.guests,
        dishes: (dishes as DishRow[]).map((d) => ({
            gerecht_id: d.id,
            gerecht_naam: d.naam,
            ingredients: d.ingredient_costs ?? [],
        })),
    });

    // 6. Stations + courses ophalen (course_id voor P0-3-coupling)
    const [stationsRes, coursesRes] = await Promise.all([
        supabase
            .from('kitchen_stations')
            .select('id, type, sort_order')
            .eq('organization_id', orgId)
            .eq('archived', false),
        supabase
            .from('courses')
            .select('id, event_id, gerecht_id')
            .eq('event_id', eventId),
    ]);

    const stationByType = new Map<string, number>();
    for (const s of (stationsRes.data ?? []) as Array<{ id: number; type: string; sort_order: number }>) {
        if (!stationByType.has(s.type)) stationByType.set(s.type, s.id);
    }
    const courseByGerecht = new Map<string, number>();
    for (const c of (coursesRes.data ?? []) as CourseRow[]) {
        if (c.gerecht_id && !courseByGerecht.has(c.gerecht_id)) {
            courseByGerecht.set(c.gerecht_id, c.id);
        }
    }

    // 6b. Componenten per gerecht ophalen (kookbord v2). Gerechten mét
    //     gekoppelde food-componenten krijgen component-taken; de rest valt
    //     terug op template/fallback. quantity_used geldt per gerecht-batch
    //     van `porties` porties → schaal met guests/porties.
    const { data: gcData, error: gcErr } = await supabase
        .from('gerecht_components')
        .select('gerecht_id, quantity_used, unit, components(id, name, type, category, prep_minutes)')
        .in('gerecht_id', dishIds)
        .eq('organization_id', orgId);

    interface GcRow {
        gerecht_id: string;
        quantity_used: number | null;
        unit: string | null;
        components: {
            id: number;
            name: string;
            type: string | null;
            category: string | null;
            prep_minutes: number | null;
        } | null;
    }
    const componentsByDish = new Map<string, GcRow[]>();
    for (const row of ((gcData ?? []) as unknown as GcRow[])) {
        if (!row.components) continue;
        if (row.components.category === 'non_food') continue; // materiaal ≠ kooktaak
        const arr = componentsByDish.get(row.gerecht_id) ?? [];
        arr.push(row);
        componentsByDish.set(row.gerecht_id, arr);
    }

    /* 6c. De receptuur zelf — de stappen die de receptlezer heeft opgebouwd.
    
           Dit is de belangrijkste bron en hij gaat vóór alle andere. Hier zit
           alles in waar het om gaat: welk apparaat, welke temperatuur, welke
           volgorde, wat vooruit mag en waar het op eindigt. Tot vandaag bleef
           dat in de la liggen en werden de taken gemaakt uit een naam en een
           hoeveelheid.
    
           Stappen van een bouwsteen hangen aan die bouwsteen en niet aan het
           gerecht, dus die halen we er via `uit_gerecht_id` bij — anders mist
           precies het deel dat vooruit gemaakt mag worden. */
    const { data: eigenStappen, error: eigenErr } = await supabase
        .from('recipe_steps')
        .select(STAP_KOLOMMEN)
        .in('gerecht_id', dishIds)
        .eq('organization_id', orgId)
        .order('step_order');

    const { data: bouwstenen, error: bouwErr } = await supabase
        .from('components')
        .select('id, name, uit_gerecht_id')
        .in('uit_gerecht_id', dishIds)
        .eq('organization_id', orgId);
    /* "Kon niet gelezen worden" is iets anders dan "heeft geen stappen": dan nooit stil terugvallen op een sjabloon. */
    const leesErr = eigenErr ?? bouwErr ?? gcErr;
    if (leesErr) return emptyResult({ ok: false, reason: 'db_error', error: leesErr.message });

    const componentVanGerecht = new Map<number, string>();
    const componentNaam = new Map<number, string>();
    for (const c of bouwstenen ?? []) {
        componentVanGerecht.set(c.id as number, c.uit_gerecht_id as string);
        componentNaam.set(c.id as number, c.name as string);
    }

    let deelStappen: Record<string, unknown>[] = [];
    if (componentVanGerecht.size > 0) {
        const { data, error } = await supabase
            .from('recipe_steps')
            .select(STAP_KOLOMMEN)
            .in('component_id', [...componentVanGerecht.keys()])
            .eq('organization_id', orgId)
            .order('step_order');
        if (error) return emptyResult({ ok: false, reason: 'db_error', error: error.message });
        deelStappen = (data ?? []) as Record<string, unknown>[];
    }

    const stappenPerGerecht = new Map<string, ReceptStap[]>();
    for (const rij of [...(eigenStappen ?? []), ...deelStappen] as Record<string, unknown>[]) {
        const compId = (rij.component_id as number | null) ?? null;
        const gerechtId = compId != null
            ? componentVanGerecht.get(compId) ?? null
            : (rij.gerecht_id as string | null);
        if (!gerechtId) continue;

        const lijst = stappenPerGerecht.get(gerechtId) ?? [];
        lijst.push({
            id: rij.id as string,
            step_order: rij.step_order as number,
            tekst: rij.tekst as string,
            component_id: compId,
            /* Een stap uit de tekst hangt aan het gerecht; van welk deel hij is, staat in prep_group. */
            componentNaam: compId != null ? componentNaam.get(compId) ?? null : (rij.prep_group as string | null) ?? null,
            bewerking_code: (rij.bewerking_code as string | null) ?? null,
            duur_actief_min: (rij.duur_actief_min as number | null) ?? null,
            duur_passief_min: (rij.duur_passief_min as number | null) ?? null,
            temp_doel_c: (rij.temp_doel_c as number | null) ?? null,
            kern_temp_c: (rij.kern_temp_c as number | null) ?? null,
            materieel_id: (rij.materieel_id as number | null) ?? null,
            station_id: (rij.station_id as number | null) ?? null,
            kunde: (rij.kunde as string | null) ?? null,
            toezicht_nodig: (rij.toezicht_nodig as boolean | null) ?? null,
            herhaal_interval_min: (rij.herhaal_interval_min as number | null) ?? null,
            herhaal_duur_min: (rij.herhaal_duur_min as number | null) ?? null,
            hangt_af_van_stap_id: (rij.hangt_af_van_stap_id as string | null) ?? null,
            prep_group: (rij.prep_group as string | null) ?? null,
            plaats: (rij.plaats as string | null) ?? null,
        });
        stappenPerGerecht.set(gerechtId, lijst);
    }

    // 7. Genereer task rows per gerecht
    const taskRows: ScheduledTaskRow[] = [];
    let receptuurCount = 0;
    let matchedTemplates = 0;
    let fallbackCount = 0;
    let componentCount = 0;

    /* Component-pass — bundeling BINNEN het event: zelfde component voor
       meerdere gerechten → één taak met opgetelde hoeveelheid ("pot mayo is
       toch open"). batch_key bundelt dezelfde component over events op
       dezelfde dag heen in de UI. Hoeveelheid = quantity_used × guests/porties,
       server-berekend — nooit AI. */
    const dishesWithComponents = new Set<string>();
    const inDeStappen = new Set<GcRow>();
    const compGroups = new Map<number, {
        component: NonNullable<GcRow['components']>;
        totalQty: number;
        unit: string | null;
        dishNames: string[];
        dishIds: string[];
    }>();
    /* quantity_used is de dosering PER GAST (zie de canon in lib/gerecht-kosten.ts),
       dus je vermenigvuldigt met het aantal gasten — niet met gasten ÷ porties.
       Dat laatste stond hier en leverde bij een gerecht op de standaard 10 porties
       precies 10x te weinig op: 750 g inkopen en prepen voor 50 man waar 7,5 kg
       nodig was. `porties` beschrijft de vrije recepttekst, niet de componenten. */
    /* Webshop-vakje: een gerecht kan zijn eigen aantal hebben (menu_gasten). */
    const hoeveel = (row: GcRow) => componentHoeveelheidVoorGasten(
        row.quantity_used ?? 0,
        gastenVoorGerecht(event as { guests: number; menu_gasten?: unknown }, row.gerecht_id),
    );
    /* Eerst de receptuur. Een gerecht met eigen stappen krijgt die stappen als
       taken, zonder sjabloon. Een bouwsteen die al in de stappen zit krijgt geen
       eigen taak — dan zou hetzelfde werk er twee keer staan — maar zijn
       hoeveelheid gaat wel mee, op zijn eerste stap. */
    for (const dish of dishes as DishRow[]) {
        const stappen = stappenPerGerecht.get(dish.id);
        if (!stappen || stappen.length === 0) continue;

        const hoeveelheid = new Map<string, { qty: number; unit: string | null }>();
        for (const row of componentsByDish.get(dish.id) ?? []) {
            const stap = stapVanBouwsteen(stappen, row.components!);
            if (!stap) continue;
            inDeStappen.add(row);
            const qty = hoeveel(row), al = hoeveelheid.get(stap.id);
            if (qty > 0 && (!al || al.unit === row.unit)) hoeveelheid.set(stap.id, { qty: (al?.qty ?? 0) + qty, unit: row.unit });
        }
        const courseId = courseByGerecht.get(dish.id) ?? null;
        const uitReceptuur = takenUitReceptuur({
            gerechtId: dish.id,
            gerechtNaam: dish.naam,
            stappen,
            uitlevering: eventStartISO,
        });

        for (const t of uitReceptuur) {
            receptuurCount++;
            const nodig = hoeveelheid.get(t.recipe_step_id);
            taskRows.push({
                event_id: eventId,
                organization_id: orgId,
                text: t.text,
                /* De kookfase komt uit wat het toestel kan (`kunde`), niet uit
                   de tekst — "rook" in een zin kan ook rookhout zijn. */
                phase: t.fase,
                scheduled_at: t.scheduled_at,
                station_id: t.station_id,
                gerecht_id: dish.id,
                course_id: courseId,
                target_qty: nodig ? roundQty(nodig.qty) : null,
                target_unit: nodig?.unit ?? null,
                qty_source: 'server_recipe',
                priority: t.priority,
                status: 'planned',
                dagen: t.dagen,
                component_id: t.component_id,
                duration_min: t.duration_min,
                batch_key: t.bewerking_code,
                bewerking_code: t.bewerking_code,
                recipe_step_id: t.recipe_step_id,
                materieel_id: t.materieel_id,
                duur_actief_min: t.duur_actief_min,
                duur_passief_min: t.duur_passief_min,
                toezicht_nodig: t.toezicht_nodig,
                kunde: t.kunde,
                plaats: t.plaats,
            });
        }
    }

    for (const dish of dishes as DishRow[]) {
        /* Ook bij een gerecht met stappen: een bouwsteen die daar niet in staat, moet toch gemaakt worden. */
        const comps = (componentsByDish.get(dish.id) ?? []).filter((row) => !inDeStappen.has(row));
        if (comps.length === 0) continue;
        dishesWithComponents.add(dish.id);
        for (const row of comps) {
            const comp = row.components!;
            const qty = hoeveel(row);
            const existing = compGroups.get(comp.id);
            if (existing) {
                existing.totalQty += qty;
                existing.dishNames.push(dish.naam);
                existing.dishIds.push(dish.id);
            } else {
                compGroups.set(comp.id, {
                    component: comp,
                    totalQty: qty,
                    unit: row.unit,
                    dishNames: [dish.naam],
                    dishIds: [dish.id],
                });
            }
        }
    }

    for (const group of compGroups.values()) {
        const comp = group.component;
        const boughtIn = comp.type === 'bought_in';
        const phase = boughtIn ? 'koud' : componentPhase(comp.name);
        const stationType = boughtIn ? 'koud' : componentStationType(comp.name);
        const scheduledAt = scheduledAtForPhase(phase, { eventStart: eventStartISO });
        const dishLabel = group.dishNames.length > 2
            ? `${group.dishNames.slice(0, 2).join(' + ')} +${group.dishNames.length - 2}`
            : group.dishNames.join(' + ');
        const singleDish = group.dishIds.length === 1 ? group.dishIds[0] : null;

        componentCount++;
        taskRows.push({
            event_id: eventId,
            organization_id: orgId,
            text: `${boughtIn ? 'Klaarzetten: ' : ''}${comp.name} — ${dishLabel}`,
            phase,
            scheduled_at: scheduledAt,
            station_id: stationByType.get(stationType) ?? null,
            gerecht_id: singleDish,
            course_id: singleDish ? courseByGerecht.get(singleDish) ?? null : null,
            target_qty: group.totalQty > 0 ? roundQty(group.totalQty) : null,
            target_unit: group.totalQty > 0 ? group.unit : null,
            qty_source: 'server_recipe',
            priority: 50,
            status: 'planned',
            dagen: dagenBeforeEvent(scheduledAt, eventStartISO),
            component_id: comp.id,
            duration_min: comp.prep_minutes ?? (options.alleenBekendeTijden ? null : boughtIn ? 10 : 30),
            batch_key: `comp:${comp.id}:${event.date}`,
        });
    }

    /* Template-taken (bv. het volledige rook-spoor van een zalm of brisket)
       blijven naast component-taken bestaan — componenten vullen aan.
       Alleen de generieke fallback vervalt als componenten het gerecht dekken. */
    for (const dish of dishes as DishRow[]) {
        /* Uit de receptuur geplande gerechten zijn klaar. Het sjabloon is de
           oude weg voor gerechten die nog geen stappen hebben. */
        if (stappenPerGerecht.has(dish.id)) continue;
        const template = options.alleenBekendeTijden ? null : findTemplateForDish(dish.naam);
        const courseId = courseByGerecht.get(dish.id) ?? null;
        const ingredientForDish = productionPlan.filter((p) => p.gerecht_id === dish.id);

        if (!template) {
            if (dishesWithComponents.has(dish.id)) continue; // componenten dekken dit gerecht
            // Fallback: één generic prep-taak per gerecht
            fallbackCount++;
            taskRows.push({
                event_id: eventId,
                organization_id: orgId,
                text: `Voorbereiden: ${dish.naam}`,
                phase: 'other',
                scheduled_at: scheduledAtForPhase('other', { eventStart: eventStartISO }),
                station_id: stationByType.get('prep') ?? null,
                gerecht_id: dish.id,
                course_id: courseId,
                target_qty: ingredientForDish.reduce((sum, l) => sum + l.target_qty, 0) || null,
                target_unit: ingredientForDish[0]?.target_unit ?? null,
                qty_source: 'server_recipe',
                priority: 50,
                status: 'planned',
                dagen: dagenBeforeEvent(scheduledAtForPhase('other', { eventStart: eventStartISO }), eventStartISO),
                component_id: null,
                duration_min: options.alleenBekendeTijden ? null : 30,
                batch_key: null,
            });
            continue;
        }

        // Template-driven DAG
        matchedTemplates++;
        for (const step of template.steps) {
            const stationId = step.station_type
                ? stationByType.get(step.station_type as KitchenStationType) ?? null
                : null;
            const offsetMin = resolveOffsetMinutes(step);
            const scheduledAt = scheduledAtForPhase(step.phase, {
                eventStart: eventStartISO,
                customOffsetMinutes: offsetMin,
            });

            taskRows.push({
                event_id: eventId,
                organization_id: orgId,
                text: `${dish.naam} — ${step.text}`,
                phase: step.phase,
                scheduled_at: scheduledAt,
                station_id: stationId,
                gerecht_id: dish.id,
                course_id: courseId,
                target_qty: stepCarriesQty(step) && ingredientForDish.length > 0
                    ? ingredientForDish.reduce((sum, l) => sum + l.target_qty, 0)
                    : null,
                target_unit: stepCarriesQty(step) ? ingredientForDish[0]?.target_unit ?? null : null,
                qty_source: 'server_recipe',
                priority: stepPriority(step),
                status: 'planned',
                dagen: dagenBeforeEvent(scheduledAt, eventStartISO),
                component_id: null,
                duration_min: templateStepDuration(step),
                batch_key: null,
            });
        }
    }

    /* De planning leest het tijdstip, de opdracht zelf leest `dagen`. In de week moeten die twee dezelfde dag noemen. */
    if (options.alleenBekendeTijden) {
        for (const t of taskRows) t.dagen = Math.max(0, dagenTussen(amsterdamDatum(new Date(t.scheduled_at)), event.date));
    }

    if (options.dryRun) {
        return {
            ok: true,
            taskCount: taskRows.length,
            matchedTemplates,
            fallbackCount,
            componentCount,
            deletedCount,
            tasks: taskRows,
        };
    }

    // 8. Insert in DB
    const opruimFout = await ruimOp();
    if (opruimFout) return opruimFout;
    if (taskRows.length === 0) {
        return {
            ok: true,
            taskCount: 0,
            matchedTemplates,
            fallbackCount,
            componentCount,
            deletedCount,
            tasks: [],
        };
    }

    const { error: insErr } = await supabase.from('prep_tasks').insert(taskRows);
    if (insErr) {
        return emptyResult({ ok: false, reason: 'db_error', error: insErr.message });
    }
    await ruimDubbelOp(supabase, orgId, eventId);

    return {
        ok: true,
        taskCount: taskRows.length,
        matchedTemplates,
        fallbackCount,
        componentCount,
        deletedCount,
        tasks: taskRows,
    };
}

/* ─── Component-routing (deterministisch, uitlegbaar — geen AI) ─────── */

/** Fase-afleiding uit de component-naam. Sauzen/dressings → warm (fornuis),
 *  rook-componenten → smoke, rest → koud (mise en place). */
function componentPhase(name: string): PrepTaskPhase {
    const n = name.toLowerCase();
    if (/\b(gerookt|rook|smoke)/.test(n)) return 'smoke';
    if (/(saus|mayo|dressing|glaze|jus|crème|creme|room|compote|ketchup)/.test(n)) return 'warm';
    if (/(marinade|marineer)/.test(n)) return 'marinade';
    if (/(rub|kruidenmix)/.test(n)) return 'rub';
    return 'koud';
}

/** Station-routing uit de component-naam — matcht Sam's station-types
 *  (koud/smoker/warm/sauzen/expeditie). */
function componentStationType(name: string): string {
    const n = name.toLowerCase();
    if (/(saus|mayo|dressing|glaze|jus|compote|ketchup)/.test(n)) return 'sauzen';
    if (/\b(gerookt|rook|smoke)/.test(n)) return 'smoker';
    if (/(bak|grill|frituur|warm)/.test(n)) return 'warm';
    return 'koud';
}

function roundQty(qty: number): number {
    return Math.round(qty * 100) / 100;
}

/** Werkduur van een template-stap: expliciete override of fase-default. */
function templateStepDuration(step: RecipePhaseStep): number {
    const custom = (step as { customDurationMinutes?: number }).customDurationMinutes;
    if (typeof custom === 'number' && custom > 0) return custom;
    return PHASE_DURATION_MINUTES[step.phase] ?? 30;
}

/* ─── Helpers ───────────────────────────────────────────────── */

function emptyResult(over: Partial<BulkScheduleResult>): BulkScheduleResult {
    return {
        ok: false,
        taskCount: 0,
        matchedTemplates: 0,
        fallbackCount: 0,
        deletedCount: 0,
        tasks: [],
        ...over,
    };
}

/** De begintijd staat er zoals hij op de klok in Nederland is, waar de server ook staat. */
function composeEventStart(date: string, time: string): string | null {
    const tijd = /^\d{2}:\d{2}(:\d{2})?$/.test(time) ? time.slice(0, 5) : '';
    if (!isDatum(date) || !isTijd(tijd)) return null;
    return new Date(amsterdamIso(date, tijd)).toISOString();
}

/** De eerste stap die bij deze bouwsteen hoort: hij hangt eraan, of de stap noemt hem als zijn deel. */
function stapVanBouwsteen(stappen: readonly ReceptStap[], comp: { id: number; name: string }): ReceptStap | null {
    const naam = normalizeNaam(comp.name);
    return stappen.filter((s) => s.component_id === comp.id || (naam !== '' && normalizeNaam(s.prep_group ?? '') === naam))
        .sort((a, b) => a.step_order - b.step_order)[0] ?? null;
}

/** Is dezelfde opdracht op twee plekken tegelijk gepland, dan blijft één stel taken over. Lukt het nakijken niet, dan staan ze er in elk geval. */
async function ruimDubbelOp(supabase: SupabaseClient, orgId: string, eventId: number): Promise<void> {
    const { data, error } = await alles<{ id: number; created_at: string }>((a, b) => supabase
        .from('prep_tasks')
        .select('id, created_at')
        .eq('organization_id', orgId)
        .eq('event_id', eventId)
        .eq('qty_source', 'server_recipe')
        .order('id')
        .range(a, b));
    const weg = error ? [] : teVeel<number, { id: number; created_at: string }>(data);
    const wegErr = error ?? (await verwijderTaken(supabase, orgId, weg));
    if (wegErr) console.error('[prep] nakijken op dubbele taken:', wegErr.message);
}

/** Taken weghalen, in stukken zodat het adres niet te lang wordt. */
export async function verwijderTaken(supabase: SupabaseClient, orgId: string, ids: readonly number[]): Promise<{ message: string } | null> {
    for (let i = 0; i < ids.length; i += 200) {
        const { error } = await supabase.from('prep_tasks').delete().eq('organization_id', orgId).in('id', ids.slice(i, i + 200));
        if (error) return error;
    }
    return null;
}

/* Productie-data kent 3 menu-shapes (gevonden 2026-06-12):
 *  1. offerte.menu_selectie = {categorie: ["Crispy Zalm", ...]} — NAMEN, geen ids
 *  2. events.menu = [6, 11, 13] — recepten-ids als NUMMERS (legacy)
 *  3. events.menu = '"[]"' — dubbel-geëncodeerde JSON-string
 * En de offerte↔event-link loopt via events.offerte_id; offertes.event_id is
 * in de praktijk nooit gevuld. Deze resolver dekt alle shapes. */
async function resolveDishIdsForEvent(
    supabase: SupabaseClient,
    orgId: string,
    event: { id: number; offerte_id?: number | null; menu?: unknown },
    onlyGerechtIds: string[] | null,
): Promise<{ ids: string[]; error: string | null }> {
    if (onlyGerechtIds && onlyGerechtIds.length > 0) return { ids: onlyGerechtIds, error: null };

    const ids = new Set<string>();
    const names = new Set<string>();

    // 1. Offerte zoeken: eerst offertes.event_id, anders events.offerte_id.
    let menuSelectie: unknown = null;
    const { data: viaEventId, error: viaEventErr } = await supabase
        .from('offertes')
        .select('id, menu_selectie')
        .eq('organization_id', orgId)
        .eq('event_id', event.id)
        .maybeSingle();
    /* Meer dan één offerte bij deze opdracht: dan telt events.offerte_id, zoals altijd. */
    if (viaEventErr && viaEventErr.code !== MEER_DAN_EEN) return { ids: [], error: viaEventErr.message };
    if (viaEventId?.menu_selectie) {
        menuSelectie = viaEventId.menu_selectie;
    } else if (event.offerte_id != null) {
        const { data: viaOfferteId, error } = await supabase
            .from('offertes')
            .select('id, menu_selectie')
            .eq('organization_id', orgId)
            .eq('id', event.offerte_id)
            .maybeSingle();
        if (error) return { ids: [], error: error.message };
        menuSelectie = viaOfferteId?.menu_selectie ?? null;
    }
    collectFromMenuSelectie(menuSelectie, ids, names);

    // 2. Fallback: event.menu (recepten-nummers of uuid/naam-strings)
    if (ids.size === 0 && names.size === 0) {
        const fout = await collectFromEventMenu(supabase, orgId, event.menu, ids, names);
        if (fout) return { ids: [], error: fout };
    }

    // 3. Namen → gerecht-uuid's via genormaliseerde naam-match (org-scoped)
    if (names.size > 0) {
        const { data: gerechten, error } = await supabase
            .from('gerechten')
            .select('id, naam')
            .eq('organization_id', orgId);
        if (error) return { ids: [], error: error.message };
        for (const naam of names) {
            const id = matchGerechtIdByName(naam, (gerechten ?? []) as Array<{ id: string; naam: string }>);
            if (id) ids.add(id);
        }
    }

    return { ids: Array.from(ids), error: null };
}

/** PostgREST: er is niet precies één rij. */
const MEER_DAN_EEN = 'PGRST116';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function addIdOrName(value: string, ids: Set<string>, names: Set<string>): void {
    const v = value.trim();
    if (!v) return;
    if (UUID_RE.test(v)) ids.add(v);
    else names.add(v);
}

function collectFromMenuSelectie(raw: unknown, ids: Set<string>, names: Set<string>): void {
    let ms = raw;
    if (typeof ms === 'string') {
        try { ms = JSON.parse(ms); } catch { return; }
    }
    if (!ms || typeof ms !== 'object') return;
    const flat: unknown[] = Array.isArray(ms)
        ? ms
        : Object.values(ms as Record<string, unknown>).flatMap((v) => (Array.isArray(v) ? v : [v]));
    for (const item of flat) {
        if (typeof item === 'string') {
            addIdOrName(item, ids, names);
        } else if (item && typeof item === 'object') {
            const it = item as MenuSelectionItem;
            if (typeof it.gerecht_id === 'string' && it.gerecht_id.length > 0) {
                ids.add(it.gerecht_id);
            } else {
                const naam = it.gerecht_naam ?? it.naam;
                if (typeof naam === 'string' && naam.trim().length > 0) names.add(naam);
            }
        }
    }
}

async function collectFromEventMenu(
    supabase: SupabaseClient,
    orgId: string,
    rawMenu: unknown,
    ids: Set<string>,
    names: Set<string>,
): Promise<string | null> {
    let menu = rawMenu;
    if (typeof menu === 'string') {
        try { menu = JSON.parse(menu); } catch { return null; }
    }
    if (!Array.isArray(menu) || menu.length === 0) return null;

    const receptIds: number[] = [];
    for (const v of menu) {
        if (typeof v === 'number' && Number.isFinite(v)) receptIds.push(v);
        else if (typeof v === 'string' && v.length > 0) addIdOrName(v, ids, names);
    }
    if (receptIds.length === 0) return null;

    const { data: recepten, error } = await supabase
        .from('recepten')
        .select('id, naam')
        .in('id', receptIds)
        .eq('organization_id', orgId);
    if (error) return error.message;
    for (const r of (recepten ?? []) as Array<{ id: number; naam: string | null }>) {
        if (r.naam) names.add(r.naam);
    }
    return null;
}

function normalizeNaam(s: string): string {
    return s.toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim();
}

/* Exported voor unit-tests. Matcht "Bavette" op "Gerookte bavette" en
 * "Sliders" op "Slider van de yoder Smoker." — exact eerst, dan contains
 * (kortste = meest specifiek), met enkelvoud-variant als extra poging. */
export function matchGerechtIdByName(
    zoekNaam: string,
    gerechten: Array<{ id: string; naam: string }>,
): string | null {
    const target = normalizeNaam(zoekNaam);
    if (!target) return null;
    const kandidaten = gerechten
        .map((g) => ({ id: g.id, naam: normalizeNaam(g.naam) }))
        .filter((g) => g.naam.length > 0);

    const varianten = target.endsWith('s') && target.length > 4
        ? [target, target.slice(0, -1)]
        : [target];

    for (const t of varianten) {
        const exact = kandidaten.find((g) => g.naam === t);
        if (exact) return exact.id;
    }
    for (const t of varianten) {
        if (t.length < 4) continue;
        const contains = kandidaten
            .filter((g) => g.naam.includes(t) || (g.naam.length >= 4 && t.includes(g.naam)))
            .sort((a, b) => a.naam.length - b.naam.length);
        if (contains.length > 0) return contains[0].id;
    }
    return null;
}

function stepCarriesQty(step: RecipePhaseStep): boolean {
    return ['smoke', 'grill', 'koud', 'warm', 'plate'].includes(step.phase);
}

function stepPriority(step: RecipePhaseStep): number {
    const map: Record<string, number> = {
        inkoop: 10,
        pekel: 25,
        rub: 35,
        marinade: 35,
        smoke: 55,
        grill: 60,
        warm: 65,
        koud: 65,
        plate: 80,
        service: 100,
        other: 50,
    };
    return map[step.phase] ?? 50;
}

function dagenBeforeEvent(scheduledAt: string, eventStartISO: string): number {
    const d1 = new Date(scheduledAt).getTime();
    const d2 = new Date(eventStartISO).getTime();
    if (!Number.isFinite(d1) || !Number.isFinite(d2)) return 0;
    const diffDays = Math.floor((d2 - d1) / (24 * 60 * 60 * 1000));
    return Math.max(-1, diffDays);
}
