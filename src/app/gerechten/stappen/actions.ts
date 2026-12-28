/**
 * Een nagekeken voorstel voor de stappen bij een gerecht bewaren.
 *
 * Alleen toevoegen: heeft het gerecht al stappen, dan gebeurt er niets. De server leest het voorstel zelf opnieuw; uit de browser komen
 * alleen de zinnen en de getallen die Mathijs heeft nagekeken. Aan het gerecht zelf (allergenen, porties, prijs) verandert niets.
 */
'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { toonbankLid } from '@/app/verkoop/toonbank/_lib/lid';
import { bewerkingVan, type GelezenStap } from '@/lib/keukenplanner/tekstlezer';
import { toezichtUitKeuze } from '@/lib/keukenplanner/ontleder';
import { laadVoorstellen } from '@/lib/keukenplanner/topTienLaden';
import { teVeel } from '@/lib/prep/vroegste';

export type BewaarUitkomst = { data: { stappen: number; zonderTijd: number; let: string | null } } | { error: string };

/* Leeg is leeg. Nul minuten bestaat niet: dan had het er niet gestaan. */
const Minuten = z.number().int().min(1, 'Vul minuten in, of laat het leeg').max(43_200, 'Dat is langer dan een maand').nullable();
const Invoer = z.object({
    gerechtId: z.string().uuid(),
    /** De zinnen zoals hij ze op het scherm kreeg. Is het recept intussen veranderd, dan klopt dat niet meer. */
    gezien: z.array(z.string().max(5_000)).min(1).max(200),
    stappen: z.array(z.object({ nr: z.number().int().positive(), tekst: z.string().trim().min(1, 'Een stap kan niet leeg zijn').max(2_000), actiefMin: Minuten, passiefMin: Minuten, tempC: z.number().min(1).max(500, 'Zo heet wordt het niet').nullable() })).min(1, 'Er is geen stap over om te bewaren').max(200),
});

export async function bewaarStappen(input: unknown): Promise<BewaarUitkomst> {
    const parsed = Invoer.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Deze stappen konden niet gelezen worden.' };
    const { supabase, orgId } = await toonbankLid();
    if (!orgId) return { error: 'Je bent niet ingelogd.' };
    const { gerechtId, gezien, stappen } = parsed.data;
    const mislukt = (waar: string, e: unknown) => { console.error(`[stappen] ${waar}:`, e instanceof Error ? e.message : e); return { error: 'Bewaren lukte niet. Er is niets veranderd. Probeer het nog eens.' }; };

    let voorstel;
    try { voorstel = (await laadVoorstellen(supabase, orgId, [gerechtId])).get(gerechtId); } catch (e) { return mislukt('voorstel lezen', e); }
    if (!voorstel) return { error: 'Dit gerecht bestaat niet meer.' };
    if (voorstel.status === 'heeft') return { error: 'Bij dit gerecht staan al stappen. Er is niets veranderd.' };
    const eigen = new Map<number, GelezenStap>(voorstel.stappen.map((s) => [s.nr, s]));
    if (voorstel.stappen.length !== gezien.length || voorstel.stappen.some((s, i) => s.tekst !== gezien[i]) || stappen.some((s) => !eigen.has(s.nr)) || new Set(stappen.map((s) => s.nr)).size !== stappen.length) {
        return { error: 'De bereiding is intussen veranderd. Ververs de pagina en kijk hem opnieuw na.' };
    }

    const over = [...stappen].sort((a, b) => a.nr - b.nr);
    const rijen = over.map((s, i) => {
        const was = eigen.get(s.nr)!, zelfde = s.tekst === was.tekst;
        const bewerking = zelfde ? was.bewerking : bewerkingVan(s.tekst);
        return {
            organization_id: orgId, gerecht_id: gerechtId, step_order: i + 1, tekst: s.tekst, prep_group: was.bouwsteen,
            actie: bewerking, bewerking_code: bewerking, duur_actief_min: s.actiefMin, duur_passief_min: s.passiefMin, temp_doel_c: s.tempC,
            toezicht_nodig: zelfde ? was.toezicht : toezichtUitKeuze(s.tekst), plaats: 'thuis', bron: 'tekst',
            duur_bron: s.actiefMin !== was.actiefMin || s.passiefMin !== was.passiefMin ? 'handmatig' : 'geschat',
            /* De tabel vult hier anders zelf 3 dagen in; houdbaarheid komt nooit uit een tekst. */
            houdbaarheid_na_dagen: null,
        };
    });
    const { data, error } = await supabase.from('recipe_steps').insert(rijen).select('id, step_order');
    if (error || !data?.length) return mislukt('stappen bewaren', error ?? 'niets teruggekregen');
    const ids = new Map(data.map((r) => [r.step_order as number, r.id as string]));

    /* Twee keer tegelijk bewaard? Dan blijft het eerste staan; dubbele stappen worden dubbele taken. */
    const { data: alles, error: telFout } = await supabase.from('recipe_steps').select('id, created_at').eq('organization_id', orgId).eq('gerecht_id', gerechtId);
    if (telFout) console.error('[stappen] nakijken op dubbel:', telFout.message);
    const weg = teVeel<string, { id: string; created_at: string }>(alles ?? []);
    if (weg.length) {
        const { error: wegFout } = await supabase.from('recipe_steps').delete().eq('organization_id', orgId).eq('gerecht_id', gerechtId).in('id', weg);
        if (wegFout) return { error: 'Er werd net ook op een andere plek bewaard. De stappen staan er nu misschien dubbel. Ververs de pagina en kijk wat er staat.' };
        if (weg.includes(data[0].id as string)) return { error: 'Er werd net ook op een andere plek bewaard. Ververs de pagina en kijk wat er staat.' };
    }

    let koppelFout = false;
    for (const [i, s] of over.entries()) {
        const was = eigen.get(s.nr)!;
        if (was.na == null) continue;
        /* Is de stap ervoor weggehaald, dan hangt hij aan de laatste die overbleef in hetzelfde deel. */
        const ervoor = over.slice(0, i).findLastIndex((x) => eigen.get(x.nr)!.bouwsteen === was.bouwsteen);
        if (ervoor < 0) continue;
        const { error: e } = await supabase.from('recipe_steps').update({ hangt_af_van_stap_id: ids.get(ervoor + 1) }).eq('id', ids.get(i + 1)!).eq('organization_id', orgId);
        if (e) { console.error('[stappen] volgorde leggen:', e.message); koppelFout = true; break; }
    }
    revalidatePath('/gerechten/stappen');
    revalidatePath(`/gerechten/${gerechtId}`);
    return { data: { stappen: rijen.length, zonderTijd: rijen.filter((r) => r.duur_actief_min == null && r.duur_passief_min == null).length, let: koppelFout ? 'De stappen staan erin, maar welke stap op welke wacht niet. Ze staan wel op volgorde.' : null } };
}
