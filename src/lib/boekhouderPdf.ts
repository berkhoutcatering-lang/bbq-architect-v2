/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * De PDF voor de boekhouder: btw per rubriek, inkoop per kostensoort en alle verkoop.
 *
 * Tekent alleen. De bedragen komen kant-en-klaar uit `maakPakket` (boekhouderPakket.ts); reken hier niets
 * opnieuw uit, behalve de tussentellingen onder een tabel.
 *
 * jsPDF server-side: runtime moet 'nodejs' zijn (geen edge), max 10MB output.
 */

import { jsPDF } from 'jspdf';
import autoTable, { type UserOptions } from 'jspdf-autotable';
import type { BtwAangifteRubrieken } from './financeAnalytics';
import { rgsLookup } from './rgsCategories';
import { plural } from './utils';

export interface PdfBon {
  datum: string | null;
  leverancier_naam: string;
  rgs_code: string | null;
  rgs_label: string | null;
  event_naam?: string | null;
  netto: number;
  btw_9: number;
  btw_21: number;
  totaal: number;
  notities?: string | null;
}

/** Verkoop: `netto` is zonder btw, `totaal` met btw. */
export interface PdfVerkoop {
  datum: string | null;
  netto: number;
  btw_9: number;
  btw_21: number;
  totaal: number;
}

export interface PdfFactuur extends PdfVerkoop {
  nummer: string;
  client_naam: string;
  rgs_code: string | null;
}

/** Het deel van een factuur dat ook in de kassa staat, als negatief bedrag. */
export interface PdfAlInKassa extends PdfVerkoop {
  nummer: string;
  client_naam: string;
  kassabon: string;
}

export interface PdfRit {
  datum: string | null;
  vertrek: string;
  aankomst: string;
  doel?: string | null;
  zakelijke_km: number;
  bedrag_eur: number;
  event_naam?: string | null;
}

export interface PdfKilometers {
  ritten: PdfRit[];
  totaal_km: number;
  totaal_aftrekbaar_eur: number;
  tarief_per_km: number; // €0.23 voor 2026
}

export interface PdfPakketInput {
  org_name: string;
  org_address?: string;
  org_btw_nr?: string;
  boekhouder_naam?: string;
  period_label: string;          // "Mei 2026"
  period_start: string;          // "2026-05-01"
  period_end: string;            // "2026-05-31"
  generated_at: string;          // ISO timestamp
  retentie_jaar?: number;        // 7 default — staat in PDF voet
  bestandsnaam: string;
  bonnen: PdfBon[];
  facturen: PdfFactuur[];
  /** Kassa en webshop samen, één rij per dag. */
  kassa: PdfVerkoop[];
  al_in_kassa: PdfAlInKassa[];
  kilometers?: PdfKilometers;
  /** Precies de rubrieken van het aangiftescherm. */
  rubrieken: BtwAangifteRubrieken;
  /** Met btw. */
  totalen: { inkoop: number; facturen: number; kassa: number; al_in_kassa: number; verkoop: number };
  /** De voorraad van dit moment, niet van het einde van de periode. */
  voorraadwaarde_eur: number;
  let_op: string[];
}

const GOLD = '#c4a35a';
const INK = '#111111';
const MUTED = '#666666';

const fmtKm = (n: number) => n.toLocaleString('nl-NL', { maximumFractionDigits: 1 });

/** Het lettertype van de PDF kent alleen West-Europese tekens. Eén vreemd teken maakt anders de hele regel onleesbaar. */
const PDF_TEKENS = /[\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;
const LOSSE_LETTERS: Record<string, string> = { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', ı: 'i', '→': '-', '\u202f': ' ', '\u2009': ' ' };
const leesbareTekst = (s: string) => [...s.normalize('NFC')].map((c) =>
  PDF_TEKENS.test(c) ? c : LOSSE_LETTERS[c] ?? ([...c.normalize('NFD')].filter((d) => PDF_TEKENS.test(d)).join(''))).join('');
function leesbaar<T>(x: T): T {
  if (typeof x === 'string') return leesbareTekst(x) as T;
  if (Array.isArray(x)) return x.map(leesbaar) as T;
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, leesbaar(v)])) as T;
  return x;
}

function fmtEur(n: number): string {
  const v = Math.round((Number(n) || 0) * 100) / 100 || 0; /* geen -0,00 */
  return v.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
  if (isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('nl-NL', { day: '2-digit', month: 'short', year: 'numeric' });
}

/**
 * Bouw de PDF en returneer als base64 (zonder data-URL prefix).
 * Server-side gebruikt deze functie en stuurt het base64-bytes terug naar
 * client of Resend attachment.
 */
export function generateBoekhouderPdf(invoer: PdfPakketInput): { base64: string; filename: string } {
  const input = leesbaar(invoer);
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const margin = 40;
  /** Ruimte voor de drie voetregels, anders schrijft een lange tabel eroverheen. */
  const onder = 48;
  /** Net breed genoeg voor "06 dec 2026" op één regel. */
  const DATUM_BREEDTE = 62;
  /** Elke tabel ziet er hetzelfde uit: vanaf kolom `getallen` rechts uitgelijnd, het totaal alleen onder de laatste regel. */
  const tabel = (getallen: number): UserOptions => ({
    styles: { fontSize: 9, cellPadding: 4, textColor: '#222222' },
    headStyles: { fillColor: '#f5f5f0', textColor: INK, fontStyle: 'bold' },
    footStyles: { fillColor: '#fafafa', textColor: INK, fontStyle: 'bold' },
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
    didParseCell: (c) => { if (c.column.index >= getallen) c.cell.styles.halign = 'right'; },
    margin: { left: margin, right: margin, bottom: onder },
  });
  let y = margin;

  // ─── Cover ─────────────────────────────────────────────
  doc.setFillColor(GOLD);
  doc.rect(0, 0, W, 6, 'F'); // gold strip top

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(MUTED);
  doc.setFontSize(9);
  doc.text('BOEKHOUDER-PAKKET', margin, y + 30);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(INK);
  doc.setFontSize(28);
  doc.text(input.period_label, margin, y + 64);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(MUTED);
  doc.text(input.org_name, margin, y + 86);
  if (input.org_btw_nr) doc.text(`Btw-nr: ${input.org_btw_nr}`, margin, y + 100);
  doc.text(`Periode: ${fmtDate(input.period_start)} – ${fmtDate(input.period_end)}`, margin, y + 114);
  doc.text(`Gemaakt op: ${fmtDate(input.generated_at)}`, margin, y + 128);
  if (input.boekhouder_naam) doc.text(`Voor: ${input.boekhouder_naam}`, margin, y + 142);

  y = 180;

  // BTW-tabel — rubrieken zoals op het aangiftescherm (1a = 21%, 1b = 9%): [naam, omzet, btw]
  const r = input.rubrieken;
  const btwLines: Array<[string, number | null, number]> = [
    ['Rubriek 1a — Omzet met 21% btw', r.rubriek_1a.omzet, r.rubriek_1a.btw],
    ['Rubriek 1b — Omzet met 9% btw', r.rubriek_1b.omzet, r.rubriek_1b.btw],
  ];
  if (r.rubriek_4a.btw) btwLines.push(['Rubriek 4a — Verlegd, buiten de EU', r.rubriek_4a.omzet, r.rubriek_4a.btw]);
  if (r.rubriek_4b.btw) btwLines.push(['Rubriek 4b — Verlegd, binnen de EU', r.rubriek_4b.omzet, r.rubriek_4b.btw]);
  btwLines.push(
    ['Rubriek 5a — Verschuldigde btw', null, r.rubriek_5a],
    ['Rubriek 5b — Voorbelasting (alleen bevestigde bonnen)', null, r.rubriek_5b],
  );
  const notities: string[] = [];
  if (r.rubriek_5b) notities.push(`Voorbelasting: € ${fmtEur(r.rubriek_5b_detail.laag)} tegen 9% en € ${fmtEur(r.rubriek_5b_detail.hoog + r.rubriek_5b_detail.verlegd)} tegen 21% (met verlegde btw erbij).`);
  if (r.voorbelasting_onbevestigd) notities.push(`Niet meegeteld: € ${fmtEur(r.voorbelasting_onbevestigd)} btw op ${plural(r.voorbelasting_onbevestigd_count, 'bon', 'bonnen')}, want die is nog niet bevestigd.`);
  const blokHoogte = 72 + btwLines.length * 16 + notities.length * 14 + 40;

  // ─── BTW-aangifte-blok ─────────────────────────────────
  doc.setFillColor(245, 245, 240);
  doc.rect(margin, y, W - margin * 2, blokHoogte, 'F');
  doc.setDrawColor(GOLD);
  doc.setLineWidth(1);
  doc.line(margin, y, margin, y + blokHoogte);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(INK);
  doc.text('Btw-aangifte (concept)', margin + 14, y + 22);

  const rechts = W - margin - 14;
  const omzetKolom = rechts - 90;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(MUTED);
  doc.text('Controleer de bedragen voordat je ze overneemt bij de Belastingdienst.', margin + 14, y + 36);
  doc.text('Omzet', omzetKolom, y + 56, { align: 'right' });
  doc.text('Btw', rechts, y + 56, { align: 'right' });

  let by = y + 72;
  doc.setFontSize(10);
  doc.setTextColor(INK);
  btwLines.forEach(function ([label, omzet, btw]) {
    doc.setFont('helvetica', 'normal');
    doc.text(label, margin + 14, by);
    if (omzet !== null) doc.text(`€ ${fmtEur(omzet)}`, omzetKolom, by, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(`€ ${fmtEur(btw)}`, rechts, by, { align: 'right' });
    by += 16;
  });
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(MUTED);
  notities.forEach(function (zin) { doc.text(zin, margin + 14, by); by += 14; });

  // Totaal-regel
  doc.setDrawColor(200, 200, 200);
  doc.line(margin + 14, by - 4, rechts, by - 4);
  by += 14;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(INK);
  doc.text(r.saldo < 0 ? 'Terug te krijgen van de Belastingdienst' : 'Te betalen aan de Belastingdienst', margin + 14, by);
  doc.setTextColor(r.saldo < 0 ? '#2d8c4f' : '#a83232');
  doc.text(`€ ${fmtEur(Math.abs(r.saldo))}`, rechts, by, { align: 'right' });

  y += blokHoogte + 20;

  // ─── Samenvatting ─────────────────────────────────────
  doc.setTextColor(INK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Samenvatting', margin, y);
  y += 18;

  const sumLines = [
    [`Inkoop: ${plural(input.bonnen.length, 'bon', 'bonnen')} (incl. btw)`, `€ ${fmtEur(input.totalen.inkoop)}`],
    [`Verkoop: ${plural(input.facturen.length, 'factuur', 'facturen')}`, `€ ${fmtEur(input.totalen.facturen)}`],
    [`Verkoop: ${plural(input.kassa.length, 'dag', 'dagen')} kassa en webshop`, `€ ${fmtEur(input.totalen.kassa)}`],
  ];
  if (input.al_in_kassa.length > 0) sumLines.push(['Af: facturen die ook in de kassa staan', `€ ${fmtEur(input.totalen.al_in_kassa)}`]);
  sumLines.push(['Totaal verkoop (incl. btw)', `€ ${fmtEur(input.totalen.verkoop)}`]);
  if (input.kilometers && input.kilometers.ritten.length > 0) {
    sumLines.push([
      `Kilometeraftrek (${fmtKm(input.kilometers.totaal_km)} km × € ${fmtEur(input.kilometers.tarief_per_km)})`,
      `€ ${fmtEur(input.kilometers.totaal_aftrekbaar_eur)}`,
    ]);
  }
  sumLines.push([`Voorraadwaarde op ${fmtDate(input.generated_at)}`, `€ ${fmtEur(input.voorraadwaarde_eur)}`]);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(MUTED);
  sumLines.forEach(function ([k, v]) {
    doc.text(k, margin, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(INK);
    doc.text(v, W - margin, y, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(MUTED);
    y += 14;
  });

  // ─── Nog nakijken ─────────────────────────────────────
  if (input.let_op.length > 0) {
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(INK);
    doc.text('Nog nakijken', margin, y);
    y += 4;
    autoTable(doc, {
      startY: y + 4,
      body: input.let_op.map((zin) => [zin]),
      theme: 'plain',
      styles: { fontSize: 9, cellPadding: { top: 3, bottom: 3, left: 8, right: 4 }, textColor: INK, fillColor: '#fbf3df' },
      margin: { left: margin, right: margin, bottom: onder },
    });
    y = (doc as any).lastAutoTable.finalY;
  }

  // ─── BTW per RGS-code uitsplitsing ────────────────────
  // Aggregeer per RGS-code: aantal, netto, btw9, btw21, totaal
  if (input.bonnen.length > 0) {
    y += 20;
    if (y > H - 240) { doc.addPage(); y = margin; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(INK);
    doc.text('Btw per kostensoort (RGS)', margin, y);
    y += 6;

    const aggrMap = new Map<string, { count: number; netto: number; btw9: number; btw21: number; totaal: number }>();
    input.bonnen.forEach(function (b) {
      const code = b.rgs_code || 'WBedKostOv';
      const cur = aggrMap.get(code) || { count: 0, netto: 0, btw9: 0, btw21: 0, totaal: 0 };
      cur.count += 1;
      cur.netto += b.netto;
      cur.btw9 += b.btw_9;
      cur.btw21 += b.btw_21;
      cur.totaal += b.totaal;
      aggrMap.set(code, cur);
    });
    const aggrRows = Array.from(aggrMap.entries()).sort(function (a, b) { return b[1].totaal - a[1].totaal; });

    autoTable(doc, {
      startY: y + 4,
      head: [['Code', 'Kostensoort', 'Bonnen', 'Netto', 'Btw 9%', 'Btw 21%', 'Totaal']],
      body: aggrRows.map(function ([code, v]) {
        const meta = rgsLookup(code);
        return [
          code,
          meta?.label || 'Onbekend',
          String(v.count),
          fmtEur(v.netto),
          fmtEur(v.btw9),
          fmtEur(v.btw21),
          fmtEur(v.totaal),
        ];
      }),
      foot: [['', 'Totaal', String(input.bonnen.length),
        fmtEur(aggrRows.reduce(function (s, [, v]) { return s + v.netto; }, 0)),
        fmtEur(aggrRows.reduce(function (s, [, v]) { return s + v.btw9; }, 0)),
        fmtEur(aggrRows.reduce(function (s, [, v]) { return s + v.btw21; }, 0)),
        fmtEur(aggrRows.reduce(function (s, [, v]) { return s + v.totaal; }, 0)),
      ]],
      ...tabel(2),
      columnStyles: { 0: { cellWidth: 72, fontStyle: 'bold' }, 2: { cellWidth: 46 } },
    });
    y = (doc as any).lastAutoTable.finalY;
  }

  // ─── Investeringen (KIA-vraag) ────────────────────────
  const investeringen = input.bonnen.filter(function (b) {
    return b.rgs_code === 'WAfsInv' || (b.totaal >= 450 && (b.rgs_code === 'WBedKlGer' || b.rgs_code === 'WBedKostOv'));
  });
  if (investeringen.length > 0) {
    y += 20;
    if (y > H - 180) { doc.addPage(); y = margin; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(INK);
    doc.text('Investeringen — KIA-vraag', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(MUTED);
    const totaalInv = investeringen.reduce(function (s, b) { return s + b.totaal; }, 0);
    doc.text(
      `${plural(investeringen.length, 'bon', 'bonnen')} die een investering ${investeringen.length === 1 ? 'kan' : 'kunnen'} zijn, samen € ${fmtEur(totaalInv)}. De boekhouder beslist over de aftrek (KIA).`,
      margin, y + 14
    );
    y += 26;

    autoTable(doc, {
      startY: y,
      head: [['Datum', 'Leverancier', 'Omschrijving', 'RGS', 'Netto', 'Btw', 'Totaal']],
      body: investeringen.map(function (b) {
        return [
          fmtDate(b.datum),
          b.leverancier_naam || '—',
          (b.notities || b.rgs_label || '').substring(0, 50),
          b.rgs_code || '?',
          fmtEur(b.netto),
          fmtEur(b.btw_9 + b.btw_21),
          fmtEur(b.totaal),
        ];
      }),
      foot: [['', '', '', 'Totaal',
        fmtEur(investeringen.reduce(function (s, b) { return s + b.netto; }, 0)),
        fmtEur(investeringen.reduce(function (s, b) { return s + b.btw_9 + b.btw_21; }, 0)),
        fmtEur(totaalInv),
      ]],
      ...tabel(4),
      columnStyles: { 0: { cellWidth: DATUM_BREEDTE } },
    });
    y = (doc as any).lastAutoTable.finalY;
  }

  // ─── Kilometerregistratie-blok ────────────────────────
  if (input.kilometers && input.kilometers.ritten.length > 0) {
    y += 20;
    if (y > H - 200) { doc.addPage(); y = margin; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(INK);
    doc.text('Kilometeraftrek', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(MUTED);
    doc.text(
      `${plural(input.kilometers.ritten.length, 'rit', 'ritten')} · ${fmtKm(input.kilometers.totaal_km)} km × € ${fmtEur(input.kilometers.tarief_per_km)} (Belastingdienst-tarief) = € ${fmtEur(input.kilometers.totaal_aftrekbaar_eur)}`,
      margin, y + 14
    );
    y += 26;

    // Toon top-10 ritten (compact); rest is in CSV
    const showRows = input.kilometers.ritten.slice(0, 10);
    autoTable(doc, {
      startY: y,
      head: [['Datum', 'Van', 'Naar', 'Doel / Event', 'Km', 'Bedrag']],
      body: showRows.map(function (r) {
        return [
          fmtDate(r.datum), r.vertrek, r.aankomst,
          r.event_naam || r.doel || '',
          fmtKm(r.zakelijke_km), fmtEur(r.bedrag_eur),
        ];
      }),
      foot: [
        [
          '',
          input.kilometers.ritten.length > 10 ? `… +${input.kilometers.ritten.length - 10} meer in CSV` : '',
          '', 'Totaal',
          fmtKm(input.kilometers.totaal_km),
          fmtEur(input.kilometers.totaal_aftrekbaar_eur),
        ],
      ],
      ...tabel(4),
      columnStyles: { 0: { cellWidth: DATUM_BREEDTE }, 4: { cellWidth: 44 }, 5: { cellWidth: 56 } },
    });
    y = (doc as any).lastAutoTable.finalY;
  }

  // ─── Page 2 — Inkoop-bonnen ────────────────────────────
  doc.addPage();
  y = margin;
  doc.setFillColor(GOLD);
  doc.rect(0, 0, W, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(INK);
  doc.text('Inkoopbonnen', margin, y + 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(MUTED);
  doc.text(input.bonnen.length > 0 ? `${plural(input.bonnen.length, 'bon', 'bonnen')}, per kostensoort` : 'Geen inkoopbonnen in deze periode', margin, y + 36);

  // Groepeer per RGS-code
  const byCode = new Map<string, PdfBon[]>();
  input.bonnen.forEach(function (b) {
    const k = b.rgs_code || 'WBedKostOv';
    const list = byCode.get(k) || [];
    list.push(b);
    byCode.set(k, list);
  });

  y += 56;

  // Tabel per RGS-code-groep
  const sortedCodes = Array.from(byCode.keys()).sort();
  for (const code of sortedCodes) {
    const rows = byCode.get(code)!;
    const meta = rgsLookup(code);
    const groupTotal = rows.reduce(function (s, r) { return s + r.totaal; }, 0);
    const groupBtw9 = rows.reduce(function (s, r) { return s + r.btw_9; }, 0);
    const groupBtw21 = rows.reduce(function (s, r) { return s + r.btw_21; }, 0);

    if (y > H - 100) { doc.addPage(); y = margin; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(INK);
    doc.text(`${code} — ${meta?.label || 'Onbekend'}`, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(MUTED);
    doc.setFontSize(9);
    doc.text(`${plural(rows.length, 'bon', 'bonnen')} · € ${fmtEur(groupTotal)} totaal`, W - margin, y, { align: 'right' });
    y += 4;

    autoTable(doc, {
      startY: y + 4,
      head: [['Datum', 'Leverancier', 'Event', 'Netto', 'Btw 9%', 'Btw 21%', 'Totaal']],
      body: rows.map(function (r) {
        return [
          fmtDate(r.datum),
          r.leverancier_naam || '—',
          r.event_naam || '',
          fmtEur(r.netto),
          fmtEur(r.btw_9),
          fmtEur(r.btw_21),
          fmtEur(r.totaal),
        ];
      }),
      foot: [['', '', 'Subtotaal', fmtEur(rows.reduce(function (s, r) { return s + r.netto; }, 0)), fmtEur(groupBtw9), fmtEur(groupBtw21), fmtEur(groupTotal)]],
      ...tabel(3),
      columnStyles: { 0: { cellWidth: DATUM_BREEDTE } },
    });
    y = (doc as any).lastAutoTable.finalY + 20;
  }

  // ─── Verkoop: facturen, kassa en wat dubbel staat ──────
  doc.addPage();
  y = margin;
  doc.setFillColor(GOLD);
  doc.rect(0, 0, W, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(INK);
  doc.text('Verkoop', margin, y + 20);
  y += 44;

  const bedragen = (v: PdfVerkoop) => [fmtEur(v.netto), fmtEur(v.btw_9), fmtEur(v.btw_21), fmtEur(v.totaal)];
  const tel = (rijen: PdfVerkoop[]): PdfVerkoop => rijen.reduce(
    (s, v) => ({ datum: null, netto: s.netto + v.netto, btw_9: s.btw_9 + v.btw_9, btw_21: s.btw_21 + v.btw_21, totaal: s.totaal + v.totaal }),
    { datum: null, netto: 0, btw_9: 0, btw_21: 0, totaal: 0 });
  const cent = (n: number) => Math.round(n * 100) / 100;
  const opDeCent = (v: PdfVerkoop): PdfVerkoop => ({ ...v, netto: cent(v.netto), btw_9: cent(v.btw_9), btw_21: cent(v.btw_21), totaal: cent(v.totaal) });

  /** Een kop met een tabel eronder. De laatste vier vakjes zijn altijd netto, btw 9%, btw 21% en totaal. */
  function verkoopTabel(kop: string, uitleg: string, koppen: string[], rijen: string[][], totaal: string[]) {
    if (y > H - 140) { doc.addPage(); y = margin; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(INK);
    doc.text(kop, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(MUTED);
    doc.text(uitleg, margin, y + 13);
    y += 13;
    if (rijen.length > 0) {
      const n = koppen.length;
      autoTable(doc, {
        startY: y + 8,
        head: [[...koppen, 'Netto', 'Btw 9%', 'Btw 21%', 'Totaal']],
        body: rijen,
        foot: [totaal],
        ...tabel(n),
        columnStyles: {
          ...(koppen[0] === 'Datum' && n > 1 ? { 0: { cellWidth: DATUM_BREEDTE }, 1: { cellWidth: 62 } } : {}),
          ...Object.fromEntries([0, 1, 2, 3].map((i) => [n + i, { cellWidth: 62 }])),
        },
      });
      y = (doc as any).lastAutoTable.finalY;
    }
    y += 26;
  }

  verkoopTabel('Facturen',
    input.facturen.length > 0 ? 'Verstuurde facturen. Een concept of geannuleerde factuur staat er niet bij.' : 'Geen facturen in deze periode',
    ['Datum', 'Nr.', 'Klant', 'RGS'],
    input.facturen.map((f) => [fmtDate(f.datum), f.nummer, f.client_naam, f.rgs_code || 'WOpbCat', ...bedragen(f)]),
    ['', '', '', 'Totaal', ...bedragen(tel(input.facturen))]);

  verkoopTabel('Kassa en webshop',
    input.kassa.length > 0 ? 'Per dag, samen. De webshop telt op de dag dat er betaald is.' : 'Geen kassaverkoop in deze periode',
    ['Datum'],
    input.kassa.map((d) => [fmtDate(d.datum), ...bedragen(d)]),
    ['Totaal', ...bedragen(tel(input.kassa))]);

  if (input.al_in_kassa.length > 0) {
    verkoopTabel('Facturen die ook in de kassa staan',
      'Deze verkoop is al bij de kassa geteld, op de dag van de kassabon. Daarom gaat hij er hier één keer af.',
      ['Nr.', 'Kassabon'],
      input.al_in_kassa.map((a) => [a.nummer, a.kassabon, ...bedragen(a)]),
      ['', 'Totaal', ...bedragen(tel(input.al_in_kassa))]);
  }

  /* Per groep op de cent, zoals de samenvatting: anders kan het totaal hier een cent schelen. */
  const groepen: [string, PdfVerkoop][] = [
    ['Facturen', opDeCent(tel(input.facturen))],
    ['Kassa en webshop', opDeCent(tel(input.kassa))],
    ...(input.al_in_kassa.length > 0 ? [['Af: ook in de kassa', opDeCent(tel(input.al_in_kassa))] as [string, PdfVerkoop]] : []),
  ];
  verkoopTabel('Alles samen', r.gaten.length > 0 ? 'Rubriek 1a en 1b samen, plus de verkoop zonder btw-tarief.' : 'Sluit aan op rubriek 1a en 1b.', [''],
    groepen.map(([naam, x]) => [naam, ...bedragen(x)]), ['Totaal verkoop', ...bedragen(tel(groepen.map(([, x]) => x)))]);

  // ─── Voettekst op alle pagina's ───────────────────────
  const retentieJaar = input.retentie_jaar || 7;
  const generatedDt = new Date(input.generated_at);
  const bewaardTot = new Date(generatedDt.getFullYear() + retentieJaar, generatedDt.getMonth(), generatedDt.getDate());
  const bewaardTotStr = bewaardTot.toLocaleDateString('nl-NL', { day: '2-digit', month: 'short', year: 'numeric' });
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(MUTED);
    doc.text(
      `${input.org_name} · ${input.period_label} · pagina ${i} van ${pageCount}`,
      W / 2, H - 28, { align: 'center' }
    );
    doc.text(
      `Bewaartermijn: tot ${bewaardTotStr} (Art. 52 AWR, ${retentieJaar} jaar)`,
      W / 2, H - 18, { align: 'center' }
    );
    doc.text(
      'Gemaakt met BBQ Architect uit de bonnen, facturen en kassa',
      W / 2, H - 8, { align: 'center' }
    );
  }

  // Output als base64 (zonder data-URL prefix)
  const arrayBuffer = doc.output('arraybuffer');
  const base64 = Buffer.from(arrayBuffer).toString('base64');
  return { base64, filename: input.bestandsnaam };
}
