/**
 * Na het ja op "Naar het schap": het prijskaartje, de sitetekst en de foto.
 *
 * Kaartje en sitetekst komen als CONCEPT in kantoor_concepten (sleutel dossier:<id>); er gaat niets naar de printer of
 * de site. Een foto gaat alleen naar het product als Mathijs hem in de fotostraat goedkeurde, als er nog geen foto
 * staat en als het product nog niet op de site staat. Geen AI: alles komt uit vakjes die al klaar zijn.
 *
 * Wat er moet gebeuren leest de code uit het bewijs van kantoor_schap_zet in de database. Nog eens aanroepen is altijd
 * veilig: wat er ligt blijft liggen, wat Mathijs wijzigde, goedkeurde of afkeurde ook. Lukt één stuk niet, dan gaat de
 * rest door en staat dat stuk op 'nog_niet' tot een volgende ronde.
 */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fotoBasis, fotoMaten } from '@/lib/souschef/productfoto';
import { fotoOpslagSchema, KENMERKEN, soortVanType, type Proefkaart } from '@/lib/winkel/productsoorten';
import { BUCKET, bewaarLevering } from '../content/conceptenServer';
import type { KaartBier } from '../content/kaartje';
import type { Bestand, Concept } from '../content/ketting';
import { maakSite } from '../content/makers';
import { ontbreekt, SMAAK_ASSEN, type ContentPaspoort, type Smaakprofiel, type Vak, type VakNaam } from '../content/paspoort';
import type { FotoInhoud } from '../fotostraat/gedeeld';
import { euro } from '../ontvangst/natelling';
import { splitsNaam } from '../paspoort/server';
import type { Vakjes } from '../paspoort/vakjes';
import { uitpakStand } from '../schaduw';

/**
 * klaar: het ligt er. mist: er ontbreekt iets of Mathijs is aan zet; zin zegt wat. nog_niet: het kan, maar het is nog
 * niet gelukt; de volgende ronde probeert het weer. niet_nodig: dit hoeft voor dit product niet.
 */
export type Stukstand = 'klaar' | 'mist' | 'nog_niet' | 'niet_nodig';
export interface Stukregel {
    /** Null bij het printvel: dat hoort bij de hele levering. */
    product_id: string | null;
    naam: string;
    stuk: 'kaartje' | 'site' | 'foto' | 'printvel';
    stand: Stukstand;
    zin: string;
    /** kantoor_concepten.id, en het bestand in de privé-bucket kantoor-concepten (png of pdf). */
    concept_id: string | null;
    bestand_pad: string | null;
    /** Alleen bij site: de conceptpagina is met een voorbeeldlink te bekijken. */
    voorbeeld?: boolean;
}

type Rij = Record<string, unknown>;
interface Zetregel { product_id: string; voor: { prijs_cents: number | null; actief: boolean }; na: { prijs_cents: number | null } }
interface Product {
    id: string; naam: string; type: string; slug: string | null; kenmerken: Rij; goedgekeurd: Record<string, { op?: string } | undefined> | null;
    alcohol_pct: number | string | null; lekker_bij: string | null; winkelprijs_incl_cents: number | null; statiegeld_cents: number | null; btw_pct: number | null;
    foto: unknown; pagina_status: string;
}
interface Conceptrij { id: string; soort: string; product_sleutel: string | null; status: string; inhoud: Rij; bestand_pad: string | null; opmerkingen: unknown }
/** geplaatst: het moment van goedkeuren waarvoor de foto al eens bij het product gezet is. */
interface Fotorij { id: string; inhoud: FotoInhoud & { geplaatst?: string }; bestand_pad: string | null; updated_at: string }
/** nieuw: nieuw in het schap of een andere prijs, dus er hoort een kaartje bij. prijzen: waar Mathijs bij deze levering ja op zei. */
interface Schapproduct { p: Product; nieuw: boolean; prijzen: (number | null)[]; vakjes: Vakjes; foto: Fotorij | null }
interface Stand { producten: Schapproduct[]; concepten: Conceptrij[] }

const PRODUCT = 'id, naam, type, slug, kenmerken, goedgekeurd, alcohol_pct, lekker_bij, winkelprijs_incl_cents, statiegeld_cents, btw_pct, foto, pagina_status';
const CONCEPT = 'id, soort, product_sleutel, status, inhoud, bestand_pad, opmerkingen';
const eis = <T>(r: { data: unknown; error: { message: string } | null }, wat: string): T => { if (r.error) throw new Error(`${wat} lezen: ${r.error.message}`); return (r.data ?? []) as T; };
const opsom = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} en ${x.at(-1)}`);
const leveringSleutel = (dossierId: string) => `dossier:${dossierId}`;

/* ---------- Van wie is een concept ---------- */

const vast = (x: unknown): unknown => (Array.isArray(x) ? x.map(vast) : x && typeof x === 'object'
    ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, vast(v)])) : x);
/** Een vingerafdruk van de inhoud; de volgorde van de velden telt niet mee, want de database verandert die. */
const vinger = ({ gemaakt: _, ...inhoud }: Rij): string => createHash('sha256').update(JSON.stringify(vast(inhoud))).digest('hex').slice(0, 16);
/** Goedgekeurd, afgekeurd of met de hand gewijzigd: dan blijft het kantoor eraf. */
const vanMathijs = (c: Conceptrij) => c.status !== 'concept' || c.inhoud.gemaakt !== vinger(c.inhoud);
const zoek = (s: Pick<Stand, 'concepten'>, soort: string, sleutel: string | null) => s.concepten.find((c) => c.soort === soort && c.product_sleutel === sleutel);

/* ---------- Lezen ---------- */

const leesConcepten = async (sb: SupabaseClient, orgId: string, dossierId: string) =>
    eis<Conceptrij[]>(await sb.from('kantoor_concepten').select(CONCEPT).eq('organization_id', orgId).eq('levering_sleutel', leveringSleutel(dossierId)), 'concepten');

/** Alleen wat kantoor_schap_zet echt gedaan heeft telt, over alle rondes van deze levering. */
async function laad(sb: SupabaseClient, orgId: string, dossierId: string): Promise<Stand> {
    const taken = eis<{ bewijs: { uitgevoerd?: { regels?: Zetregel[] } } | null }[]>(await sb.from('kantoor_opdrachten').select('bewijs')
        .eq('organization_id', orgId).eq('dossier_id', dossierId).eq('taak_id', 'SCHAP-01').in('taakstatus', ['uitgevoerd', 'bevestigd']), 'schap');
    const gezet = taken.flatMap((t) => t.bewijs?.uitgevoerd?.regels ?? []), ids = [...new Set(gezet.map((r) => r.product_id))];
    if (!ids.length) return { producten: [], concepten: [] };
    const [producten, paspoorten, fotos, concepten] = await Promise.all([
        sb.from('winkel_producten').select(PRODUCT).eq('organization_id', orgId).in('id', ids).order('naam'),
        sb.from('product_paspoort').select('product_id, vakjes').eq('organization_id', orgId).in('product_id', ids),
        sb.from('kantoor_concepten').select('id, inhoud, bestand_pad, updated_at').eq('organization_id', orgId).eq('soort', 'foto').eq('status', 'goedgekeurd').in('inhoud->product->>id', ids).order('updated_at', { ascending: false }),
        leesConcepten(sb, orgId, dossierId),
    ]);
    const vakjes = new Map(eis<{ product_id: string; vakjes: Vakjes }[]>(paspoorten, 'paspoorten').map((r) => [r.product_id, r.vakjes]));
    const goed = eis<Fotorij[]>(fotos, 'foto\'s');
    return {
        producten: eis<Product[]>(producten, 'producten').map((p) => {
            const eigen = gezet.filter((r) => r.product_id === p.id);
            return { p, nieuw: eigen.some((r) => !r.voor.actief || r.voor.prijs_cents !== r.na.prijs_cents), prijzen: eigen.map((r) => r.na.prijs_cents), vakjes: vakjes.get(p.id) ?? {}, foto: goed.find((f) => f.inhoud.product.id === p.id) ?? null };
        }),
        concepten,
    };
}

/* ---------- Het paspoort voor de makers ---------- */

const NOEM: Partial<Record<VakNaam, [string, string?]>> = {
    naam: ['de naam'], brouwerij: ['de brouwerij', 'brouwerij'], land: ['het land', 'land'], stijl: ['de bierstijl', 'stijl'], prijsCents: ['de prijs'],
    smaak: ['de smaakstippen', 'smaakprofiel'], alcoholPct: ['het alcoholpercentage', 'alcohol'], inhoudCl: ['de inhoud in cl', 'inhoud_cl'],
    smaaktekst: ['de smaaktekst', 'smaaktekst'], combinatie: ['waar het lekker bij is', 'combinatie'], foto: ['een foto bij het product'],
};
const goedeFoto = (p: Product) => { const f = fotoOpslagSchema.safeParse(p.foto); return f.success ? f.data : null; };

/** Wat klaar is in het paspoort gaat voor, daarna wat er bij het product in de winkel staat. Een proefkaart telt alleen als Mathijs hem goedkeurde. */
function paspoort(p: Product, vakjes: Vakjes): ContentPaspoort {
    const uit = <T>(w: unknown, bron: string | null = null): Vak<T> => (w === null || w === undefined || w === '' ? { waarde: null, status: 'leeg' } : { waarde: w as T, status: 'klaar', bron });
    const vak = <T>(key: string, winkel?: unknown, lees: (w: unknown) => unknown = (w) => w): Vak<T> => {
        const v = vakjes[key]?.status === 'klaar' ? uit<T>(lees(vakjes[key].waarde), vakjes[key].bron?.url) : null;
        return v?.status === 'klaar' ? v : uit<T>(winkel);
    };
    const { brouwerij, naam } = splitsNaam(p), foto = goedeFoto(p), pct = p.alcohol_pct === null ? null : Number(p.alcohol_pct);
    const verpakking = p.kenmerken.verpakking as { soort?: string; cl?: number } | null | undefined;
    const proef = p.goedgekeurd?.proefkaart?.op ? (p.kenmerken.proefkaart as Proefkaart | null) : null;
    const stippen = (w: unknown) => (w && SMAAK_ASSEN.every((as) => Number.isInteger((w as Smaakprofiel)[as])) ? Object.fromEntries(SMAAK_ASSEN.map((as) => [as, (w as Smaakprofiel)[as]])) : null);
    return {
        id: p.id, naam: uit(naam), brouwerij: vak('brouwerij', brouwerij), land: vak('land', proef?.land), stijl: vak('stijl', p.kenmerken.stijl),
        alcoholPct: vak('alcohol', pct), inhoudCl: vak('inhoud_cl', verpakking?.cl), verpakking: vak('verpakking', verpakking?.soort),
        prijsCents: uit(p.winkelprijs_incl_cents), statiegeldCents: uit(p.statiegeld_cents), btwPct: uit(p.btw_pct),
        smaak: vak('smaakprofiel', proef?.palet, stippen), smaaktekst: vak('smaaktekst', proef?.smaak), verhaal: uit(null), sinds: uit(null),
        combinatie: vak('combinatie', p.lekker_bij, (w) => (w as { tekst?: string } | null)?.tekst), cijfer: uit(null),
        foto: uit(foto && { pad: `${foto.basis}-${foto.breedte}.${foto.formaten[0]}` }),
    };
}

/** In gewone woorden wat er mist. Leeg = de maker kan aan de slag. */
function watMist(c: ContentPaspoort, maker: 'kaartje' | 'site', vakjes: Vakjes): string[] {
    return ontbreekt(c, maker).map((v) => {
        const [woord, key] = NOEM[v] ?? [v], vakje = key ? vakjes[key] : undefined;
        if (v === 'smaak' && vakje?.status === 'klaar') return `de smaakstippen voor ${opsom(SMAAK_ASSEN.filter((as) => !Number.isInteger((vakje.waarde as Smaakprofiel | null)?.[as])))}`;
        return vakje?.status === 'concept' ? `${woord} (nog niet door jou goedgekeurd)` : woord;
    });
}

/* ---------- Hoe het ervoor staat ---------- */

const prijsOp = (c: Conceptrij) => Math.round(Number(c.inhoud.prijs) * 100);
const LATER = 'Dat is nog niet gelukt. Het kantoor probeert het de volgende ronde opnieuw.';

/** De prijs kan na deze levering weer veranderd zijn. Dan hoort het kaartje daar en niet hier. */
const prijsGeldt = ({ p, prijzen }: Schapproduct) => p.winkelprijs_incl_cents !== null && prijzen.includes(p.winkelprijs_incl_cents);

function kaartje(x: Schapproduct, c: Conceptrij | undefined): Pick<Stukregel, 'stand' | 'zin'> {
    const { p, vakjes } = x;
    if (c?.status === 'afgekeurd') return { stand: 'mist', zin: 'Dit prijskaartje heb je afgekeurd. Het kantoor maakt geen nieuw.' };
    if (c && prijsOp(c) === p.winkelprijs_incl_cents) {
        const let_op = Array.isArray(c.opmerkingen) && c.opmerkingen.length ? ` Let op: ${c.opmerkingen.join('; ')}.` : '';
        return { stand: 'klaar', zin: (c.status === 'goedgekeurd' ? 'Het prijskaartje is door jou goedgekeurd.' : 'Het prijskaartje ligt klaar om na te kijken.') + let_op };
    }
    const nu = p.winkelprijs_incl_cents === null ? 'er staat nu geen prijs bij het product' : `de prijs is nu ${euro(p.winkelprijs_incl_cents)}`;
    if (c && vanMathijs(c)) return { stand: 'mist', zin: `Op dit prijskaartje staat ${Number.isFinite(prijsOp(c)) ? euro(prijsOp(c)) : 'geen goede prijs'}, maar ${nu}. Je hebt het zelf gewijzigd of goedgekeurd, dus het kantoor past het niet aan. Gebruik het niet.` };
    if (!prijsGeldt(x)) return { stand: 'mist', zin: `Na deze levering is de prijs veranderd: ${nu}. Daarvoor maakt het kantoor hier geen prijskaartje.${c ? ' Gebruik het oude kaartje niet.' : ''}` };
    if (p.type !== 'bier') return { stand: 'mist', zin: 'Het kantoor maakt nu alleen prijskaartjes voor bier. Dit kaartje maak je zelf.' };
    const mist = watMist(paspoort(p, vakjes), 'kaartje', vakjes);
    return mist.length ? { stand: 'mist', zin: `Nog geen prijskaartje${c ? ' met de nieuwe prijs' : ''}. Dit ontbreekt: ${opsom(mist)}.` } : { stand: 'nog_niet', zin: `Het prijskaartje maken: ${LATER}` };
}

function site({ p, vakjes }: Schapproduct, c: Conceptrij | undefined): Pick<Stukregel, 'stand' | 'zin' | 'voorbeeld'> {
    const soort = soortVanType(p.type);
    if (!soort) return { stand: 'niet_nodig', zin: 'Dit soort product heeft geen eigen pagina op de site.' };
    if (p.pagina_status === 'live') return { stand: 'niet_nodig', zin: 'Dit product staat al op de site.' };
    const voorbeeld = Boolean(p.slug) && KENMERKEN[soort].safeParse(p.kenmerken).success;
    const pagina = voorbeeld ? '' : ` De conceptpagina is nog niet te bekijken: vul bij Webshop eerst ${soort === 'bier' ? 'brouwerij, stijl en verpakking' : 'de gegevens van dit product'} in.`;
    const zeg = (stand: Stukstand, zin: string) => ({ stand, zin: zin + pagina, voorbeeld });
    if (c) return c.status === 'afgekeurd' ? zeg('mist', 'Deze sitetekst heb je afgekeurd. Het kantoor maakt geen nieuwe.') : zeg('klaar', c.status === 'goedgekeurd' ? 'De sitetekst is door jou goedgekeurd.' : 'De sitetekst ligt klaar om na te kijken. Hij staat nog niet op de pagina.');
    if (soort !== 'bier') return zeg('mist', 'Het kantoor maakt nu alleen siteteksten voor bier.');
    const mist = watMist(paspoort(p, vakjes), 'site', vakjes);
    return mist.length ? zeg('mist', `Nog geen sitetekst. Dit ontbreekt: ${opsom(mist)}.`) : zeg('nog_niet', `De sitetekst maken: ${LATER}`);
}

function foto({ p, foto: f }: Schapproduct): Pick<Stukregel, 'stand' | 'zin'> {
    if (p.foto) return { stand: 'klaar', zin: 'Er staat een foto bij het product.' };
    if (!f) return { stand: 'mist', zin: 'Nog geen goedgekeurde foto. Maak er een in de fotostraat en keur hem goed.' };
    if (p.pagina_status === 'live') return { stand: 'mist', zin: 'Er is een goedgekeurde foto, maar dit product staat al op de site. Zet de foto er zelf bij via Webshop; dan bepaal jij wanneer klanten hem zien.' };
    if (f.inhoud.geplaatst === f.updated_at) return { stand: 'mist', zin: 'Deze foto stond al bij het product en is daar weggehaald. Het kantoor zet hem niet terug. Keur in de fotostraat een foto goed om er weer een te krijgen.' };
    if (!fotoMaten(f.inhoud.maat.b, f.inhoud.maat.h).length) return { stand: 'mist', zin: 'De goedgekeurde foto is te klein. Maak een scherpere.' };
    return { stand: 'nog_niet', zin: `De goedgekeurde foto bij het product zetten: ${LATER}` };
}

/** De kaartjes die nu op het printvel horen: alleen met de prijs die nu geldt. */
const opVel = (s: Stand) => s.producten.flatMap((x) => { const c = x.nieuw ? zoek(s, 'kaartje', x.p.id) : undefined; return c && kaartje(x, c).stand === 'klaar' ? [c] : []; });
const velInhoud = (kaarten: Conceptrij[]): Rij => ({ aantal: kaarten.length, formaat: '89 × 50 mm, 10 per A4', kaartjes: kaarten.map((c) => ({ product_id: c.product_sleutel, kaartje: vinger(c.inhoud) })) });

function printvel(s: Stand): Stukregel[] {
    const c = zoek(s, 'kaartje', null), kaarten = opVel(s);
    if (!c && !kaarten.length) return [];
    const klopt = c && JSON.stringify(vast(c.inhoud.kaartjes)) === JSON.stringify(vast(velInhoud(kaarten).kaartjes));
    const [stand, zin]: [Stukstand, string] = c?.status === 'afgekeurd' ? ['mist', 'Het printvel heb je afgekeurd. Print de kaartjes los.']
        : klopt ? ['klaar', `Het printvel met ${kaarten.length === 1 ? '1 prijskaartje' : `${kaarten.length} prijskaartjes`} ligt klaar.`]
        : c && (vanMathijs(c) || !kaarten.length) ? ['mist', 'Het printvel klopt niet meer met de prijskaartjes. Gebruik het niet; print de kaartjes los.']
        : ['nog_niet', `Het printvel maken: ${LATER}`];
    return [{ product_id: null, naam: 'Alle prijskaartjes', stuk: 'printvel', stand, zin, concept_id: c?.id ?? null, bestand_pad: stand === 'klaar' ? c?.bestand_pad ?? null : null }];
}

function bekijk(s: Stand): Stukregel[] {
    const regel = (x: Schapproduct, stuk: Stukregel['stuk'], u: Pick<Stukregel, 'stand' | 'zin' | 'voorbeeld'>, c?: Conceptrij): Stukregel =>
        ({ product_id: x.p.id, naam: x.p.naam, stuk, ...u, concept_id: c?.id ?? null, bestand_pad: u.stand === 'klaar' ? c?.bestand_pad ?? null : null });
    return [...s.producten.flatMap((x) => {
        const k = zoek(s, 'kaartje', x.p.id), t = zoek(s, 'site', x.p.id);
        return [...(x.nieuw ? [regel(x, 'kaartje', kaartje(x, k), k), regel(x, 'site', site(x, t), t)] : []), regel(x, 'foto', foto(x))];
    }), ...printvel(s)];
}

/** Voor de kaart: welke stukken van deze levering liggen klaar, welke niet en waarom. Leest alleen. */
export async function leesSchapstukken(sb: SupabaseClient, orgId: string, dossierId: string): Promise<Stukregel[]> {
    return bekijk(await laad(sb, orgId, dossierId));
}

/* ---------- Maken ---------- */

/** In schaduw maakt het kantoor niets, ook niet als het schap eerder in een echt-periode gezet is. */
async function staatOpEcht(sb: SupabaseClient, orgId: string, dossierId: string): Promise<boolean> {
    const geboekt = eis<{ id: string }[]>(await sb.from('voorraad_invoer').select('id').eq('organization_id', orgId).eq('dossier_id', dossierId).eq('status', 'geboekt'), 'levering');
    for (const i of geboekt) if (await uitpakStand(sb, orgId, i.id) === 'echt') return true;
    return false;
}

async function zetFoto(sb: SupabaseClient, orgId: string, p: Product, f: Fotorij): Promise<void> {
    const { maakWebpVersies } = await import('@/lib/souschef/productfotoServer');
    if (!f.bestand_pad?.startsWith(`${orgId}/`)) throw new Error('de foto staat niet in de map van dit bedrijf');
    const { data: blob, error } = await sb.storage.from(BUCKET).download(f.bestand_pad);
    if (error || !blob) throw new Error(`foto ophalen: ${error?.message ?? 'leeg'}`);
    const versies = await maakWebpVersies(Buffer.from(await blob.arrayBuffer()));
    if (!versies.length) throw new Error('de foto is niet te lezen of te klein');
    /* De tijd van het goedkeuren in de naam: een tweede poging schrijft dezelfde bestanden en laat niets slingeren. */
    const basis = fotoBasis(orgId, p.slug, p.naam, Date.parse(f.updated_at)), grootste = versies.at(-1)!;
    for (const v of versies) {
        const { error: e } = await sb.storage.from('winkel-fotos').upload(`${basis}-${v.w}.webp`, v.data, { contentType: 'image/webp', upsert: true });
        if (e) throw new Error(`foto bewaren: ${e.message}`);
    }
    const foto = fotoOpslagSchema.parse({ basis, breedte: grootste.w, hoogte: grootste.h, maten: versies.map(({ w, h }) => ({ w, h })), formaten: ['webp'] });
    /* Kwam er intussen een foto bij of ging het product live, dan blijft het zoals het is. */
    const gezet = eis<unknown[]>(await sb.from('winkel_producten').update({ foto }).eq('id', p.id).eq('organization_id', orgId).is('foto', null).neq('pagina_status', 'live').select('id'), 'foto bij product');
    /* Onthouden, zodat een foto die Mathijs later weghaalt niet elke dag terugkomt. updated_at blijft gelijk: hij keurde niets opnieuw goed. */
    if (gezet.length) eis(await sb.from('kantoor_concepten').update({ inhoud: { ...f.inhoud, geplaatst: f.updated_at } }).eq('id', f.id).eq('organization_id', orgId).eq('updated_at', f.updated_at).select('id'), 'foto');
}

/**
 * Maakt wat er nog niet ligt en geeft daarna de stand, zoals leesSchapstukken. Aanroepen na elke geslaagde
 * kantoor_schap_zet, en in de dagelijkse ronde voor wat bleef liggen. regels: de regels uit het antwoord van
 * kantoor_schap_zet, om alleen die producten te doen; weglaten doet de hele levering.
 */
export async function maakSchapstukken(sb: SupabaseClient, orgId: string, dossierId: string, regels?: { product_id: string }[]): Promise<Stukregel[]> {
    let s = await laad(sb, orgId, dossierId);
    if (!s.producten.length || !(await staatOpEcht(sb, orgId, dossierId))) return bekijk(s);
    const doe = regels && new Set(regels.map((r) => r.product_id));
    const probeer = async (wat: string, maak: () => Promise<unknown>) => { try { await maak(); } catch (e) { console.error(`[schapstukken] ${wat}`, e instanceof Error ? e.message : e); } };
    const mee = () => s.producten.filter((x) => !doe || doe.has(x.p.id));

    /** Alleen als er iets nieuws in staat, en alleen als Mathijs er niet aan zat; dat laatste ook nog eens vlak voor het bewaren. */
    const bewaar = async (soort: 'kaartje' | 'site', sleutel: string | null, titel: string, kaal: Rij, maak: (merk: string) => Promise<Pick<Concept, 'bestanden' | 'opmerkingen'>>) => {
        const merk = vinger(kaal), blijft = (c: Conceptrij | undefined) => c && (vanMathijs(c) || c.inhoud.gemaakt === merk);
        if (blijft(zoek(s, soort, sleutel))) return;
        const stuk = await maak(merk);
        if (blijft(zoek({ concepten: await leesConcepten(sb, orgId, dossierId) }, soort, sleutel))) return;
        await bewaarLevering(sb, { organizationId: orgId, leveringSleutel: leveringSleutel(dossierId) }, { concepten: [{ soort, product_sleutel: sleutel, titel, inhoud: { ...kaal, gemaakt: merk }, ...stuk }], overgeslagen: [], review: [] });
    };
    const png = (naam: string, bytes: Buffer): Bestand => ({ naam, mime: 'image/png', bytes });

    /* Eerst de foto: de sitetekst heeft hem nodig. */
    for (const x of mee()) if (foto(x).stand === 'nog_niet') await probeer(`foto ${x.p.id}`, () => zetFoto(sb, orgId, x.p, x.foto!));
    s = await laad(sb, orgId, dossierId);
    for (const x of mee().filter((y) => y.nieuw && y.p.type === 'bier')) {
        const c = paspoort(x.p, x.vakjes);
        if (prijsGeldt(x) && !ontbreekt(c, 'kaartje').length) await probeer(`kaartje ${x.p.id}`, async () => {
            const { kaartjePng, kaartUitPaspoort, landcode } = await import('../content/kaartje');
            const b = kaartUitPaspoort(c), kaart = { ...b, land: landcode(b.land) };
            await bewaar('kaartje', x.p.id, `Schapkaartje · ${x.p.naam}`, kaart, async (merk) => { const k = kaartjePng(kaart); return { bestanden: [png(`kaartje-${x.p.id}-${merk}.png`, k.png)], opmerkingen: k.meldingen }; });
        });
        if (x.p.pagina_status !== 'live' && !ontbreekt(c, 'site').length) await probeer(`site ${x.p.id}`, () =>
            /* Het adres en de naam zijn die van het product: daar hangt het kassa-artikel aan. */
            bewaar('site', x.p.id, `Sitepagina · ${x.p.naam}`, { ...maakSite(c), slug: x.p.slug, naam: x.p.naam }, async () => ({ bestanden: [], opmerkingen: [] })));
    }
    s = await laad(sb, orgId, dossierId);
    const kaarten = opVel(s);
    if (kaarten.length) await probeer('printvel', () => bewaar('kaartje', null, `Schapkaartjes om te printen (${kaarten.length})`, velInhoud(kaarten), async (merk) => {
        const { kaartjesPdf } = await import('../content/kaartje');
        return { bestanden: [{ naam: `schapkaartjes-${merk}.pdf`, mime: 'application/pdf', bytes: kaartjesPdf(kaarten.map((c) => c.inhoud as unknown as KaartBier)).pdf }], opmerkingen: [] };
    }));
    return bekijk(await laad(sb, orgId, dossierId));
}
