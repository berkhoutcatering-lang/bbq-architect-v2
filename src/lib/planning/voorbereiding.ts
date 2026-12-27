/** De taken bij opdrachten voor de planning. Alleen lezen; afvinken gaat bij de opdracht zelf. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { alles, type Antwoord } from '@/lib/alles';
import { plusDagen } from '@/lib/today/vandaagBlokken';
import { GAAT_DOOR, type Bereik, type PrepRij } from './planning';

/** De naam komt mee, want een leverancier zonder besteldag en levertijd staat niet in de lijst met leveranciers. */
export const VERSTUURD_KOLOMMEN = 'id, leverancier_id, sent_at, leveranciers(naam)';

/** Voor opdrachten vanaf `van`: wat er tot en met `tot` klaar moet, ook wat bleef liggen of geen dag heeft. Afhaaldagen van de webshop staan bij de bestellingen. */
export const laadVoorbereiding = (sb: SupabaseClient, orgId: string, { van, tot }: Bereik) => alles<PrepRij>((a, b) => sb.from('prep_tasks')
    .select('id, text, scheduled_at, status, done, duration_min, recipe_step_id, batch_key, event_id, events!inner(name, date), components(prep_minutes)')
    .eq('organization_id', orgId).gte('events.date', van).is('events.winkel_moment_id', null).or(GAAT_DOOR, { referencedTable: 'events' })
    /* Een dag ruimer: de tijden staan in UTC, de dagen zijn Nederlands. */
    .or(`scheduled_at.is.null,scheduled_at.lte.${plusDagen(tot, 1)}T23:59:59Z`)
    .order('id').range(a, b) as unknown as Antwoord<PrepRij>);
