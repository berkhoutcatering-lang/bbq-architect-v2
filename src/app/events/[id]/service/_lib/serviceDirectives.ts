/* ═══════════════════════════════════════════════════════════════════
   Service-directives — real data ipv mock.

   Voorheen: hardcoded `SERVICE_AI_DIRECTIVES` array in
   `_data/serviceMockData.ts` met 3 verzonnen items. Nu: directives worden
   afgeleid uit het echte event:

     1. CRITICAL: per allergie-entry een directive ("Tafel X heeft Y")
     2. OPPORTUNITY: courses met `aiNote` → bron is /api/chef-coach
     3. INFO: timing-check (alle gangen op schema)

   Lege array als er geen relevante context is — geen mock-fillers meer.
   ═══════════════════════════════════════════════════════════════════ */

import type { ServiceEvent, ServiceAIDirective } from '../_types/service';
import { allergieOpErnst, allergieWaar, allergieWat } from './allergie';

export function buildServiceDirectives(event: ServiceEvent | null): ServiceAIDirective[] {
    if (!event) return [];

    const directives: ServiceAIDirective[] = [];

    /* CRITICAL — allergie-attentions per actieve gang.
       Per allergie-entry: vlag de eerstvolgende niet-geserveerde course
       met het allergeen-icoon zodat de keuken het in de service-flow ziet. */
    const activeOrQueued = event.courses.filter(c =>
        c.status === 'active' || c.status === 'queued' || c.status === 'ready'
    );
    if (activeOrQueued.length > 0 && event.allergyTable.length > 0) {
        /* Iedereen: een grens hier liet de vierde gast wegvallen. */
        for (const entry of allergieOpErnst(event.allergyTable)) {
            directives.push({
                severity: 'critical',
                title: `${allergieWaar(entry)}: ${entry.name}`,
                body: allergieWat(entry),
            });
        }
    }

    /* OPPORTUNITY — directives uit `aiNote` op courses.
       AI Chef Coach (api/chef-coach) schrijft notes naar courses bij
       voorbereiding; we tonen ze hier tijdens service. */
    for (const c of event.courses) {
        if (!c.aiNote) continue;
        if (c.status === 'served') continue; // niet meer relevant
        directives.push({
            severity: 'opportunity',
            title: `Gang ${c.num}: ${c.title}`,
            body: c.aiNote,
        });
    }

    /* INFO — service-status. "Klaar" staat er alleen als een gang ook echt klaar gemeld is. */
    const tel = (st: string) => event.courses.filter(c => c.status === st).length;
    const queuedCount = tel('queued'), activeCount = tel('active'), readyCount = tel('ready');
    if (queuedCount > 0 || activeCount > 0 || readyCount > 0) {
        const total = event.courses.length;
        const served = tel('served');
        const gang = (n: number) => `${n} gang${n === 1 ? '' : 'en'}`;
        const stukken = [
            activeCount > 0 && `${gang(activeCount)} in bereiding`,
            readyCount > 0 && `${gang(readyCount)} klaar om te serveren`,
            queuedCount > 0 && `${activeCount + readyCount > 0 ? queuedCount : gang(queuedCount)} wachtend`,
        ].filter(Boolean);
        directives.push({
            severity: 'info',
            title: `Service ${served}/${total}`,
            body: queuedCount === total ? 'nog niet begonnen.' : `${stukken.join(', ')}.`,
        });
    }

    return directives;
}
