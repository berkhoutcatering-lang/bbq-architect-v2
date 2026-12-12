// Na Ja: het voorstel één keer uitvoeren, via de bestaande deuren van BBQ Architect.
// Puur: de opslag en de uitvoerders worden meegegeven (in tests een nep).
import type { z } from 'zod';
import type { EventInput } from '@/app/events/actions';
import { BestelVoorstelSchema, type BestelVoorstel } from './bestelling';
import { KlusSchema, MailBonSchema, NotitieSchema, ProductfotoSchema, SchermKoppelSchema, type KlusVelden, type MailBonVelden, type NotitieVelden, type ProductfotoVelden, type SchermKoppelVelden } from './gereedschap';
import type { VoorstelSoort } from './kaarten';
import { amsterdamDatum, herinnerMoment, type Moment } from './tijd';

export type Uitslag = { ok: true; tekst: string } | { ok: false; fout: string };

export interface VoorstelOpslag {
    /** Atomair: open/mislukt → bezig. Anders de huidige stand, of null als het voorstel niet van deze organisatie is. */
    claim(id: string, orgId: string): Promise<{ soort: VoorstelSoort; velden: unknown } | { al: 'uitgevoerd'; resultaat: unknown } | { al: 'bezig' } | null>;
    klaar(id: string, resultaat: { tekst: string }, velden: unknown): Promise<void>;
    mislukt(id: string, fout: string): Promise<void>;
}

export interface Uitvoerders {
    bestelling(v: BestelVoorstel, sleutel: string): Promise<Uitslag>;
    klus(v: KlusVelden): Promise<Uitslag>;
    notitie(v: NotitieVelden, sleutel: string): Promise<Uitslag>;
    scherm(v: SchermKoppelVelden): Promise<Uitslag>;
    /** Opnieuw uitvoeren is veilig: het bonnenkistje herkent een bon die er al in staat. */
    mailbon(v: MailBonVelden): Promise<Uitslag>;
    /** Opnieuw uitvoeren is veilig: de foto wordt dan nog een keer neergezet. */
    productfoto(v: ProductfotoVelden): Promise<Uitslag>;
}

const SCHEMA: Record<VoorstelSoort, z.ZodType> = { bestelling: BestelVoorstelSchema, klus: KlusSchema, notitie: NotitieSchema, scherm: SchermKoppelSchema, mailbon: MailBonSchema, productfoto: ProductfotoSchema };

export function naarEvent(k: KlusVelden, orgId: string): EventInput & { notitie: string | null; start_time: string | null; end_time: string | null } {
    return {
        name: k.naam,
        date: k.datum,
        guests: k.gasten,
        location: k.adres || null,
        client_naam: k.klant || null,
        start_time: k.start_tijd,
        end_time: k.eind_tijd,
        notitie: k.notitie || null,
        status: 'concept',
        organization_id: orgId,
    };
}

/** Wat op het kaartje blokkeerde, blokkeert na Ja ook: het kaartje kan oud zijn of aangepast. */
function alVoorbij(soort: VoorstelSoort, v: unknown, nu: Date): string | null {
    if (soort === 'klus' && (v as KlusVelden).datum < amsterdamDatum(nu)) return 'Die datum is al geweest. Kies een andere datum.';
    if (soort === 'notitie') {
        const moment = herinnerMoment((v as NotitieVelden).moment as Moment, nu);
        if (moment && Date.parse(moment) <= nu.getTime()) return 'Dat moment is al voorbij. Kies een nieuw moment.';
    }
    return null;
}

export async function bevestig(id: string, nieuweVelden: unknown, ctx: { orgId: string; opslag: VoorstelOpslag; doe: Uitvoerders; nu?: Date }): Promise<Uitslag> {
    const c = await ctx.opslag.claim(id, ctx.orgId);
    if (!c) return { ok: false, fout: 'Dit voorstel bestaat niet (meer).' };
    if ('al' in c) {
        if (c.al === 'bezig') return { ok: false, fout: 'Even geduld, dit wordt al uitgevoerd.' };
        const t = (c.resultaat as { tekst?: string } | null)?.tekst;
        return { ok: true, tekst: t ?? 'Dit is al gedaan.' };
    }
    const p = SCHEMA[c.soort].safeParse(nieuweVelden === undefined || nieuweVelden === null ? c.velden : nieuweVelden);
    if (!p.success) {
        const fout = 'Klopt nog niet: ' + p.error.issues.map((i) => `${i.path.join('.') || 'invoer'} ${i.message}`).join('; ');
        await ctx.opslag.mislukt(id, fout);
        return { ok: false, fout };
    }
    const voorbij = alVoorbij(c.soort, p.data, ctx.nu ?? new Date());
    if (voorbij) {
        await ctx.opslag.mislukt(id, voorbij);
        return { ok: false, fout: voorbij };
    }
    let uit: Uitslag;
    try {
        switch (c.soort) {
            case 'bestelling': uit = await ctx.doe.bestelling(p.data as BestelVoorstel, id); break;
            case 'klus': uit = await ctx.doe.klus(p.data as KlusVelden); break;
            case 'notitie': uit = await ctx.doe.notitie(p.data as NotitieVelden, id); break;
            case 'scherm': uit = await ctx.doe.scherm(p.data as SchermKoppelVelden); break;
            case 'mailbon': uit = await ctx.doe.mailbon(p.data as MailBonVelden); break;
            case 'productfoto': uit = await ctx.doe.productfoto(p.data as ProductfotoVelden); break;
        }
    } catch {
        uit = { ok: false, fout: 'Er ging iets mis. Probeer het opnieuw.' };
    }
    if (uit.ok === false) await ctx.opslag.mislukt(id, uit.fout);
    else await ctx.opslag.klaar(id, { tekst: uit.tekst }, p.data);
    return uit;
}
