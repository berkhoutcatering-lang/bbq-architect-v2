'use server';
// Knoppen van de souschef op de telefoon: Ja op een kaartje, en Op scherm.
// Elke actie controleert opnieuw wie er ingelogd is; schrijven gaat via de bestaande deuren.
import { z } from 'zod';
import { upsertEvent } from '@/app/events/actions';
import { voerBestellingIn } from '@/app/verkoop/webshop/invoeren';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { naarInvoer, waarschuwingen } from '@/lib/souschef/bestelling';
import { zoekArtikelen } from '@/lib/souschef/lezen';
import { StandSchema } from '@/lib/souschef/scherm';
import { koppelScherm, zetStand } from '@/lib/souschef/schermServer';
import { amsterdamDatum, dagNaam, herinnerMoment, wanneerTekst, type Moment } from '@/lib/souschef/tijd';
import { bevestig, naarEvent, type Uitslag, type VoorstelOpslag } from '@/lib/souschef/uitvoeren';

async function ingelogd() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').limit(1).maybeSingle();
    return data?.organization_id ? { sb, user, orgId: data.organization_id as string } : null;
}

const BevestigSchema = z.object({ id: z.string().uuid(), velden: z.unknown().optional() });

export async function bevestigVoorstel(input: unknown): Promise<Uitslag> {
    const p = BevestigSchema.safeParse(input);
    if (!p.success) return { ok: false, fout: 'Ongeldig voorstel.' };
    const s = await ingelogd();
    if (!s) return { ok: false, fout: 'Log opnieuw in.' };
    const svc = createServiceSupabase();
    const nu = new Date();

    const opslag: VoorstelOpslag = {
        async claim(id, orgId) {
            const { data } = await svc.from('souschef_voorstellen').update({ status: 'bezig', fout: null })
                .eq('id', id).eq('organization_id', orgId).in('status', ['open', 'mislukt'])
                .select('soort, velden').maybeSingle();
            if (data) return { soort: data.soort, velden: data.velden };
            const { data: nu } = await svc.from('souschef_voorstellen').select('status, resultaat').eq('id', id).eq('organization_id', orgId).maybeSingle();
            if (!nu) return null;
            return nu.status === 'uitgevoerd' ? { al: 'uitgevoerd', resultaat: nu.resultaat } : { al: 'bezig' };
        },
        async klaar(id, resultaat, velden) {
            await svc.from('souschef_voorstellen').update({ status: 'uitgevoerd', resultaat, velden, uitgevoerd_at: new Date().toISOString() }).eq('id', id).eq('organization_id', s.orgId);
        },
        async mislukt(id, fout) {
            await svc.from('souschef_voorstellen').update({ status: 'mislukt', fout }).eq('id', id).eq('organization_id', s.orgId);
        },
    };

    return bevestig(p.data.id, p.data.velden, {
        orgId: s.orgId,
        opslag,
        doe: {
            async bestelling(v, sleutel) {
                /* Prijzen en "staat uit" opnieuw uit de database, nooit uit het kaartje. */
                const artikelen = await zoekArtikelen(s.sb, s.orgId, '');
                const blok = waarschuwingen(v, artikelen, amsterdamDatum(nu)).filter((w) => w.blokkeert);
                if (blok.length) return { ok: false, fout: blok.map((w) => w.tekst).join(' ') };
                const inv = naarInvoer(v, artikelen, sleutel);
                if (inv.ok === false) return { ok: false, fout: inv.fouten.join(' ') };
                const uit = await voerBestellingIn(inv.invoer);
                if ('error' in uit) return { ok: false, fout: uit.error === 'unauthorized' ? 'Log opnieuw in.' : String(uit.error) };
                const extra = uit.data.let_op.length ? ' Let op: ' + uit.data.let_op.join(' ') : '';
                return { ok: true, tekst: `Bestelling ${uit.data.nummer} staat erin.${extra}` };
            },
            async klus(v) {
                const uit = await upsertEvent(naarEvent(v, s.orgId));
                if ('error' in uit) return { ok: false, fout: uit.fields ? 'Klopt nog niet: ' + Object.entries(uit.fields).map(([k, m]) => `${k} ${m.join(', ')}`).join('; ') : uit.error };
                return { ok: true, tekst: `${uit.data.name} staat op ${dagNaam(uit.data.date, amsterdamDatum(nu))} in de agenda.` };
            },
            async notitie(v, sleutel) {
                const herinner = herinnerMoment(v.moment as Moment, nu);
                const { data, error } = await s.sb.rpc('notitie_maken', { p_org: s.orgId, p_sleutel: sleutel, p_tekst: v.tekst, p_herinner_at: herinner, p_bron: 'souschef' });
                if (error) return { ok: false, fout: 'Opslaan lukte niet.' };
                const u = data as { uitkomst?: string; reden?: string } | null;
                if (u?.uitkomst === 'ongeldig') return { ok: false, fout: `Klopt nog niet: ${u.reden ?? ''}` };
                return { ok: true, tekst: herinner ? `Genoteerd. Telegram belt ${wanneerTekst(herinner, nu)}.` : 'Genoteerd.' };
            },
            async scherm(v) {
                return koppelScherm(svc, s.orgId, v.code, v.naam);
            },
        },
    });
}

const OpSchermSchema = z.object({ stand: StandSchema, schermId: z.string().uuid().optional() });

export async function zetOpScherm(input: unknown): Promise<{ ok: true; scherm: string } | { ok: false; fout: string }> {
    const p = OpSchermSchema.safeParse(input);
    if (!p.success) return { ok: false, fout: 'Ongeldige stand.' };
    const s = await ingelogd();
    if (!s) return { ok: false, fout: 'Log opnieuw in.' };
    const svc = createServiceSupabase();
    const { data } = await svc.from('schermen').select('id, organization_id, naam, kanaal').eq('organization_id', s.orgId).order('naam');
    const schermen = (data ?? []) as { id: string; organization_id: string; naam: string; kanaal: string }[];
    if (schermen.length === 0) return { ok: false, fout: 'Er is nog geen scherm gekoppeld. Open /scherm op het keukenscherm en zeg de code tegen de souschef.' };
    const scherm = p.data.schermId ? schermen.find((x) => x.id === p.data.schermId) : schermen.length === 1 ? schermen[0] : null;
    if (!scherm) return { ok: false, fout: 'Welk scherm?' };
    try {
        await zetStand(svc, scherm, p.data.stand, 'telefoon');
        return { ok: true, scherm: scherm.naam };
    } catch {
        return { ok: false, fout: 'Het scherm kon niet worden bijgewerkt.' };
    }
}

/** De gekoppelde schermen, voor de keuze als er meer dan één is. */
export async function mijnSchermen(): Promise<{ id: string; naam: string }[]> {
    const s = await ingelogd();
    if (!s) return [];
    const { data } = await s.sb.from('schermen').select('id, naam').eq('organization_id', s.orgId).order('naam');
    return (data ?? []) as { id: string; naam: string }[];
}
