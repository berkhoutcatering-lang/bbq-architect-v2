/**
 * Het pakket voor de boekhouder: PDF, CSV en mail uit één telling.
 *
 * Puur. De btw komt van `computeBtwAangifte` en de facturen, kassa en kassabonnen van `laadAangifteBronnen`,
 * dus het pakket kan geen ander bedrag noemen dan het aangiftescherm. De download en de mail gebruiken allebei
 * `maakPakket`; reken nergens anders opnieuw.
 */
import type { BtwAangifteRubrieken, FactuurMin, KassaRegel } from '@/lib/financeAnalytics';
import type { PdfPakketInput, PdfRit, PdfVerkoop } from '@/lib/boekhouderPdf';
import { isMissingBtwPct, resolveBtwPct } from '@/lib/btw-rules';
import { kassabonAftrek, kassabonVragen } from '@/lib/factuurBijKassabon';
import { formatEur } from '@/lib/format';
import { maandNaam, teltAlsOmzet } from '@/lib/jaaromzet';
import { RGS_BY_CODE } from '@/lib/rgsCategories';
import { tariefVoorJaar } from '@/lib/ritten-tarieven';
import { escH, plural } from '@/lib/utils';

/* ── De periode ─────────────────────────────────────────────────────────── */

export interface PakketVraag { month?: string; quarter?: string; year?: number }
export interface PakketPeriode {
    type: 'maand' | 'kwartaal' | 'jaar';
    jaar: number;
    maand?: number;
    kwartaal?: 1 | 2 | 3 | 4;
    start: string;
    /** Tot en met deze dag. */
    eind: string;
    label: string;
    /** Voor de bestandsnaam. */
    bestand: string;
}

const twee = (n: number) => String(n).padStart(2, '0');
const laatsteDag = (jaar: number, maand: number) => new Date(Date.UTC(jaar, maand, 0)).toISOString().slice(0, 10);

/** `null` als er geen geldige periode gevraagd is. */
export function pakketPeriode(vraag: PakketVraag | null): PakketPeriode | null {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(vraag?.month ?? ''));
    if (m) {
        const jaar = Number(m[1]), maand = Number(m[2]);
        return { type: 'maand', jaar, maand, start: `${m[0]}-01`, eind: laatsteDag(jaar, maand), label: `${maandNaam(m[0])} ${jaar}`, bestand: m[0] };
    }
    const q = /^(\d{4})-Q([1-4])$/.exec(String(vraag?.quarter ?? ''));
    if (q) {
        const jaar = Number(q[1]), kwartaal = Number(q[2]) as 1 | 2 | 3 | 4;
        return { type: 'kwartaal', jaar, kwartaal, start: `${jaar}-${twee(kwartaal * 3 - 2)}-01`, eind: laatsteDag(jaar, kwartaal * 3), label: `Kwartaal ${kwartaal} ${jaar}`, bestand: q[0] };
    }
    const jaar = vraag?.year;
    if (typeof jaar === 'number' && Number.isInteger(jaar) && jaar >= 2020 && jaar <= 2099) {
        return { type: 'jaar', jaar, start: `${jaar}-01-01`, eind: `${jaar}-12-31`, label: `Jaar ${jaar}`, bestand: String(jaar) };
    }
    return null;
}

/* ── Wat erin gaat en eruit komt ────────────────────────────────────────── */

type Naam<K extends string> = { [k in K]?: string | null };
type EenOfLijst<T> = T | T[] | null | undefined;
export interface PakketBon {
    id: number;
    datum: string | null;
    winkel?: string | null;
    totaal_bedrag: number | string | null;
    netto_bedrag: number | string | null;
    btw_laag_bedrag: number | string | null;
    btw_hoog_bedrag: number | string | null;
    rgs_code: string | null;
    rgs_category_label: string | null;
    ai_classify_status?: string | null;
    notities: string | null;
    voorbelasting_bevestigd?: boolean | null;
    locked_at?: string | null;
    image_url?: string | null;
    leverancier?: EenOfLijst<Naam<'naam'>>;
    event?: EenOfLijst<Naam<'name'>>;
}
export interface PakketFactuur extends FactuurMin { rgs_code?: string | null }

export interface PakketBronnen {
    periode: PakketPeriode;
    org: { naam: string; btw_nummer?: string; boekhouder_naam?: string; retentie_jaar: number };
    bonnen: readonly PakketBon[];
    /** Met de kassabonnen er al aan gekoppeld. */
    facturen: readonly PakketFactuur[];
    kassa: readonly KassaRegel[];
    rubrieken: BtwAangifteRubrieken;
    ritten: readonly PdfRit[];
    voorraadwaarde: number;
    /** Bonnen zonder datum horen bij geen enkele periode; die moet iemand eerst een datum geven. */
    zonder_datum?: { aantal: number; bedrag: number };
    /** ISO-tijdstip. */
    gemaakt_op: string;
}

export interface Pakket {
    periode: PakketPeriode;
    pdf: PdfPakketInput;
    csv: string;
    csv_naam: string;
    /** Met btw, op de cent. `al_in_kassa` is negatief: dat deel van de facturen staat ook in de kassa. */
    totalen: { inkoop: number; facturen: number; kassa: number; al_in_kassa: number; verkoop: number };
    /** Wat er nog nagekeken moet worden, als hele zinnen. */
    let_op: string[];
}

const getal = (n: unknown) => Number(n) || 0;
const rond = (n: number) => Math.round(n * 100) / 100;
const som = <T>(rijen: readonly T[], van: (r: T) => number) => rijen.reduce((s, r) => s + van(r), 0);
const eerste = <T>(x: EenOfLijst<T>) => (Array.isArray(x) ? x[0] : x) ?? null;
/** `formatEur` schrijft een harde spatie; in platte tekst en in de PDF is een gewone spatie veiliger. */
export const euro = (n: number) => formatEur(n).replace(/\s/g, ' ');

/** Eén factuur zoals hij verstuurd is: prijzen zonder btw, btw per regel. Een regel zonder 9 of 21% telt alleen als omzet mee. */
function factuurRij(f: PakketFactuur): PdfVerkoop & { nummer: string; client_naam: string; rgs_code: string } {
    let netto = 0, btw_9 = 0, btw_21 = 0;
    for (const i of f.items ?? []) {
        const bedrag = getal(i.qty) * getal(i.prijs), pct = isMissingBtwPct(i.btw) ? null : resolveBtwPct(i.btw);
        netto += bedrag;
        if (pct === 9) btw_9 += bedrag * 0.09;
        else if (pct === 21) btw_21 += bedrag * 0.21;
    }
    return { datum: f.datum ?? null, nummer: f.nummer || String(f.id ?? '?'), client_naam: f.client_naam || '(onbekend)', rgs_code: f.rgs_code || 'WOpbCat', netto, btw_9, btw_21, totaal: netto + btw_9 + btw_21 };
}

/** Kassa en webshop samen, één rij per dag. */
function kassaRijen(kassa: readonly KassaRegel[]): (PdfVerkoop & { datum: string })[] {
    const per = new Map<string, PdfVerkoop & { datum: string }>();
    for (const k of kassa) {
        const d = per.get(k.datum) ?? { datum: k.datum, netto: 0, btw_9: 0, btw_21: 0, totaal: 0 };
        d.netto += k.omzet;
        if (k.btw_pct === 9) d.btw_9 += k.btw;
        else if (k.btw_pct === 21) d.btw_21 += k.btw;
        d.totaal += k.omzet + k.btw;
        per.set(k.datum, d);
    }
    return [...per.values()].sort((a, b) => a.datum.localeCompare(b.datum));
}

export function maakPakket(b: PakketBronnen): Pakket {
    const { periode, rubrieken: r } = b;
    const bonnen = b.bonnen.map((x) => ({
        datum: x.datum,
        leverancier_naam: eerste(x.leverancier)?.naam || x.winkel || '(onbekend)',
        rgs_code: x.rgs_code || null,
        rgs_label: (x.rgs_code && RGS_BY_CODE[x.rgs_code]?.label) || x.rgs_category_label || null,
        event_naam: eerste(x.event)?.name || null,
        netto: getal(x.netto_bedrag), btw_9: getal(x.btw_laag_bedrag), btw_21: getal(x.btw_hoog_bedrag), totaal: getal(x.totaal_bedrag),
        notities: x.notities,
    }));
    const facturen = b.facturen.filter(teltAlsOmzet).map(factuurRij)
        .sort((x, y) => (x.datum ?? '').localeCompare(y.datum ?? '') || x.nummer.localeCompare(y.nummer));
    const kassa = kassaRijen(b.kassa);
    const al_in_kassa = kassabonAftrek(b.facturen).map((a) => ({ datum: a.datum, nummer: a.nummer, client_naam: a.client_naam, kassabon: a.kassabon, netto: a.netto, btw_9: a.btw9, btw_21: a.btw21, totaal: a.totaal }));

    const deel = { facturen: rond(som(facturen, (x) => x.totaal)), kassa: rond(som(kassa, (x) => x.totaal)), al_in_kassa: rond(som(al_in_kassa, (x) => x.totaal)) };
    const totalen = { inkoop: rond(som(bonnen, (x) => x.totaal)), ...deel, verkoop: rond(deel.facturen + deel.kassa + deel.al_in_kassa) };
    const totaal_km = rond(som(b.ritten, (x) => x.zakelijke_km));
    const los = b.zonder_datum;
    const let_op = [
        ...kassabonVragen(b.facturen.filter(teltAlsOmzet)).map((v) => `Factuur ${v}.`),
        ...bonnen.filter((x) => Math.abs(x.netto + x.btw_9 + x.btw_21 - x.totaal) > 0.05).map((x) =>
            `Bon van ${x.leverancier_naam} (${x.datum ? x.datum.split('-').reverse().join('-') : 'zonder datum'}): netto en btw zijn samen ${euro(x.netto + x.btw_9 + x.btw_21)}, maar het totaal is ${euro(x.totaal)}.`),
        ...(r.gaten.length ? [`${plural(r.gaten.length, 'verkoopregel', 'verkoopregels')} zonder bruikbaar btw-tarief, samen ${euro(r.gaten_bedrag)}: wel omzet, maar niet ingedeeld bij 1a of 1b.`] : []),
        ...(los?.aantal ? [`${plural(los.aantal, 'bon heeft', 'bonnen hebben')} geen datum en ${los.aantal === 1 ? 'staat' : 'staan'} daarom in geen enkel pakket: ${euro(los.bedrag)}.`] : []),
    ];

    const pdf: PdfPakketInput = {
        org_name: b.org.naam, org_btw_nr: b.org.btw_nummer, boekhouder_naam: b.org.boekhouder_naam, retentie_jaar: b.org.retentie_jaar,
        period_label: periode.label, period_start: periode.start, period_end: periode.eind, generated_at: b.gemaakt_op,
        bestandsnaam: `boekhouding-${periode.bestand}.pdf`,
        bonnen, facturen, kassa, al_in_kassa,
        kilometers: b.ritten.length ? { ritten: [...b.ritten], totaal_km, totaal_aftrekbaar_eur: rond(som(b.ritten, (x) => x.bedrag_eur)), tarief_per_km: tariefVoorJaar(periode.jaar) } : undefined,
        rubrieken: r, totalen, voorraadwaarde_eur: b.voorraadwaarde, let_op,
    };
    return { periode, pdf, csv: maakCsv(b, pdf), csv_naam: `boekhouding-${periode.bestand}.csv`, totalen, let_op };
}

/* ── CSV ────────────────────────────────────────────────────────────────── */

/** Een tekst die met = + - of @ begint, start in Excel als formule. Een ' ervoor houdt het tekst. */
const vakje = (s: string | null | undefined) => {
    const t = s && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s ?? '';
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};
const bedrag = (n: number) => (rond(n) || 0).toFixed(2);
const KOPPEN = ['type', 'datum', 'leverancier_of_klant', 'omschrijving', 'rgs_code', 'rgs_label', 'event', 'netto_eur', 'btw_9_eur', 'btw_21_eur', 'totaal_eur'];

function maakCsv(b: PakketBronnen, pdf: PdfPakketInput): string {
    const r = b.rubrieken, { totalen, kilometers } = pdf;
    /** Zelfde elf vakjes als de koppen; een leeg vakje blijft leeg. */
    const rij = (tekst: (string | null | undefined)[], netto?: number, btw9?: number, btw21?: number, totaal?: number) =>
        [...Array.from({ length: 7 }, (_, i) => vakje(tekst[i])), ...[netto, btw9, btw21, totaal].map((n) => (n === undefined ? '' : bedrag(n)))].join(',');
    const verkoop = (soort: string, x: PdfVerkoop, wie: string, wat: string, code?: string | null) =>
        rij([soort, x.datum, wie, wat, code || 'WOpbCat', (code && RGS_BY_CODE[code]?.label) || 'Omzet catering — food'], x.netto, x.btw_9, x.btw_21, x.totaal);

    return [
        KOPPEN.join(','),
        ...pdf.bonnen.map((x) => rij(['inkoop', x.datum, x.leverancier_naam, (x.rgs_label ?? '') + (x.notities ? ` — ${x.notities}` : ''), x.rgs_code, x.rgs_label, x.event_naam], x.netto, x.btw_9, x.btw_21, x.totaal)),
        ...pdf.facturen.map((x) => verkoop('verkoop', x, x.client_naam, `Factuur ${x.nummer}`, x.rgs_code)),
        ...pdf.kassa.map((x) => verkoop('kassa', x, 'Kassaverkoop', 'Kassa en webshop (dagtotaal)')),
        /* Zo'n factuur staat hierboven twee keer: bij de facturen en in het dagtotaal van de kassa. */
        ...pdf.al_in_kassa.map((x) => verkoop('dubbel_eraf', x, x.client_naam, `Factuur ${x.nummer} hoort bij kassabon ${x.kassabon}, staat al in de kassa`)),
        '',
        rij(['TOTAAL INKOOP'], undefined, undefined, undefined, totalen.inkoop),
        rij(['TOTAAL VERKOOP'], undefined, undefined, undefined, totalen.verkoop),
        ...(kilometers ? [
            '',
            `-- KILOMETERREGISTRATIE — ${kilometers.tarief_per_km.toFixed(2)}/km Belastingdienst-tarief --`,
            ...kilometers.ritten.map((x) => rij(['kilometers', x.datum, `${x.vertrek} → ${x.aankomst}`, x.doel || x.event_naam, 'WBedReisOv', 'Reiskosten — kilometeraftrek', x.event_naam], x.bedrag_eur, 0, 0, x.bedrag_eur)),
            rij(['TOTAAL KILOMETERAFTREK', '', '', '', '', '', `${kilometers.totaal_km} km`], undefined, undefined, undefined, kilometers.totaal_aftrekbaar_eur),
        ] : []),
        '',
        'BTW SAMENVATTING (gelijk aan het aangiftescherm):',
        rij(['1a hoog tarief 21% — omzet'], r.rubriek_1a.omzet, undefined, r.rubriek_1a.btw),
        rij(['1b laag tarief 9% — omzet'], r.rubriek_1b.omzet, r.rubriek_1b.btw),
        ...(r.kassa.regels ? [rij(['  waarvan kassa'], r.kassa.omzet_laag + r.kassa.omzet_hoog, r.kassa.btw_laag, r.kassa.btw_hoog)] : []),
        ...(r.rubriek_4a.btw ? [rij(['4a verlegd buiten EU'], r.rubriek_4a.omzet, undefined, r.rubriek_4a.btw)] : []),
        ...(r.rubriek_4b.btw ? [rij(['4b verlegd binnen EU'], r.rubriek_4b.omzet, undefined, r.rubriek_4b.btw)] : []),
        rij(['5b voorbelasting 9% (bevestigde bonnen)'], undefined, r.rubriek_5b_detail.laag),
        rij(['5b voorbelasting 21% (bevestigde bonnen incl. verlegd)'], undefined, undefined, r.rubriek_5b_detail.hoog + r.rubriek_5b_detail.verlegd),
        ...(r.voorbelasting_onbevestigd ? [rij([`NIET meegeteld: BTW op ${r.voorbelasting_onbevestigd_count} bon(nen) die nog op bevestiging wacht(en)`], undefined, undefined, undefined, r.voorbelasting_onbevestigd)] : []),
        ...pdf.let_op.map((z) => rij([`LET OP: ${z}`])),
        '',
        rij(['Totaal voorbelasting (5b)'], undefined, undefined, undefined, r.rubriek_5b),
        rij(['Totaal verschuldigd (5a)'], undefined, undefined, undefined, r.rubriek_5a),
        rij(['Af te dragen (verschuldigd − voorbelasting)'], undefined, undefined, undefined, r.saldo),
    ].join('\n');
}

/* ── Samenvatting en mail ───────────────────────────────────────────────── */

/** Dezelfde regels voor de mail en het leesmij-bestand in de zip. */
export function samenvatting(p: Pakket): [string, string][] {
    const { totalen: t, pdf } = p, saldo = pdf.rubrieken.saldo;
    return [
        [`Inkoopbonnen (${pdf.bonnen.length})`, euro(t.inkoop)],
        [`Facturen (${pdf.facturen.length})`, euro(t.facturen)],
        ['Kassa en webshop', euro(t.kassa)],
        ...(pdf.al_in_kassa.length ? [['Facturen die al in de kassa staan', euro(t.al_in_kassa)] as [string, string]] : []),
        ['Totaal verkoop', euro(t.verkoop)],
        [saldo < 0 ? 'Btw terug te krijgen' : 'Btw te betalen', euro(Math.abs(saldo))],
        ...(pdf.kilometers ? [[`Kilometeraftrek (${pdf.kilometers.totaal_km.toLocaleString('nl-NL')} km)`, euro(pdf.kilometers.totaal_aftrekbaar_eur)] as [string, string]] : []),
    ];
}

/** De punten uit het pakket, plus de btw die nog op een bevestiging wacht. */
export function nakijken(p: Pakket): string[] {
    const { voorbelasting_onbevestigd: open, voorbelasting_onbevestigd_count: n } = p.pdf.rubrieken;
    return [...(open ? [`Btw op ${plural(n, 'bon', 'bonnen')} is nog niet bevestigd en telt niet mee: ${euro(open)}.`] : []), ...p.let_op];
}

export function pakketMail(p: Pakket, { bericht = '' }: { bericht?: string }): { onderwerp: string; tekst: string; html: string } {
    const { pdf } = p, zaak = pdf.org_name, label = p.periode.label, aanhef = `Beste ${pdf.boekhouder_naam || 'boekhouder'},`;
    const regels = samenvatting(p), punten = nakijken(p), eigen = bericht.trim();
    const intro = `Hierbij de boekhouding van ${zaak} voor ${label}. De bedragen voor inkoop en verkoop zijn met btw.`;
    const bijlagen = [`${pdf.bestandsnaam}: btw-overzicht, inkoopbonnen, facturen en kassa`, `${p.csv_naam}: dezelfde regels om in te lezen`];
    const slot = 'De bedragen komen uit de bonnen, facturen en kassa in BBQ Architect. De RGS-codes zijn een voorstel. Vragen? Beantwoord gewoon deze mail.';

    const tekst = [
        aanhef, '', intro, ...(eigen ? ['', eigen] : []),
        '', ...regels.map(([k, v]) => `- ${k}: ${v}`),
        ...(punten.length ? ['', 'Nog nakijken:', ...punten.map((z) => `- ${z}`)] : []),
        '', 'Bijlagen:', ...bijlagen.map((z) => `- ${z}`), '', slot,
    ].join('\n');

    const alinea = (s: string) => `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;">${s}</p>`;
    const lijst = (kop: string, zinnen: string[]) => `<p style="margin:18px 0 6px;font-size:14px;font-weight:600;">${kop}</p><ul style="margin:0 0 14px;padding-left:18px;font-size:13px;line-height:1.6;color:#444;">${zinnen.map((z) => `<li>${escH(z).replace(/€ /g, '€\u00a0')}</li>`).join('')}</ul>`;
    const html = `<!DOCTYPE html>
<html lang="nl"><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f5f5f0;padding:24px;color:#222;">
<table role="presentation" style="max-width:560px;width:100%;margin:0 auto;background:#fff;border-radius:12px;border-top:4px solid #c4a35a;"><tr><td style="padding:28px;">
<h1 style="margin:0 0 16px;font-size:18px;">Boekhouder-pakket ${escH(label)}</h1>
${alinea(escH(aanhef))}${alinea(escH(intro))}
${eigen ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;padding:12px 14px;background:#f5f5f0;border-radius:8px;">${escH(eigen).replace(/\r?\n/g, '<br>')}</p>` : ''}
<table style="width:100%;font-size:14px;border-collapse:collapse;">
${regels.map(([k, v]) => `<tr><td style="padding:5px 0;color:#555;">${escH(k)}</td><td style="padding:5px 0;text-align:right;white-space:nowrap;${/^(Totaal|Btw)/.test(k) ? 'font-weight:600;' : ''}">${escH(v)}</td></tr>`).join('\n')}
</table>
${punten.length ? lijst('Nog nakijken', punten) : ''}${lijst('Bijlagen', bijlagen)}
<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#777;padding-top:14px;border-top:1px solid #eee;">${escH(slot)}</p>
</td></tr></table>
</body></html>`;
    return { onderwerp: `Boekhouder-pakket ${zaak}, ${label}`, tekst, html };
}
