import { blokkadesVan, eigenOpbrengst, proefUitslag, runCijfers, standenNu, versieZout } from './dossier';
import type { ChefData } from './laden';
import { dagKort, gram, toon } from './tonen';
import { KENNIS, ONDERDELEN, STANDEN, STERKTES, UITSLAGEN, type KennisSoort, type PassageMetBron, type Product, type Sleutel, type Sterkte } from './types';
import { dierVan, sommen } from './vraag';

/** Eén genummerd stuk bewijs. De link hoort hier; de AI krijgt hem niet en verzint hem dus ook niet. */
export interface BewijsStuk {
    nr: string; tekst: string; soort: KennisSoort; sterkte: Sterkte; bevestigd: boolean; dier: string | null; bereiding: string | null; beperking: string | null;
    label: string; href: string | null;
}
export interface Bundel {
    vraag: string; product: string | null; dier: string | null;
    stukken: BewijsStuk[]; berekeningen: string[]; blokkades: string[]; onbekend: string[];
}

type Los = Omit<BewijsStuk, 'nr'>;
const eigen = (tekst: string, soort: 'M' | 'S', label: string, href: string, dier: string | null, beperking: string | null = null): Los => ({ tekst, soort, sterkte: 'eigen', bevestigd: true, dier, bereiding: null, beperking, label, href });

/** Alles wat er over een product vaststaat, zonder oefenpartijen en zonder lopende proeven. */
export function dossierStukken(data: ChefData, product: Product, sleutels: Record<string, Sleutel[]> = {}): { stukken: Los[]; blokkades: string[]; onbekend: string[] } {
    const dier = dierVan(product.naam), p = `/keuken/chef/product/${product.id}`;
    const versies = data.versies.filter((v) => v.product_id === product.id).sort((a, b) => b.nummer - a.nummer);
    const vast = versies.find((v) => v.status === 'vastgelegd');
    const runs = data.runs.filter((r) => versies.some((v) => v.id === r.versie_id) && !r.is_fictief && r.status !== 'ingetrokken');
    const stukken: Los[] = [], onbekend: string[] = [];
    if (vast) {
        const regels = data.regels.filter((r) => r.versie_id === vast.id).sort((a, b) => a.volgorde - b.volgorde);
        const zout = versieZout(regels, vast.basis_gram);
        stukken.push(eigen(`Recept versie ${vast.nummer}: ${regels.map((r) => `${r.naam} ${r.gram === null ? 'onbekend' : gram(r.gram)}`).join(', ')}.${vast.basis_gram ? ` Voor ${gram(vast.basis_gram)}.` : ''}`, 'S', `Recept versie ${vast.nummer}`, `${p}?tab=recept`, dier));
        if (vast.stappen.length) stukken.push(eigen(`Werkwijze versie ${vast.nummer}: ${vast.stappen.map((s, i) => `${i + 1}. ${[s.tekst, s.apparaat, s.stand, s.klaar_als].filter(Boolean).join(', ')}`).join(' ')}`, 'S', `Werkwijze versie ${vast.nummer}`, `${p}?tab=recept`, dier));
        if (vast.verpakking || vast.route) stukken.push(eigen([vast.verpakking && `Verpakking: ${vast.verpakking}.`, vast.route && `Route: ${vast.route}.`].filter(Boolean).join(' '), 'S', `Verpakking en route versie ${vast.nummer}`, `${p}?tab=recept`, dier));
        if (zout.waarde === null) onbekend.push('Het totale zout is niet uit te rekenen: van een of meer ingrediënten is het zout onbekend.');
        else stukken.push(eigen(`Berekend zout in versie ${vast.nummer}: ${gram(zout.waarde)}${zout.procent !== null ? `, ${zout.procent.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}% van de rekenbasis` : ''}.`, 'S', `Zout versie ${vast.nummer}`, `${p}?tab=recept`, dier, 'Berekend uit het recept, niet gemeten in het product.'));
    } else onbekend.push('Er is nog geen vastgelegd recept.');

    for (const r of runs.slice(-6)) {
        const c = runCijfers(data.metingen.filter((m) => m.run_id === r.id), data.porties.filter((x) => x.run_id === r.id).length + (data.verborgen[r.id] ?? 0));
        const delen = [c.gaar.waarde !== null && `gaaropbrengst ${toon(c.gaar)}`, ...c.opwarmen.slice(0, 6).map((o) => o.verlies.waarde !== null && `verlies bij opwarmen ${toon(o.verlies)}`)].filter(Boolean);
        if (delen.length) stukken.push(eigen(`Partij van ${dagKort(r.dag)}: ${delen.join(', ')}.`, 'M', `Partij ${r.nummer}`, `/keuken/chef/partij/${r.id}`, dier, 'Eén partij.'));
    }
    const o = eigenOpbrengst(runs, data.metingen.filter((m) => runs.some((r) => r.id === m.run_id)));
    if (o.mediaan !== null) stukken.push(eigen(`Gaaropbrengst meestal ${o.mediaan.toLocaleString('nl-NL')}%, over ${o.dagen} productiedagen.`, 'M', 'Eigen opbrengst', `${p}?tab=partijen`, dier));
    else onbekend.push(o.dagen === 0 ? 'Er is nog geen eigen opbrengst gemeten.' : `Eigen opbrengst is pas op ${o.dagen === 1 ? 'één productiedag' : 'twee productiedagen'} gemeten.`);

    for (const x of data.proeven.filter((x) => x.product_id === product.id && !x.is_fictief && (x.status === 'onthuld' || x.status === 'besloten'))) {
        const porties = data.porties.filter((y) => y.proef_id === x.id), varianten = data.varianten.filter((y) => y.proef_id === x.id);
        const besluit = data.besluiten.find((b) => b.proef_id === x.id);
        const u = proefUitslag(x, varianten, sleutels[x.id] ?? [], data.beoordelingen.filter((y) => y.proef_id === x.id), [], porties, data.runs);
        // Een proef met een ingetrokken partij bewijst niets meer.
        const weg = porties.some((y) => data.runs.some((r) => r.id === y.run_id && r.status === 'ingetrokken'));
        const uitslag = weg ? ' De uitslag telt niet: een partij uit deze proef is ingetrokken.' : u.perVariant.some((v) => v.scores.length > 0) ? ` Uitslag: ${u.perVariant.map((v) => `${v.variant.naam}: cijfers ${v.scores.join(', ') || 'geen'}, ${v.voorkeur} keer gekozen`).join('; ')}. ${u.proevers} ${u.proevers === 1 ? 'proever' : 'proevers'}. ${u.winnaar ? `Het vaakst gekozen: ${u.winnaar.naam}.` : 'Geen duidelijke winnaar.'}` : '';
        stukken.push(eigen(`Proef "${x.titel}": ${x.vraag}${uitslag}${weg ? '' : besluit ? ` Besluit: ${UITSLAGEN.find((y) => y.id === besluit.uitkomst)?.naam}. ${besluit.reden}` : ' Nog geen besluit.'}`, 'M', `Proef ${x.titel}`, `/keuken/chef/proef/${x.id}`, dier, u.productiedagen <= 1 ? 'Eén productiedag: een aanwijzing, geen regel.' : null));
    }
    for (const a of data.afwijkingen.filter((a) => runs.some((r) => r.id === a.run_id)).slice(-5)) stukken.push(eigen(`Er ging iets mis bij ${a.fase}: ${a.wat}.${a.maatregel ? ` Gedaan: ${a.maatregel}.` : ''}`, 'M', 'Afwijking', `/keuken/chef/partij/${a.run_id}`, dier, 'Eén voorval; de oorzaak staat niet vast.'));
    const standen = standenNu(data.standen.filter((s) => s.product_id === product.id));
    for (const d of ONDERDELEN) if ((standen[d.id]?.stand ?? 0) === 0) onbekend.push(`${d.naam}: ${STANDEN[0].toLowerCase()}.`);
    return { stukken, onbekend, blokkades: vast ? blokkadesVan(vast, data).map((b) => `${b.naam}: ${b.waarom}`) : [] };
}

export function maakBundel(vraag: string, product: Product | null, data: ChefData, passages: PassageMetBron[], sleutels: Record<string, Sleutel[]> = {}): Bundel {
    const d = product ? dossierStukken(data, product, sleutels) : { stukken: [], blokkades: [], onbekend: ['Er is geen product gekozen.'] };
    const kennis: Los[] = passages.map((p) => ({
        tekst: p.tekst, soort: p.soort, sterkte: p.sterkte, bevestigd: p.bevestigd, dier: p.dier, bereiding: p.bereiding, beperking: p.beperking,
        label: `${p.bron.code} · ${p.bron.titel}, ${p.vindplaats}`, href: p.bron.url,
    }));
    return { vraag, product: product?.naam ?? null, dier: product ? dierVan(product.naam) : dierVan(vraag), stukken: [...d.stukken, ...kennis].map((s, i) => ({ nr: String(i + 1), ...s })), berekeningen: sommen(vraag), blokkades: d.blokkades, onbekend: d.onbekend };
}

/** Zo gaat het bewijs naar de AI: zonder links, met soort en sterkte in gewone woorden. */
export const voorDeChef = (b: Bundel) => ({
    vraag: b.vraag, product: b.product, dier: b.dier,
    bewijs: b.stukken.map((s) => ({ nr: s.nr, tekst: s.tekst, soort: KENNIS[s.soort] + (s.soort === 'M' && !s.bevestigd ? ', nog niet bevestigd' : ''), sterkte: STERKTES[s.sterkte], dier: s.dier, bereiding: s.bereiding, beperking: s.beperking })),
    berekeningen: b.berekeningen, blokkades: b.blokkades, onbekend: b.onbekend,
});
