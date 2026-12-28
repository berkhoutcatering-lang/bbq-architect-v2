'use client';

// Het mailscherm op nepmails. Alles leeft in het geheugen van dit tabblad; er gaat niets naar Gmail of de database.
import { WAAROM_NIET } from '@/lib/mail/soortDocument';
import { useMemo } from 'react';
import MailScherm from '@/app/mailbox/_components/MailScherm';
import type { MailActies } from '@/app/mailbox/_components/mailActies';
import type { MailRij, OpenMail } from '@/app/mailbox/acties';
import type { Map } from '@/lib/mail/sorteer';

/* Vanaf het begin van dit uur, zodat server en browser dezelfde tijden tekenen. */
const DIT_UUR = Math.floor(Date.now() / 3_600_000) * 3_600_000;
const uurGeleden = (u: number) => new Date(DIT_UUR - u * 3_600_000 - 5 * 60_000).toISOString();
const even = (ms = 350) => new Promise<void>((r) => setTimeout(r, ms));

function rij(n: number, o: Partial<MailRij> & Pick<MailRij, 'van_naam' | 'van_email' | 'onderwerp' | 'stukje' | 'map'>, uren: number): MailRij {
    const prio = { aanvragen: 1, facturen: 2, vragen: 3, offertes: 4, overig: 9, verstuurd: 9 }[o.map];
    return {
        id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, aan: 'info@hop-bites.example', ontvangen_at: uurGeleden(uren), heeft_bijlage: false,
        map_reden: null, prio, status: 'open', afgehandeld_hoe: null, factuur_bedrag_cents: null, factuur_datum: null, factuur_gelezen_at: null, ...o,
    };
}

const BEGIN: MailRij[] = [
    rij(1, { van_naam: 'Sanne de Vries', van_email: 'sanne@voorbeeld.example', onderwerp: 'Nieuwe aanvraag van Sanne de Vries', stukje: 'Bedrijfsfeest op 14 juni, ongeveer 80 gasten, graag low & slow met een vegetarische optie.', map: 'aanvragen', map_reden: 'Kwam binnen via je aanvraagformulier' }, 1),
    rij(2, { van_naam: 'Tom Jansen', van_email: 'tom@voorbeeld.example', onderwerp: 'Verjaardag 50 jaar, kunnen jullie op 5 juli?', stukje: 'Hoi, we zoeken een bbq-cateraar voor zo’n 40 man in de tuin. Zijn jullie die dag nog vrij?', map: 'aanvragen', map_reden: 'Open aanvraag zonder offerte' }, 5),
    rij(3, { kistje: { uitslag: 'in_kistje', op: '', pogingen: 1, bonIds: [1], reden: null }, van_naam: 'Slagerij Voorbeeld', van_email: 'administratie@slagerij.example', onderwerp: 'Factuur 2026-1187', stukje: 'In de bijlage vindt u onze factuur voor de levering van week 49.', map: 'facturen', map_reden: 'Leverancier met een pdf-factuur', heeft_bijlage: true, factuur_bedrag_cents: 48735, factuur_datum: '2026-12-04', factuur_gelezen_at: uurGeleden(2) }, 3),
    rij(4, { kistje: { uitslag: 'niet', op: '', pogingen: 1, bonIds: [], reden: 'Er staat al een bon van € 109,00 van 8 december in het kistje. Is dit een andere aankoop? Zet hem er dan zelf bij.' }, van_naam: 'Groothandel Voorbeeld', van_email: 'facturen@groothandel.example', onderwerp: 'Uw factuur van december', stukje: 'Bijgaand ontvangt u de factuur. Betaling binnen 14 dagen.', map: 'facturen', map_reden: 'Leverancier met een pdf-factuur', heeft_bijlage: true, factuur_bedrag_cents: 10900, factuur_datum: '2026-12-16', factuur_gelezen_at: uurGeleden(20) }, 26),
    rij(12, { kistje: { uitslag: 'niet', op: '', pogingen: 1, bonIds: [], reden: WAAROM_NIET.credit, credit: true }, van_naam: 'Slagerij Voorbeeld', van_email: 'administratie@slagerij.example', onderwerp: 'Creditfactuur 2026-0042', stukje: 'In de bijlage vindt u de creditfactuur voor de retour.', map: 'facturen', map_reden: 'Leverancier met een pdf-factuur', heeft_bijlage: true, factuur_gelezen_at: uurGeleden(21) }, 27),
    rij(11, { van_naam: 'Hostingdienst', van_email: 'service@hosting.example', onderwerp: 'Je factuur voor december staat klaar', stukje: 'Je nieuwe factuur staat klaar in je klantomgeving.', map: 'facturen', map_reden: 'In Facturen omdat: factuurmelding zonder pdf (de factuur staat bij de afzender zelf)' }, 30),
    rij(5, { van_naam: 'Lotte Bakker', van_email: 'lotte@voorbeeld.example', onderwerp: 'Vraag over allergenen bij de brisket', stukje: 'Mijn schoonmoeder heeft een selderij-allergie. Zit dat in de rub of de saus?', map: 'vragen', map_reden: 'Vraag van een klant' }, 2),
    rij(13, { van_naam: 'Eva Mulder', van_email: 'eva@voorbeeld.example', onderwerp: 'Mijn borrelplank', stukje: 'Staat mijn borrelplank woensdag klaar?', map: 'vragen', map_reden: 'Vraag van een klant' }, 6),
    rij(14, { van_naam: 'Bram Kok', van_email: 'bram@voorbeeld.example', onderwerp: 'Hapjesplank', stukje: 'Ik wil graag een hapjesplank voor 6 personen bestellen.', map: 'aanvragen', map_reden: 'Aanvraag' }, 7),
    rij(6, { van_naam: 'Pieter Smit', van_email: 'pieter@voorbeeld.example', onderwerp: 'Re: Offerte OFF-2026-041', stukje: 'Dank voor de offerte! Kunnen we er nog een dessert bij doen, en wat kost dat extra?', map: 'offertes', map_reden: 'Antwoord op een verstuurde offerte' }, 8),
    rij(7, { van_naam: 'Een heel lange afzendernaam van een organisatie die niet op één regel past', van_email: 'evenementen@gemeente.example', onderwerp: 'Een onderwerp dat zo lang is dat het zeker niet op één regel in de lijst past en dus netjes afgekapt moet worden', stukje: 'Korte tekst.', map: 'vragen', map_reden: 'Twijfel, daarom bij Vragen gezet' }, 30),
    rij(8, { van_naam: 'Nieuwsbrief Vakblad', van_email: 'noreply@vakblad.example', onderwerp: 'De 10 trends van 2027', stukje: 'Lees het laatste nieuws uit de branche.', map: 'overig', map_reden: 'Nieuwsbrief' }, 4),
    rij(9, { van_naam: 'Betaaldienst', van_email: 'no-reply@betaaldienst.example', onderwerp: 'Je uitbetaling is onderweg', stukje: 'We hebben € 312,40 naar je rekening overgemaakt.', map: 'overig', map_reden: 'Melding van een dienst' }, 20),
    { ...rij(10, { van_naam: null, van_email: 'info@hop-bites.example', onderwerp: 'Re: Datum proeverij', stukje: 'Hoi Anne, donderdag 18 december om 16:00 past prima. Tot dan!', map: 'verstuurd', map_reden: 'Door jou verstuurd' }, 50), aan: 'Anne Visser <anne@voorbeeld.example>', status: 'afgehandeld', afgehandeld_hoe: 'voor_start' },
];

const TEKST: Record<number, Partial<Omit<OpenMail, 'ok'>>> = {
    1: {
        tekst: 'Naam: Sanne de Vries\nDatum: 14 juni 2027\nAantal gasten: 80\nSoort feest: bedrijfsfeest\n\nBericht:\nWe vieren ons 10-jarig bestaan op het terrein van de zaak. Graag low & slow, met een goede vegetarische optie. Er is stroom en water aanwezig.',
        concept: { id: 'c', onderwerp: 'Re: Nieuwe aanvraag van Sanne de Vries', tekst: 'Hoi Sanne,\n\nWat leuk dat jullie het 10-jarig bestaan met ons willen vieren. 14 juni staat bij ons nog vrij.\n\nVoor 80 gasten denk ik aan ons Signature Menu, met gerookte bloemkool als vegetarische hoofdrol. Ik stuur je deze week een offerte.\n\nHoe laat willen jullie aan tafel?\n\nGroet,\nMathijs', vragen: 'Staat 14 juni echt nog vrij in je agenda?', steunt_op: 'Geschreven op basis van de aanvraag en je agenda van juni.' },
        buren: [{ soort: 'Aanvraag', label: 'Sanne de Vries', href: '/verkoop/leads' }],
    },
    2: { tekst: 'Hoi,\n\nWe zoeken een bbq-cateraar voor de 50e verjaardag van mijn vrouw, op zaterdag 5 juli. Zo’n 40 man in de tuin. Zijn jullie die dag nog vrij en wat kost zoiets ongeveer?\n\nGroet,\nTom', concept: { id: 'c', onderwerp: 'Re: Verjaardag 50 jaar, kunnen jullie op 5 juli?', tekst: 'Hoi Tom,\n\nGefeliciteerd alvast! Zaterdag 5 juli kan nog.\n\nVoor 40 gasten kom je bij ons uit op [in te vullen: prijs per persoon]. Zal ik een offerte maken?\n\nGroet,\nMathijs', vragen: '', steunt_op: 'Geschreven op basis van de mail. Ik heb geen prijs verzonnen: die vul je zelf in.' } },
    3: { tekst: 'Geachte heer Berkhout,\n\nIn de bijlage vindt u onze factuur 2026-1187 voor de levering van week 49.\n\nMet vriendelijke groet,\nSlagerij Voorbeeld', bijlagen: [{ deel: '1', naam: 'Factuur-2026-1187.pdf', soort: 'application/pdf', teOpenen: true }], buren: [{ soort: 'Leverancier', label: 'Slagerij Voorbeeld', href: '/leveranciers' }] },
    4: { tekst: 'Bijgaand ontvangt u de factuur. Betaling binnen 14 dagen.', bijlagen: [{ deel: '1', naam: 'factuur-december.pdf', soort: 'application/pdf', teOpenen: true }, { deel: '2', naam: 'algemene-voorwaarden.docx', soort: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', teOpenen: false }] },
    12: { tekst: 'In de bijlage vindt u de creditfactuur voor de retour.', bijlagen: [{ deel: '1', naam: 'creditfactuur-0042.pdf', soort: 'application/pdf', teOpenen: true }] },
    11: { tekst: 'Beste klant,\n\nJe nieuwe factuur staat klaar in je klantomgeving. Log in om hem te bekijken en te downloaden.\n\nHostingdienst' },
    5: {
        tekst: 'Hoi Mathijs,\n\nMijn schoonmoeder heeft een selderij-allergie. Zit dat in de rub of in de saus van de brisket?\n\nGroetjes,\nLotte',
        gesprek: [{ van: 'Jij', wanneer: uurGeleden(30), tekst: 'Hoi Lotte, leuk dat jullie komen eten. Laat het weten als er allergieën zijn.', vanMij: true }, { van: 'Lotte Bakker', wanneer: uurGeleden(54), tekst: 'Kunnen we zaterdag met zes man komen?', vanMij: false }],
        concept: { id: 'c', onderwerp: 'Re: Vraag over allergenen bij de brisket', tekst: 'Hoi Lotte,\n\nGoed dat je het vraagt. [in te vullen: zit er selderij in de rub of de saus?]\n\nGroet,\nMathijs', vragen: 'Ik weet niet zeker of er selderij in zit. Kijk dat na in de allergenenkaart voordat je verstuurt.', steunt_op: 'Geschreven op basis van dit gesprek. Allergenen vul ik nooit zelf in.' },
        buren: [{ soort: 'Klant', label: 'Lotte Bakker', href: '/klanten' }],
    },
    13: {
        tekst: 'Hoi,\n\nStaat mijn borrelplank woensdag klaar? En wat moet ik dan nog betalen?\n\nEva',
        controle: { tonen: true, bestellingen: [{ totaal: 2048, rest: 2048, regels: [1024, 2048], gekoppeld: true }] }, buren: [{ soort: 'Bestelling', label: 'WB-0001', href: '/verkoop/bestellingen' }],
        concept: { id: 'c', onderwerp: 'Re: Mijn borrelplank', tekst: 'Hoi Eva,\n\nWoensdag vanaf 09:00 uur staat hij klaar. Het totaal is € 24,80, dat betaal je bij het afhalen.\n\nGroet,\nMathijs', vragen: '', steunt_op: 'Geschreven op basis van je bestelling.' },
    },
    14: {
        tekst: 'Hoi,\n\nIk wil graag een hapjesplank voor 6 personen bestellen.\nPrijs per persoon 6,00\nTotaal 36,00\n\nBram',
        concept: { id: 'c', onderwerp: 'Re: Hapjesplank', tekst: 'Hoi Bram,\n\nLeuk! Volgens je aanvraag is het totaal € 36,00. We geven daar 5% korting op.\n\nGroet,\nMathijs', vragen: '', steunt_op: 'Geschreven op basis van de mail.' },
    },
    6: { tekst: 'Dank voor de offerte! Kunnen we er nog een dessert bij doen, en wat kost dat extra?\n\nPieter', buren: [{ soort: 'Klant', label: 'Pieter Smit', href: '/klanten' }, { soort: 'Offerte', label: 'OFF-2026-041', href: '/offertes' }], concept: { id: 'c', onderwerp: 'Re: Offerte OFF-2026-041', tekst: 'Hoi Pieter,\n\nDat kan zeker. Ik pas de offerte aan en stuur hem vandaag opnieuw.\n\nGroet,\nMathijs', vragen: '', steunt_op: 'Geschreven op basis van offerte OFF-2026-041.' } },
    7: { tekst: 'Korte tekst.' },
    8: { tekst: 'Lees het laatste nieuws uit de branche.\n\nUitschrijven kan onderaan deze mail.' },
    9: { tekst: 'We hebben € 312,40 naar je rekening overgemaakt.' },
    10: { tekst: 'Hoi Anne,\n\nDonderdag 18 december om 16:00 past prima. Tot dan!\n\nGroet,\nMathijs' },
};

const LEEG: MailRij[] = [];

/** Een kleine echte pdf van één pagina, zodat de pdf-kijker iets te tonen heeft. */
function voorbeeldPdf(regel: string): Blob {
    const stroom = `BT /F1 20 Tf 60 760 Td (${regel.replace(/[()\\]/g, '')}) Tj 0 -32 Td /F1 12 Tf (Voorbeeld voor het proefscherm, geen echte factuur.) Tj ET`;
    const delen = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        `<< /Length ${stroom.length} >>\nstream\n${stroom}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    let pdf = '%PDF-1.4\n';
    const plek: number[] = [];
    delen.forEach((d, i) => { plek.push(pdf.length); pdf += `${i + 1} 0 obj\n${d}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${delen.length + 1}\n0000000000 65535 f \n${plek.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${delen.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    return new Blob([pdf], { type: 'application/pdf' });
}

function maakNepActies(begin: MailRij[], inPorties: MailRij[] = [], ophalenMislukt = false, eerstBezig = 0, tonen = true): MailActies {
    /* Stand "bezig": er loopt al een ophaalronde (ander tabblad); het scherm wacht en vraagt het opnieuw. */
    let nogBezig = eerstBezig;
    let mails = begin.map((m) => ({ ...m }));
    /* Stand "porties": de mail komt in drie keer binnen, zoals de eerste keer met een volle inbox. */
    const wachtrij = inPorties.map((m) => ({ ...m }));
    let af = 2;
    const nr = (id: string) => Number(id.slice(-12));
    const vind = (id: string) => mails.find((m) => m.id === id);
    const zetAf = (id: string, hoe: string) => {
        const m = vind(id);
        if (!m || m.status === 'afgehandeld') return { ok: false as const, fout: 'Deze mail is al afgehandeld.' };
        m.status = 'afgehandeld'; m.afgehandeld_hoe = hoe;
        if (m.map !== 'overig') af++;
        return { ok: true as const };
    };
    return {
        async laadLijst() { await even(150); return { ok: true, mails: mails.filter((m) => m.status !== 'afgehandeld' || m.map === 'verstuurd').map((m) => ({ ...m })), afgehandeldVandaag: af }; },
        async leesMail(id) {
            /* De eerste factuur laadt expres traag: klik hem aan en meteen een andere mail, dan mag de trage de snelle niet overschrijven. */
            await even(nr(id) === 3 ? 1500 : undefined);
            const t = TEKST[nr(id)];
            if (!t) return { ok: false as const, fout: 'Deze mail is niet gevonden.' };
            const open = { ok: true as const, tekst: '', gesprek: [], bijlagen: [], concept: null, controle: { tonen, bestellingen: [] }, buren: [], ...t };
            return { ...open, controle: open.controle && { ...open.controle, tonen } };
        },
        async eenMail(id) { return vind(id) ?? null; },
        async verstuur(input) {
            await even(700);
            const { mailId, onderwerp, tekst, concept } = input as { mailId: string; onderwerp: string; tekst: string; concept: unknown };
            /* Te zien in de console: wat er naast de mail meegaat voor de telling. */
            console.info('[proef] telling', JSON.stringify(concept));
            const m = vind(mailId);
            const r = zetAf(mailId, 'verstuurd');
            if (r.ok && m) mails.push({ ...m, id: `00000000-0000-4000-8000-${String(100 + mails.length).padStart(12, '0')}`, map: 'verstuurd', aan: `${m.van_naam ?? ''} <${m.van_email}>`, onderwerp, stukje: tekst.slice(0, 120), ontvangen_at: new Date().toISOString(), afgehandeld_hoe: 'voor_start' });
            return r;
        },
        async nieuweMail() { await even(700); return { ok: true }; },
        async afhandelen(id, hoe) { await even(); return zetAf(id, hoe); },
        async ongedaan(id) {
            await even();
            const m = vind(id);
            if (!m || m.status !== 'afgehandeld') return { ok: false, fout: 'Dit kan niet meer ongedaan gemaakt worden.' };
            m.status = 'open'; m.afgehandeld_hoe = null;
            if (m.map !== 'overig') af--;
            return { ok: true };
        },
        async terugOpen(id) {
            await even();
            const m = vind(id);
            if (!m || m.status !== 'afgehandeld' || m.map === 'verstuurd') return { ok: false, fout: 'Deze mail kan niet terug naar wachtend.' };
            m.status = 'open'; m.afgehandeld_hoe = null;
            return { ok: true };
        },
        async verplaatsMail(id, map) {
            await even();
            const m = vind(id);
            if (!m) return { ok: false, fout: 'Deze mail kan niet verplaatst worden.' };
            m.map = map as Map; m.map_reden = 'Door jou hier gezet';
            return { ok: true };
        },
        async naarKistje(id) { await even(900); const r = zetAf(id, 'kistje'); if (r.ok === false) return r; return { ok: true as const, alBewaard: false, nakijken: [] }; },
        async andersSchrijven(id, opdracht) {
            await even(1200);
            const m = vind(id);
            return { ok: true as const, concept: { id: 'c', onderwerp: `Re: ${m?.onderwerp ?? ''}`, tekst: `Hoi ${m?.van_naam?.split(' ')[0] ?? ''},\n\n(Nieuw concept${opdracht ? `, op jouw aanwijzing: ${opdracht}` : ''}.)\n\nGroet,\nMathijs`, vragen: '', steunt_op: 'Nepconcept van het proefscherm.' } };
        },
        async vanAdressen() { return { ok: true as const, adressen: [{ adres: 'info@hop-bites.example', naam: 'Hop & Bites' }, { adres: 'mathijs@voorbeeld.example', naam: null }], gekozen: 'info@hop-bites.example' }; },
        async zoekMail(q) {
            await even();
            const z = q.toLowerCase();
            return { ok: true as const, mails: mails.filter((m) => `${m.van_naam} ${m.van_email} ${m.onderwerp} ${m.stukje}`.toLowerCase().includes(z)).map((m) => ({ ...m })) };
        },
        async zoekOntvangers(q) {
            const z = q.toLowerCase();
            return [{ id: 1, naam: 'Lotte Bakker', email: 'lotte@voorbeeld.example' }, { id: 2, naam: 'Pieter Smit', email: 'pieter@voorbeeld.example' }].filter((k) => k.naam.toLowerCase().includes(z));
        },
        async vernieuw() {
            await even(wachtrij.length ? 1800 : 900);
            if (ophalenMislukt) return { ok: false, fout: 'Mail ophalen is niet gelukt. Probeer het zo opnieuw.' };
            if (nogBezig-- > 0) return { ok: true, nieuw: 0, nogTeDoen: 0, bezig: true };
            const portie = wachtrij.splice(0, 4);
            mails = [...portie, ...mails];
            return { ok: true, nieuw: portie.length, nogTeDoen: wachtrij.length };
        },
        async leesFacturen() { return 0; },
        async haalBijlage(id) { await even(500); return voorbeeldPdf(vind(id)?.onderwerp ?? 'Factuur'); },
        bijlageLink() { return '#'; },
    };
}

export default function Proef({ stand }: { stand: 'vol' | 'leeg' | 'koppelen' | 'verlopen' | 'porties' | 'mislukt' | 'bezig' | 'schaduw' }) {
    const begin = stand === 'vol' || stand === 'verlopen' || stand === 'schaduw' ? BEGIN : LEEG;
    const acties = useMemo(() => maakNepActies(begin, stand === 'porties' || stand === 'bezig' ? BEGIN : [], stand === 'mislukt', stand === 'bezig' ? 1 : 0, stand !== 'schaduw'), [begin, stand]);
    return (
        <MailScherm
                begin={begin.filter((m) => m.status !== 'afgehandeld' || m.map === 'verstuurd')}
                afgehandeldVandaag={stand === 'leeg' ? 6 : 2}
                naam="Mathijs"
                koppelen={stand === 'koppelen' ? 'oude_toestemming' : stand === 'verlopen' ? 'verlopen' : null}
                vragenNaam="Vragen Hop & Bites"
                acties={acties}
        />
    );
}
