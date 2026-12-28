/**
 * Gedeelde hulp voor de proeven die een verzonnen levering door de echte knoppen halen (levering.db.test en schap.db.test).
 * Alleen voor de testdatabase op deze computer; zonder TESTDB_ENV is `lokaal` onwaar en slaan de proeven zichzelf over.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Hulp } from '@/lib/kantoor/dossier/levering';

const env = process.env.TESTDB_ENV
    ? Object.fromEntries(readFileSync(process.env.TESTDB_ENV, 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]))
    : {};
const url: string = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const lokaal = /^http:\/\/(127\.0\.0\.1|localhost):\d+/.test(url);
/** Een bestand dat naast ba.env staat. */
export const naastEnv = (naam: string) => JSON.parse(readFileSync(join(dirname(process.env.TESTDB_ENV!), naam), 'utf8'));

/** haal: een eigen verbinding, om er onderweg een storing in te zetten. */
export const alsServer = (haal?: typeof fetch): SupabaseClient => createClient(url, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: haal ? { fetch: haal } : {} });
export function alsGebruiker(id: string, haal?: typeof fetch): SupabaseClient {
    const deel = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');
    const nu = Math.floor(Date.now() / 1000), romp = `${deel({ alg: 'HS256', typ: 'JWT' })}.${deel({ sub: id, role: 'authenticated', aud: 'authenticated', iat: nu, exp: nu + 3600 })}`;
    const Authorization = `Bearer ${romp}.${createHmac('sha256', naastEnv('geheim.json').jwt_secret).update(romp).digest('base64url')}`;
    return createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization }, ...(haal ? { fetch: haal } : {}) } });
}
export const eis = <T>(r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T; };

const eur = (c: number) => (c / 100).toFixed(2).replace('.', ',');
/** totaal: wat er achter de regel staat. Leeg laten: aantal keer prijs. statiegeld: een regel zonder btw. */
export interface Regel { oms: string; aantal: number; prijs: number; totaal?: number; statiegeld?: true }
/** Een verzonnen factuur: de regels op papier, en wat de lezer daarvan zou teruggeven. */
export function factuur(nummer: string, kvk: string, regels: Regel[]) {
    const som = (rs: Regel[]) => rs.reduce((s, r) => s + r.aantal * r.prijs, 0);
    const excl = som(regels), los = som(regels.filter((r) => r.statiegeld)), basis = excl - los, btw = Math.round(basis * 0.21), n = regels.length;
    const tarieven = [{ pct: 21, basis, btw }, ...(los ? [{ pct: 0, basis: los, btw: 0 }] : [])];
    const papier = [[`Factuur ${nummer}`, `KvK ${kvk}`, ...regels.map((r) => `${r.oms} ${r.aantal} ${eur(r.prijs)} ${eur(r.totaal ?? r.aantal * r.prijs)} ${r.statiegeld ? 0 : 21}%`),
        `Totaal excl ${eur(excl)}`, ...tarieven.map((t) => `${t.pct}% ${eur(t.basis)} ${eur(t.btw)}`), `Totaal incl ${eur(excl + btw)}`]];
    const op = (w: string | number, r: number) => ({ w, p: 1, r });
    const antwoord = { blok: 1, kop: { factuurnummer: op(nummer, 1), kvk: op(kvk, 2), totaalExcl: op(excl, n + 3), totaalIncl: op(excl + btw, n + 4 + tarieven.length) }, btw: tarieven.map((t, i) => ({ ...t, p: 1, r: n + 4 + i })),
        regels: regels.map((r, i) => ({ p: 1, r: 3 + i, soort: r.statiegeld ? 'emballage' : 'artikel', oms: r.oms, aantal: r.aantal, prijs: r.prijs, totaal: r.totaal ?? r.aantal * r.prijs, btw: r.statiegeld ? 0 : 21 })) };
    return { papier, antwoord };
}

/** De verzonnen mails van een proef tellen daarna niet meer mee. De lezer kijkt naar hooguit 500 mails: anders komt een volgende proef er na een tijd niet meer aan toe. */
export const ruimMail = async (sb: SupabaseClient, van: string) => { eis(await sb.from('mail_berichten').update({ heeft_bijlage: false }).eq('van_email', van).select('id')); };

/** De factuur komt per mail binnen, met een nagemaakte pdf en een nagemaakt antwoord van de lezer. Er wordt niets opgehaald of betaald. */
export async function factuurmail(sb: SupabaseClient, m: { org: string; eigenaar: string; van: string; nummer: string }, f: ReturnType<typeof factuur>, gelezen: () => void = () => {}): Promise<Hulp> {
    const gmail = `${m.nummer}-${Math.random()}`;
    eis(await sb.from('mail_berichten').insert({ organization_id: m.org, user_id: m.eigenaar, gmail_id: gmail, thread_id: gmail, van_naam: 'Proefhandel', van_email: m.van, onderwerp: `Factuur ${m.nummer}`, ontvangen_at: new Date().toISOString(), heeft_bijlage: true, map: 'facturen' }).select());
    return {
        haalBijlagen: async (x) => (x.gmail_id === gmail ? [{ naam: 'factuur.pdf', mime: 'application/pdf', bytes: Buffer.from(`%PDF-1.7 ${gmail}`) }] : []),
        leesPaginas: async () => f.papier, magLezen: async () => null,
        leesAi: async () => { gelezen(); return { antwoord: JSON.stringify(f.antwoord), kostenCents: 0, afgekapt: false }; },
    };
}
