/**
 * Op welke dag is er echt verkocht, en staat er nog een kassadag open van eerder?
 *
 * `bedrijfsdag` op een bon is de datum waaronder de kassa die dag geopend is. Wordt een
 * dag niet afgesloten, of 's avonds meteen weer geopend, dan komt de verkoop van de
 * volgende dag onder de vorige datum. De btw en de week- en maandtotalen blijven op
 * `bedrijfsdag` staan; alleen wat per dag getoond wordt, gebruikt de echte dag.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

const DAG_MS = 86_400_000;
/** Tot dit uur hoort een verkoop bij de avond ervoor. */
const NACHT_TOT = 5;
/** Zo lang na het openen zet de database bonnen nog onder die kassadag (private.toonbank_bedrijfsdag). */
const TELT_MEE_MS = 36 * 3_600_000;
const delen = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const voluit = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

/** De dag waarop er verkocht is (JJJJ-MM-DD, Nederlandse tijd); vóór 05:00 is dat de avond ervoor. */
export function verkoopdag(moment: Date): string {
    const [dag, uur] = delen.format(moment).split(' ');
    return Number(uur) < NACHT_TOT ? new Date(Date.parse(`${dag}T12:00:00Z`) - DAG_MS).toISOString().slice(0, 10) : dag;
}

/** De echte verkoopdag van een bon; zonder (leesbare) tijd de kassadag. */
export function dagVanBon(b: { bedrijfsdag: string; gebeurd_at?: string | null }): string {
    const t = b.gebeurd_at ? Date.parse(b.gebeurd_at) : NaN;
    return Number.isFinite(t) ? verkoopdag(new Date(t)) : b.bedrijfsdag;
}

export interface DagOpening { apparaat_id: string; bedrijfsdag: string | null; geopend: string | null }
export interface DagSluiting { apparaat_id: string; gesloten_at: string | null }
export interface OpenKassadag {
    /** De datum waaronder de kassa nog openstaat. */
    dag: string;
    /** De verkoopdag van nu. */
    nu: string;
    /** Komen nieuwe bonnen nog onder die datum? Na anderhalve dag niet meer. */
    teltMee: boolean;
}

/** Per tablet telt alleen de laatste keer openen. Open = daarna niet meer afgesloten. Van vandaag is gewoon; dan `null`. */
export function openKassadag(openingen: readonly DagOpening[], sluitingen: readonly DagSluiting[], nu: Date): OpenKassadag | null {
    const laatste = new Map<string, { dag: string; t: number }>();
    for (const o of openingen) {
        const t = o.geopend ? Date.parse(o.geopend) : NaN;
        if (!Number.isFinite(t) || !o.bedrijfsdag || !/^\d{4}-\d{2}-\d{2}$/.test(o.bedrijfsdag)) continue;
        if (t > (laatste.get(o.apparaat_id)?.t ?? -Infinity)) laatste.set(o.apparaat_id, { dag: o.bedrijfsdag, t });
    }
    const vandaag = verkoopdag(nu);
    const open = [...laatste].filter(([id, o]) => o.dag < vandaag && !sluitingen.some((s) => s.apparaat_id === id && s.gesloten_at !== null && Date.parse(s.gesloten_at) >= o.t)).map(([, o]) => o);
    if (!open.length) return null;
    const oudste = open.sort((a, b) => a.dag.localeCompare(b.dag))[0];
    return { dag: oudste.dag, nu: vandaag, teltMee: nu.getTime() - oudste.t <= TELT_MEE_MS };
}

const kwartaal = (dag: string) => Math.floor((Number(dag.slice(5, 7)) - 1) / 3);

/** In gewone woorden; ook als het over een jaar- of kwartaalgrens heen gaat. */
export function openKassadagZin(o: OpenKassadag): string {
    const begin = `De kassadag van ${voluit.format(new Date(`${o.dag}T12:00:00Z`))} staat nog open.`;
    if (!o.teltMee) return `${begin} Sluit hem af op de kassa.`;
    const grens = o.dag.slice(0, 4) !== o.nu.slice(0, 4) ? ` Zo komt verkoop uit ${o.nu.slice(0, 4)} nog bij ${o.dag.slice(0, 4)}.`
        : kwartaal(o.dag) !== kwartaal(o.nu) ? ' Zo komt verkoop van dit kwartaal nog bij het vorige.' : '';
    return `${begin} Wat je nu afrekent, telt voor de kassa en de btw nog bij die dag.${grens} Sluit de dag af op de kassa en open hem daarna met de datum van vandaag.`;
}

/** Leest alleen. Lukt het niet, dan gooit hij: "niet gelezen" is niet "alles is afgesloten". */
export async function laadOpenKassadag(sb: SupabaseClient, orgId: string, nu: Date): Promise<OpenKassadag | null> {
    const [open, dicht] = await Promise.all([
        sb.from('toonbank_journaal').select('apparaat_id, apparaat_tijd, dag:payload->>bedrijfsdag, toonbank_apparaten!inner(ingetrokken_at)')
            .eq('organization_id', orgId).eq('soort', 'dag_openen').neq('verwerk_status', 'fout').not('apparaat_tijd', 'is', null)
            .is('toonbank_apparaten.ingetrokken_at', null).order('apparaat_tijd', { ascending: false }).limit(50),
        sb.from('toonbank_dagstaten').select('apparaat_id, gesloten_at').eq('organization_id', orgId).order('gesloten_at', { ascending: false }).limit(100),
    ]);
    const fout = open.error ?? dicht.error;
    if (fout) throw new Error(fout.message);
    const openingen = ((open.data ?? []) as unknown as { apparaat_id: string; apparaat_tijd: string | null; dag: string | null }[])
        .map((r) => ({ apparaat_id: r.apparaat_id, bedrijfsdag: r.dag, geopend: r.apparaat_tijd }));
    return openKassadag(openingen, (dicht.data ?? []) as DagSluiting[], nu);
}
