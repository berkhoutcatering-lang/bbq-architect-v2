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
import { afzenderOmTeOnthouden, afzenderSleutels } from './poortwachter';
import { eigenaren, magPushen, pushNaarOrg, type Verstuurder } from './pusher';
import { laadModi, modusVan, onbekendeMailNetAan, standVan } from './schaduw';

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
            /* Per eigenaar: een herinnering staat in iemands eigen mail en gaat alleen naar zijn eigen telefoons. */
            let verstuurd = 0;
            for (const wie of await eigenaren(sb, orgId)) {
                if (!(telefoons.data ?? []).some((t) => t.organization_id === orgId && t.user_id === wie)) continue;
                /* Mail niet te lezen: dat is een mislukte ronde, en de melding zegt het. Zwijgen zou lijken op "er is niets". */
                const herinneringen = await laadHerinneringen(sb, orgId, wie).catch((e) => {
                    uit.mislukt++;
                    uit.fouten.push(e instanceof Error ? e.message : String(e));
                    return null;
                });
                const melding = lijstMelding(lijst, herinneringen && herinneringen.reduce((n, h) => n + h.aantal, 0));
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

/** Hij bedenkt zich. Wat het vorige antwoord onthield gaat weg, en elke vraag die ermee beantwoord was wacht weer. */
async function neemTerug(sb: SupabaseClient, orgId: string, k: WachtendeKetting): Promise<string | null> {
    const { error } = await sb.from('kantoor_afzenders').delete().eq('organization_id', orgId).eq('bron_keten_id', k.id);
    if (error) return error.message;
    const { data, error: e2 } = await sb.from('kantoor_ketens').select('id, plan').eq('organization_id', orgId).in('status', ['klaar', 'afgewezen']).eq('plan->>gekozen_via', k.id);
    if (e2) return e2.message;
    for (const r of [...((data ?? []) as { id: string; plan: Record<string, unknown> }[]), { id: k.id, plan: k.plan }]) {
        const { keuze: _k, gekozen_via: _v, gekozen_at: _a, ...plan } = r.plan;
        const { error: e3 } = await sb.from('kantoor_ketens').update({ status: 'wacht_op_jou', plan, updated_at: new Date().toISOString() }).eq('id', r.id).in('status', ['klaar', 'afgewezen']);
        if (e3) return e3.message;
        if (r.id === k.id) k.plan = plan;
    }
    return null;
}

export async function kies(sb: SupabaseClient, orgId: string, keuzeId: string, letter: 'A' | 'B' | 'C'): Promise<{ ok: true; ketting: string } | { ok: false; fout: string }> {
    const { data: keuze, error } = await sb.from('kantoor_keuzes').select('id, keten_id, gekozen').eq('id', keuzeId).eq('organization_id', orgId).maybeSingle();
    if (error || !keuze) return { ok: false, fout: 'Keuze niet gevonden' };
    const { data: ketting, error: e2 } = await sb.from('kantoor_ketens').select(`${KOLOMMEN}, status`).eq('id', keuze.keten_id).eq('organization_id', orgId).maybeSingle();
    if (e2 || !ketting) return { ok: false, fout: 'Ketting niet gevonden' };
    const k = ketting as WachtendeKetting;
    if (standVan(await laadModi(sb), k) !== 'echt') return { ok: false, fout: 'Dit staat nu op schaduw. Er is niets veranderd.' };
    const gevolg = gevolgVan(k, letter);
    if (['klaar', 'afgewezen'].includes((ketting as { status: string }).status)) {
        const fout = await neemTerug(sb, orgId, k);
        if (fout) return { ok: false, fout: `Je vorige antwoord terugdraaien lukte niet: ${fout}` };
    }

    const adres = typeof k.plan?.van_email === 'string' ? k.plan.van_email : null;
    if (gevolg.afzender) {
        /* Bij nee ook het adres zelf: een aanvraag van een ánder adres bij hetzelfde bedrijf komt dan nog wel langs. */
        const wie = [...new Set([afzenderOmTeOnthouden(adres), gevolg.afzender.ketting === 'negeren' ? afzenderSleutels(adres)[0] : null])].filter((x): x is string => Boolean(x));
        if (wie.length) {
            const { error: e3 } = await sb.from('kantoor_afzenders').upsert(
                wie.map((afzender) => ({ organization_id: orgId, afzender, ketting: gevolg.afzender!.ketting, bron_keten_id: k.id })),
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
        const zelfde = (await laadWachtend(sb, orgId)).filter((w) => w.id !== k.id && w.modus === 'echt' && afzenderVan(w) === afzender
            /* Een aanvraag van iemand anders bij dat bedrijf heeft hij niet gezien. Die blijft een eigen vraag. */
            && !(letter === 'B' && w.plan?.map === 'aanvragen' && String(w.plan?.van_email ?? '').toLowerCase() !== adres?.toLowerCase()));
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
    const [modi, netAan, rondes] = await Promise.all([
        laadModi(sb),
        onbekendeMailNetAan(sb, nu),
        sb.from('cron_runs').select('taak, gestart_at, gelukt, uitslag').in('taak', ['mail-ophalen', 'kantoor-receptie', 'kantoor-lijst'])
            .gte('gestart_at', new Date(nu.getTime() - 26 * 3_600_000).toISOString()).order('gestart_at', { ascending: false }).limit(60),
    ]);
    const aan = modusVan(modi, 'twijfel') === 'echt';
    const twijfel = wachtend.filter((k) => k.soort === 'twijfel');
    type Ronde = { taak: string; gestart_at: string; gelukt: boolean; uitslag: { overgeslagen?: unknown; mislukt?: unknown } | null };
    /* De lijst heeft twee kloktijden, voor zomer en winter; de overgeslagen ronde telt niet. */
    const laatste = (taak: string) => ((rondes.data ?? []) as Ronde[]).find((r) => r.taak === taak && !r.uitslag?.overgeslagen);
    const lijst = laatste('kantoor-lijst');
    const vandaag = lijst && amsterdamDatum(new Date(lijst.gestart_at)) === amsterdamDatum(nu) ? lijst : undefined;
    /* Haperde alleen het ophalen van oude facturen, dan is de nieuwe mail er gewoon (zie naCron in lib/mail/ronde). */
    const alleenOud = (r: Ronde) => r.taak === 'mail-ophalen' && r.uitslag?.mislukt === 0;
    const mis = (taak: string, wat: string) => { const r = laatste(taak); return !r ? `${wat} is vannacht niet gebeurd.` : r.gelukt || alleenOud(r) ? null : `${wat} gaf vannacht een fout.`; };
    const fout = rondes.error ? 'het logboek is nu niet te lezen.'
        : mis('mail-ophalen', 'het ophalen van je mail') ?? mis('kantoor-receptie', 'het nakijken van je mail') ?? (vandaag?.gelukt === false && !gemaakt ? 'het maken van het lijstje gaf een fout.' : null);
    /* Zonder vragen en zonder telefoon komt er geen lijst in de database, maar de ronde is dan wel geweest. */
    return { aan, zin: waaromLeeg({ gemaakt: gemaakt || vandaag?.gelukt === true, aan, netAan, proef: twijfel.filter((k) => k.modus !== 'echt').length, wacht: wachtend.filter((k) => k.modus === 'echt').length, fout }) };
}
