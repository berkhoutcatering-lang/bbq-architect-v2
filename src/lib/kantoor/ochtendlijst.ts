/**
 * Ochtendlijst — serverdeel van Lijstmaker en Pusher.
 *
 * maakOchtendlijsten: om 07:00 per organisatie één lijst (kantoor_lijsten is
 * uniek op organisatie + datum: draait de taak twee keer, dan blijft het één
 * lijst en één melding).
 *
 * kies: jouw A, B of C vastleggen en uitvoeren wat erbij hoort (zie gevolgVan).
 */
import { lijstkeurder } from './hotel/reviewers';
import type { SupabaseClient } from '@supabase/supabase-js';
import { amsterdamDatum } from '@/lib/souschef/tijd';
import { laadHerinneringen } from '@/lib/mail/herinnering';
import { afzenderVan, gevolgVan, lijstMelding, maakLijst, waaromLeeg, type WachtendeKetting } from './lijstmaker';
import { afzenderOmTeOnthouden } from './poortwachter';
import { magPushen, pushNaarOrg, type Verstuurder } from './pusher';
import { laadModi, modusVan, standVan } from './schaduw';

const KOLOMMEN = 'id, organization_id, soort, titel, modus, akkoord_niveau, plan, created_at';

/** Wat op jou wacht, met de stand die nu geldt (niet die van toen de ketting begon). */
export async function laadWachtend(sb: SupabaseClient, orgId: string): Promise<WachtendeKetting[]> {
    const [modi, { data, error }] = await Promise.all([laadModi(sb), sb.from('kantoor_ketens').select(KOLOMMEN)
        .eq('organization_id', orgId).eq('status', 'wacht_op_jou').order('created_at').limit(200)]);
    if (error) throw new Error(`wachtende kettingen lezen: ${error.message}`);
    return ((data ?? []) as WachtendeKetting[]).map((k) => ({ ...k, modus: standVan(modi, k) }));
}

export interface LijstUitslag { lijsten: number; keuzes: number; doorgeschoven: number; gepusht: number; al_gemaakt: number; mislukt: number; fouten: string[] }

export async function maakOchtendlijsten(sb: SupabaseClient, stuur: Verstuurder | null, nu = new Date()): Promise<LijstUitslag> {
    const datum = amsterdamDatum(nu);
    const uit: LijstUitslag = { lijsten: 0, keuzes: 0, doorgeschoven: 0, gepusht: 0, al_gemaakt: 0, mislukt: 0, fouten: [] };

    /* Ook wie alleen een telefoon aanmeldde: een betalingsherinnering komt door zonder dat er iets te kiezen is. */
    const [ketens, telefoons] = await Promise.all([
        sb.from('kantoor_ketens').select('organization_id').eq('status', 'wacht_op_jou').limit(1000),
        sb.from('kantoor_push_abonnementen').select('organization_id, user_id').limit(1000),
    ]);
    const error = ketens.error ?? telefoons.error;
    if (error) throw new Error(`organisaties lezen: ${error.message}`);
    const orgs = [...new Set([...(ketens.data ?? []), ...(telefoons.data ?? [])].map((r) => r.organization_id as string))];

    for (const orgId of orgs) {
        try {
            /* Eerst lezen, dan pas claimen: hapert het lezen, dan maakt de volgende ronde de lijst alsnog. */
            const wachtend = await laadWachtend(sb, orgId);
            /* De lijst claimen: lukt dat niet (bestaat al), dan alleen nog de melding als die er niet uit is. */
            const { data: claim, error: e1 } = await sb.from('kantoor_lijsten')
                .upsert({ organization_id: orgId, datum }, { onConflict: 'organization_id,datum', ignoreDuplicates: true })
                .select('organization_id');
            if (e1) throw new Error(e1.message);

            if ((claim ?? []).length > 0) {
                const eerst = maakLijst(wachtend);
                /* Lijstkeurder (software): wat hij afkeurt gaat terug en schuift door; de rest gaat gewoon om 07:00. */
                const keur = lijstkeurder({ keuzes: eerst.keuzes, kettingen: new Map(wachtend.map((k) => [k.id, k])) });
                const lijst = keur.goed ? eerst : maakLijst(wachtend.filter((k) => !keur.terug.includes(k.id)));
                if (!keur.goed) {
                    lijst.doorgeschoven.push(...keur.terug);
                    uit.fouten.push(...keur.punten.map((p) => `Lijstkeurder: ${p}`));
                }
                if (lijst.keuzes.length > 0) {
                    const { error: e2 } = await sb.from('kantoor_keuzes').insert(lijst.keuzes.map((k) => ({ organization_id: orgId, datum, ...k })));
                    if (e2) throw new Error(e2.message);
                }
                await sb.from('kantoor_lijsten').update({ aantal: lijst.keuzes.length, doorgeschoven: lijst.doorgeschoven.length })
                    .eq('organization_id', orgId).eq('datum', datum);
                uit.lijsten++;
                uit.keuzes += lijst.keuzes.length;
                uit.doorgeschoven += lijst.doorgeschoven.length;
            } else {
                uit.al_gemaakt++;
            }

            const { data: stand } = await sb.from('kantoor_lijsten').select('gepusht_at, aantal, doorgeschoven')
                .eq('organization_id', orgId).eq('datum', datum).maybeSingle();
            if (!stand || stand.gepusht_at || !stuur || !magPushen(nu)) continue;
            /* Alleen melden wat nu nog echt op jou wacht: niet wat al gekozen is of intussen op schaduw staat. */
            const open = new Set(wachtend.filter((k) => k.modus === 'echt').map((k) => k.id));
            const { data: keuzes } = await sb.from('kantoor_keuzes').select('keten_id, positie, vraag, opties, gekozen')
                .eq('organization_id', orgId).eq('datum', datum).order('positie');
            const lijst = {
                keuzes: (keuzes ?? []).filter((k) => !k.gekozen && open.has(k.keten_id as string)) as never,
                doorgeschoven: Array.from({ length: Number(stand.doorgeschoven) || 0 }, () => ''),
                schaduw: [],
            };
            /* Per persoon: een herinnering staat in iemands eigen mail en gaat alleen naar zijn eigen telefoons. */
            let verstuurd = 0;
            for (const wie of new Set((telefoons.data ?? []).filter((t) => t.organization_id === orgId).map((t) => (t.user_id as string | null) ?? undefined))) {
                const herinneringen = wie ? await laadHerinneringen(sb, orgId, wie).catch((e) => {
                    uit.fouten.push(e instanceof Error ? e.message : String(e));
                    return [];
                }) : [];
                const melding = lijstMelding(lijst, herinneringen.reduce((n, h) => n + h.aantal, 0));
                if (melding) verstuurd += (await pushNaarOrg(sb, orgId, { ...melding, url: '/kantoor/vandaag', tag: `ochtendlijst-${datum}` }, stuur, wie)).verstuurd;
            }
            if (verstuurd > 0) {
                await sb.from('kantoor_lijsten').update({ gepusht_at: new Date().toISOString() }).eq('organization_id', orgId).eq('datum', datum);
                uit.gepusht++;
            }
        } catch (e) {
            uit.mislukt++;
            uit.fouten.push(`${orgId}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    return uit;
}

export async function kies(sb: SupabaseClient, orgId: string, keuzeId: string, letter: 'A' | 'B' | 'C'): Promise<{ ok: true; ketting: string } | { ok: false; fout: string }> {
    const { data: keuze, error } = await sb.from('kantoor_keuzes').select('id, keten_id, gekozen').eq('id', keuzeId).eq('organization_id', orgId).maybeSingle();
    if (error || !keuze) return { ok: false, fout: 'Keuze niet gevonden' };
    const { data: ketting, error: e2 } = await sb.from('kantoor_ketens').select(KOLOMMEN).eq('id', keuze.keten_id).eq('organization_id', orgId).maybeSingle();
    if (e2 || !ketting) return { ok: false, fout: 'Ketting niet gevonden' };
    const k = ketting as WachtendeKetting;
    if (standVan(await laadModi(sb), k) !== 'echt') return { ok: false, fout: 'Dit staat nu op schaduw. Er is niets veranderd.' };
    const gevolg = gevolgVan(k, letter);

    if (gevolg.afzender) {
        const afzender = afzenderOmTeOnthouden(typeof k.plan?.van_email === 'string' ? k.plan.van_email : null);
        if (afzender) {
            const { error: e3 } = await sb.from('kantoor_afzenders').upsert(
                { organization_id: orgId, afzender, ketting: gevolg.afzender.ketting, bron_keten_id: k.id },
                { onConflict: 'organization_id,afzender' },
            );
            if (e3) return { ok: false, fout: `Afzender onthouden lukte niet: ${e3.message}` };
        }
    }
    if (gevolg.ketting !== 'blijft') {
        const { error: e4 } = await sb.from('kantoor_ketens')
            .update({ status: gevolg.ketting, plan: { ...k.plan, keuze: letter, gekozen_at: new Date().toISOString() }, updated_at: new Date().toISOString() })
            .eq('id', k.id);
        if (e4) return { ok: false, fout: e4.message };
    }
    /* Er lag misschien meer van dezelfde afzender: dat is met dit ene ja of nee ook beantwoord. */
    const afzender = letter === 'C' ? null : afzenderVan(k);
    if (afzender) {
        const zelfde = (await laadWachtend(sb, orgId)).filter((w) => w.id !== k.id && w.modus === 'echt' && afzenderVan(w) === afzender);
        for (const w of zelfde) {
            const { error: e6 } = await sb.from('kantoor_ketens').update({ status: gevolg.ketting, plan: { ...w.plan, keuze: letter, gekozen_via: k.id, gekozen_at: new Date().toISOString() }, updated_at: new Date().toISOString() })
                .eq('id', w.id).eq('status', 'wacht_op_jou');
            if (e6) return { ok: false, fout: e6.message };
        }
    }
    const { error: e5 } = await sb.from('kantoor_keuzes').update({ gekozen: letter, gekozen_at: new Date().toISOString() }).eq('id', keuzeId);
    if (e5) return { ok: false, fout: e5.message };
    return { ok: true, ketting: gevolg.ketting };
}

/** Alles voor "waarom is mijn lijstje leeg?": de stand van onbekende mail, wat er wacht en of de post is nagekeken. */
export async function laadLeeg(sb: SupabaseClient, wachtend: readonly WachtendeKetting[], gemaakt: boolean, nu = new Date()): Promise<{ aan: boolean; zin: string }> {
    const [modi, ronde] = await Promise.all([
        laadModi(sb),
        sb.from('cron_runs').select('gestart_at, gelukt').eq('taak', 'kantoor-receptie')
            .gte('gestart_at', new Date(nu.getTime() - 26 * 3_600_000).toISOString()).order('gestart_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    const aan = modusVan(modi, 'twijfel') === 'echt';
    const twijfel = wachtend.filter((k) => k.soort === 'twijfel');
    const fout = ronde.error ? 'het logboek is nu niet te lezen.' : !ronde.data ? 'de ronde van vannacht draaide niet.' : ronde.data.gelukt ? null : 'de ronde van vannacht gaf een fout.';
    return { aan, zin: waaromLeeg({ gemaakt, aan, proef: twijfel.filter((k) => k.modus !== 'echt').length, wacht: wachtend.filter((k) => k.modus === 'echt').length, fout }) };
}
