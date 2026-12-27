/** Eén dossier als leesbare bestanden, en weer terug te lezen. Zuivere functies. */
import type { ChefData } from './laden';
import { dagKort, gram } from './tonen';
import { CONTROLES, KENNIS, MOMENTEN, ONDERDELEN, ONTBREEKT, PROEFSTATUS, STANDEN, STERKTES, UITSLAGEN, type Bewering, type PassageMetBron, type Product, type Sleutel } from './types';

const bakjes = (n: number) => `${n} ${n === 1 ? 'bakje' : 'bakjes'}`;
export const SCHEMA = 'chef-dossier@1';
type Rijen = Omit<ChefData, 'ontbreekt' | 'producten' | 'geproefd' | 'verborgen' | 'lopend'>;
export interface Dossier extends Rijen {
    schema: typeof SCHEMA; gemaakt_op: string; product: Product;
    /** Partijen van andere producten die met deze verbonden zijn. */
    verwant: { id: string; nummer: string; dag: string; status: string }[];
    sleutels: Record<string, Sleutel[]>; beweringen: Bewering[]; passages: PassageMetBron[]; niet_mee: string[];
}
const LIJSTEN = ['versies', 'regels', 'runs', 'porties', 'metingen', 'afstamming', 'proeven', 'varianten', 'voorspellingen', 'beoordelingen', 'besluiten', 'standen', 'controles', 'afwijkingen', 'beweringen', 'passages'] as const;

export function maakDossier(d: ChefData, product: Product, beweringen: Bewering[], passages: PassageMetBron[], sleutels: Record<string, Sleutel[]>, op: string): Dossier {
    const versies = d.versies.filter((v) => v.product_id === product.id), vIds = new Set(versies.map((v) => v.id));
    const runs = d.runs.filter((r) => vIds.has(r.versie_id)), rIds = new Set(runs.map((r) => r.id));
    const porties = d.porties.filter((p) => rIds.has(p.run_id));
    const runVan = new Map(d.porties.map((p) => [p.id, p.run_id]));
    const bron = (a: ChefData['afstamming'][number]) => a.van_run_id ?? runVan.get(a.van_portie_id ?? '') ?? '';
    const afstamming = d.afstamming.filter((a) => rIds.has(a.naar_run_id) || rIds.has(bron(a)));
    const buiten = new Set(afstamming.flatMap((a) => [a.naar_run_id, bron(a)]).filter((id) => !rIds.has(id)));
    const proeven = d.proeven.filter((p) => p.product_id === product.id), pIds = new Set(proeven.map((p) => p.id));
    const van = <T extends { proef_id: string }>(rij: T[]) => rij.filter((x) => pIds.has(x.proef_id));
    const lopend = proeven.filter((p) => p.status === 'bezig').map((p) => `De scores, de codes en de bakjes van "${p.titel}"${d.lopend[p.id] ? ` (${bakjes(d.lopend[p.id].aantal)})` : ''}: die proef loopt nog.`);
    return {
        schema: SCHEMA, gemaakt_op: op, product, versies, regels: d.regels.filter((r) => vIds.has(r.versie_id)), runs, porties, metingen: d.metingen.filter((m) => rIds.has(m.run_id)), afstamming,
        verwant: d.runs.filter((r) => buiten.has(r.id)).map(({ id, nummer, dag, status }) => ({ id, nummer, dag, status })),
        proeven, varianten: van(d.varianten), voorspellingen: van(d.voorspellingen), beoordelingen: van(d.beoordelingen), sleutels: Object.fromEntries(Object.entries(sleutels).filter(([id]) => pIds.has(id))),
        besluiten: d.besluiten.filter((b) => b.product_id === product.id), standen: d.standen.filter((s) => s.product_id === product.id), controles: d.controles.filter((c) => vIds.has(c.versie_id)),
        afwijkingen: d.afwijkingen.filter((a) => rIds.has(a.run_id)), beweringen, passages, niet_mee: lopend,
    };
}

/** Terug uit het bestand. Een kapot of vreemd bestand is een fout, nooit een half dossier. */
export function leesDossier(tekst: string): Dossier {
    let d: Dossier;
    try { d = JSON.parse(tekst) as Dossier; } catch { throw new Error('Dit is geen leesbaar dossier.'); }
    if (d?.schema !== SCHEMA) throw new Error('Dit bestand is geen chefdossier van deze versie.');
    for (const l of LIJSTEN) if (!Array.isArray(d[l])) throw new Error(`In dit dossier ontbreekt "${l}".`);
    const heeft = (rij: { id: string }[]) => new Set(rij.map((r) => r.id));
    const v = heeft(d.versies), r = heeft(d.runs), p = heeft(d.proeven), b = heeft(d.passages);
    const wees = [d.regels.some((x) => !v.has(x.versie_id)) && 'regels', d.runs.some((x) => !v.has(x.versie_id)) && 'partijen', d.metingen.some((x) => !r.has(x.run_id)) && 'metingen', d.beoordelingen.some((x) => !p.has(x.proef_id)) && 'scores', d.beweringen.some((x) => !b.has(x.passage_id)) && 'bronnen'].filter(Boolean);
    if (wees.length) throw new Error(`Dit dossier is niet compleet: ${wees.join(', ')} horen nergens bij.`);
    return d;
}

/** Een cel die met =, +, - of @ begint zou een rekenblad als formule uitvoeren. Een gewoon getal mag. */
const cel = (v: string | number | null | undefined) => { let s = v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v; if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`; return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function metingenCsv(d: Dossier): string {
    const run = new Map(d.runs.map((r) => [r.id, r])), code = new Map(d.porties.map((p) => [p.id, p.code])), verbeterd = new Set(d.metingen.map((m) => m.herstelt_id));
    const rijen = d.metingen.map((m) => [run.get(m.run_id)?.nummer, m.portie_id ? code.get(m.portie_id) : '', MOMENTEN[m.moment]?.naam ?? m.moment, m.ruw, m.eenheid, m.bruto_netto, m.tarra_gram, m.netto_gram, m.waarde, m.gemeten_at, m.is_fictief ? 'oefening' : 'echt', verbeterd.has(m.id) ? 'later verbeterd' : 'geldig', m.reden, m.notitie]);
    return '\uFEFF' + [['partij', 'code', 'moment', 'ingetikt', 'eenheid', 'bruto of netto', 'bak gram', 'netto gram', 'waarde', 'wanneer', 'soort', 'stand', 'reden verbetering', 'notitie'], ...rijen].map((r) => r.map(cel).join(';')).join('\r\n') + '\r\n';
}

export function dossierLeesbaar(d: Dossier): string {
    const uit: string[] = [`# ${d.product.naam}`, '', `Dossier van de chef, gemaakt op ${dagKort(d.gemaakt_op)}. Dit is geen vrijgave voor verkoop.`, ''];
    const kop = (t: string, regels: string[]) => { if (regels.length) uit.push(`## ${t}`, '', ...regels, ''); };
    kop('Niet in dit bestand', d.niet_mee.map((t) => `- ${t}`));
    for (const v of [...d.versies].sort((a, b) => b.nummer - a.nummer)) {
        kop(`Versie ${v.nummer} (${v.status === 'vastgelegd' ? `vast sinds ${dagKort(v.vastgelegd_at ?? v.created_at)}` : 'concept'})`, [
            ...(v.reden ? [`Waarom deze versie: ${v.reden}`, ''] : []),
            ...d.regels.filter((r) => r.versie_id === v.id).sort((a, b) => a.volgorde - b.volgorde).map((r) => `- ${r.naam}: ${r.gram === null ? (r.ontbreekt ? ONTBREEKT[r.ontbreekt].toLowerCase() : 'onbekend') : gram(r.gram)}${r.etiket_gelezen ? '' : ' (etiket nog niet gelezen)'}`),
            ...v.stappen.map((s, i) => `${i + 1}. ${s.tekst}${s.klaar_als ? ` Klaar als: ${s.klaar_als}` : ''}`),
            ...([['Verpakking', v.verpakking], ['Route', v.route], ['Verkoop', v.kanaal], ['Thuis', v.thuis]] as const).flatMap(([n, t]) => (t ? [`- ${n}: ${t}`] : [])),
            ...CONTROLES.flatMap((c) => d.controles.filter((x) => x.versie_id === v.id && x.soort === c.id).map((x) => `- ${dagKort(x.created_at)} ${c.naam}, ${x.status}: ${x.onderbouwing} (${x.beoordeeld_door})`)),
        ]);
    }
    kop('Partijen', d.runs.map((r) => `- ${r.nummer}, ${dagKort(r.dag)}, ${r.is_fictief ? 'oefening, ' : ''}${r.status}${r.ingetrokken_reden ? `: ${r.ingetrokken_reden}` : ''}. ${bakjes(d.porties.filter((p) => p.run_id === r.id).length)}.`));
    kop('Verbonden partijen van andere producten', d.verwant.map((r) => `- ${r.nummer}, ${dagKort(r.dag)}, ${r.status}`));
    kop('Afwijkingen', d.afwijkingen.map((a) => `- ${dagKort(a.created_at)}: ${a.wat}${a.veiligheid ? ' (mogelijk onveilig)' : ''}. ${a.afgesloten_at ? `Afgesloten: ${a.sluiting}` : 'Staat open.'}`));
    kop('Proeven', d.proeven.flatMap((p) => [`- ${p.titel} (${PROEFSTATUS[p.status].toLowerCase()}${p.is_fictief ? ', oefening' : ''}): ${p.vraag}`, ...d.voorspellingen.filter((v) => v.proef_id === p.id).map((v) => `  - Voorspeld door ${v.wie}: ${v.verwachting}`), ...d.beoordelingen.filter((b) => b.proef_id === p.id).map((b) => `  - ${b.proever}: ${b.score === null ? `geen oordeel, ${b.geen_oordeel}` : b.score}${b.defect ? `, ${b.defect}` : ''}`)]));
    kop('Besluiten', d.besluiten.map((b) => `- ${dagKort(b.created_at)}: ${UITSLAGEN.find((u) => u.id === b.uitkomst)?.naam}. ${b.reden}`));
    kop('Wat we weten per onderdeel', d.standen.map((s) => `- ${dagKort(s.created_at)} ${ONDERDELEN.find((o) => o.id === s.onderdeel)?.naam}: ${STANDEN[s.stand]}. ${s.reden}`));
    kop('Kennis erbij', d.beweringen.map((b) => { const p = d.passages.find((x) => x.id === b.passage_id); return `- ${b.tekst} [${p?.bron.code} ${p?.vindplaats}; ${p ? `${KENNIS[p.soort]}, ${STERKTES[p.sterkte]}` : ''}]`; }));
    kop('Bronnen', [...new Map(d.passages.map((p) => [p.bron.id, p.bron])).values()].map((b) => `- ${b.code}: ${b.titel}${b.auteur ? `, ${b.auteur}` : ''}${b.url ? `, ${b.url}` : ''}${b.geraadpleegd_op ? ` (gelezen ${dagKort(b.geraadpleegd_op)})` : ''}`));
    return uit.join('\n');
}
