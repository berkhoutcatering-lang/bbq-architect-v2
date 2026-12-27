/**
 * Van mail tot gelezen dossier (POST-01 t/m 06, LEES-02 t/m 08), één ronde.
 *
 * Leest mee en rekent na. Boekt, bestelt, verstuurt en vraagt niets: er komt geen
 * voorraad, geen bon en geen keuze op de lijst. Zie magDraaien voor de aan-knop.
 *
 * Per bestand één ketting 'levering' (kantoor_ketens, alleen de server leest die).
 * Vóór de betaalde aanroep claimt de ronde de inhoud (hash) van het bestand in een
 * eigen rij, bron_type 'kantoor_hash'. Daardoor betaalt een bestand hooguit één
 * keer, ook als het twee keer gemaild is of een ronde wegvalt of dubbel loopt.
 * plan.stap: wacht → lezen → gelezen → geplaatst, of niet_gelezen (kostte niets), of fout.
 * Uitzondering: kwam er geen enkele regel uit, dan leest de ronde het bestand nog één keer (zie herlees).
 * bij_efactuur: de pdf van een factuur die al als e-factuur gelezen is. Die hoeft niet nog eens betaald gelezen te worden.
 * Een fout wordt gemeld en nooit vanzelf opnieuw betaald. Alleen als de AI zeker niets
 * rekende (storing, limiet), geeft de ronde de claim vrij en wacht het stuk op morgen.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isDrankfactuur, type Mailgebeurtenis } from '../poortwachter';
import { laadAfzenders, startKetting } from '../poortwachterServer';
import { laadModi, type Modi } from '../schaduw';
import { isTestwerk } from '../testwerk';
import { bedragStaat, leesDatum, natel, tekstPerPagina, type Lezing, type Natelling } from './lees';
import { herreken, REKEN_VERSIE, vulAan } from './aanvul';
import { magToevoegen, naamOpPapier, voegToe, zoekLeverancier, type Bekend, type LevRij } from './herken';
import { bewaarPost, maakTaken, plaatsPost } from './opslag';
import { heelWoord, keurPlek, normId, plekNaarLezing, type Koppeling } from './plek';
import { bijlagenlijst, isXml, type Bijlage } from './post';
import { leesUbl, xmlTekst } from './ubl';

/** Betaalde lezingen per ronde. */
export const MAX_PER_RONDE = 5;
/** Langer gaat niet naar de AI; zo blijft een lezing onder de vijf cent. */
export const MAX_TEKENS = 40_000;
/** Ruim: de Gmail-koppeling verloopt soms een week. Wat al wacht, telt ook daarna mee. */
const DAGEN = 45;
/** Zo vaak mag een gratis mislukte aanroep opnieuw. */
const MAX_POGINGEN = 5;
const UUR = 3_600_000;

export interface LeveringMail extends Mailgebeurtenis { user_id: string; gmail_id: string; ontvangen_at: string }
export interface Bestand { naam: string; mime: string; /** null: niet op te halen of te groot. */ bytes: Buffer | null; teGroot?: boolean }
export interface Hulp {
    haalBijlagen(m: LeveringMail): Promise<Bestand[]>;
    /** De tekstregels per pagina; null als er geen tekst in de pdf zit. */
    leesPaginas(pdf: Buffer): Promise<string[][] | null>;
    /** null = mag. Anders waarom er nu niet betaald gelezen mag worden. */
    magLezen(orgId: string): Promise<string | null>;
    leesAi(orgId: string, doc: string): Promise<{ antwoord: string; kostenCents: number; afgekapt: boolean } | { fout: string; /** De AI heeft zeker niets gerekend: later opnieuw mag. */ gratis?: boolean }>;
}

/** Alleen tellers en eigen woorden: dit komt in het logboek van de geplande taken. */
export interface LeveringUitslag { mails: number; gelezen: number; sluit: number; niet_gelezen: number; wacht: number; reden_wacht: string | null; /** Kleine plaatjes en losse bestanden die niet bewaard zijn. */ overgeslagen: number; /** Mails waar niets te bewaren viel. */ zonder_stuk: number; /** Facturen die op hun leverancier wachtten en die het kantoor nu zelf herkende. */ herkend: number; /** Al gelezen facturen die na opnieuw narekenen, zonder AI, nu wel kloppen. */ nagerekend: number; /** Facturen zonder regels die nog één keer betaald gelezen zijn. */ herlezen: number; mislukt: number; fouten: string[]; kosten_cents: number }

interface Plan { stap: 'wacht' | 'lezen' | 'gelezen' | 'geplaatst' | 'niet_gelezen' | 'bij_efactuur' | 'fout'; reden?: string; afzender?: string; lezing?: Lezing; natelling?: Natelling; /** null: de aanroep mislukte, misschien is er toch betaald. */ kosten_cents?: number | null; /** Begin van de betaalde aanroep. */ sinds?: string; pogingen?: number; koppeling?: Koppeling; /** De drankleverancier wiens naam op het papier staat. Afwezig: nog niet gekeken. */ op_papier?: string | null; /** Door het kantoor aan de lijst toegevoegd: het nummer van die leverancier. */ toegevoegd?: number; /** Wat Mathijs zelf intikte. Dan rekent de ronde er niet meer overheen. */ verbeterd?: unknown[]; /** Met welke versie van de rekenregels dit is nagerekend. */ reken_versie?: number; /** Voor de tweede en laatste keer betaald gelezen, omdat er de eerste keer geen enkele regel uitkwam. */ herlezen?: string; [k: string]: unknown }
interface Keten { id: string; bron_id: string; plan: Plan; created_at: string }
/** betaald: aanroepen deze ronde, ook de mislukte. stop: na een storing leest deze ronde niet verder. */
interface Ronde { uit: LeveringUitslag; mis: (waar: string, e: unknown) => void; modi: Modi; nu: Date; tijdOp: () => boolean; betaald: number; stop: string | null }

/** De testversie gebruikt de live database en mag daar niets schrijven. En hij staat uit tot Mathijs hem aanzet. */
export function magDraaien(env: Record<string, string | undefined>): boolean {
    return env.VERCEL_ENV === 'production' && env.KANTOOR_LEVERING_LEZEN === 'aan';
}

const melding = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);
function eis<T>(r: { data: unknown; error: { message: string } | null }, wat: string): T {
    if (r.error) throw new Error(`${wat}: ${r.error.message}`);
    return r.data as T;
}

const zoekKetens = async (sb: SupabaseClient, orgId: string, postIds: string[]): Promise<Keten[]> => postIds.length === 0 ? []
    : eis(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').in('bron_id', postIds), 'kettingen lezen');
const zetPlan = async (sb: SupabaseClient, id: string, plan: Plan) => {
    /* Is het stuk geplaatst, dan blijft de stand van de ketting staan: die kan al klaar zijn omdat de levering geboekt is. */
    eis(await sb.from('kantoor_ketens').update({ plan, ...(plan.stap === 'geplaatst' ? {} : { status: plan.stap === 'fout' ? 'fout' : 'schaduw' }), updated_at: new Date().toISOString() }).eq('id', id), 'ketting bewaren');
};

/** bron_id is in de database een uuid: dezelfde inhoud geeft altijd dezelfde. */
const claimId = (orgId: string, hash: string) => createHash('sha256').update(`${orgId}:${hash}`).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-5$3-8$4-$5');

/** Wie dit bestand mag laten lezen: precies één ketting. Geeft terug welke ketting hem heeft. */
async function claim(sb: SupabaseClient, orgId: string, hash: string, ketenId: string, modi: Modi): Promise<{ gelukt: boolean; keten: string; sinds: string }> {
    const bron_id = claimId(orgId, hash);
    const plan = { stap: 'bezet', keten: ketenId };
    const nu = new Date().toISOString();
    if ((await startKetting(sb, { organization_id: orgId, soort: 'levering', bron_type: 'kantoor_hash', bron_id, titel: 'Bestand', status: 'schaduw', plan }, modi)).gestart) return { gelukt: true, keten: ketenId, sinds: nu };
    const er = eis<{ id: string; plan: { stap: string; keten: string }; updated_at: string }>(await sb.from('kantoor_ketens').select('id, plan, updated_at').eq('soort', 'levering').eq('bron_type', 'kantoor_hash').eq('bron_id', bron_id).maybeSingle(), 'claim lezen');
    if (er.plan.stap !== 'vrij') return { gelukt: false, keten: er.plan.keten, sinds: er.updated_at };
    /* Alleen als hij nog steeds vrij is: van twee rondes wint er één. */
    const mijn = eis<{ id: string }[]>(await sb.from('kantoor_ketens').update({ plan, updated_at: nu }).eq('id', er.id).eq('plan->>stap', 'vrij').select('id'), 'claim nemen');
    return { gelukt: mijn.length === 1, keten: ketenId, sinds: nu };
}
async function geefVrij(sb: SupabaseClient, orgId: string, hash: string, ketenId: string) {
    eis(await sb.from('kantoor_ketens').update({ plan: { stap: 'vrij', keten: ketenId }, updated_at: new Date().toISOString() }).eq('soort', 'levering').eq('bron_type', 'kantoor_hash').eq('bron_id', claimId(orgId, hash)), 'claim vrijgeven');
}

const AL_MIS = 'hetzelfde bestand ging eerder mis: niet nog eens betaald';

/**
 * Een stuk dat mislukte nog één keer laten lezen, omdat Mathijs erom vraagt. Het leest hier niet zelf: het stuk
 * gaat terug in de rij voor de volgende ronde. Dan is het weer een betaalde lezing.
 */
export async function leesOpnieuw(sb: SupabaseClient, orgId: string, ketenId: string): Promise<{ ok: true } | { reden: string }> {
    const k = eis<Keten | null>(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('id', ketenId).eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post').maybeSingle(), 'ketting lezen');
    if (k?.plan.stap === 'wacht') return { reden: 'Deze factuur staat al klaar om opnieuw gelezen te worden.' };
    if (k?.plan.stap !== 'fout') return { reden: 'Dit is intussen veranderd. Ververs de lijst.' };
    const post = eis<{ hash: string; bericht_id: string } | null>(await sb.from('kantoor_post').select('hash, bericht_id').eq('id', k.bron_id).eq('organization_id', orgId).maybeSingle(), 'post lezen');
    const mail = post && eis<{ id: string } | null>(await sb.from('mail_berichten').select('id').eq('organization_id', orgId).eq('gmail_id', post.bericht_id.replace(/^gmail:/, '')).limit(1).maybeSingle(), 'mail lezen');
    if (!post || !mail) return { reden: 'De mail met deze factuur is er niet meer. Voer de levering zelf in.' };
    /* Eerst het bestand vrijgeven. Valt het daarna weg, dan staat dit stuk nog op mislukt en kan het gewoon nog eens. */
    const c = eis<{ plan: { keten?: string } } | null>(await sb.from('kantoor_ketens').select('plan').eq('soort', 'levering').eq('bron_type', 'kantoor_hash').eq('bron_id', claimId(orgId, post.hash)).maybeSingle(), 'claim lezen');
    if (c && c.plan.keten !== ketenId) return { reden: 'Hetzelfde bestand wordt al via een andere mail gelezen.' };
    if (c) await geefVrij(sb, orgId, post.hash, ketenId);
    const wachtrij = (x: Keten) => sb.from('kantoor_ketens').update({ plan: { ...x.plan, stap: 'wacht', reden: 'opnieuw lezen', pogingen: 0 }, status: 'schaduw', updated_at: new Date().toISOString() }).eq('id', x.id).eq('plan->>stap', x.plan.stap).select('id');
    const mijn = eis<{ id: string }[]>(await wachtrij(k), 'stuk klaarzetten');
    if (!mijn.length) return { reden: 'Dit is intussen veranderd. Ververs de lijst.' };
    /* Dezelfde factuur, nog eens gemaild: die bleef liggen omdat deze mislukte. Hij neemt straks de lezing over. */
    const zelfde = eis<{ id: string }[]>(await sb.from('kantoor_post').select('id').eq('organization_id', orgId).eq('hash', post.hash), 'post lezen').map((p) => p.id).filter((id) => id !== k.bron_id);
    for (const x of await zoekKetens(sb, orgId, zelfde)) if (x.plan.stap === 'niet_gelezen' && x.plan.reden === AL_MIS) eis(await wachtrij(x), 'kopie klaarzetten');
    return { ok: true };
}

/** De mail staat niet meer in Gmail: wat nog moest, komt niet meer. */
export class MailWeg extends Error { constructor() { super('de mail is niet meer te vinden'); this.name = 'MailWeg'; } }
const geefOp = (sb: SupabaseClient, k: Keten, reden: string) => zetPlan(sb, k.id, { ...k.plan, stap: 'fout', reden, ...(k.plan.stap === 'lezen' ? { kosten_cents: null } : {}) });

/** Mails met een stuk dat nog niet klaar is, hoe oud ook. laat: wat al eens misging sluit achteraan. */
async function openMails(sb: SupabaseClient, mis: Ronde['mis']): Promise<{ mails: LeveringMail[]; laat: Set<string> }> {
    const open = eis<Keten[]>(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('soort', 'levering').eq('bron_type', 'kantoor_post').in('plan->>stap', ['wacht', 'lezen', 'gelezen']).order('created_at', { ascending: true }).limit(100), 'open kettingen lezen');
    if (!open.length) return { mails: [], laat: new Set() };
    const post = new Map(eis<{ id: string; organization_id: string; bericht_id: string }[]>(await sb.from('kantoor_post').select('id, organization_id, bericht_id').in('id', open.map((k) => k.bron_id)), 'post lezen')
        .map((p) => [p.id, `${p.organization_id}|${p.bericht_id.replace(/^gmail:/, '')}`]));
    const sleutel = (m: LeveringMail) => `${m.organization_id}|${m.gmail_id}`;
    const nodig = new Set(post.values());
    const mails = eis<LeveringMail[]>(await sb.from('mail_berichten').select(MAILVELDEN).in('gmail_id', [...nodig].map((x) => x.split('|')[1])), 'mail lezen').filter((m) => nodig.has(sleutel(m)));
    const er = new Set(mails.map(sleutel));
    const laat = new Set<string>();
    for (const k of open) {
        const s = post.get(k.bron_id) ?? '';
        if (k.plan.pogingen) laat.add(s);
        if (er.has(s)) continue;
        /* Zonder mail komt hij nooit meer aan de beurt: één keer melden en afsluiten. */
        await geefOp(sb, k, 'de mail bij dit stuk is weg');
        mis(`stuk ${k.bron_id}`, 'de mail bij dit stuk is weg');
    }
    return { mails, laat: new Set(mails.filter((m) => laat.has(sleutel(m))).map((m) => m.id)) };
}
const MAILVELDEN = 'id, organization_id, user_id, gmail_id, van_naam, van_email, onderwerp, ontvangen_at, map, heeft_bijlage, van_mij';

/** Een nulteken kan niet in de database: dan zou een betaalde lezing verloren gaan. */
const docVan = (paginas: string[][]) => paginas.map((p) => p.join('\n')).join('\f').replaceAll('\0', '');

/** Leest de tekst uit de pdf. Alles wat hier stopt, kost niets. */
async function tekstVan(b: Bestand, leesbaar: boolean, hulp: Hulp): Promise<{ doc: string } | { reden: string }> {
    if (!leesbaar) return { reden: 'het bestand is niet te openen' };
    if (!b.mime.includes('pdf')) return { reden: 'foto of ander bestand: lezen we nog niet' };
    const paginas = await hulp.leesPaginas(b.bytes!);
    if (!paginas || tekstPerPagina(paginas.map((p) => p.join('\n'))).soort !== 'tekst') return { reden: 'geen tekst in de pdf: waarschijnlijk een scan' };
    const doc = docVan(paginas);
    if (doc.length > MAX_TEKENS) return { reden: 'te lang voor een factuur' };
    if (!/\d,\d{2}(?!\d)|\d\.\d{2}(?!\d)/.test(doc)) return { reden: 'geen enkel bedrag in de pdf' };
    return { doc };
}

/** Het antwoord van de AI, gekeurd en nagerekend door de software. */
export function verwerk(doc: string, antwoord: string, afgekapt: boolean): { lezing: Lezing; natelling: Natelling } | null {
    const k = keurPlek(doc, antwoord);
    if (!k.regels.length && !k.afgekeurd.length && Object.values(k.kop).every((v) => v === null)) return null;
    const lezing = vulAan(plekNaarLezing(k, doc), doc);
    const n = natel(lezing);
    if (!afgekapt) return { lezing, natelling: n };
    return { lezing, natelling: { sluit: false, verschilCents: n.sluit === false ? n.verschilCents : 0, waar: ['het antwoord van de AI is afgekapt', ...(n.sluit === false ? n.waar : [])] } };
}

export async function draaiLevering(sb: SupabaseClient, hulp: Hulp, opties: { nu?: Date; tijdOp?: () => boolean } = {}): Promise<LeveringUitslag> {
    const nu = opties.nu ?? new Date();
    const uit: LeveringUitslag = { mails: 0, gelezen: 0, sluit: 0, niet_gelezen: 0, wacht: 0, reden_wacht: null, overgeslagen: 0, zonder_stuk: 0, herkend: 0, nagerekend: 0, herlezen: 0, mislukt: 0, fouten: [], kosten_cents: 0 };
    const ronde: Ronde = { uit, nu, modi: await laadModi(sb), tijdOp: opties.tijdOp ?? (() => false), betaald: 0, stop: null, mis: (waar, e) => { uit.mislukt++; uit.fouten.push(`${waar}: ${melding(e)}`); } };

    await oudeEfacturen(sb).catch((e) => ronde.mis('e-facturen heropenen', e));
    const vers = eis<LeveringMail[]>(await sb.from('mail_berichten').select(MAILVELDEN)
        .eq('map', 'facturen').eq('heeft_bijlage', true).gte('ontvangen_at', new Date(nu.getTime() - DAGEN * 24 * UUR).toISOString())
        .order('ontvangen_at', { ascending: true }).limit(500), 'mail lezen');
    /* Een factuur van een drankleverancier belandt soms in een andere map ("Verkoopfactuur" bij de vragen). Die mag niet stil wegvallen. */
    const elders = eis<LeveringMail[]>(await sb.from('mail_berichten').select(MAILVELDEN)
        .in('map', ['vragen', 'overig']).eq('heeft_bijlage', true).gte('ontvangen_at', new Date(nu.getTime() - DAGEN * 24 * UUR).toISOString())
        .order('ontvangen_at', { ascending: false }).limit(500), 'mail buiten de facturen lezen').filter((m) => heetFactuur(m.onderwerp));
    /* Wat al wacht gaat altijd mee, ook als de mail intussen verplaatst of ouder is. */
    const { mails: open, laat } = await openMails(sb, ronde.mis);
    const bekend = new Set(open.map((m) => m.id));
    const rijen = [...open, ...[...vers, ...elders].filter((m) => !bekend.has(m.id) && !isTestwerk(m.onderwerp))].sort((a, b) => Number(laat.has(a.id)) - Number(laat.has(b.id)) || Date.parse(a.ontvangen_at) - Date.parse(b.ontvangen_at));
    for (const orgId of new Set(rijen.map((m) => m.organization_id).filter((o): o is string => Boolean(o)))) {
        const afzenders = await laadAfzenders(sb, orgId);
        const mails = rijen.filter((m) => m.organization_id === orgId && (bekend.has(m.id) || isDrankfactuur({ ...m, map: 'facturen' }, afzenders)));
        uit.mails += mails.length;
        for (const m of mails) {
            try { await eenMail(sb, hulp, orgId, m, ronde); }
            catch (e) { ronde.mis(`mail ${m.id}`, e); }
        }
    }
    await opnieuwNarekenen(sb, hulp, ronde).catch((e) => ronde.mis('opnieuw narekenen', e));
    await wachtendeDossiers(sb, hulp, ronde).catch((e) => ronde.mis('leverancier zoeken', e));
    return uit;
}

/** E-facturen van voor deze lezer staan als niet gelezen. Zet ze één keer terug in de wachtrij; lezen kost niets. */
const OUDE_REDEN = 'e-factuur: lezen we nog niet';
async function oudeEfacturen(sb: SupabaseClient) {
    const oud = eis<Keten[]>(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('soort', 'levering').eq('bron_type', 'kantoor_post').eq('plan->>stap', 'niet_gelezen').limit(200), 'e-facturen zoeken');
    for (const k of oud) if (k.plan.reden === OUDE_REDEN) await zetPlan(sb, k.id, { ...k.plan, stap: 'wacht', reden: 'e-factuur: kan nu wel gelezen worden' });
}

/** "Verkoopfactuur 12", niet een herinnering of een gesprek over een openstaande factuur. */
const heetFactuur = (onderwerp: string | null) => /\b(?:verkoop)?factuur(?:nummer)?\b/i.test(onderwerp ?? '') && !/herinnering|aanmaning|openstaand/i.test(onderwerp ?? '');

/** Een mailprogramma noemt een bijlage soms alleen "bestand". De naam zegt dan wat het is. */
function soortVan(b: Bestand): string {
    const m = b.mime.toLowerCase();
    if (m.includes('pdf') || isXml(m) || m.startsWith('image/')) return b.mime;
    if (/\.pdf$/i.test(b.naam)) return 'application/pdf';
    return /\.(xml|ubl)$/i.test(b.naam) ? 'application/xml' : b.mime;
}

async function eenMail(sb: SupabaseClient, hulp: Hulp, orgId: string, m: LeveringMail, ronde: Ronde) {
    const { uit, mis, nu } = ronde;
    const berichtId = `gmail:${m.gmail_id}`;
    const stukken = eis<{ id: string }[]>(await sb.from('kantoor_post').select('id').eq('organization_id', orgId).eq('bericht_id', berichtId), 'post lezen').map((p) => p.id);
    const ketens = await zoekKetens(sb, orgId, stukken);

    for (const k of ketens) {
        /* Al betaald gelezen, maar het plaatsen ging mis: alleen dat nog eens. */
        if (k.plan.stap === 'gelezen') await plaats(sb, orgId, k.bron_id, k.id, k.plan).catch((e) => mis(`stuk ${k.bron_id}`, e));
        /* Een vorige ronde viel weg tijdens het lezen. Misschien is er betaald: melden, niet herhalen. */
        if (k.plan.stap === 'lezen' && nu.getTime() - Date.parse(k.plan.sinds ?? k.created_at) > UUR) {
            await zetPlan(sb, k.id, { ...k.plan, stap: 'fout', reden: WEG, kosten_cents: null });
            mis(`stuk ${k.bron_id}`, WEG);
        }
    }
    /* Heeft elk bewaard stuk een ketting die niet meer wacht, dan is deze mail klaar. */
    const af = ketens.filter((k) => k.plan.stap !== 'wacht');
    if (stukken.length > 0 && af.length >= stukken.length) return;
    if (ronde.tijdOp()) { uit.wacht++; uit.reden_wacht = TIJD_OP; return; }

    const bestanden = await hulp.haalBijlagen(m).catch((e) => { if (e instanceof MailWeg) return null; throw e; });
    if (!bestanden) {
        if (!stukken.length) uit.zonder_stuk++;
        for (const k of ketens.filter((x) => x.plan.stap === 'wacht')) { await geefOp(sb, k, 'de mail staat niet meer in Gmail'); mis(`stuk ${k.bron_id}`, 'de mail staat niet meer in Gmail'); }
        return;
    }
    /* Een poster van 20 MB houdt de factuur ernaast niet tegen. Is er geen andere pdf, dan is het te grote bestand misschien de factuur zelf. */
    const heel = bestanden.filter((b) => b.bytes);
    const teGroot = bestanden.filter((b) => !b.bytes && b.teGroot).length;
    if (heel.length + teGroot < bestanden.length || (teGroot && !heel.some((b) => soortVan(b) === 'application/pdf'))) throw new Error('een bijlage is te groot of niet op te halen');
    if (teGroot) mis(`mail ${m.id}`, `${teGroot} bijlage te groot en niet bewaard, de rest wel`);
    const lijst: (Bijlage & { bestand: Bestand })[] = heel.map((b0) => { const b = { ...b0, mime: soortVan(b0) }; return {
        naam: b.naam, mime: b.mime, grootte: b.bytes!.length, hash: createHash('sha256').update(b.bytes!).digest('hex'),
        leesbaar: !b.mime.includes('pdf') || b.bytes!.subarray(0, 1024).includes('%PDF-'), bestand: b,
    }; });
    /* Eerst alles bewaren, dan pas lezen: een stuk met een ketting betekent dat de hele mail bewaard is. */
    const verdeeld = bijlagenlijst(lijst);
    const echt = verdeeld.bestanden as typeof lijst;
    uit.overgeslagen += verdeeld.overgeslagen.length;
    if (!echt.length) uit.zonder_stuk++;
    const bewaard = await bewaarPost(sb, orgId, { berichtId, kanaal: 'mail', afzender: m.van_email ?? '', onderwerp: m.onderwerp ?? '', aankomst: m.ontvangen_at, bijlagen: lijst }, () => berichtId);

    const gehad = new Set(af.map((k) => k.bron_id));
    /* De e-factuur eerst: sluit die, dan hoeft de pdf ernaast niet betaald gelezen te worden. */
    const volgorde = [...bewaard.entries()].sort(([a], [b]) => Number(isXml(echt[b].mime)) - Number(isXml(echt[a].mime)));
    const efacturen: Lezing[] = [];
    for (const [i, stuk] of volgorde) {
        if (gehad.has(stuk.id)) continue;
        gehad.add(stuk.id);
        try { await eenStuk(sb, hulp, orgId, m, stuk, echt[i], ketens.find((k) => k.bron_id === stuk.id) ?? null, ronde, efacturen); }
        catch (e) { mis(`stuk ${stuk.id}`, e); }
    }
}

const WEG = 'het lezen is halverwege weggevallen';
const TIJD_OP = 'de tijd is op';

async function eenStuk(sb: SupabaseClient, hulp: Hulp, orgId: string, m: LeveringMail, stuk: { id: string; naam: string; leesbaar: boolean }, b: Bijlage & { bestand: Bestand }, wachtend: Keten | null, ronde: Ronde, efacturen: Lezing[]) {
    const { uit } = ronde;
    const basis = { afzender: m.van_naam || m.van_email || 'onbekend', kosten_cents: 0, ...(wachtend?.plan.pogingen ? { pogingen: wachtend.plan.pogingen } : {}) };
    /** De ketting van dit stuk: die er al lag, of een nieuwe. null: een andere ronde is hem net voor. */
    const keten = async (plan: Plan): Promise<string | null> => {
        if (wachtend) {
            /* Alleen als hij nog wacht: een andere ronde kan hem intussen gelezen hebben. */
            const mijn = eis<{ id: string }[]>(await sb.from('kantoor_ketens').update({ plan, updated_at: new Date().toISOString() }).eq('id', wachtend.id).eq('plan->>stap', 'wacht').select('id'), 'ketting bewaren');
            return mijn[0]?.id ?? null;
        }
        return (await startKetting(sb, { organization_id: orgId, soort: 'levering', bron_type: 'kantoor_post', bron_id: stuk.id, titel: `${basis.afzender} · ${stuk.naam}`, status: 'schaduw', plan }, ronde.modi)).id;
    };
    const nietGelezen = async (reden: string) => { if (await keten({ ...basis, stap: 'niet_gelezen', reden })) uit.niet_gelezen++; };
    const wacht = async (reden: string) => { if (!(await keten({ ...basis, stap: 'wacht', reden }))) return; uit.wacht++; uit.reden_wacht = reden; };

    if (stuk.leesbaar && isXml(b.mime)) {
        const u = leesUbl(xmlTekst(b.bestand.bytes!));
        if ('reden' in u) return nietGelezen(u.reden);
        const natelling = natel(u.lezing);
        const plan: Plan = { ...basis, op_papier: naamOpPapier(m.van_naam, m.van_email, u.lezing.kop.leverancierNaam ?? ''), stap: 'gelezen', lezing: u.lezing, natelling, reken_versie: REKEN_VERSIE };
        const id = await keten(plan);
        if (natelling.sluit) efacturen.push(u.lezing);
        if (id) await klaar(sb, orgId, stuk.id, id, plan, uit);
        return;
    }
    const t = await tekstVan(b.bestand, stuk.leesbaar, hulp);
    if ('reden' in t) return nietGelezen(t.reden);
    if (efacturen.some((e) => zelfdeFactuur(e, t.doc))) { await keten({ ...basis, stap: 'bij_efactuur', reden: 'gelezen via de e-factuur' }); return; }
    const op_papier = naamOpPapier(m.van_naam, m.van_email, t.doc);

    /* Precies hetzelfde bestand al gelezen (nog eens gemaild)? Dan die lezing, zonder te betalen. */
    const zelfde = eis<{ id: string }[]>(await sb.from('kantoor_post').select('id').eq('organization_id', orgId).eq('hash', b.hash), 'post lezen').map((p) => p.id).filter((id) => id !== stuk.id);
    const kopieen = await zoekKetens(sb, orgId, zelfde);
    const eerder = kopieen.find((k) => k.plan.lezing);
    if (eerder) {
        const plan: Plan = { ...basis, op_papier, stap: 'gelezen', lezing: eerder.plan.lezing, natelling: eerder.plan.natelling, reken_versie: eerder.plan.reken_versie, overgenomen_van: eerder.id };
        const id = await keten(plan);
        if (id) await klaar(sb, orgId, stuk.id, id, plan, uit);
        return;
    }
    if (kopieen.some((k) => k.plan.stap === 'fout')) return nietGelezen(AL_MIS);

    const reden = ronde.stop ?? (ronde.betaald >= MAX_PER_RONDE ? 'genoeg voor deze ronde' : ronde.tijdOp() ? TIJD_OP : await hulp.magLezen(orgId));
    if (reden) return wacht(reden);

    const id = await keten({ ...basis, stap: 'wacht', reden: 'aan de beurt' });
    if (!id) return;
    const c = await claim(sb, orgId, b.hash, id, ronde.modi);
    if (!c.gelukt) {
        /* Een andere ronde leest dit bestand nu. Is dat al lang geleden, dan viel die weg vlak voor of tijdens het lezen. */
        if (c.keten !== id || ronde.nu.getTime() - Date.parse(c.sinds) <= UUR) { uit.wacht++; uit.reden_wacht = 'hetzelfde bestand wordt al gelezen'; return; }
        await zetPlan(sb, id, { ...basis, stap: 'fout', reden: WEG, kosten_cents: null });
        throw new Error(WEG);
    }
    await zetPlan(sb, id, { ...basis, stap: 'lezen', kosten_cents: null, sinds: ronde.nu.toISOString() });
    ronde.betaald++;
    const a = await hulp.leesAi(orgId, t.doc).catch((e) => ({ fout: melding(e), gratis: false }));
    if ('fout' in a) {
        ronde.stop = 'de AI doet het nu niet';
        const pogingen = (wachtend?.plan.pogingen ?? 0) + 1;
        const weer = a.gratis === true && pogingen < MAX_POGINGEN;
        await zetPlan(sb, id, { ...basis, stap: weer ? 'wacht' : 'fout', reden: a.fout, pogingen, kosten_cents: a.gratis ? 0 : null });
        if (weer) await geefVrij(sb, orgId, b.hash, id);
        throw new Error(a.fout);
    }
    uit.kosten_cents += a.kostenCents;
    let r: ReturnType<typeof verwerk> = null;
    try { r = verwerk(t.doc, a.antwoord, a.afgekapt); } catch { /* Een antwoord in een vreemde vorm: hetzelfde als onbruikbaar. */ }
    if (!r) {
        const waarom = 'het antwoord van de AI is niet te gebruiken';
        await zetPlan(sb, id, { ...basis, stap: 'fout', reden: waarom, kosten_cents: a.kostenCents });
        throw new Error(waarom);
    }
    const plan: Plan = { ...basis, op_papier, stap: 'gelezen', ...r, reken_versie: REKEN_VERSIE, kosten_cents: a.kostenCents };
    await zetPlan(sb, id, plan);
    await klaar(sb, orgId, stuk.id, id, plan, uit);
}

/** Het factuurnummer én het totaal met btw van de e-factuur staan allebei op de pdf. */
const zelfdeFactuur = (e: Lezing, doc: string) => {
    const { factuurnummer: nr, totaalInclCents: c } = e.kop;
    return Boolean(nr) && c != null && heelWoord(doc, nr!) && doc.split(/[\n\f]/).some((t) => bedragStaat(t, c));
};

async function klaar(sb: SupabaseClient, orgId: string, postId: string, id: string, plan: Plan, uit: LeveringUitslag) {
    uit.gelezen++;
    if (plan.natelling?.sluit) uit.sluit++;
    await plaats(sb, orgId, postId, id, plan);
}

async function haalBekend(sb: SupabaseClient, orgId: string): Promise<Bekend> {
    const alle = eis<LevRij[]>(await sb.from('leveranciers').select('id, naam, kvk, btw_nummer, iban, archived_at').eq('organization_id', orgId), 'leveranciers lezen');
    const eigen = eis<{ kvk?: string; btw?: string; btw_nummer?: string; iban?: string } | null>(
        await sb.from('settings').select('kvk, btw, btw_nummer, iban').eq('organization_id', orgId).limit(1).maybeSingle(), 'instellingen lezen');
    const ketens = eis<Keten[]>(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('organization_id', orgId).eq('soort', 'levering').eq('bron_type', 'kantoor_post')
        .eq('plan->>stap', 'geplaatst').order('created_at', { ascending: false }).limit(500), 'eerdere facturen lezen').reverse();
    const ids = [...new Set(ketens.map((k) => k.plan.dossier_id as string))];
    const van = new Map<string, number>();
    /* In groepjes: honderden codes in één vraag wordt een te lang adres. */
    for (let i = 0; i < ids.length; i += 100) {
        for (const d of eis<{ id: string; leverancier_id: number | null }[]>(await sb.from('kantoor_dossiers').select('id, leverancier_id').eq('organization_id', orgId).in('id', ids.slice(i, i + 100)), 'dossiers lezen')) if (d.leverancier_id) van.set(d.id, d.leverancier_id);
    }
    return {
        alle, eigen: [{ kvk: eigen?.kvk, btw: eigen?.btw, iban: eigen?.iban }, { btw: eigen?.btw_nummer }],
        eerder: ketens.flatMap((k) => { const l = van.get(k.plan.dossier_id as string); return l && k.plan.lezing ? [{ leverancierId: l, kop: k.plan.lezing.kop }] : []; }),
    };
}

/** Van wie deze factuur is: op nummers, en anders zelf toegevoegd als de naam op het papier staat. */
async function herken(sb: SupabaseClient, orgId: string, ketenId: string, plan: Plan): Promise<{ koppeling: Koppeling; plan: Plan }> {
    const kop = plan.lezing!.kop;
    const bekend = await haalBekend(sb, orgId);
    const koppeling = zoekLeverancier(kop, bekend);
    if (koppeling.soort !== 'geen') return { koppeling, plan };
    /* Al toegevoegd, maar het koppelen erna ging mis: geen tweede keer toevoegen. */
    let l = bekend.alle.find((x) => x.id === plan.toegevoegd && !x.archived_at) ?? null;
    if (!l && magToevoegen(plan.op_papier, kop, bekend)) {
        l = await voegToe(sb, orgId, plan.op_papier);
        if (l) { plan = { ...plan, toegevoegd: l.id }; await zetPlan(sb, ketenId, plan); }
    }
    return { koppeling: l ? { soort: 'gekoppeld', id: String(l.id), naam: l.naam, via: 'papier' } : koppeling, plan };
}

/** Zet het gelezen stuk in zijn dossier. Is niet zeker van wie het is, dan wacht het dossier op Mathijs. */
async function plaats(sb: SupabaseClient, orgId: string, postId: string, ketenId: string, plan0: Plan) {
    const { koppeling: k, plan } = await herken(sb, orgId, ketenId, plan0);
    const d = await plaatsPost(sb, orgId, postId, { leverancierId: k.soort === 'gekoppeld' ? Number(k.id) : null, factuurnummer: plan.lezing!.kop.factuurnummer, gelezen: plan.afzender ?? null, datum: leesDatum(plan.lezing!.kop.datum) }, plan.lezing!.credit ? 'creditnota' : 'inkoopfactuur');
    await zetPlan(sb, ketenId, { ...plan, stap: 'geplaatst', koppeling: k, dossier_id: d.dossierId, dossier_status: d.status, vraag: d.vraag });
}

/** Facturen die al gelezen zijn maar nog op hun leverancier wachten: elke ronde nog eens proberen, zonder AI. */
async function wachtendeDossiers(sb: SupabaseClient, hulp: Hulp, ronde: Ronde) {
    const dossiers = eis<{ id: string; organization_id: string; soort: string; vraag: string | null }[]>(await sb.from('kantoor_dossiers').select('id, organization_id, soort, vraag').eq('status', 'wacht_op_leverancier').limit(100), 'wachtende dossiers lezen')
        /* Met een vraag erbij kan alleen Mathijs verder: stond deze factuur er al? */
        .filter((d) => !d.vraag);
    if (!dossiers.length) return;
    const op = new Map(dossiers.map((d) => [d.id, d]));
    const ketens = eis<Keten[]>(await sb.from('kantoor_ketens').select('id, bron_id, plan, created_at').eq('soort', 'levering').eq('bron_type', 'kantoor_post').in('plan->>dossier_id', [...op.keys()]).order('created_at', { ascending: true }).limit(100), 'wachtende facturen lezen');
    for (const k of ketens) {
        const d = op.get(k.plan.dossier_id as string);
        if (!d || k.plan.stap !== 'geplaatst' || k.plan.dubbel || !k.plan.lezing) continue;
        op.delete(d.id);
        try {
            let plan = k.plan;
            if (plan.op_papier === undefined && !ronde.tijdOp()) {
                const h = await heropen(sb, hulp, d.organization_id, k.bron_id);
                plan = { ...plan, op_papier: h && naamOpPapier(h.mail.van_naam, h.mail.van_email, h.doc) };
                await zetPlan(sb, k.id, plan);
            }
            const h = await herken(sb, d.organization_id, k.id, plan);
            if (h.koppeling.soort !== 'gekoppeld') {
                /* Blijft een vraag, maar misschien met een nieuwe waarschuwing: een ander rekeningnummer dan op de vorige factuur. */
                if (h.koppeling.soort !== plan.koppeling?.soort) await zetPlan(sb, k.id, { ...h.plan, koppeling: h.koppeling });
                continue;
            }
            const r = await sb.rpc('kantoor_dossier_leverancier', { p_org: d.organization_id, p_dossier_id: d.id, p_leverancier_id: Number(h.koppeling.id) });
            /* Intussen door Mathijs zelf beantwoord: zijn keuze blijft staan. */
            if (r.error?.code === '22023') continue;
            const uit = eis<{ ok: boolean; vraag?: string }>(r, 'leverancier koppelen');
            await zetPlan(sb, k.id, { ...h.plan, koppeling: h.koppeling });
            ronde.uit.herkend++;
            if (uit.ok && d.soort === 'inkoopfactuur') await maakTaken(sb, d.organization_id, d.id);
        } catch (e) { ronde.mis(`stuk ${k.bron_id}`, e); }
    }
}

/** Facturen die niet klopten en met oudere rekenregels zijn nagerekend: één keer opnieuw, met de factuur uit de mail en zonder AI. */
async function opnieuwNarekenen(sb: SupabaseClient, hulp: Hulp, ronde: Ronde) {
    const ketens = eis<(Keten & { organization_id: string })[]>(await sb.from('kantoor_ketens').select('id, organization_id, bron_id, plan, created_at').eq('soort', 'levering').eq('bron_type', 'kantoor_post')
        .eq('plan->>stap', 'geplaatst').order('created_at', { ascending: false }).limit(200), 'gelezen facturen lezen');
    for (const k of ketens) {
        if (!k.plan.lezing || k.plan.dubbel || k.plan.verbeterd || k.plan.lezing.herkomst === 'ubl' || k.plan.natelling?.sluit !== false || k.plan.reken_versie === REKEN_VERSIE) continue;
        /* Van een half antwoord valt niets meer te maken. */
        if (k.plan.natelling.waar.some((w) => w.includes('afgekapt'))) continue;
        if (ronde.tijdOp()) return;
        try {
            /* Zonder regels valt er niets na te rekenen. Dan mag de AI nog één keer kijken. */
            if (!k.plan.lezing.regels.length) { await herlees(sb, hulp, k, ronde); continue; }
            const h = await heropen(sb, hulp, k.organization_id, k.bron_id);
            const r = h && herreken(k.plan.lezing, h.doc);
            /* Alleen een kloppende uitkomst vervangt de oude. Intussen kan Mathijs hebben geantwoord: pas de rij van nu aan. */
            const nu = eis<{ plan: Plan } | null>(await sb.from('kantoor_ketens').select('plan').eq('id', k.id).maybeSingle(), 'ketting lezen')?.plan;
            if (!nu || nu.dubbel || nu.verbeterd) continue;
            await zetPlan(sb, k.id, { ...nu, reken_versie: REKEN_VERSIE, ...(r?.natelling.sluit ? r : {}) });
            if (r?.natelling.sluit) ronde.uit.nagerekend++;
        } catch (e) { ronde.mis(`stuk ${k.bron_id}`, e); }
    }
}

/** Eén keer opnieuw betaald lezen. De oude lezing blijft staan, tenzij de nieuwe regels heeft en over dezelfde factuur gaat. */
async function herlees(sb: SupabaseClient, hulp: Hulp, k: Keten & { organization_id: string }, ronde: Ronde) {
    if (k.plan.herlezen || ronde.stop || ronde.betaald >= MAX_PER_RONDE || await hulp.magLezen(k.organization_id)) return;
    const h = await heropen(sb, hulp, k.organization_id, k.bron_id);
    if (!h || h.doc.length > MAX_TEKENS) { await zetPlan(sb, k.id, { ...k.plan, reken_versie: REKEN_VERSIE }); return; }
    /* Eerst vastleggen, dan pas betalen: van twee rondes wint er één, en valt deze weg, dan betaalt de volgende niet nog eens. */
    const plan: Plan = { ...k.plan, herlezen: ronde.nu.toISOString() };
    const mijn = eis<{ id: string }[]>(await sb.from('kantoor_ketens').update({ plan, updated_at: new Date().toISOString() }).eq('id', k.id).is('plan->>herlezen', null).is('plan->>dubbel', null).is('plan->>verbeterd', null).select('id'), 'opnieuw lezen vastleggen');
    if (!mijn.length) return;
    ronde.betaald++;
    const a = await hulp.leesAi(k.organization_id, h.doc).catch((e) => ({ fout: melding(e), gratis: false }));
    /* Intussen kan Mathijs hebben geantwoord: pas de rij van nu aan. */
    const nu = eis<{ plan: Plan }>(await sb.from('kantoor_ketens').select('plan').eq('id', k.id).maybeSingle(), 'ketting lezen').plan;
    if ('fout' in a) {
        ronde.stop = 'de AI doet het nu niet';
        /* Zeker niets gerekend: dan mag het morgen weer. */
        await zetPlan(sb, k.id, a.gratis ? { ...nu, herlezen: undefined } : { ...nu, kosten_cents: null, reken_versie: REKEN_VERSIE });
        throw new Error(a.fout);
    }
    ronde.uit.herlezen++;
    ronde.uit.kosten_cents += a.kostenCents;
    let r: ReturnType<typeof verwerk> = null;
    try { r = verwerk(h.doc, a.antwoord, a.afgekapt); } catch { /* Een antwoord in een vreemde vorm: de oude lezing blijft. */ }
    const zelfde = r && r.lezing.regels.length > 0 && normId(r.lezing.kop.factuurnummer) === normId(k.plan.lezing!.kop.factuurnummer) && Boolean(r.lezing.credit) === Boolean(k.plan.lezing!.credit);
    await zetPlan(sb, k.id, { ...nu, reken_versie: REKEN_VERSIE, kosten_cents: nu.kosten_cents == null ? null : nu.kosten_cents + a.kostenCents, ...(zelfde && !nu.dubbel && !nu.verbeterd ? r : {}) });
}

/** De factuur nog eens uit de mail halen. Kost niets. null: het stuk is weg. */
async function heropen(sb: SupabaseClient, hulp: Hulp, orgId: string, postId: string): Promise<{ mail: LeveringMail; doc: string } | null> {
    const post = eis<{ bericht_id: string; hash: string } | null>(await sb.from('kantoor_post').select('bericht_id, hash').eq('organization_id', orgId).eq('id', postId).maybeSingle(), 'post lezen');
    if (!post?.bericht_id.startsWith('gmail:')) return null;
    const m = eis<LeveringMail | null>(await sb.from('mail_berichten').select(MAILVELDEN).eq('organization_id', orgId).eq('gmail_id', post.bericht_id.slice(6)).limit(1).maybeSingle(), 'mail lezen');
    if (!m) return null;
    const bestanden = await hulp.haalBijlagen(m).catch((e) => { if (e instanceof MailWeg) return []; throw e; });
    const b = bestanden.find((x) => x.bytes && createHash('sha256').update(x.bytes).digest('hex') === post.hash);
    const paginas = b ? await hulp.leesPaginas(b.bytes!) : null;
    return paginas ? { mail: m, doc: docVan(paginas) } : null;
}
