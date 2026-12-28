/**
 * POST /api/toonbank/v1/meetregels (stap K1, contract 1.4, additief). Alleen de sleutel.
 * De kassa schrijft mee waar hij tegenwerkt; hooguit 100 regels per keer, idempotent op meet_id.
 * Geen journaal: er verandert niets aan bonnen, voorraad of geld.
 *   200 {aan, bewaard} · aan = false: de eigenaar zette het meten uit, er is niets bewaard en de
 *       tablet wist wat hij nog had liggen
 *   400 ongeldig_verzoek
 * Een code, adres of telefoonnummer dat er niet in hoort wordt leeggemaakt, niet geweigerd.
 */
import { MeetregelsVerzoek, type MeetregelsAntwoord } from '@/lib/toonbank/contract';
import { schoneMeetregel } from '@/lib/toonbank/meetSchoon';
import { gelukt } from '@/lib/toonbank/uitkomst';
import { optionsRoute, toonbankRoute, valideer, vanUitkomst } from '../_lib/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = optionsRoute;

export const POST = toonbankRoute({ naam: 'meetregels', maxBody: 512 * 1024 }, async ({ store, apparaat, body }) => {
    const v = valideer(MeetregelsVerzoek, body);
    if ('antwoord' in v) return v.antwoord;
    const orgId = apparaat!.organization_id;
    const aan = await store.metenAan(orgId);
    const bewaard = aan ? await store.bewaarMeetregels(orgId, apparaat!.id, v.data.regels.map(schoneMeetregel)) : 0;
    return vanUitkomst(gelukt<MeetregelsAntwoord>({ aan, bewaard }));
});
