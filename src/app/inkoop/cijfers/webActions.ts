'use server';

/** Webprijzen: een link proberen, volgen, opnieuw lezen of stoppen. Verandert nooit een eigen prijs. */
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { sleutel } from '@/lib/kantoor/drankketen';
import { geldigeLink, winkelnaam } from '@/lib/prijsscan/lezen';
import { leesLink } from '@/lib/prijsscan/ophalen';
import { AL_VANDAAG, laadBronnen, schrijfPrijs } from '@/lib/prijsscan/server';
import { vreemdVerschil, webRijen } from '@/lib/prijsscan/webprijzen';
import { createServiceSupabase } from '@/lib/supabase-server';
import { vandaagAmsterdam } from '@/lib/toonbank/overzicht';

type Uitslag<T> = { data: T; error?: undefined } | { data?: undefined; error: string };
const Keuze = z.object({ productId: z.string().uuid(), url: z.string().trim().min(8, 'Plak een link.').max(500, 'Deze link is te lang.') });
const NIET_GOED = 'Deze keuze is niet goed doorgekomen. Ververs het scherm.';

async function product(productId: string) {
    const { supabase, orgId, user } = await toonbankLid();
    if (!orgId || !user) return { fout: 'Je bent niet ingelogd.' as const };
    const { data } = await supabase.from('winkel_producten').select('id, naam').eq('id', productId).eq('organization_id', orgId).eq('actief', true).maybeSingle();
    return data ? { fout: null, supabase, orgId, naam: String(data.naam) } : { fout: 'Dit product bestaat niet meer.' as const };
}

export async function proefLink(input: unknown): Promise<Uitslag<{ winkel: string; keuzes: number[] }>> {
    const k = Keuze.safeParse(input);
    if (!k.success) return { error: k.error.issues[0]?.message ?? NIET_GOED };
    const p = await product(k.data.productId), u = geldigeLink(k.data.url);
    if (p.fout !== null) return { error: p.fout };
    if (!u) return { error: 'Dit is geen gewone https-link.' };
    const r = await leesLink(u.href);
    if (r.ok === false) return r.keuzes.length ? { data: { winkel: winkelnaam(u), keuzes: r.keuzes } } : { error: `Lukt niet: ${r.reden}.` };
    return { data: { winkel: winkelnaam(u), keuzes: [r.cents] } };
}

export async function volgLink(input: unknown): Promise<Uitslag<{ ok: true }>> {
    const k = Keuze.extend({ cents: z.number().int().positive().max(99_999) }).safeParse(input);
    if (!k.success) return { error: NIET_GOED };
    const p = await product(k.data.productId), u = geldigeLink(k.data.url);
    if (p.fout !== null) return { error: p.fout };
    if (!u) return { error: 'Dit is geen gewone https-link.' };
    /* De server leest zelf nog eens: wat er bewaard wordt, stond echt op de pagina. */
    const r = await leesLink(u.href, k.data.cents);
    if (r.ok === false ? !r.keuzes.includes(k.data.cents) : r.cents !== k.data.cents) return { error: 'De pagina gaf nu een andere prijs. Lees hem opnieuw.' };
    const vandaag = vandaagAmsterdam(new Date()), svc = createServiceSupabase();
    const bestaand = await laadBronnen(p.supabase, p.orgId, vandaag);
    if (bestaand.fout) return { error: 'De prijzen waren nu niet te lezen. Er is niets bewaard.' };
    const bier = sleutel(p.naam);
    if (bier.length < 2) return { error: 'De naam van dit product is te kort om te volgen.' };
    if (bestaand.kanStoppen && bestaand.rijen.some((x) => x.bier === bier && x.url === u.href && x.gestopt)) {
        const { error } = await svc.from('winkel_prijsbronnen').update({ gestopt: false }).eq('organization_id', p.orgId).eq('bier', bier).eq('url', u.href);
        if (error) return { error: 'Bewaren lukte niet.' };
    }
    const fout = await schrijfPrijs(svc, p.orgId, { bier, winkel: winkelnaam(u), url: u.href, prijs_cents: k.data.cents, inhoud_cl: null, gezien_op: vandaag });
    if (fout) return { error: fout === AL_VANDAAG ? `Niet bewaard: ${AL_VANDAAG}.` : 'Bewaren lukte niet.' };
    revalidatePath('/inkoop/cijfers');
    return { data: { ok: true } };
}

/** Alle links van één product nu lezen. */
export async function leesOpnieuw(input: unknown): Promise<Uitslag<{ gelezen: number; nietGelukt: { winkel: string; reden: string }[] }>> {
    const k = z.object({ productId: z.string().uuid() }).safeParse(input);
    if (!k.success) return { error: NIET_GOED };
    const p = await product(k.data.productId);
    if (p.fout !== null) return { error: p.fout };
    const vandaag = vandaagAmsterdam(new Date()), b = await laadBronnen(p.supabase, p.orgId, vandaag);
    if (b.fout) return { error: 'De prijzen waren nu niet te lezen.' };
    const bier = sleutel(p.naam), rij = webRijen([{ id: k.data.productId, naam: p.naam, winkelprijs_incl_cents: null, eenheid: 'stuk', prijs_per: 1 }], b.rijen, vandaag)[0];
    const links = (rij?.links ?? []).slice(0, 10), svc = createServiceSupabase();
    const uitslagen = await Promise.all(links.map(async (l) => {
        const r = await leesLink(l.url, l.cents);
        if (r.ok === false) return { winkel: l.winkel, reden: r.reden };
        if (vreemdVerschil(l.cents, r.cents)) return { winkel: l.winkel, reden: 'de prijs wijkt te veel af van vorige keer' };
        const inhoud_cl = b.rijen.find((x) => x.bier === bier && x.url === l.url)?.inhoud_cl ?? null;
        const fout = await schrijfPrijs(svc, p.orgId, { bier, winkel: l.winkel, url: l.url, prijs_cents: r.cents, inhoud_cl, gezien_op: vandaag });
        return fout ? { winkel: l.winkel, reden: fout === AL_VANDAAG ? AL_VANDAAG : 'bewaren lukte niet' } : null;
    }));
    const nietGelukt = uitslagen.filter((x) => x !== null);
    revalidatePath('/inkoop/cijfers');
    return { data: { gelezen: links.length - nietGelukt.length, nietGelukt } };
}

export async function stopLink(input: unknown): Promise<Uitslag<{ ok: true }>> {
    const k = Keuze.safeParse(input);
    if (!k.success) return { error: NIET_GOED };
    const p = await product(k.data.productId);
    if (p.fout !== null) return { error: p.fout };
    const { error } = await createServiceSupabase().from('winkel_prijsbronnen').update({ gestopt: true }).eq('organization_id', p.orgId).eq('bier', sleutel(p.naam)).eq('url', k.data.url);
    if (error) return { error: 'Stoppen lukte niet.' };
    revalidatePath('/inkoop/cijfers');
    return { data: { ok: true } };
}
