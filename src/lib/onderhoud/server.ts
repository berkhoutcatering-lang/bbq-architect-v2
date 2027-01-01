/**
 * Onderhoud aan de serverkant: logboek lezen, meldingen maken en de stand voor
 * het scherm en voor de ochtendlijst (chat 2) samenstellen.
 *
 * Alleen met de service-role: cron_runs, onderhoud_meldingen en het log van
 * pg_cron zijn niet voor de browser.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bolletjes, telling, type Bolletje, type Kleur, type Run } from './bolletjes';
import { alleTaken } from './taken';
import { legUit, type LogRegel, type Uitleg } from './foutuitleg';
import { amsterdamDag, perKettingPerDag, pieken, NOODREM_EUR, type KettingDag, type KostenRij, type Piek } from './kosten';
import type { Koppeling } from './koppelingen';
import { bundel, hersteld, type Herstel } from './bundel';
import { alles, type Antwoord } from '@/lib/alles';

export const LOGBOEK_DAGEN = 14;
/** Hooguit zoveel foutuitleggen per onderhoudsrun: een slechte nacht kost zo nooit veel. */
export const MAX_UITLEG_PER_RUN = 3;

export interface Melding {
    id: string;
    soort: 'fout' | 'koppeling' | 'kosten' | 'noodrem';
    sleutel: string;
    taak: string;
    kleur: Kleur;
    status: 'nieuw' | 'bekeken' | 'bouwen' | 'opgelost' | 'door';
    uitleg: Uitleg | null;
    door_tot_eur: number | null;
    issue_url: string | null;
    created_at: string;
    /** Sinds wanneer dezelfde storing openstaat, en hoeveel ochtenden hij al terugkwam. */
    sinds: string;
    keer: number;
}

interface RuwRun { taak: string; gestart_at: string; gelukt: boolean; melding: string | null; http_status: number | null; overgeslagen: string | null }
interface PgRun { jobname: string; start_time: string | null; status: string | null; bericht: string | null }

export interface Logboek {
    runs: (Run & { httpStatus: number | null })[]; logboekSinds: Date | null; pgCronJobs: Set<string>;
    /** Taken zonder één logregel: sinds wanneer het onderhoud ze al kent. */
    gezien: ReadonlyMap<string, Date>;
    /** false: het log van de database zelf was niet te lezen. */
    pgGelezen: boolean;
}

const RUN_KOLOMMEN = 'taak, gestart_at, gelukt, melding, http_status, overgeslagen:uitslag->>overgeslagen';
/** Zoveel laatste regels zijn genoeg voor een bolletje en een foutuitleg. */
const PER_TAAK = 10;

export async function leesLogboek(svc: SupabaseClient, nu = new Date()): Promise<Logboek> {
    const sinds = new Date(nu.getTime() - LOGBOEK_DAGEN * 86_400_000).toISOString();
    const eis = <T,>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(`Logboek lezen: ${r.error.message}`); return r.data as T; };
    const taken = alleTaken().filter((t) => t.bron === 'cron_runs');
    const laatste = async (taak: string, alleenGelukt = false) => {
        const q = svc.from('cron_runs').select(RUN_KOLOMMEN).eq('taak', taak);
        return eis<RuwRun[] | null>(await (alleenGelukt ? q.eq('gelukt', true) : q).order('gestart_at', { ascending: false }).limit(PER_TAAK)) ?? [];
    };
    /* Apart: wat elke paar minuten loopt (dat zou de rest uit beeld duwen) en wat niet elke dag loopt (dat valt buiten de veertien dagen). */
    const apart = taken.filter((t) => t.rooster.startsWith('*') || !/^\S+ \S+ \* \* \*$/.test(t.rooster)).map((t) => t.taak);
    const [dagelijks, los, eerste, pg] = await Promise.all([
        alles<RuwRun>((a, b) => svc.from('cron_runs').select(RUN_KOLOMMEN).gte('gestart_at', sinds).not('taak', 'in', `(${apart.map((t) => `"${t}"`).join(',')})`)
            .order('gestart_at', { ascending: false }).order('id').range(a, b) as unknown as Antwoord<RuwRun>),
        Promise.all(apart.map((t) => laatste(t))),
        svc.from('cron_runs').select('gestart_at').order('gestart_at', { ascending: true }).limit(1).maybeSingle(),
        svc.rpc('logboek_pgcron', { p_dagen: LOGBOEK_DAGEN }),
    ]);
    /* De aanroep op de verkeerde kloktijd (zomer of winter) deed niets: geen run, dus ook geen gelukte. */
    const tweeKlokken = new Set(taken.filter((t) => t.uurNL !== undefined).map((t) => t.taak));
    const echt = (r: RuwRun) => !(r.overgeslagen && tweeKlokken.has(r.taak));
    const rijen = [...eis<RuwRun[]>(dagelijks), ...los.flat()].filter(echt);

    /* Een taak zonder regel in dit venster kan eerder wel gelopen hebben, en een taak die blijft mislukken eerder wel gelukt zijn. */
    const heeft = new Set(rijen.map((r) => r.taak)), gelukt = new Set(rijen.filter((r) => r.gelukt).map((r) => r.taak)), losGelezen = new Set(apart);
    rijen.push(...(await Promise.all(taken.filter((t) => !gelukt.has(t.taak)).map(async ({ taak }) => [
        ...(heeft.has(taak) || losGelezen.has(taak) ? [] : await laatste(taak)), ...(await laatste(taak, true)).slice(0, 1),
    ]))).flat().filter(echt));

    const runs = [...new Map(rijen.map((r) => [`${r.taak} ${r.gestart_at}`, r])).values()]
        .map((r) => ({ taak: r.taak, gestart: r.gestart_at, gelukt: r.gelukt, melding: r.melding, httpStatus: r.http_status }));
    const pgRijen = pg.error ? [] : ((pg.data ?? []) as PgRun[]);
    /* Taken die zelf in cron_runs schrijven (de souschef-bel) niet dubbel tellen: pg_cron
       weet alleen dat hij de aanroep verstuurde, de route zelf weet of het lukte. */
    const viaCronRuns = new Set(taken.map((t) => t.taak));
    /* Heeft zo'n taak nog geen eigen regel (vóór live zetten), dan telt het log van pg_cron wel. */
    const heeftEigenRegels = new Set(runs.map((r) => r.taak));
    for (const p of pgRijen) {
        if (p.start_time && (!viaCronRuns.has(p.jobname) || !heeftEigenRegels.has(p.jobname))) runs.push({ taak: p.jobname, gestart: p.start_time, gelukt: p.status === 'succeeded', melding: p.status === 'succeeded' ? null : (p.bericht ?? p.status), httpStatus: null });
    }

    /* Nog nooit gelopen: kende een eerdere onderhoudsronde hem al, dan is hij niet nieuw, ook niet na een nieuwe versie. */
    const nooit = taken.map((t) => t.taak).filter((t) => !runs.some((r) => r.taak === t));
    const gezien = new Map((await Promise.all(nooit.map(async (taak): Promise<[string, string | undefined]> => {
        const [ronde, melding] = await Promise.all([
            svc.from('cron_runs').select('gestart_at').eq('taak', 'onderhoud').contains('uitslag', { taken: [taak] }).order('gestart_at', { ascending: true }).limit(1).maybeSingle(),
            svc.from('onderhoud_meldingen').select('created_at').eq('sleutel', `fout:${taak}:nooit`).maybeSingle(),
        ]);
        return [taak, [eis<{ gestart_at: string } | null>(ronde)?.gestart_at, eis<{ created_at: string } | null>(melding)?.created_at].filter((d) => d !== undefined).sort()[0]];
    }))).flatMap(([taak, d]) => (d ? [[taak, new Date(d)] as const] : [])));

    const sindsRij = eis<{ gestart_at: string } | null>(eerste);
    return { runs, logboekSinds: sindsRij ? new Date(sindsRij.gestart_at) : null, pgCronJobs: new Set(pgRijen.map((p) => p.jobname).filter((n) => !viaCronRuns.has(n))), gezien, pgGelezen: !pg.error };
}

/** Wanneer deze versie gebouwd is (next.config.mjs). */
const gebouwdOp = (): Date | null => { const d = new Date(process.env.BA_GEBOUWD_OP ?? ''); return Number.isNaN(d.getTime()) ? null : d; };

export function maakBolletjes(l: Logboek, nu = new Date()): Bolletje[] {
    return bolletjes({ gebouwdOp: gebouwdOp(), taken: alleTaken(), runs: l.runs, nu, logboekSinds: l.logboekSinds, pgCronJobs: l.pgCronJobs, gezien: l.gezien, pgOnleesbaar: !l.pgGelezen });
}

/** De laatste uitslag van de Koppelingwachter, uit zijn eigen logregel. */
export async function leesKoppelingen(svc: SupabaseClient): Promise<{ koppelingen: Koppeling[]; op: string | null; /** false: niet te lezen, dan zegt een lege lijst niets. */ gelezen: boolean }> {
    const { data, error } = await svc.from('cron_runs').select('gestart_at, uitslag').eq('taak', 'koppelingwachter').eq('gelukt', true)
        .order('gestart_at', { ascending: false }).limit(1).maybeSingle();
    const rij = data as { gestart_at: string; uitslag: { koppelingen?: Koppeling[] } | null } | null;
    return { koppelingen: rij?.uitslag?.koppelingen ?? [], op: rij?.gestart_at ?? null, gelezen: !error };
}

/** Zonder `orgId` alles samen (het onderhoudsscherm); met `orgId` alleen dat bedrijf. */
export async function leesKosten(svc: SupabaseClient, nu = new Date(), orgId?: string): Promise<{ dagen: KettingDag[]; pieken: Piek[]; vandaagEur: number; /** false: de kosten waren niet te lezen, dan zegt 0 niets. */ gelezen: boolean }> {
    const sinds = new Date(nu.getTime() - 16 * 86_400_000).toISOString();
    const vraag = <T,>(kolommen: string) => alles<T>((a, b) => {
        const q = svc.from('ai_usage').select(kolommen).gte('created_at', sinds);
        return (orgId ? q.eq('organization_id', orgId) : q).order('id').range(a, b) as unknown as Antwoord<T>;
    });
    const { data, error } = await vraag<KostenRij>('ketting, created_at, cost_eur_cents, metadata');
    /* Kolom ketting bestaat nog niet (migratie niet gedraaid): alles als "overig (app)". */
    const oud = error ? await vraag<Omit<KostenRij, 'ketting'>>('created_at, cost_eur_cents, metadata') : null;
    const rijen: KostenRij[] = oud ? oud.data.map((r) => ({ ...r, ketting: null })) : data;
    const dagen = perKettingPerDag(rijen);
    const vandaag = amsterdamDag(nu);
    return { dagen, pieken: pieken(dagen, vandaag), vandaagEur: dagen.filter((d) => d.dag === vandaag).reduce((s, d) => s + d.eur, 0), gelezen: !oud?.error };
}

const OPEN = ['nieuw', 'bekeken', 'bouwen'];
type RuweMelding = Omit<Melding, 'sinds' | 'keer'>;

/** Wat er goed liep, uit het logboek en de laatste controle van de koppelingen. */
export function herstelUit(l: Logboek, k: Awaited<ReturnType<typeof leesKoppelingen>>): Herstel {
    const gelukt = new Map<string, string>();
    for (const r of l.runs) if (r.gelukt && Date.parse(r.gestart) > Date.parse(gelukt.get(r.taak) ?? '1970-01-01')) gelukt.set(r.taak, r.gestart);
    return { gelukt, koppelingen: k.koppelingen, koppelingenOp: k.op };
}

/** Wat nog openstaat; een storing die daarna vanzelf goed ging, hoort daar niet meer bij. `null`: niet te lezen, en dat is iets anders dan niets. */
export async function leesMeldingen(svc: SupabaseClient, herstel: Herstel): Promise<Melding[] | null> {
    const { data, error } = await svc.from('onderhoud_meldingen').select('id, soort, sleutel, taak, kleur, status, uitleg, door_tot_eur, issue_url, created_at')
        .in('status', OPEN).order('created_at', { ascending: false }).limit(1_000);
    return error ? null : bundel(((data ?? []) as RuweMelding[]).filter((m) => !hersteld(m, herstel))).slice(0, 50);
}

/** Storingen die vanzelf over zijn, gaan op opgelost. Dan blijft er op tafel alleen staan wat nu nog stuk is. */
async function sluitHersteld(svc: SupabaseClient, herstel: Herstel): Promise<number> {
    const { data, error } = await svc.from('onderhoud_meldingen').select('id, soort, sleutel, taak, created_at').in('status', OPEN).in('soort', ['fout', 'koppeling']).order('created_at', { ascending: true }).limit(500);
    if (error) throw new Error(error.message);
    const ids = ((data ?? []) as RuweMelding[]).filter((m) => hersteld(m, herstel)).map((m) => m.id);
    if (ids.length === 0) return 0;
    const { error: fout } = await svc.from('onderhoud_meldingen').update({ status: 'opgelost', updated_at: new Date().toISOString() }).in('id', ids).in('status', OPEN);
    if (fout) throw new Error(fout.message);
    return ids.length;
}

/** Organisatie waarop het kantoor zijn eigen AI-kosten boekt. */
export async function kantoorOrg(svc: SupabaseClient): Promise<string | null> {
    if (process.env.KANTOOR_ORG_ID) return process.env.KANTOOR_ORG_ID;
    const { data } = await svc.from('organizations').select('id').order('created_at', { ascending: true }).limit(1).maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
}

/**
 * De onderhoudsrun (cron, elke ochtend vóór het ochtendlijstje):
 * rode bolletjes en rode koppelingen worden een melding (één per fout), kosten-
 * pieken ook. Nieuwe foutmeldingen krijgen een uitleg van Claude, hooguit drie.
 */
export async function draaiOnderhoud(svc: SupabaseClient, nu = new Date(), anthropic: Anthropic | null = process.env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null) {
    const logboek = await leesLogboek(svc, nu);
    const b = maakBolletjes(logboek, nu);
    const koppel = await leesKoppelingen(svc), { koppelingen } = koppel;
    const kosten = await leesKosten(svc, nu);
    const dag = amsterdamDag(nu);
    /* Wat niet te lezen was, is niet nagekeken: dan is deze ronde niet gelukt. */
    const fouten: string[] = [
        ...(koppel.gelezen ? [] : ['de koppelingen waren niet te lezen']), ...(kosten.gelezen ? [] : ['de kosten waren niet te lezen']), ...(logboek.pgGelezen ? [] : ['het logboek van de database was niet te lezen']),
    ];

    const nieuw: { sleutel: string; soort: Melding['soort']; taak: string; kleur: Kleur; uitleg: Uitleg | null }[] = [
        ...b.filter((x) => x.kleur === 'rood').map((x) => ({ sleutel: `fout:${x.taak}:${x.laatsteRun ?? 'nooit'}`, soort: 'fout' as const, taak: x.taak, kleur: 'rood' as const, uitleg: null })),
        ...koppelingen.filter((k) => k.kleur === 'rood').map((k) => ({ sleutel: `koppeling:${k.naam}:${k.wie ?? ''}:${dag}`, soort: 'koppeling' as const, taak: k.naam, kleur: 'rood' as const, uitleg: { oorzaak: k.zin, raakt: `Alles wat ${k.naam} gebruikt.`, voorstel: k.zin, zeker: 'hoog' as const } })),
        ...kosten.pieken.map((p) => ({ sleutel: `kosten:${p.ketting}:${dag}`, soort: 'kosten' as const, taak: p.ketting, kleur: 'oranje' as const, uitleg: { oorzaak: `Ketting "${p.ketting}" kost vandaag € ${p.vandaagEur.toFixed(2)}, normaal € ${p.gemiddeldEur.toFixed(2)} per dag.`, raakt: `Nog niets: bij € ${NOODREM_EUR} op één dag stopt het kantoor vanzelf.`, voorstel: 'Kijk of deze ketting iets herhaalt.', zeker: 'hoog' as const } })),
    ];
    let gemaakt = 0;
    if (nieuw.length > 0) {
        const { data, error } = await svc.from('onderhoud_meldingen').upsert(nieuw.map((n) => ({ ...n, status: 'nieuw' })), { onConflict: 'sleutel', ignoreDuplicates: true }).select('id');
        if (error) fouten.push(`meldingen maken: ${error.message}`);
        gemaakt = data?.length ?? 0;
    }
    const opgelost = await sluitHersteld(svc, herstelUit(logboek, koppel)).catch((e: unknown) => { fouten.push(`storingen sluiten: ${e instanceof Error ? e.message : 'onbekend'}`); return 0; });

    /* Uitleg bij foutmeldingen die er nog geen hebben. */
    let uitgelegd = 0;
    const org = anthropic ? await kantoorOrg(svc) : null;
    if (anthropic && org) {
        const { data: open } = await svc.from('onderhoud_meldingen').select('id, taak').eq('soort', 'fout').is('uitleg', null).eq('status', 'nieuw').limit(MAX_UITLEG_PER_RUN);
        for (const m of (open ?? []) as { id: string; taak: string }[]) {
            const bol = b.find((x) => x.taak === m.taak);
            if (!bol) continue;
            const regels: LogRegel[] = logboek.runs.filter((r) => r.taak === m.taak).slice(0, 10);
            try {
                const uitleg = await legUit(svc, anthropic, org, bol, regels);
                await svc.from('onderhoud_meldingen').update({ uitleg, updated_at: new Date().toISOString() }).eq('id', m.id);
                uitgelegd++;
            } catch (e) {
                fouten.push(`${m.taak}: ${e instanceof Error ? e.message : 'onbekend'}`);
                if (e instanceof Error && e.name === 'NoodremFout') break;
            }
        }
    }
    /* Stap K1: meetregels van de kassa ouder dan 90 dagen worden een telling. Bestaat de functie nog niet
       (migratie 20270106090000), dan is er niets op te ruimen. */
    const opruimen = await svc.rpc('toonbank_meetregels_opruimen', { p_dagen: 90 });
    if (opruimen.error && !['PGRST202', '42883'].includes(String(opruimen.error.code))) fouten.push(`meetregels opruimen: ${opruimen.error.message}`);
    return { ok: fouten.length === 0, bolletjes: telling(b), meldingenNieuw: gemaakt, meldingenOpgelost: opgelost, uitgelegd, mislukt: fouten.length, fouten,
        /* Zo weet een volgende versie welke taken er al waren (zie `gezien`). Een testversie telt niet: die taken bestaan live nog niet. */
        ...(process.env.VERCEL_ENV === 'preview' ? {} : { taken: alleTaken().map((t) => t.taak) }) };
}

/** Voor de ochtendlijst en de pusher (chat 2) en het kantoorscherm (chat 7). */
export interface OnderhoudSamenvatting {
    bolletjes: Record<Kleur, number>;
    rood: { taak: string; reden: string }[];
    koppelingenRood: { naam: string; zin: string }[];
    /** `null` hier en hieronder: niet te lezen. */
    kostenVandaagEur: number | null;
    pieken: Piek[];
    noodrem: boolean | null;
    meldingenOpen: number | null;
    /** Wat niet te lezen was. */
    mist: string[];
}

export async function onderhoudSamenvatting(svc: SupabaseClient, nu = new Date()): Promise<OnderhoudSamenvatting> {
    const [logboek, koppel, kosten] = await Promise.all([leesLogboek(svc, nu), leesKoppelingen(svc), leesKosten(svc, nu)]);
    const meldingen = await leesMeldingen(svc, herstelUit(logboek, koppel));
    const b = maakBolletjes(logboek, nu);
    return {
        bolletjes: telling(b),
        rood: b.filter((x) => x.kleur === 'rood').map((x) => ({ taak: x.taak, reden: x.reden })),
        koppelingenRood: koppel.koppelingen.filter((k) => k.kleur === 'rood').map((k) => ({ naam: k.naam, zin: k.zin })),
        kostenVandaagEur: kosten.gelezen ? kosten.vandaagEur : null,
        pieken: kosten.pieken,
        noodrem: meldingen && meldingen.some((m) => m.soort === 'noodrem' && m.status === 'nieuw'),
        meldingenOpen: meldingen && meldingen.length,
        mist: [koppel.gelezen ? '' : 'de koppelingen', kosten.gelezen ? '' : 'de kosten', meldingen ? '' : 'de meldingen', logboek.pgGelezen ? '' : 'het logboek van de database'].filter(Boolean),
    };
}
