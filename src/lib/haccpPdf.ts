/**
 * NVWA HACCP-rapport — branded PDF voor controle.
 *
 * Genereert een professioneel PDF-dossier met:
 *  - Bedrijfsnaam bovenaan, als die bekend is
 *  - De klus (naam, datum, tijd, gasten), voor zover ingevuld
 *  - Hoeveel controles zijn ingevuld, afwijken of niet ingevuld zijn
 *  - De tabel met elke controle: de eigen meting, of "niet ingevuld"
 *  - Footer met juridische bron-referenties (EU 852/2004, Warenwetbesluit)
 *
 * Zonder minstens één echte meting komt er geen pdf.
 *
 * Gebruikt jspdf + jspdf-autotable (al in deps voor offerte-PDF's).
 */
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

import type { HaccpCheck, HaccpLogEntry, HaccpEvent } from '@/app/haccp/_data';
import { typeInfo } from '@/app/haccp/_data';
import { maakDossier } from '@/lib/haccp/metingen';

export interface NvwaPdfInput {
    event: HaccpEvent;
    checks: HaccpCheck[];
    logEntries: Record<string, HaccpLogEntry>;
    orgName?: string;
    generatedAt?: Date;
    /** Uit het archief: alleen de metingen zijn bekend, niet wat er gepland was. */
    alleenMetingen?: boolean;
}

const STATUS_TEKST = { ok: 'OK', afwijking: 'AFWIJKING', genoteerd: 'GENOTEERD' } as const;

/* Het standaardlettertype van een pdf kent ≥ en ≤ niet en zet er rommel neer. */
function leesbaar(tekst: string): string {
    return tekst.replace(/\s*≥\s*/g, ' min. ').replace(/\s*≤\s*/g, ' max. ').trim();
}

const NVWA_REFS = [
    'EU Verordening (EG) Nr. 852/2004 — HACCP-beginselen',
    'EU Verordening (EG) Nr. 853/2004 — Dierlijke producten',
    'Warenwetbesluit Hygiëne — Nederlandse aanvullende eisen',
    'NVWA Infoblad 75 — Regenereren vleesproducten',
];

export function generateNvwaHaccpPdf(input: NvwaPdfInput): jsPDF {
    const dossier = maakDossier(input.checks, input.logEntries);
    if (dossier.ingevuld === 0) throw new Error('Er zijn geen metingen, dus er valt geen dossier te maken.');

    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const MARGIN = 40;
    const now = input.generatedAt ?? new Date();

    /* ── Header ──────────────────────────────────────────── */
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(20, 20, 20);
    doc.text('NVWA HACCP-Dossier', MARGIN, 60);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(120, 120, 120);
    doc.text(
        `${input.orgName ? `${input.orgName} · ` : ''}gemaakt op ${now.toLocaleDateString('nl-NL')} ${now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`,
        MARGIN,
        76,
    );

    // Brand bar
    doc.setFillColor(255, 191, 0);
    doc.rect(MARGIN, 84, W - 2 * MARGIN, 2, 'F');

    /* ── Event-meta ──────────────────────────────────────── */
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(20, 20, 20);
    doc.text(input.event.title, MARGIN, 110);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(80, 80, 80);
    const metaLines = [
        input.event.date ? `Datum: ${input.event.dayLabel ?? input.event.date}` : null,
        input.event.guests ? `Gasten: ${input.event.guests}` : null,
        input.event.servingTime ? `Serveertijd: ${input.event.servingTime}` : null,
        input.event.location ? `Locatie: ${input.event.location}` : null,
    ].filter(Boolean) as string[];
    metaLines.forEach((line, i) => {
        doc.text(line, MARGIN, 128 + i * 14);
    });

    /* ── Stats grid ──────────────────────────────────────── */
    const statsY = 128 + metaLines.length * 14 + 16;
    const tileWidth = (W - 2 * MARGIN - 24) / 4;
    const GRIJS: [number, number, number] = [80, 80, 80];
    const ORANJE: [number, number, number] = [245, 158, 11];
    const tiles = [
        { label: input.alleenMetingen ? 'Metingen' : 'Controles', value: dossier.regels.length, color: GRIJS },
        { label: 'Ingevuld', value: dossier.ingevuld, color: GRIJS },
        { label: 'Afwijkingen', value: dossier.afwijkingen, color: dossier.afwijkingen > 0 ? ORANJE : GRIJS },
        { label: 'Niet ingevuld', value: dossier.nietIngevuld, color: dossier.nietIngevuld > 0 ? ORANJE : GRIJS },
    ].filter((t) => !input.alleenMetingen || !t.label.endsWith('ngevuld'));
    tiles.forEach((tile, i) => {
        const x = MARGIN + i * (tileWidth + 8);
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.5);
        doc.roundedRect(x, statsY, tileWidth, 56, 6, 6);
        doc.setFontSize(18);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(tile.color[0], tile.color[1], tile.color[2]);
        doc.text(String(tile.value), x + 12, statsY + 26);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(120, 120, 120);
        doc.text(tile.label.toUpperCase(), x + 12, statsY + 44);
    });

    /* ── Anomaly banner ──────────────────────────────────── */
    let tableY = statsY + 56 + 20;
    if (dossier.afwijkingen > 0) {
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(245, 158, 11);
        doc.roundedRect(MARGIN, tableY, W - 2 * MARGIN, 32, 4, 4, 'FD');
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(146, 64, 14);
        doc.text(`${dossier.afwijkingen} afwijking${dossier.afwijkingen > 1 ? 'en' : ''}`, MARGIN + 12, tableY + 14);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(120, 120, 120);
        doc.text('De gemeten waarden staan er zoals ze zijn ingevoerd.', MARGIN + 12, tableY + 26);
        tableY += 48;
    }

    /* ── Registratie-tabel ───────────────────────────────── */
    /* Vaste breedtes in pt; Controle krijgt wat overblijft. Anders breekt "Gepland"
       midden in het woord en wordt een notitie een kolom van één letter breed. */
    const kolommen = [
        { kop: '#', breed: 20 },
        { kop: 'Controle', breed: 'auto' as const },
        { kop: 'Soort', breed: 54 },
        { kop: 'Norm', breed: 62, plan: true },
        { kop: 'Gepland', breed: 42, plan: true },
        { kop: 'Gemeten', breed: 44 },
        { kop: 'Waarde', breed: input.alleenMetingen ? 120 : 72 },
        { kop: 'Status', breed: 70 },
        { kop: 'Door', breed: input.alleenMetingen ? 72 : 62 },
    ].filter((k) => !input.alleenMetingen || !k.plan);
    const tableRows = dossier.regels.map(({ check: c, entry }, i) => {
        const cel: Record<string, string> = {
            '#': String(i + 1),
            Controle: leesbaar(c.label),
            Soort: typeInfo(c.type).label,
            Norm: leesbaar(c.target) || '—',
            Gepland: c.time || '—',
            Gemeten: entry?.at ?? '—',
            Waarde: entry ? leesbaar(entry.val) : '—',
            Status: entry ? STATUS_TEKST[entry.status] : 'NIET INGEVULD',
            Door: entry?.by ?? '—',
        };
        return kolommen.map((k) => cel[k.kop]);
    });
    const STATUS_KOLOM = kolommen.findIndex((k) => k.kop === 'Status');

    autoTable(doc, {
        startY: tableY,
        head: [kolommen.map((k) => k.kop)],
        body: tableRows,
        theme: 'grid',
        rowPageBreak: 'avoid',
        styles: { cellPadding: 4 },
        headStyles: {
            fillColor: [30, 30, 32],
            textColor: 240,
            fontSize: 8,
            fontStyle: 'bold',
        },
        bodyStyles: { fontSize: 8, textColor: 60 },
        alternateRowStyles: { fillColor: [248, 248, 248] },
        didParseCell: (data) => {
            if (data.section !== 'body' || data.column.index !== STATUS_KOLOM) return;
            const status = String(data.cell.raw);
            if (status === 'OK') data.cell.styles.textColor = [34, 197, 94];
            if (status === 'AFWIJKING' || status === 'NIET INGEVULD') {
                data.cell.styles.textColor = ORANJE;
                data.cell.styles.fontStyle = 'bold';
            }
        },
        columnStyles: Object.fromEntries(kolommen.map((k, i) => [i, { cellWidth: k.breed, fontStyle: k.kop === 'Waarde' ? 'bold' : 'normal' }])),
        margin: { left: MARGIN, right: MARGIN },
    });

    /* ── Footer met juridische bronnen ───────────────────── */
    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? tableY + 200;
    let footerY = finalY + 24;
    /* Het blok is zo'n 115 pt hoog en onderaan staat nog een regel. */
    if (footerY > doc.internal.pageSize.getHeight() - 160) {
        doc.addPage();
        footerY = 60;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text('Over deze gegevens', MARGIN, footerY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    doc.text(
        input.alleenMetingen
            ? 'Elke meting is door een ingelogde gebruiker bevestigd. Dit overzicht bevat alleen metingen;\ncontroles die gepland waren maar zijn overgeslagen, staan er niet in.'
            : "Elke meting is door een ingelogde gebruiker bevestigd. Een controle zonder meting staat als 'niet ingevuld'.\nDe lijst met controles is met hulp van AI opgesteld, de metingen niet.",
        MARGIN,
        footerY + 14,
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text('Toegepaste regelgeving', MARGIN, footerY + 60);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    NVWA_REFS.forEach((ref, i) => {
        doc.text(`• ${ref}`, MARGIN, footerY + 76 + i * 12);
    });

    // Page numbering
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(160, 160, 160);
        doc.text(
            `${i} / ${pageCount}`,
            W - MARGIN,
            doc.internal.pageSize.getHeight() - 20,
            { align: 'right' },
        );
        doc.text('Gemaakt met BBQ Architect', MARGIN, doc.internal.pageSize.getHeight() - 20);
    }

    return doc;
}

export function downloadNvwaHaccpPdf(input: NvwaPdfInput, filename?: string) {
    const doc = generateNvwaHaccpPdf(input);
    const safeName = (input.event.title || 'haccp-event').replace(/[^a-z0-9-]+/gi, '_').toLowerCase();
    doc.save(filename ?? `HACCP_${safeName}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
