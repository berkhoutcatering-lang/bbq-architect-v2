'use server';
// Knoppen van de souschef op de telefoon: Ja op een kaartje, en Op scherm.
// Elke actie controleert opnieuw wie er ingelogd is; schrijven gaat via de bestaande deuren.
import { z } from 'zod';
import { upsertEvent } from '@/app/events/actions';
import { zetPaginaFoto } from '@/app/verkoop/webshop/catalogus-actions';
import { voerBestellingIn } from '@/app/verkoop/webshop/invoeren';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { naarInvoer, waarschuwingen } from '@/lib/souschef/bestelling';
import { bonZin } from '@/lib/souschef/bon';
import { zetBonInKistje } from '@/lib/souschef/bonServer';
import { GmailToegangFout, haalBijlage } from '@/lib/souschef/gmail';
import { gmailToegang } from '@/lib/souschef/gmailServer';
import { laadProductInfo, zoekArtikelen } from '@/lib/souschef/lezen';
import { fotoUitGesprek, plaatsProductfoto } from '@/lib/souschef/productfoto';
import { maakWebpVersies } from '@/lib/souschef/productfotoServer';
import { StandSchema } from '@/lib/souschef/scherm';
import { koppelScherm, zetOpSchermVanOrg } from '@/lib/souschef/schermServer';
import { amsterdamDatum, dagNaam, herinnerMoment, wanneerTekst, type Moment } from '@/lib/souschef/tijd';
import { bevestig, naarEvent, type Uitslag, type VoorstelOpslag } from '@/lib/souschef/uitvoeren';

async function ingelogd() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data } = await sb.from('organization_members').select('organization_id').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(1).maybeSingle();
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
            /* Open of mislukt mag; 'bezig' alleen als het langer dan 2 minuten hangt (time-out, deploy).
               Opnieuw uitvoeren is veilig: bestelling en notitie hebben een sleutel, een klus wordt eerst gezocht. */
            const vervallen = new Date(Date.now() - 2 * 60_000).toISOString();
            const { data } = await svc.from('souschef_voorstellen').update({ status: 'bezig', fout: null, geclaimd_at: new Date().toISOString() })
                .eq('id', id).eq('organization_id', orgId)
                .or(`status.in.(open,mislukt),and(status.eq.bezig,geclaimd_at.lt.${vervallen}),and(status.eq.bezig,geclaimd_at.is.null)`)
                .select('soort, velden').maybeSingle();
            if (data) return { soort: data.soort, velden: data.velden };
            const { data: nu } = await svc.from('souschef_voorstellen').select('status, resultaat').eq('id', id).eq('organization_id', orgId).maybeSingle();
            if (!nu) return null;
            return nu.status === 'uitgevoerd' ? { al: 'uitgevoerd', resultaat: nu.resultaat } : { al: 'bezig' };
        },
        async klaar(id, resultaat, velden) {
            const { error } = await svc.from('souschef_voorstellen').update({ status: 'uitgevoerd', resultaat, velden, uitgevoerd_at: new Date().toISOString() }).eq('id', id).eq('organization_id', s.orgId);
            if (error) console.error('[souschef] voorstel klaar niet bewaard', id, error.message);
        },
        async mislukt(id, fout) {
            const { error } = await svc.from('souschef_voorstellen').update({ status: 'mislukt', fout }).eq('id', id).eq('organization_id', s.orgId);
            if (error) console.error('[souschef] voorstel mislukt niet bewaard', id, error.message);
        },
    };

    return bevestig(p.data.id, p.data.velden, {
        orgId: s.orgId,
        nu,
        opslag,
        doe: {
            async bestelling(v, sleutel) {
                /* Prijzen en "staat uit" opnieuw uit de database, nooit uit het kaartje. */
                const artikelen = await zoekArtikelen(s.sb, s.orgId, '');
                const blok = waarschuwingen(v, artikelen, amsterdamDatum(nu)).filter((w) => w.blokkeert);
                if (blok.length) return { ok: false, fout: blok.map((w) => w.tekst).join(' ') };
                const inv = naarInvoer(v, artikelen, sleutel);
                const uit = await voerBestellingIn(inv.invoer);
                if ('error' in uit) return { ok: false, fout: uit.error === 'unauthorized' ? 'Log opnieuw in.' : String(uit.error) };
                const extra = uit.data.let_op.length ? ' Let op: ' + uit.data.let_op.join(' ') : '';
                return { ok: true, tekst: `Bestelling ${uit.data.nummer} staat erin.${extra}` };
            },
            async klus(v) {
                /* Tweede poging na een hapering: staat hij er net al in, dan niet nog een keer. */
                const { data: al } = await s.sb.from('events').select('id').eq('organization_id', s.orgId).eq('name', v.naam).eq('date', v.datum)
                    .gt('created_at', new Date(Date.now() - 60 * 60_000).toISOString()).limit(1).maybeSingle();
                if (al) return { ok: true, tekst: `${v.naam} staat al op ${dagNaam(v.datum, amsterdamDatum(nu))} in de agenda.` };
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
            async mailbon(v) {
                const nietGekoppeld = 'Gmail is niet (meer) gekoppeld. Koppel Gmail opnieuw en probeer het nog eens.';
                const t = await gmailToegang(svc, s.user.id, s.orgId);
                if (t.ok === false) return { ok: false, fout: t.reden === 'niet_ingesteld' ? 'Gmail koppelen is in BBQ Architect nog niet ingesteld.' : nietGekoppeld };
                let bijlage;
                try {
                    bijlage = await haalBijlage(t.token, v.mail_id, v.bijlage_id);
                } catch (e) {
                    return { ok: false, fout: e instanceof GmailToegangFout ? nietGekoppeld : 'Gmail gaf geen antwoord. Probeer het opnieuw.' };
                }
                if (!bijlage) return { ok: false, fout: 'Die bijlage staat niet meer in de mail.' };
                const u = await zetBonInKistje(bijlage.dataUrl, bijlage.naam);
                if (u.soort === 'fout') return { ok: false, fout: u.fout };
                return { ok: true, tekst: bonZin(u.kaart) };
            },
            productfoto: (v) => plaatsProductfoto(v, {
                orgId: s.orgId,
                nu: () => Date.now(),
                product: (id) => laadProductInfo(s.sb, s.orgId, id),
                /* De foto zoals hij in het gesprek staat; alleen een gesprek van jezelf. */
                async foto(gesprekId, nr) {
                    const { data } = await s.sb.from('souschef_gesprekken').select('berichten')
                        .eq('id', gesprekId).eq('organization_id', s.orgId).eq('user_id', s.user.id).maybeSingle();
                    return fotoUitGesprek((data?.berichten ?? []) as Parameters<typeof fotoUitGesprek>[0], nr);
                },
                versies: maakWebpVersies,
                async upload(pad, data) {
                    const { error } = await s.sb.storage.from('winkel-fotos').upload(pad, data, { contentType: 'image/webp', upsert: true });
                    if (error) console.error('[souschef] productfoto upload', error.message);
                    return !error;
                },
                async zetFoto(id, foto) {
                    const uit = await zetPaginaFoto({ id, foto });
                    return 'error' in uit ? { ok: false, fout: uit.error === 'unauthorized' ? 'Log opnieuw in.' : String(uit.error) } : { ok: true, sein: uit.data.sein };
                },
            }),
        },
    });
}

const OpSchermSchema = z.object({ stand: StandSchema, schermId: z.string().uuid().optional() });

export async function zetOpScherm(input: unknown): Promise<{ ok: true; scherm: string } | { ok: false; fout: string }> {
    const p = OpSchermSchema.safeParse(input);
    if (!p.success) return { ok: false, fout: 'Ongeldige stand.' };
    const s = await ingelogd();
    if (!s) return { ok: false, fout: 'Log opnieuw in.' };
    return zetOpSchermVanOrg(createServiceSupabase(), s.orgId, p.data.stand, { id: p.data.schermId });
}

/** De gekoppelde schermen, voor de keuze als er meer dan één is. */
export async function mijnSchermen(): Promise<{ id: string; naam: string }[]> {
    const s = await ingelogd();
    if (!s) return [];
    const { data } = await s.sb.from('schermen').select('id, naam').eq('organization_id', s.orgId).order('naam');
    return (data ?? []) as { id: string; naam: string }[];
}
