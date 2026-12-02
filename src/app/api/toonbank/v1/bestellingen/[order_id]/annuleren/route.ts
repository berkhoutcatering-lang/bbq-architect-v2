/**
 * POST /api/toonbank/v1/bestellingen/{order_id}/annuleren (contract 1.4). Sleutel + medewerker.
 * Body {gebeurtenis_id, moment}. De bestelling vervalt en de vastgezette voorraad komt vrij. Twee
 * keer kan geen kwaad. Een opgehaalde bestelling blijft staan.
 *   200 {uitkomst: geannuleerd | al_opgehaald | onbekend, voorraad_versie}
 *   400 ongeldig_verzoek
 */
import { BestellingAnnuleerVerzoek } from '@/lib/toonbank/contract';
import { orderIdUit, wijzigBestelling } from '@/lib/toonbank/bestellingen';
import { verversNaAfloop } from '@/lib/website/verversSignaal';
import { optionsRoute, toonbankRoute, valideer, vanUitkomst } from '../../../_lib/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = optionsRoute;

export const POST = toonbankRoute<{ order_id: string }>({ naam: 'bestelling-annuleren', medewerker: true, maxBody: 1024 }, async ({ params, store, apparaat, sessie, body }) => {
    const v = valideer(BestellingAnnuleerVerzoek, body);
    if ('antwoord' in v) return v.antwoord;
    const r = await wijzigBestelling(store, { orgId: apparaat!.organization_id, apparaatId: apparaat!.id, medewerkerId: sessie!.medewerker_id },
        orderIdUit(params.order_id), 'annuleren', null);
    // De vastgezette voorraad is weer vrij: de website toont meer.
    if (r.ok && r.body.uitkomst === 'geannuleerd') verversNaAfloop();
    return vanUitkomst(r);
});
