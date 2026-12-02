/**
 * POST /api/toonbank/v1/bestellingen (contract 1.4). Sleutel + medewerker.
 * Body {gebeurtenis_id, moment, naam, ophaaldag, regels}. Een bestelling die de klant bij het
 * ophalen betaalt. Een regel is een artikel uit de catalogus of een ter plekke samengesteld pakket
 * (eigen onderdelen, prijs en btw-verdeling). BBQ Architect controleert "vrij" voor alle onderdelen
 * samen en houdt de voorraad vast tot ophalen of annuleren; statiegeld ligt vast zoals het nu is.
 * Hetzelfde gebeurtenis_id opnieuw: dezelfde order.
 *   200 {uitkomst: aangemaakt, order_id, nummer, voorraad_versie}
 *       {uitkomst: te_weinig_vrij, tekorten} (er is niets vastgelegd) · {uitkomst: ongeldig, reden}
 *   400 ongeldig_verzoek
 */
import { BestellingVerzoek } from '@/lib/toonbank/contract';
import { maakBestelling } from '@/lib/toonbank/bestellingen';
import { verversNaAfloop } from '@/lib/website/verversSignaal';
import { optionsRoute, toonbankRoute, valideer, vanUitkomst } from '../_lib/guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const OPTIONS = optionsRoute;

export const POST = toonbankRoute({ naam: 'bestelling-maken', medewerker: true, maxBody: 32 * 1024 }, async ({ store, apparaat, sessie, body }) => {
    const v = valideer(BestellingVerzoek, body);
    if ('antwoord' in v) return v.antwoord;
    const r = await maakBestelling(store, { orgId: apparaat!.organization_id, apparaatId: apparaat!.id, medewerkerId: sessie!.medewerker_id }, v.data);
    // Er is voorraad vastgezet: de website toont minder vrij.
    if (r.ok && r.body.uitkomst === 'aangemaakt') verversNaAfloop();
    return vanUitkomst(r);
});
