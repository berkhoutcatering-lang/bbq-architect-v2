// Keukenschermen op de server: koppelen, de stand zetten en lezen, en een seintje geven.
// Alles met de serversleutel, altijd met de organisatie van het scherm zelf.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { hashKoppelcode, maakKoppelcode, zoekKoppeling } from '@/lib/toonbank/koppelcode';
import { sha256Hex } from '@/lib/toonbank/sleutel';
import { laadRecept, laadWerklijst } from './lezen';
import { schermKanaal, type Stand } from './scherm';
import { amsterdamDatum } from './tijd';
import type { Uitslag } from './uitvoeren';

export const KOPPEL_MINUTEN = 10;
const MAX_POGINGEN = 5;

export interface SchermRij { id: string; organization_id: string | null; naam: string | null; kanaal: string; koppelcode_tot: string | null }

/** Seintje naar het scherm: "haal je stand opnieuw op". Faalt stil; het scherm haalt elke 30 s toch op. */
export async function seinScherm(svc: SupabaseClient, kanaal: string): Promise<void> {
    try {
        await svc.channel(schermKanaal(kanaal)).httpSend('ververs', {});
    } catch { /* polling vangt het op */ }
}

export async function schermVanSleutel(svc: SupabaseClient, sleutel: string): Promise<SchermRij | null> {
    const { data } = await svc.from('schermen').select('id, organization_id, naam, kanaal, koppelcode_tot').eq('sleutel_hash', sha256Hex(sleutel)).maybeSingle();
    return (data as SchermRij | null) ?? null;
}

/** Aanmelden of een nieuwe code: geeft de code (alleen nu leesbaar) of zegt dat het scherm al gekoppeld is. */
export async function meldSchermAan(svc: SupabaseClient, sleutel: string): Promise<{ status: 'gekoppeld' } | { status: 'wacht'; code: string; tot: string }> {
    const er = await schermVanSleutel(svc, sleutel);
    if (er?.organization_id) return { status: 'gekoppeld' };
    const code = maakKoppelcode();
    const velden = { koppelcode_hash: await hashKoppelcode(code), koppelcode_tot: new Date(Date.now() + KOPPEL_MINUTEN * 60_000).toISOString(), koppel_pogingen: 0 };
    if (er) {
        const { error } = await svc.from('schermen').update(velden).eq('id', er.id).is('organization_id', null);
        if (error) throw new Error(error.message);
    } else {
        const { error } = await svc.from('schermen').insert({ sleutel_hash: sha256Hex(sleutel), kanaal: randomBytes(18).toString('base64url'), ...velden });
        if (error) throw new Error(error.message);
    }
    return { status: 'wacht', code, tot: velden.koppelcode_tot };
}

/** Na Ja op "Scherm koppelen": de code zoeken onder de wachtende schermen. */
export async function koppelScherm(svc: SupabaseClient, orgId: string, code: string, naam: string): Promise<Uitslag> {
    const { data } = await svc.from('schermen').select('id, kanaal, koppelcode_hash, koppel_pogingen')
        .is('organization_id', null).gt('koppelcode_tot', new Date().toISOString()).lt('koppel_pogingen', MAX_POGINGEN).not('koppelcode_hash', 'is', null);
    const kandidaten = (data ?? []) as { id: string; kanaal: string; koppelcode_hash: string; koppel_pogingen: number }[];
    const gevonden = await zoekKoppeling(kandidaten, code);
    if (!gevonden) {
        for (const k of kandidaten) await svc.from('schermen').update({ koppel_pogingen: k.koppel_pogingen + 1 }).eq('id', k.id);
        return { ok: false, fout: 'Die code klopt niet of is verlopen. Kijk op het scherm voor de code van nu.' };
    }
    const { error } = await svc.from('schermen').update({ organization_id: orgId, naam, gekoppeld_at: new Date().toISOString(), koppelcode_hash: null, koppelcode_tot: null })
        .eq('id', gevonden.id).is('organization_id', null);
    if (error) return { ok: false, fout: 'Koppelen lukte niet. Probeer het opnieuw.' };
    await svc.from('scherm_stand').upsert({ scherm_id: gevonden.id, organization_id: orgId, weergave: 'vandaag', verwijzing: {}, gezet_door: 'telefoon', gezet_at: new Date().toISOString() });
    await seinScherm(svc, gevonden.kanaal);
    return { ok: true, tekst: `${naam} is gekoppeld.` };
}

export async function zetStand(svc: SupabaseClient, scherm: { id: string; organization_id: string; kanaal: string }, stand: Stand, door: 'telefoon' | 'scherm'): Promise<void> {
    const { error } = await svc.from('scherm_stand').upsert({
        scherm_id: scherm.id, organization_id: scherm.organization_id, weergave: stand.weergave, verwijzing: stand.verwijzing, gezet_door: door, gezet_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    await seinScherm(svc, scherm.kanaal);
}

/** Iets op een scherm van deze organisatie zetten. Eén scherm: dat. Meer: op id of naam, anders de vraag welk. */
export async function zetOpSchermVanOrg(svc: SupabaseClient, orgId: string, stand: Stand, kies: { id?: string; naam?: string } = {}): Promise<{ ok: true; scherm: string } | { ok: false; fout: string }> {
    const { data } = await svc.from('schermen').select('id, organization_id, naam, kanaal').eq('organization_id', orgId).order('naam');
    const schermen = (data ?? []) as { id: string; organization_id: string; naam: string; kanaal: string }[];
    if (schermen.length === 0) return { ok: false, fout: 'Er is nog geen scherm gekoppeld. Open /scherm op het keukenscherm en zeg de code tegen de souschef.' };
    const naam = kies.naam?.trim().toLowerCase();
    const scherm = kies.id ? schermen.find((x) => x.id === kies.id)
        : naam ? schermen.find((x) => x.naam.toLowerCase() === naam) ?? schermen.find((x) => x.naam.toLowerCase().includes(naam))
        : schermen.length === 1 ? schermen[0] : null;
    if (!scherm) return { ok: false, fout: `Welk scherm? ${schermen.map((x) => x.naam).join(', ')}.` };
    try {
        await zetStand(svc, scherm, stand, 'telefoon');
        return { ok: true, scherm: scherm.naam };
    } catch {
        return { ok: false, fout: 'Het scherm kon niet worden bijgewerkt.' };
    }
}

/** Wat het scherm moet tonen: de stand plus de inhoud die erbij hoort. */
export async function standVoorScherm(svc: SupabaseClient, scherm: { id: string; organization_id: string; naam: string | null; kanaal: string }, nu: Date) {
    const { data: s } = await svc.from('scherm_stand').select('weergave, verwijzing, gezet_door, gezet_at').eq('scherm_id', scherm.id).maybeSingle();
    const stand = (s as { weergave: Stand['weergave']; verwijzing: Record<string, string>; gezet_door: string; gezet_at: string } | null)
        ?? { weergave: 'vandaag' as const, verwijzing: {}, gezet_door: 'scherm', gezet_at: nu.toISOString() };
    let inhoud: unknown = null;
    if (stand.weergave === 'recept' && stand.verwijzing?.id) {
        inhoud = await laadRecept(svc, scherm.organization_id, stand.verwijzing.id, stand.verwijzing.bron as 'recept' | 'gerecht' | 'component');
    }
    if (!inhoud) {
        /* Het scherm hangt zonder inloggen in de keuken: telefoonnummers van klanten gaan er niet heen. */
        const w = await laadWerklijst(svc, scherm.organization_id, amsterdamDatum(nu));
        inhoud = { ...w, ophalen: (w.ophalen as { telefoon?: string }[]).map(({ telefoon: _t, ...rest }) => rest) };
    }
    return { status: 'gekoppeld' as const, naam: scherm.naam, kanaal: scherm.kanaal, stand: inhoud && stand.weergave === 'recept' && (inhoud as { soort?: string }).soort === 'recept' ? stand : { ...stand, weergave: 'vandaag' as const }, inhoud, nu: nu.toISOString() };
}
