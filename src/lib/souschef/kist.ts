// De echte kist: het gereedschap leest met de client van de ingelogde gebruiker
// (RLS + filter op organisatie) en schrijft alleen voorstellen, met de serversleutel.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Kist } from './gereedschap';
import { laadAgenda, laadBestellingen, laadKostprijs, laadNotities, laadOmzet, laadRecept, laadSchermStand, laadVoorraad, laadWerklijst, zoekArtikelen, zoekRecept } from './lezen';
import { zetOpSchermVanOrg } from './schermServer';

export function maakKist(o: { sb: SupabaseClient; svc: SupabaseClient; orgId: string; userId: string; gesprekId: string | null; nu: Date }): Kist {
    const { sb, svc, orgId } = o;
    return {
        omzet: (van, tot) => laadOmzet(sb, orgId, van, tot),
        bestellingen: (van, tot) => laadBestellingen(sb, orgId, van, tot),
        werklijst: (dag) => laadWerklijst(sb, orgId, dag),
        zoekRecept: (tekst) => zoekRecept(sb, orgId, tekst),
        recept: (id, bron) => laadRecept(sb, orgId, id, bron),
        kostprijs: (gerecht) => laadKostprijs(sb, orgId, gerecht),
        voorraad: (tekst) => laadVoorraad(sb, orgId, tekst),
        agenda: (van, tot) => laadAgenda(sb, orgId, van, tot),
        notities: () => laadNotities(sb, orgId),
        artikelen: (tekst) => zoekArtikelen(sb, orgId, tekst),
        schermStand: () => laadSchermStand(sb, orgId),
        nu: () => o.nu,
        zetOpScherm: (stand, scherm) => zetOpSchermVanOrg(svc, orgId, stand, { naam: scherm }),
        async bewaarVoorstel(soort, velden) {
            const id = crypto.randomUUID();
            const { error } = await svc.from('souschef_voorstellen').insert({
                id, organization_id: orgId, user_id: o.userId, gesprek_id: o.gesprekId, soort, velden,
            });
            if (error) throw new Error(error.message);
            return id;
        },
    };
}
