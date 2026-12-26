// De echte kist: het gereedschap leest met de client van de ingelogde gebruiker
// (RLS + filter op organisatie) en schrijft alleen voorstellen, met de serversleutel.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Kist } from './gereedschap';
import { laadAgenda, laadBestellingen, laadKostprijs, laadNotities, laadOmzet, laadRecept, laadSchermStand, laadVoorraad, laadWerklijst, laadProductInfo, zoekArtikelen, zoekProducten, zoekKlanten, zoekRecept } from './lezen';
import { laadBord, laadBtw, laadFacturen, laadJaar, laadPrijzen } from './kantoorLezen';
import { zetOpSchermVanOrg } from './schermServer';
import { GmailToegangFout, haalBericht, leesBericht, vindBijlage, zoekMails } from './gmail';
import { gmailToegang } from './gmailServer';

export function maakKist(o: { sb: SupabaseClient; svc: SupabaseClient; orgId: string; userId: string; gesprekId: string | null; nu: Date; bijlage?: boolean; fotos?: number; eigenaar?: boolean }): Kist {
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
        klanten: (tekst) => zoekKlanten(sb, orgId, tekst),
        schermStand: () => laadSchermStand(sb, orgId),
        nu: () => o.nu,
        heeftBijlage: () => !!o.bijlage,
        producten: (tekst) => zoekProducten(sb, orgId, tekst),
        product: (id) => laadProductInfo(sb, orgId, id),
        laatsteFoto: () => (o.gesprekId && o.fotos ? { gesprekId: o.gesprekId, nr: o.fotos } : null),
        eigenaar: () => o.eigenaar === true,
        facturen: () => laadFacturen(sb, orgId, o.nu),
        prijzen: (tekst) => laadPrijzen(sb, orgId, tekst),
        btw: (v) => laadBtw(sb, orgId, v, o.nu),
        jaaromzet: (jaar) => laadJaar(sb, orgId, jaar, o.nu),
        /* Leest met de serversleutel (de kantoortabellen hebben geen eigen toegangsregels): dus hier nog een keer op slot. */
        kantoor: async () => { if (!o.eigenaar) throw new Error('Alleen voor de eigenaar.'); return laadBord(svc, orgId); },
        zetOpScherm: (stand, scherm) => zetOpSchermVanOrg(svc, orgId, stand, { naam: scherm }),
        async zoekMail(zoek, aantal) {
            const t = await gmailToegang(svc, o.userId, orgId);
            if (t.ok === false) return { gekoppeld: false, reden: t.reden };
            try {
                return { gekoppeld: true, account: t.email, mails: await zoekMails(t.token, zoek, aantal) };
            } catch (e) {
                if (e instanceof GmailToegangFout) return { gekoppeld: false, reden: 'verlopen' };
                throw e;
            }
        },
        async mailBijlage(mailId, bijlageId) {
            const t = await gmailToegang(svc, o.userId, orgId);
            if (t.ok === false) return { gekoppeld: false, reden: t.reden };
            let bericht;
            try {
                bericht = await haalBericht(t.token, mailId);
            } catch (e) {
                if (e instanceof GmailToegangFout) return { gekoppeld: false, reden: 'verlopen' };
                return { gekoppeld: true, gevonden: false }; // onbekende of verkeerde mail-id
            }
            const b = vindBijlage(bericht, bijlageId);
            if (!b) return { gekoppeld: true, gevonden: false };
            const m = leesBericht(bericht);
            /* Alles op het kaartje komt uit Gmail zelf, niet uit wat Claude zegt. */
            return { gekoppeld: true, gevonden: true, velden: {
                mail_id: m.id, bijlage_id: bijlageId, naam: b.naam.slice(0, 255),
                van: m.van.slice(0, 300), onderwerp: m.onderwerp.slice(0, 500), datum: m.datum,
            } };
        },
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
