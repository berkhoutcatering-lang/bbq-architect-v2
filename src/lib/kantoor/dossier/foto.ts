/**
 * Studio (T06): FOTO-01, 02, 04 t/m 07 en 51 t/m 53. Logica en keuring.
 *
 * Er wordt hier geen beeld door AI gemaakt of gevraagd. Verkleinen, snijden en
 * uitrollen is rekenwerk op bestaande pixels. AI tekent of beschrijft geen
 * etiket. De Studio zelf staat in ../studio; dat blijft ongemoeid.
 */
import sharp from 'sharp';
import { geldigeBron } from '../paspoort/vakjes';
import { BLIKKEN, FLESSEN } from '../studio/fotograaf';
import { leesJson, maakOpdracht, type AiOpdracht } from './aitaak';
import type { Bestemming, Bewijs, Uitvoeropdracht } from './uitvoer';

/* ---------- FOTO-01 Beeldbeheerder ---------- */

export interface Archieffoto { beeldId: string; artikelId: string; verpakkingsversie: number; versie: number; status: 'concept' | 'goedgekeurd' | 'afgekeurd' }

export function zoekFoto(archief: Archieffoto[], artikelId: string, verpakkingsversie: number): { soort: 'hergebruik'; foto: Archieffoto } | { soort: 'fototaak'; reden: string } {
    const zelfde = archief.filter((f) => f.artikelId === artikelId);
    const goed = zelfde.filter((f) => f.verpakkingsversie === verpakkingsversie && f.status === 'goedgekeurd').sort((a, b) => b.versie - a.versie)[0];
    if (goed) return { soort: 'hergebruik', foto: goed };
    return { soort: 'fototaak', reden: zelfde.some((f) => f.status === 'goedgekeurd') ? 'er is alleen een foto van een andere verpakkingsversie' : 'er is nog geen goedgekeurde foto' };
}

/* ---------- Meten: helderheid en scherpte ---------- */

export interface Beeldmeting { helderheid: number; scherpte: number }
/** Helderheid 0–255 (gemiddelde) en scherpte (spreiding van de randen), op een vaste breedte zodat foto's vergelijkbaar zijn. */
export async function meetBeeld(foto: Buffer): Promise<Beeldmeting> {
    const { data, info } = await sharp(foto).rotate().removeAlpha().greyscale().resize({ width: 600 }).raw().toBuffer({ resolveWithObject: true });
    const b = info.width, h = info.height;
    let som = 0, lap = 0, lap2 = 0, n = 0;
    for (let i = 0; i < data.length; i++) som += data[i];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < b - 1; x++) {
        const i = y * b + x, l = data[i - 1] + data[i + 1] + data[i - b] + data[i + b] - 4 * data[i];
        lap += l; lap2 += l * l; n++;
    }
    return { helderheid: Math.round(som / data.length), scherpte: Math.round(lap2 / n - (lap / n) ** 2) };
}

/** De grenzen stelt Mathijs vast na de eerste echte foto's. Zonder grens wordt er niet stil goedgekeurd. */
export interface Fotogrenzen { helderheidMin: number; scherpteMin: number }

/* ---------- FOTO-02 Fotograaf (noodpad) ---------- */

export type Opname = { weetIkNiet: true } | { foto: Beeldmeting; etiketHelemaalInBeeld: boolean };
export type Opnameuitslag = { soort: 'origineel'; artikelId: string; verpakkingsversie: number } | { soort: 'nieuwe_foto'; vraag: string } | { soort: 'naar_mathijs'; reden: string };

export function keurOpname(o: Opname, koppel: { artikelId: string; verpakkingsversie: number }, grenzen: Fotogrenzen | null): Opnameuitslag {
    if ('weetIkNiet' in o) return { soort: 'naar_mathijs', reden: 'de medewerker weet het niet' };
    if (!o.etiketHelemaalInBeeld) return { soort: 'nieuwe_foto', vraag: 'Maak een nieuwe foto met het hele etiket in beeld.' };
    if (!grenzen) return { soort: 'naar_mathijs', reden: 'er is nog geen grens voor scherpte en licht' };
    if (o.foto.scherpte < grenzen.scherpteMin) return { soort: 'nieuwe_foto', vraag: 'De foto is niet scherp. Maak een nieuwe.' };
    if (o.foto.helderheid < grenzen.helderheidMin) return { soort: 'nieuwe_foto', vraag: 'De foto is te donker. Maak een nieuwe.' };
    return { soort: 'origineel', ...koppel };
}

/* ---------- FOTO-52 Vormherkenner ---------- */

export interface Basisbeeld { id: string; hoogteMm: number; diameterMm: number }

/**
 * Alleen een vorm waarvan de inhoud precies klopt. Bij 33 cl blik bestaan er
 * twee vormen (gewoon en smal): dan moet de verhouding van de bronfoto het
 * zeggen. Nooit de dichtstbijzijnde vorm pakken.
 */
export function kiesBasisbeeld(v: { verpakking: string | null; inhoudCl: number | null; verhouding?: number | null }): Basisbeeld | { melding: string } {
    if (!v.verpakking || v.inhoudCl === null) return { melding: 'verpakking of inhoud is onbekend' };
    const lijst: Basisbeeld[] = Object.values(v.verpakking === 'blik' ? BLIKKEN : v.verpakking === 'fles' ? FLESSEN : {}).filter((x) => x.cl === v.inhoudCl);
    if (!lijst.length) return { melding: `geen basisbeeld voor ${v.verpakking} ${v.inhoudCl} cl` };
    if (lijst.length === 1) return lijst[0];
    if (!v.verhouding) return { melding: `twee vormen voor ${v.verpakking} ${v.inhoudCl} cl: de verhouding van de bronfoto is nodig` };
    return [...lijst].sort((a, b) => Math.abs(a.hoogteMm / a.diameterMm - v.verhouding!) - Math.abs(b.hoogteMm / b.diameterMm - v.verhouding!))[0];
}

/* ---------- FOTO-04 Fotobewerker ---------- */

export interface Kandidaat { origineelId: string; nr: 1; basisbeeld: string; status: 'concept' }

/** Eén kandidaat naast het origineel. Een tweede poging alleen op opdracht van Mathijs. */
export function maakKandidaat(r: { origineelId: string; meting: Beeldmeting; productRaaktRand: boolean; basisbeeld: Basisbeeld | { melding: string }; grenzen: Fotogrenzen | null; bestaand: Kandidaat | null; opdrachtVanMathijs: boolean }): { soort: 'kandidaat'; kandidaat: Kandidaat; nieuw: boolean } | { soort: 'terug'; naar: 'FOTO-02'; reden: string } | { soort: 'melding'; reden: string } {
    if (r.bestaand && !r.opdrachtVanMathijs) return { soort: 'kandidaat', kandidaat: r.bestaand, nieuw: false };
    if ('melding' in r.basisbeeld) return { soort: 'melding', reden: r.basisbeeld.melding };
    if (!r.grenzen) return { soort: 'melding', reden: 'er is nog geen grens voor scherpte en licht' };
    if (r.meting.helderheid < r.grenzen.helderheidMin) return { soort: 'terug', naar: 'FOTO-02', reden: 'het origineel is te donker' };
    if (r.meting.scherpte < r.grenzen.scherpteMin) return { soort: 'terug', naar: 'FOTO-02', reden: 'het origineel is niet scherp' };
    if (r.productRaaktRand) return { soort: 'terug', naar: 'FOTO-02', reden: 'het product staat niet helemaal op de foto' };
    return { soort: 'kandidaat', nieuw: true, kandidaat: { origineelId: r.origineelId, nr: 1, basisbeeld: r.basisbeeld.id, status: 'concept' } };
}

/* ---------- FOTO-05 Etiketcontroleur ---------- */

export const EERSTE_BIEREN = 10;
/** Een mens kijkt bij twijfel van de Keurmeester en bij de eerste tien bieren. */
export const mensMoetKijken = (r: { twijfelKeurmeester: boolean; alGekeurdeBieren: number }) => r.twijfelKeurmeester || r.alGekeurdeBieren < EERSTE_BIEREN;

export type Etiketbesluit = { status: 'goedgekeurd'; magGebruikt: true } | { status: 'afgekeurd'; magGebruikt: false; hersteltaak: { taakId: 'FOTO-04'; reden: string } } | { status: 'open'; magGebruikt: false; vraag: string };
export function etiketBesluit(keuze: 'akkoord' | 'afkeur' | null, reden: string | null): Etiketbesluit {
    if (keuze === 'akkoord') return { status: 'goedgekeurd', magGebruikt: true };
    if (keuze === 'afkeur') return reden?.trim() ? { status: 'afgekeurd', magGebruikt: false, hersteltaak: { taakId: 'FOTO-04', reden: reden.trim() } } : { status: 'open', magGebruikt: false, vraag: 'Wat klopt er niet?' };
    return { status: 'open', magGebruikt: false, vraag: 'Klopt het etiket met het origineel?' };
}

/* ---------- FOTO-06 Formaatbeheerder ---------- */

/** Kassa en web zoals de Toonbank ze gebruikt (256 en 800 px), sociaal zoals de postmaker (1080 × 1350). */
export const FORMATEN = { web: { b: 800, h: 1200 }, kassa: { b: 256, h: 256 }, sociaal: { b: 1080, h: 1350 } } as const;
export type Formaat = keyof typeof FORMATEN;
export interface Afgeleide { formaat: Formaat; bronBeeldId: string; bronversie: number; breedte: number; hoogte: number; jpg: Buffer }
export interface Kader { x: number; y: number; b: number; h: number }

/** De grootste uitsnede met de goede verhouding waar het hele product in past, zo dicht mogelijk bij het midden. */
export function snijkader(W: number, H: number, doel: { b: number; h: number }, product: Kader): Kader | null {
    const s = Math.min(W / doel.b, H / doel.h), b = Math.floor(doel.b * s), h = Math.floor(doel.h * s);
    if (product.b > b || product.h > h) return null;
    const plek = (max: number, maat: number, p: number, pm: number) => Math.round(Math.min(Math.max((max - maat) / 2, p + pm - maat, 0), p, max - maat));
    return { x: plek(W, b, product.x, product.b), y: plek(H, h, product.y, product.h), b, h };
}

/** Alleen snijden en verkleinen. Past het product niet in een formaat, dan wordt dat gemeld in plaats van afgesneden. */
export async function maakFormaten(beeld: { beeldId: string; versie: number; goedgekeurd: boolean; foto: Buffer; product: Kader }): Promise<{ formaten: Afgeleide[]; meldingen: string[] }> {
    if (!beeld.goedgekeurd) return { formaten: [], meldingen: ['het beeld is nog niet goedgekeurd'] };
    const m = await sharp(beeld.foto).metadata(), formaten: Afgeleide[] = [], meldingen: string[] = [];
    for (const [formaat, doel] of Object.entries(FORMATEN) as [Formaat, { b: number; h: number }][]) {
        const k = snijkader(m.width!, m.height!, doel, beeld.product);
        if (!k) { meldingen.push(`${formaat}: het product past er niet helemaal in`); continue; }
        if (k.b < doel.b) { meldingen.push(`${formaat}: de bron is te klein`); continue; }
        const jpg = await sharp(beeld.foto).extract({ left: k.x, top: k.y, width: k.b, height: k.h }).resize(doel.b, doel.h).jpeg({ quality: 90 }).toBuffer();
        formaten.push({ formaat, bronBeeldId: beeld.beeldId, bronversie: beeld.versie, breedte: doel.b, hoogte: doel.h, jpg });
    }
    return { formaten, meldingen };
}

/* ---------- FOTO-07 Fotokoppelaar ---------- */

export interface Fotokoppeling { artikelId: string; beeldId: string; kanalen: ('web' | 'kassa')[] }
export type Koppelstand = Record<string, { web?: string; kassa?: string }>;

export function magKoppelen(foto: Archieffoto, artikel: { artikelId: string; verpakkingsversie: number }): string | null {
    if (foto.status !== 'goedgekeurd') return 'de foto is niet goedgekeurd';
    if (foto.artikelId !== artikel.artikelId) return 'de foto hoort bij een ander artikel';
    if (foto.verpakkingsversie !== artikel.verpakkingsversie) return `de foto is van verpakkingsversie ${foto.verpakkingsversie}, het artikel is versie ${artikel.verpakkingsversie}`;
    return null;
}

export class Fotoarchief implements Bestemming<Fotokoppeling, Koppelstand> {
    stand: Koppelstand = {};
    private bewijzen = new Map<string, Bewijs<Koppelstand>>();
    zoek(s: string) { return this.bewijzen.get(s) ?? null; }
    lees() { return this.stand; }
    schrijf(o: Uitvoeropdracht<Fotokoppeling>, besluitId: string) {
        const voor = this.stand, w = o.wijziging;
        this.stand = { ...voor, [w.artikelId]: { ...voor[w.artikelId], ...Object.fromEntries(w.kanalen.map((k) => [k, w.beeldId])) } };
        const b = { sleutel: o.sleutel, besluitId, versie: o.versie, voor, na: this.stand };
        this.bewijzen.set(o.sleutel, b);
        return b;
    }
}

/* ---------- FOTO-51 Fotozoeker: opdracht en keuring ---------- */

export interface Zoekvraag { brouwer: string; naam: string; verpakking: string; inhoudCl: number; brouwerSite: string }
export const opdrachtFoto = (z: Zoekvraag): AiOpdracht => maakOpdracht({
    doel: 'zoek één echte foto van precies deze verpakking bij de brouwer', bronnen: [{ id: 'variant', soort: 'bevestigde variant', tekst: `brouwer: ${z.brouwer}\nnaam: ${z.naam}\nverpakking: ${z.verpakking}\ninhoud: ${z.inhoudCl} cl\nsite: ${z.brouwerSite}` }], velden: ['pagina', 'foto', 'verpakking', 'inhoud_cl'],
    vorm: '{"pagina": url, "foto": url, "verpakking": "blik" | "fles", "inhoud_cl": number} | {"pagina": null}', extra: ['Eén zoekronde.', 'Beschrijf of teken het etiket niet.', 'Een andere inhoud of verpakking telt niet: geef dan null.'],
});
export type Fotovondst = { soort: 'bronfoto'; pagina: string; foto: string; datum: string } | { soort: 'niet_gevonden'; reden: string };

const host = (u: string) => new URL(u).hostname.replace(/^www\./, '').toLowerCase();
export function keurFotovondst(z: Zoekvraag, antwoord: string, gezien: string[], datum: string): Fotovondst {
    const niet = (reden: string): Fotovondst => ({ soort: 'niet_gevonden', reden });
    const j = leesJson(antwoord);
    if (!j || typeof j.pagina !== 'string' || typeof j.foto !== 'string') return niet('geen foto gevonden');
    if (!geldigeBron({ url: j.pagina, titel: '' }) || !geldigeBron({ url: j.foto, titel: '' })) return niet('deze link telt niet als bron');
    if (!gezien.includes(j.pagina)) return niet('de pagina is niet echt geopend');
    const a = host(j.pagina), site = host(z.brouwerSite);
    if (a !== site && !a.endsWith(`.${site}`)) return niet('de pagina is niet van de brouwer');
    if (j.verpakking !== z.verpakking) return niet('andere verpakking');
    if (j.inhoud_cl !== z.inhoudCl) return niet('andere inhoud');
    return { soort: 'bronfoto', pagina: j.pagina, foto: j.foto, datum };
}

/* ---------- FOTO-53 Etiketwerker ---------- */

/** Een regel die Mathijs vastzette. Nu bestaat er één soort: een rand eraf snijden. */
export interface Etiketregel { soort: 'rand_eraf'; pct: number; vast: boolean }
export interface Uitgerold { data: Buffer; breedte: number; hoogte: number; toegepast: number; meldingen: string[] }

/**
 * Rolt het etiket van een rond blik of een ronde fles uit. Elke pixel in de
 * uitkomst is een bestaande pixel uit dezelfde rij van de bron: er wordt niets
 * gemengd of bijgetekend. Buiten `zichtbaarGraden` naar elke kant is het
 * etiket te vervormd en wordt het niet meegenomen.
 */
export function rolUit(bron: { data: Buffer; breedte: number; hoogte: number; kanalen: 3 | 4 }, etiket: Kader & { helemaalInBeeld: boolean }, regels: Etiketregel[], zichtbaarGraden = 60): Uitgerold | { stop: string } {
    const { breedte: W, hoogte: H, kanalen: K } = bron;
    if (!etiket.helemaalInBeeld) return { stop: 'een deel van het etiket ontbreekt op de foto' };
    if (etiket.x < 0 || etiket.y < 0 || etiket.x + etiket.b > W || etiket.y + etiket.h > H || etiket.b < 2 || etiket.h < 1) return { stop: 'het etiket valt buiten de foto' };
    const vast = regels.filter((r) => r.vast), meldingen = vast.length ? [] : ['er zijn geen etiketregels vastgezet: alleen uitgerold'];
    const R = etiket.b / 2, cx = etiket.x + R, max = (zichtbaarGraden * Math.PI) / 180;
    const rand = Math.min(0.45, vast.reduce((s, r) => s + r.pct / 100, 0));
    const vol = Math.floor(2 * R * max), dx = Math.round(vol * rand), dy = Math.round(etiket.h * rand);
    const b = vol - 2 * dx, h = etiket.h - 2 * dy;
    const data = Buffer.alloc(b * h * K);
    for (let u = 0; u < b; u++) {
        const hoek = (u + dx + 0.5 - vol / 2) / R;
        const sx = Math.min(etiket.x + etiket.b - 1, Math.max(etiket.x, Math.floor(cx + R * Math.sin(hoek))));
        for (let y = 0; y < h; y++) bron.data.copy(data, (y * b + u) * K, ((etiket.y + dy + y) * W + sx) * K, ((etiket.y + dy + y) * W + sx) * K + K);
    }
    return { data, breedte: b, hoogte: h, toegepast: vast.length, meldingen };
}
