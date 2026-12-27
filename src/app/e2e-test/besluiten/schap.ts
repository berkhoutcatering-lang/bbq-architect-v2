/** Verzonnen leveringen voor de kaart "Naar het schap". De voorstellen komen uit de echte regels, zodat de zinnen kloppen. */
import type { OpSchap, Schapkaartje, Schapstuk } from '@/app/kantoor/besluiten/laad';
import { maakSchapvoorstel, mistVoorKassa, schapkaart, wijzigRegel, zelfdeVoorstel, type Leverregel, type Schapvoorstel, type Wijziging, type Winkelproduct } from '@/lib/kantoor/dossier/schap';
import type { SchapUit } from '@/app/kantoor/besluiten/actions';

const PLEK = { bier: '10000000-0000-4000-8000-000000000001', speciaal: '10000000-0000-4000-8000-000000000002', zuur: '10000000-0000-4000-8000-000000000003' };
export const PLEKKEN: Record<string, string> = { [PLEK.bier]: 'Bierkast links', [PLEK.speciaal]: 'Speciaalbier', [PLEK.zuur]: 'Zuur en potten' };
const afdelingen = Object.entries(PLEKKEN).map(([id, naam]) => ({ id, naam }));

const regel = (n: number, naam: string, o: Partial<Leverregel> = {}): Leverregel => ({ regel: n, naam, concept: null, product_id: null, geteld: 24, prijs_cents: 3840, factor: 24, btw_pct: 21, barcode: true, ...o });
const nieuw = (naam: string, type = 'bier', alcohol_pct: number | null = null) => ({ nieuw: true, naam, type, ...(alcohol_pct === null ? {} : { alcohol_pct }) });
const product = (id: string, naam: string, o: Partial<Winkelproduct> = {}): Winkelproduct => {
    const p = { id, naam, type: 'bier', eenheid: 'stuk', prijs_per: 1, inkoop_cents: 160, prijs_cents: 350, btw_pct: 21, statiegeld_cents: 15, actief: true, alcohol_pct: 6.5, alcohol: true, heeft_barcode: true, heeft_foto: true, op_site: false, adres_bezet: false, afdeling_id: PLEK.bier, artikelen: [], ...o };
    return { ...p, artikelen: p.actief ? [{ id: `a-${id}`, naam, prijs_cents: p.prijs_cents, btw_pct: p.btw_pct, actief: true, kassa: true, website: p.op_site }] : [] };
};
function kaart(dossierId: string, titel: string, regels: Leverregel[], producten: Winkelproduct[], o: Partial<Schapkaartje> & { plekken?: Record<string, string> } = {}): Schapkaartje {
    const { plekken = { bier: PLEK.speciaal }, ...rest } = o;
    const u = maakSchapvoorstel({ invoer_id: dossierId, regels, producten, plekken, pleknamen: PLEKKEN, fotos: {}, vorig: null, winkelnamen: [{ id: 'w1', naam: 'Testsaison' }],
        factuur: { sluit: true, regels: regels.map((r) => ({ nr: r.regel, omschrijving: r.naam, aantal: 1, eenheid: 'doos', prijsCents: r.prijs_cents, regeltotaalCents: r.prijs_cents, btwPct: r.btw_pct })) as never } });
    const k = u.kaart!;
    return { dossierId, op: '2026-12-26T10:00:00Z', invoerId: `90000000-0000-4000-8000-00000000000${dossierId.length}`, titel, stand: 'vraag', besluitId: `s-${dossierId}`, versie: 1, voorstel: u.voorstel!, kaart: k, kanJa: k.regels.some((r) => r.gaat_mee), veranderd: false, meldingen: u.meldingen, bleef: [], gedaan: [], afdelingen, geboekt: true, boektZelf: true, stukken: [], ...rest };
}

const stuk = (product_id: string | null, naam: string, s: Schapstuk['stuk'], stand: Schapstuk['stand'], zin: string, o: Partial<Schapstuk> = {}): Schapstuk => ({ product_id, naam, stuk: s, stand, zin, concept_id: null, bestand_pad: null, link: null, ...o });
export const stukkenVan = (id: string, naam: string): Schapstuk[] => [
    stuk(id, naam, 'kaartje', 'klaar', 'Het prijskaartje ligt klaar om na te kijken.', { link: '#kaartje' }),
    stuk(id, naam, 'site', 'klaar', 'De sitetekst ligt klaar om na te kijken. Hij staat nog niet op de pagina.', { voorbeeld: true }),
    stuk(id, naam, 'foto', 'mist', 'Nog geen goedgekeurde foto. Maak er een in de fotostraat en keur hem goed.'),
];
export const VEL = (n: number) => stuk(null, 'Alle prijskaartjes', 'printvel', 'klaar', `Het printvel met ${n === 1 ? '1 prijskaartje' : `${n} prijskaartjes`} ligt klaar.`, { link: '#vel' });

const LANG = 'Test Brewing Co. triple fruited mango en passievrucht sour ale 44 cl blik';
export const SCHAP: Record<string, Schapkaartje> = {
    /* Bekend bier met een duurdere inkoop: één wordt rood en krijgt een nieuwe prijs, één blijft staan. */
    duurder: kaart('duurder', 'Brouwerij Test, factuur VF-21', [regel(1, 'Testblond 24 x 33 cl', { product_id: 'p1', prijs_cents: 5160 }), regel(2, 'Testdubbel 24 x 33 cl', { product_id: 'p2', prijs_cents: 4080 })], [product('p1', 'Testblond'), product('p2', 'Testdubbel', { heeft_foto: false })]),
    /* Nieuw bier waar van alles mist: er kan nog niets mee. */
    mist: kaart('mist', 'Groothandel Proef, factuur G-88', [regel(1, LANG, { concept: nieuw(LANG), prijs_cents: 5520, barcode: false })], [], { plekken: {}, geboekt: false }),
    /* Eén gaat mee, één wacht. */
    deels: kaart('deels', 'Groothandel Proef, factuur G-90', [regel(1, 'Testpils', { product_id: 'p3', prijs_cents: 2400 }), regel(2, 'Testaugurken', { concept: nieuw('Testaugurken', 'zuur'), btw_pct: 9, prijs_cents: 2640, factor: 12, barcode: false })], [product('p3', 'Testpils', { inkoop_cents: null, prijs_cents: null, actief: false })]),
    /* Een nieuw product met een waarschuwing: de naam bestaat al en de btw past niet. */
    waarschuwing: kaart('waarschuwing', 'Brouwerij Test, factuur VF-22', [regel(1, 'Testsaison', { concept: nieuw('Testsaison', 'bier', 5.5), btw_pct: 9 })], [], { geboekt: false }),
    /* Kaas gaat op gewicht: de inkoop veranderde, het kantoor zet die prijs niet. */
    gewicht: kaart('gewicht', 'Kaashandel Proef, factuur K-12', [regel(1, 'Testkaas 5 kg', { product_id: 'k1', prijs_cents: 12000, factor: 5000, geteld: 5000, btw_pct: 9 })], [product('k1', 'Testkaas', { type: 'kaas', eenheid: 'gram', prijs_per: 100, inkoop_cents: 100, prijs_cents: 250, btw_pct: 9, alcohol: false, alcohol_pct: null })]),
    /* Staat ook op de site: daar verandert de prijs mee. */
    site: kaart('site', 'Brouwerij Test, factuur VF-26', [regel(1, 'Testblond 24 x 33 cl', { product_id: 'p1', prijs_cents: 5160 })], [product('p1', 'Testblond', { op_site: true })]),
    /* Dezelfde waarschuwing, maar de levering staat al in de voorraad. */
    dubbel: kaart('dubbel', 'Brouwerij Test, factuur VF-27', [regel(1, 'Testsaison', { concept: nieuw('Testsaison', 'bier', 5.5) })], []),
    /* Hoort bij het verschil van d9. */
    d9: kaart('d9', 'Brouwerij Test, factuur VF-7', [regel(1, 'Testblond 24 x 33 cl', { product_id: 'p1', prijs_cents: 5160, geteld: 47 })], [product('p1', 'Testblond')], { geboekt: false }),
};
/* Nieuw met alle vakken: bij Testsaison en Testpils is het statiegeld nog niet bekend. */
for (const [k, n] of [['waarschuwing', 1], ['deels', 1]] as const) SCHAP[k] = met(SCHAP[k], wijzigRegel(SCHAP[k].voorstel, n, { statiegeld_cents: 15 }));

/** Dezelfde levering met een ander voorstel, in een nieuwe versie. */
export function met(x: Schapkaartje, voorstel: Schapvoorstel): Schapkaartje {
    const k = schapkaart(voorstel, PLEKKEN);
    return { ...x, versie: x.versie + (zelfdeVoorstel(x.voorstel, voorstel) ? 0 : 1), voorstel, kaart: k, kanJa: k.regels.some((r) => r.gaat_mee) };
}
/** Kreeg al ja: wacht nog op het boeken, of één regel bleef liggen. */
export const AL_JA: Record<string, Schapkaartje> = {
    goedgekeurd: { ...kaart('goedgekeurd', 'Brouwerij Test, factuur VF-23', [regel(1, 'Testblond 24 x 33 cl', { product_id: 'p1', prijs_cents: 5160 })], [product('p1', 'Testblond')], { geboekt: false }), stand: 'goedgekeurd', kanJa: false },
    wacht: { ...SCHAP.deels, dossierId: 'wacht', besluitId: 's-wacht', titel: 'Groothandel Proef, factuur G-70', stand: 'wacht', kanJa: false, ...alleen(SCHAP.deels, 2),
        bleef: [{ regel: 2, naam: 'Testaugurken', waarom: ['de prijs', 'het statiegeld', 'de plek in de winkel'] }], gedaan: [{ regel: 1, naam: 'Testpils', product_id: 'p3', prijs_cents: 225 }], stukken: [...stukkenVan('p3', 'Testpils'), VEL(1)] },
    /* Geboekt en ja gezegd, en daarna ging het kantoor weer alleen meekijken. */
    nooit: { ...kaart('nooit', 'Brouwerij Test, factuur VF-25', [regel(1, 'Testblond 24 x 33 cl', { product_id: 'p1', prijs_cents: 5160 })], [product('p1', 'Testblond')], { boektZelf: false }), stand: 'goedgekeurd', kanJa: false },
    veranderd: { ...SCHAP.duurder, dossierId: 'veranderd', besluitId: 's-veranderd', titel: 'Brouwerij Test, factuur VF-24', veranderd: true, kanJa: false },
};
function alleen(x: Schapkaartje, n: number): Pick<Schapkaartje, 'voorstel' | 'kaart'> {
    const voorstel = { ...x.voorstel, regels: x.voorstel.regels.filter((r) => r.regel === n) };
    return { voorstel, kaart: schapkaart(voorstel, PLEKKEN) };
}
export const OP: OpSchap[] = [{ dossierId: 'op', titel: 'Brouwerij Test, factuur VF-20', op: '2026-12-21T10:00:00Z' }];

/** Doet na wat de server doet: eerst bewaren, bij een nieuwe waarschuwing nog een keer vragen, dan pas ja. */
export function nepJa(x: Schapkaartje, wijzigingen: ({ regel: number } & Record<string, unknown>)[], ja: boolean): { x: Schapkaartje | null; uit: SchapUit; op: OpSchap | null } {
    const n = met(x, wijzigingen.reduce((v, { regel: r, ...w }) => wijzigRegel(v, r, w as Wijziging), x.voorstel));
    if (!ja) return { x: { ...n, stand: 'vraag', bleef: [] }, uit: { ok: wijzigingen.length ? 'Bewaard. Er is nog niets naar de kassa.' : 'Dit is het voorstel van nu.' }, op: null };
    if (!n.kanJa) return { x: n, uit: { kijk: 'Er kan nog niets naar het schap. Vul eerst in wat er ontbreekt.' }, op: null };
    if (n.versie !== x.versie && n.kaart.waarschuwing && !(x.kaart.waarschuwing ?? '').includes(n.kaart.waarschuwing)) return { x: n, uit: { kijk: `Let op. ${n.kaart.waarschuwing} Klopt het zo? Zeg dan nog een keer ja.` }, op: null };
    const mee = n.voorstel.regels.filter((r) => !mistVoorKassa(r).length), rest = n.voorstel.regels.filter((r) => mistVoorKassa(r).length);
    const uit = { ok: `Bewaard. De levering staat in de voorraad. ${mee.length === 1 ? 'Er staat 1 product' : `Er staan ${mee.length} producten`} klaar op de kassa.` };
    if (!rest.length) return { x: null, uit, op: { dossierId: x.dossierId, titel: x.titel, op: '2026-12-27T10:00:00Z' } };
    const over = met({ ...n, gedaan: mee.map((r) => ({ regel: r.regel, naam: r.naam, product_id: r.product_id ?? `n${r.regel}`, prijs_cents: r.prijs_cents })), stukken: [...mee.flatMap((r) => stukkenVan(r.product_id ?? `n${r.regel}`, r.naam)), VEL(mee.length)] }, { ...n.voorstel, regels: rest });
    return { x: { ...over, versie: 1, besluitId: `${x.besluitId}-2` }, uit, op: null };
}
