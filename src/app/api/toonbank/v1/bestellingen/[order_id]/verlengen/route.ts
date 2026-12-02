/**
 * POST /api/toonbank/v1/bestellingen/{order_id}/verlengen (contract 1.4). Sleutel + medewerker.
 * Body {gebeurtenis_id, moment, ophaaldag}. Een andere ophaaldag (vandaag of later); de voorraad
 * blijft vastgezet. Twee keer kan geen kwaad.
 *   200 {uitkomst: verlengd | al_opgehaald | onbekend, voorraad_versie}
 *   400 ongeldig_verzoek (ook een ophaaldag in het verleden)
 */
import { BestellingVerlengVerzoek } from '@/lib/toonbank/contract';
import { orderIdUit, wijzigBestelling } from '@/lib/toonbank/bestellingen';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';
import { foutAntwoord, optionsRoute, toonbankRoute, valideer, vanUitkomst } from '../../../_lib/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = optionsRoute;

export const POST = toonbankRoute<{ order_id: string }>({ naam: 'bestelling-verlengen', medewerker: true, maxBody: 1024 }, async ({ params, store, apparaat, sessie, body, nu }) => {
    const v = valideer(BestellingVerlengVerzoek, body);
    if ('antwoord' in v) return v.antwoord;
    if (v.data.ophaaldag < vandaagAmsterdam(nu)) {
        return foutAntwoord('ongeldig_verzoek', 'De nieuwe ophaaldag is vandaag of later.', { punten: [{ pad: 'ophaaldag', melding: 'vandaag of later' }] });
    }
    return vanUitkomst(await wijzigBestelling(store, { orgId: apparaat!.organization_id, apparaatId: apparaat!.id, medewerkerId: sessie!.medewerker_id },
        orderIdUit(params.order_id), 'verlengen', v.data.ophaaldag));
});
