/**
 * POST /api/toonbank/v1/pakketten (contract 1.4). Sleutel + medewerker.
 * Body {gebeurtenis_id, moment, goedkeuring_id, naam, prijs_cents, inhoud}. Een kant-en-klaar
 * pakket als artikel: alleen kanaal toonbank, niet op de website, met de onderdelen van de inhoud,
 * de pakketprijs (zonder statiegeld), een vaste btw-verdeling naar winkelwaarde en een
 * alcoholvlag. Alleen met de goedkeuring van de eigenaar (POST inloggen, doel pakket_maken; één
 * keer te gebruiken). Hetzelfde gebeurtenis_id opnieuw: hetzelfde artikel, niets nieuws.
 *   200 {uitkomst: aangemaakt, artikel, catalogus_versie} of {uitkomst: ongeldig, reden}
 *   403 eigenaarcode_onjuist (goedkeuring verlopen, al gebruikt of niet van de eigenaar)
 *   400 ongeldig_verzoek
 */
import { PakketVerzoek } from '@/lib/toonbank/contract';
import { maakPakket } from '@/lib/toonbank/bestellingen';
import { optionsRoute, toonbankRoute, valideer, vanUitkomst } from '../_lib/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = optionsRoute;

export const POST = toonbankRoute({ naam: 'pakket-maken', medewerker: true, maxBody: 8 * 1024 }, async ({ store, apparaat, sessie, body }) => {
    const v = valideer(PakketVerzoek, body);
    if ('antwoord' in v) return v.antwoord;
    return vanUitkomst(await maakPakket(store, { orgId: apparaat!.organization_id, apparaatId: apparaat!.id, medewerkerId: sessie!.medewerker_id },
        v.data, process.env.NEXT_PUBLIC_SUPABASE_URL ?? null));
});
