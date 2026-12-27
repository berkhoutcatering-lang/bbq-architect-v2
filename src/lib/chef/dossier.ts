/**
 * Wat er uit de losse regels volgt: cijfers van een partij, open blokkades, de
 * uitslag van een proef en de volgende handeling. Zuivere functies.
 */
import { faseOpbrengst, kostprijs, massabalans, opwarmVerlies, spreiding, zoutSom, type Uitkomst } from './rekenen';
import { CONTROLES, ONDERDELEN, type Afstamming, type Afwijking, type Beoordeling, type Besluit, type Controle, type ControleSoort, type Meting, type Moment, type Onderdeel, type Portie, type Proef, type Run, type Sleutel, type Stand, type Variant, type Versie, type Versieregel, type Voorspelling } from './types';

/** Alleen de laatste stand van elke weging: een verbeterde meting telt niet meer, maar blijft bestaan. */
export function geldig(metingen: Meting[]): Meting[] {
    const verbeterd = new Set(metingen.map((m) => m.herstelt_id).filter(Boolean));
    return metingen.filter((m) => !verbeterd.has(m.id));
}
const nieuwste = <T extends { created_at: string }>(rijen: T[]): T | undefined => rijen.reduce<T | undefined>((a, b) => (!a || b.created_at > a.created_at ? b : a), undefined);

/* ── Partij ──────────────────────────────────────────────────────────────── */

export interface RunCijfers {
    gewicht: (m: Moment) => number | null;
    gaar: Uitkomst; onverklaard: Uitkomst; kosten: ReturnType<typeof kostprijs>;
    opwarmen: { portieId: string; verlies: Uitkomst; vrijVocht: Uitkomst }[];
    invoerSeconden: number | null;
}
export function runCijfers(alle: Meting[], aantalPorties: number): RunCijfers {
    const m = geldig(alle);
    const van = (moment: Moment, portie: string | null = null) => m.find((x) => x.moment === moment && x.portie_id === portie);
    const gewicht = (moment: Moment, portie: string | null = null) => van(moment, portie)?.netto_gram ?? null;
    const getal = (moment: Moment) => van(moment)?.waarde ?? null;
    const porties = [...new Set(m.filter((x) => x.portie_id && ['na_opwarmen', 'uitgelekt', 'voor_opwarmen'].includes(x.moment)).map((x) => x.portie_id!))];
    const tijden = alle.map((x) => x.invoer_seconden).filter((s): s is number => s !== null);
    return {
        gewicht: (moment) => gewicht(moment),
        gaar: faseOpbrengst('gaar', gewicht('rauw_in'), gewicht('gaar')),
        onverklaard: massabalans(gewicht('rauw_in'), [{ naam: 'gaar', gram: gewicht('gaar') }, { naam: 'jus', gram: gewicht('jus') }]),
        kosten: kostprijs({
            grondstofCenten: getal('grondstof'), arbeidCenten: getal('arbeid'), energieCenten: getal('energie'), verpakkingPerStukCenten: getal('verpakking_stuk'),
            gemaakt: getal('gemaakt') ?? (aantalPorties > 0 ? aantalPorties : null), afgekeurd: getal('afgekeurd'),
        }),
        opwarmen: porties.map((id) => ({ portieId: id, ...opwarmVerlies({ inGram: gewicht('voor_opwarmen', id) ?? gewicht('vullen', id), uitGram: gewicht('na_opwarmen', id), uitgelektGram: gewicht('uitgelekt', id) }) })),
        invoerSeconden: tijden.length ? tijden.reduce((a, b) => a + b, 0) : null,
    };
}

/** Eigen gaaropbrengst per productiedag. Oefenpartijen en ingetrokken partijen tellen nooit mee. */
export function eigenOpbrengst(runs: Run[], metingen: Meting[]) {
    return spreiding(runs.filter((r) => !r.is_fictief && r.status !== 'ingetrokken').flatMap((r) => {
        const w = runCijfers(metingen.filter((m) => m.run_id === r.id), 0).gaar.waarde;
        return w === null ? [] : [{ dag: r.dag, waarde: w }];
    }));
}

export interface Keten { porties: Portie[]; afstamming: Afstamming[] }
/** Alles wat met deze partij gemaakt is, en waar het heen ging. Vooruit door de hele keten. */
export function geraakt(runId: string, runs: Run[], porties: Portie[], afstamming: Afstamming[]): { runs: Run[]; porties: Portie[] } {
    const gezien = new Set([runId]);
    const rij = [runId];
    const runVan = new Map(porties.map((p) => [p.id, p.run_id]));
    while (rij.length) {
        const nu = rij.pop()!;
        for (const a of afstamming) {
            const bron = a.van_run_id ?? runVan.get(a.van_portie_id!);
            if (bron === nu && !gezien.has(a.naar_run_id)) { gezien.add(a.naar_run_id); rij.push(a.naar_run_id); }
        }
    }
    return { runs: runs.filter((r) => gezien.has(r.id)), porties: porties.filter((p) => gezien.has(p.run_id)) };
}
/** Waar deze partij rechtstreeks uit komt: bij mengen staan alle ouders erbij. */
export function ouders(runId: string, runs: Run[], porties: Portie[], afstamming: Afstamming[]): { run: Run; gram: number }[] {
    const runVan = new Map(porties.map((p) => [p.id, p.run_id]));
    return afstamming.filter((a) => a.naar_run_id === runId).flatMap((a) => {
        const run = runs.find((r) => r.id === (a.van_run_id ?? runVan.get(a.van_portie_id!)));
        return run ? [{ run, gram: a.gram }] : [];
    });
}

/** Waarom er met deze partijen niet geproefd mag worden: een open melding "kan onveilig zijn" of een ingetrokken partij, ook verder terug in de keten. */
export function waaromDicht(runIds: Iterable<string>, d: Keten & { runs: Run[]; afwijkingen: Afwijking[] }): string | null {
    const eigen = new Set(runIds);
    const raakt = (id: string) => geraakt(id, d.runs, d.porties, d.afstamming).runs.some((r) => eigen.has(r.id));
    const melding = d.afwijkingen.find((a) => a.veiligheid && !a.afgesloten_at && raakt(a.run_id));
    if (melding) return melding.wat;
    const weg = d.runs.find((r) => r.status === 'ingetrokken' && raakt(r.id));
    return weg ? `Partij ${weg.nummer} is ingetrokken: ${weg.ingetrokken_reden ?? 'geen reden bekend'}` : null;
}

/* ── Versie ──────────────────────────────────────────────────────────────── */

export const versieZout = (regels: Versieregel[], eindmassaGram: number | null) =>
    zoutSom(regels.map((r) => ({ naam: r.naam, gram: r.gram, zoutPer100g: r.zout_per_100g })), eindmassaGram);

export interface Blokkade { soort: ControleSoort | 'afwijking'; naam: string; waarom: string; nodig: string; runId?: string }
/** Wat er nog tussen deze versie en de verkoop staat, met alles wat er in het dossier zit. */
export const blokkadesVan = (versie: Versie, d: Keten & { versies: Versie[]; regels: Versieregel[]; controles: Controle[]; afwijkingen: Afwijking[]; runs: Run[] }) => blokkades(versie, d.regels, d.controles, d.afwijkingen, d.runs, d);
/**
 * Een lege lijst is geen vrijgave: die geeft Mathijs.
 * Een melding telt ook als hij op een partij staat die hierin verwerkt is. Mogelijk onveilig telt voor
 * het hele product: een nieuwe versie maken lost een open melding niet op.
 */
export function blokkades(versie: Versie, regels: Versieregel[], controles: Controle[], afwijkingen: Afwijking[], runs: Run[], keten: Keten & { versies: Versie[] } = { versies: [versie], porties: [], afstamming: [] }): Blokkade[] {
    const open: Blokkade[] = CONTROLES.flatMap((c) => {
        const laatste = nieuwste(controles.filter((x) => x.versie_id === versie.id && x.soort === c.id));
        if (laatste?.status === 'goed') return [];
        const ongelezen = c.id === 'allergenen' ? regels.filter((r) => r.versie_id === versie.id && !r.etiket_gelezen).map((r) => r.naam) : [];
        return [{
            soort: c.id, naam: c.naam, nodig: c.nodig,
            waarom: laatste ? `${laatste.status === 'afgekeurd' ? 'Afgekeurd' : 'Ingetrokken'}: ${laatste.onderbouwing}` : ongelezen.length ? `Etiket nog niet gelezen van: ${ongelezen.join(', ')}.` : 'Nog niet nagekeken.',
        }];
    });
    const product = new Set(keten.versies.filter((v) => v.product_id === versie.product_id).map((v) => v.id));
    for (const a of afwijkingen) if (a.blokkeert && !a.afgesloten_at && geraakt(a.run_id, runs, keten.porties, keten.afstamming).runs.some((r) => !r.is_fictief && (r.versie_id === versie.id || (a.veiligheid && product.has(r.versie_id))))) open.push({ soort: 'afwijking', runId: a.run_id, naam: a.veiligheid ? 'Mogelijk onveilig' : 'Open afwijking', waarom: a.wat, nodig: 'Een maatregel en een afsluiting door jou.' });
    // Een ingetrokken partij die hierin verwerkt is telt ook zonder losse melding.
    const eigen = runs.filter((r) => !r.is_fictief && r.status !== 'ingetrokken' && product.has(r.versie_id));
    for (const weg of runs.filter((r) => r.status === 'ingetrokken' && !open.some((o) => o.runId === r.id))) {
        const via = geraakt(weg.id, runs, keten.porties, keten.afstamming).runs;
        if (eigen.some((r) => via.some((x) => x.id === r.id))) open.push({ soort: 'afwijking', runId: weg.id, naam: 'Ingetrokken partij verwerkt', waarom: `Partij ${weg.nummer} is ingetrokken: ${weg.ingetrokken_reden ?? 'geen reden bekend'}`, nodig: 'Trek de partij waar dit in zit ook in.' });
    }
    return open;
}

export const standenNu = (standen: Stand[]): Record<Onderdeel, Stand | null> =>
    Object.fromEntries(ONDERDELEN.map((o) => [o.id, nieuwste(standen.filter((s) => s.onderdeel === o.id)) ?? null])) as Record<Onderdeel, Stand | null>;

export interface Verschil { naam: string; van: string; naar: string }
export function versieVerschil(oud: { versie: Versie; regels: Versieregel[] } | null, nieuw: { versie: Versie; regels: Versieregel[] }): Verschil[] {
    if (!oud) return [];
    const uit: Verschil[] = [];
    const hoeveel = (r?: Versieregel) => (!r ? 'niet erin' : r.gram === null ? 'onbekend' : `${String(r.gram).replace('.', ',')} g`);
    const namen = [...new Set([...oud.regels, ...nieuw.regels].map((r) => r.naam))];
    for (const naam of namen) {
        const a = hoeveel(oud.regels.find((r) => r.naam === naam)), b = hoeveel(nieuw.regels.find((r) => r.naam === naam));
        if (a !== b) uit.push({ naam, van: a, naar: b });
    }
    for (const [k, naam] of [['verpakking', 'Verpakking'], ['route', 'Route'], ['kanaal', 'Verkoop'], ['thuis', 'Thuis']] as const) if ((oud.versie[k] ?? '') !== (nieuw.versie[k] ?? '')) uit.push({ naam, van: oud.versie[k] || 'leeg', naar: nieuw.versie[k] || 'leeg' });
    if (JSON.stringify(oud.versie.stappen) !== JSON.stringify(nieuw.versie.stappen)) uit.push({ naam: 'Werkwijze', van: `${oud.versie.stappen.length} stappen`, naar: `${nieuw.versie.stappen.length} stappen, aangepast` });
    return uit;
}

/* ── Proef ───────────────────────────────────────────────────────────────── */

export interface VariantUitslag { variant: Variant; scores: number[]; midden: number | null; defecten: string[]; nogEenHap: { ja: number; van: number }; voorkeur: number }
export interface ProefUitslag { perVariant: VariantUitslag[]; proevers: number; productiedagen: number; winnaar: Variant | null; herkend: number; geenOordeel: number; voorspeld: { v: Voorspelling; klopt: boolean | null; telt: boolean }[]; lezen: string[] }

const midden = (w: number[]) => { const s = [...w].sort((a, b) => a - b); return s.length === 0 ? null : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

export function proefUitslag(proef: Proef, varianten: Variant[], sleutel: Sleutel[], beoordelingen: Beoordeling[], voorspellingen: Voorspelling[], porties: Portie[], runs: Run[]): ProefUitslag {
    const variantVan = new Map(sleutel.map((s) => [s.portie_id, s.variant_id]));
    /* Eén stem per proever. Een gelijkspel aan de top telt voor niemand. */
    const perProever = new Map<string, Beoordeling[]>();
    for (const b of beoordelingen) { const k = b.proever.trim().toLowerCase(); perProever.set(k, [...(perProever.get(k) ?? []), b]); }
    const stemmen = new Map<string, number>();
    for (const rij of perProever.values()) {
        const met = rij.filter((b) => b.score !== null);
        if (met.length < 2) continue;
        const top = Math.max(...met.map((b) => b.score!));
        const beste = met.filter((b) => b.score === top);
        if (beste.length === 1) { const v = variantVan.get(beste[0].portie_id); if (v) stemmen.set(v, (stemmen.get(v) ?? 0) + 1); }
    }
    const perVariant = varianten.map((variant): VariantUitslag => {
        const b = beoordelingen.filter((x) => variantVan.get(x.portie_id) === variant.id);
        const scores = b.flatMap((x) => (x.score === null ? [] : [x.score]));
        const happen = b.filter((x) => x.tweede_hap !== null);
        return { variant, scores, midden: midden(scores), defecten: b.flatMap((x) => (x.defect ? [x.defect] : [])), nogEenHap: { ja: happen.filter((x) => x.tweede_hap === 'ja').length, van: happen.length }, voorkeur: stemmen.get(variant.id) ?? 0 };
    });
    const sterkst = [...perVariant].sort((a, b) => b.voorkeur - a.voorkeur);
    const winnaar = sterkst.length > 1 && sterkst[0].voorkeur > sterkst[1].voorkeur ? sterkst[0].variant : null;
    const runIds = new Set(porties.filter((p) => p.proef_id === proef.id).map((p) => p.run_id));
    const dagen = new Set(runs.filter((r) => runIds.has(r.id)).map((r) => r.dag)).size;
    const herkend = beoordelingen.filter((b) => b.herkend).length;
    const lezen = [
        dagen <= 1 ? `Dit is één productiedag, hoeveel mensen er ook proefden. Het is een aanwijzing, nog geen regel.` : `Dit rust op ${dagen} productiedagen.`,
        ...(perProever.size === 1 ? ['Er was één proever. Dit zegt wat die persoon vindt.'] : []),
        ...(herkend ? [`${herkend} keer werd het bakje herkend. Die oordelen waren dus niet blind.`] : []),
        ...(proef.is_fictief ? ['Dit is een oefenproef. Hij telt nergens mee.'] : []),
        `Het geldt voor dit product en deze route, niet voor ander vlees.`,
    ];
    const eersteScore = beoordelingen.reduce<string | null>((a, b) => (!a || b.created_at < a ? b.created_at : a), null);
    return {
        perVariant, proevers: perProever.size, productiedagen: dagen, winnaar, herkend, geenOordeel: beoordelingen.filter((b) => b.score === null).length, lezen,
        voorspeld: voorspellingen.map((v) => {
            const telt = !proef.is_fictief && (!eersteScore || v.created_at < eersteScore) && (!proef.gestart_at || v.created_at <= proef.gestart_at);
            return { v, telt, klopt: v.variant_id && winnaar ? v.variant_id === winnaar.id : null };
        }),
    };
}

/* ── Wat nu ──────────────────────────────────────────────────────────────── */

export interface VolgendeStap { titel: string; sub: string; href: string; dringend?: boolean }
export interface ProductBeeld { product: Product_; versies: Versie[]; runs: Run[]; proeven: Proef[]; metingen: Meting[]; afwijkingen: Afwijking[]; besluiten: Besluit[] }
type Product_ = { id: string; naam: string; status?: string };

export function volgendeStap({ product, versies, runs, proeven, metingen, afwijkingen }: ProductBeeld): VolgendeStap {
    const p = `/keuken/chef/product/${product.id}`;
    const onveilig = afwijkingen.find((a) => a.veiligheid && !a.afgesloten_at && runs.some((r) => r.id === a.run_id));
    if (onveilig) return { titel: `${product.naam}: mogelijk onveilig`, sub: onveilig.wat, href: `/keuken/chef/partij/${onveilig.run_id}`, dringend: true };
    const actief = (s: Proef['status']) => proeven.find((x) => x.status === s);
    const onthuld = actief('onthuld'), bezig = actief('bezig'), concept = actief('concept');
    if (onthuld) return { titel: 'Neem een besluit', sub: onthuld.titel, href: `/keuken/chef/proef/${onthuld.id}` };
    if (bezig) return { titel: 'Verder proeven', sub: bezig.titel, href: `/keuken/chef/proef/${bezig.id}` };
    const echt = runs.filter((r) => !r.is_fictief && r.status !== 'ingetrokken');
    const open = echt.find((r) => r.status === 'bezig');
    if (open) {
        const heeft = (m: Moment) => geldig(metingen).some((x) => x.run_id === open.id && x.moment === m);
        const mist = (['rauw_in', 'gaar', 'jus'] as const).find((m) => !heeft(m));
        return { titel: mist === 'rauw_in' ? 'Weeg het rauwe vlees' : mist ? 'Weeg het gare vlees en de jus' : 'Verdeel over bakjes of rond af', sub: `${product.naam}, partij ${open.nummer}`, href: `/keuken/chef/partij/${open.id}` };
    }
    if (product.status === 'later' && versies.length && !versies.some((v) => v.status === 'vastgelegd')) return { titel: 'Lees het voorstel na', sub: 'Pas aan wat je anders wilt. Leg het daarna vast, dan kun je een proefpartij starten.', href: `${p}?tab=recept` };
    if (!versies.some((v) => v.status === 'vastgelegd')) return { titel: 'Leg je recept vast', sub: `${product.naam}: zonder vaste versie weet je later niet wat je gemaakt hebt.`, href: p };
    if (concept) return { titel: 'Maak de proef af', sub: concept.titel, href: `/keuken/chef/proef/${concept.id}` };
    if (echt.length === 0) return { titel: 'Start een partij', sub: `${product.naam}: weeg voor en na, dan ken je je eigen opbrengst.`, href: p };
    return { titel: 'Bedenk de volgende proef', sub: product.naam, href: p };
}
