// Wat het gesprek mag opzoeken over facturen, prijzen, btw en het kantoor.
// Alleen lezen, altijd met een filter op de eigen organisatie.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { laadAangifteBronnen, laadJaaromzet } from '@/lib/btwAangifteBronnen';
import { kassabonVragen } from '@/lib/factuurBijKassabon';
import { herkomst, maandNaam, OMZET_UITLEG } from '@/lib/jaaromzet';
import { computeBtwAangifte } from '@/lib/financeAnalytics';
import { laadBronnen } from '@/lib/kantoor/hotel/bronnen';
import { bouwStand } from '@/lib/kantoor/hotel/stand';
import { bordVoorGesprek, euroTekst, kwartaalVoorVraag, openKlantfacturen, prijsWijzigingen, type KlantfactuurRij, type PrijsRij } from './kantoorVragen';
import { amsterdamDatum } from './tijd';

type Sb = SupabaseClient;

export async function laadFacturen(sb: Sb, orgId: string, nu: Date) {
    const vandaag = amsterdamDatum(nu);
    const [klant, bonnen] = await Promise.all([
        sb.from('facturen').select('nummer, status, client_naam, datum, vervaldatum, items').eq('organization_id', orgId)
            .not('status', 'in', '(betaald,geannuleerd)').order('datum', { ascending: false }).limit(500),
        sb.from('bonnen').select('winkel, datum, totaal_bedrag, processed_at', { count: 'exact' }).eq('organization_id', orgId)
            .is('processed_at', null).order('datum', { ascending: false }).limit(15),
    ]);
    if (klant.error) throw new Error(klant.error.message);
    return {
        van_klanten: openKlantfacturen((klant.data ?? []) as KlantfactuurRij[], vandaag),
        inkoop: bonnen.error ? 'Kon de bonnen niet lezen.' : {
            nog_na_te_kijken: bonnen.count ?? 0,
            nieuwste: (bonnen.data ?? []).map((b) => ({ van: b.winkel || 'onbekend', datum: b.datum, bedrag: b.totaal_bedrag == null ? 'onbekend' : euroTekst(Number(b.totaal_bedrag)) })),
        },
        uitleg: 'van_klanten = wie Mathijs nog moet betalen. inkoop = bonnen en facturen van leveranciers die nog nagekeken moeten worden. Of Mathijs een inkoopfactuur al betaald heeft, staat nergens in BBQ Architect: zeg dat eerlijk als hij vraagt wat hij nog moet betalen.',
        bron: { tabel: 'facturen, bonnen', regels: (klant.data ?? []).length },
    };
}

const zoekPatroon = (t: string) => `%${t.replace(/[%_\\]/g, ' ').trim()}%`;

/** Zonder zoekwoord: alleen producten die Mathijs echt gebruikt (recepten, voorraad, Speedy). Met zoekwoord: in de hele catalogus. */
export async function laadPrijzen(sb: Sb, orgId: string, tekst: string) {
    let producten: number[];
    if (tekst) {
        const { data, error } = await sb.from('supplier_products').select('id').eq('organization_id', orgId).eq('active', true).ilike('name', zoekPatroon(tekst)).limit(60);
        if (error) throw new Error(error.message);
        producten = (data ?? []).map((r) => Number(r.id));
    } else {
        const [c, i, g] = await Promise.all([
            sb.from('components').select('supplier_product_id').eq('organization_id', orgId).not('supplier_product_id', 'is', null).limit(1000),
            sb.from('inventory').select('preferred_supplier_product_id').eq('organization_id', orgId).not('preferred_supplier_product_id', 'is', null).limit(1000),
            sb.from('speedy_grondstoffen').select('supplier_product_id').eq('organization_id', orgId).not('supplier_product_id', 'is', null).limit(1000),
        ]);
        if (c.error || i.error || g.error) throw new Error('De gebruikte producten waren niet te lezen.');
        producten = [...new Set([...(c.data ?? []).map((r) => Number(r.supplier_product_id)), ...(i.data ?? []).map((r) => Number(r.preferred_supplier_product_id)), ...(g.data ?? []).map((r) => Number(r.supplier_product_id))])].slice(0, 200);
    }
    const uit = { gezocht_in: tekst ? `leverancierslijsten, op "${tekst}"` : 'de producten die in recepten, voorraad en het Speedy System gekoppeld zijn', producten: producten.length };
    if (!producten.length) return { ...uit, ...prijsWijzigingen([]), uitleg: 'Geen producten gevonden.', bron: { tabel: 'supplier_product_prices', regels: 0 } };
    const [prijzen, namen] = await Promise.all([
        sb.from('supplier_product_prices').select('supplier_product_id, regular_price_ex_vat, price_basis, captured_at').eq('organization_id', orgId).in('supplier_product_id', producten).order('captured_at', { ascending: false }).limit(1000),
        sb.from('supplier_products').select('id, name, leveranciers:supplier_id(naam)').eq('organization_id', orgId).in('id', producten),
    ]);
    if (prijzen.error || namen.error) throw new Error('De prijzen waren niet te lezen.');
    const naam = new Map(((namen.data ?? []) as unknown as { id: number; name: string; leveranciers: { naam: string } | { naam: string }[] | null }[]).map((r) => {
        const l = Array.isArray(r.leveranciers) ? r.leveranciers[0] : r.leveranciers;
        return [Number(r.id), { naam: r.name, leverancier: l?.naam ?? 'onbekend' }] as const;
    }));
    const rijen = (prijzen.data ?? []).map((r) => ({ ...r, supplier_product_id: Number(r.supplier_product_id), ...(naam.get(Number(r.supplier_product_id)) ?? { naam: 'onbekend product', leverancier: 'onbekend' }) })) as PrijsRij[];
    return {
        ...uit, ...prijsWijzigingen(rijen),
        uitleg: 'Catalogusprijzen zonder btw, zoals de leverancier ze op laatst_bijgewerkt toonde. Noem altijd die datum: is hij oud, dan kan de prijs nu anders zijn.',
        bron: { tabel: 'supplier_product_prices', regels: rijen.length },
    };
}

export async function laadBtw(sb: Sb, orgId: string, v: { jaar?: number; kwartaal?: 1 | 2 | 3 | 4 }, nu: Date) {
    const k = kwartaalVoorVraag(v, nu);
    const bron = await laadAangifteBronnen(sb, orgId, k.start_date, k.end_date);
    if (bron.fout) throw new Error(bron.fout);
    const r = computeBtwAangifte(bron.facturen ?? [], bron.bonnen, k, bron.kassa), vragen = kassabonVragen(bron.facturen ?? []);
    return {
        kwartaal: `${k.quarter}e kwartaal ${k.year}`, van: k.start_date, tot: k.end_date, uiterlijk_indienen: k.deadline,
        loopt_nog: amsterdamDatum(nu) <= k.end_date,
        omzet_21_procent: euroTekst(r.rubriek_1a.omzet), omzet_9_procent: euroTekst(r.rubriek_1b.omzet),
        verschuldigd: euroTekst(r.rubriek_5a), terug_te_vragen: euroTekst(r.rubriek_5b),
        [r.saldo >= 0 ? 'te_betalen' : 'terug_te_krijgen']: euroTekst(Math.abs(r.saldo)),
        inkoopbonnen_nog_niet_bevestigd: r.voorbelasting_onbevestigd_count,
        ...(r.gaten_bedrag > 0 ? { omzet_zonder_tarief: euroTekst(r.gaten_bedrag) } : {}),
        ...(vragen.length ? { facturen_met_kassabon_nakijken: vragen } : {}),
        ...(bron.kassa_fout ? { let_op: `De kassa was niet volledig te lezen: ${bron.kassa_fout}` } : {}),
        uitleg: 'Dit is een concept uit BBQ Architect, geen aangifte. Indienen doet Mathijs zelf. Noem het erbij als het kwartaal nog loopt of als er bonnen niet bevestigd zijn: dan verandert het bedrag nog.',
        bron: { tabel: 'facturen, bonnen, kassa en webshop', van: k.start_date, tot: k.end_date, regels: (bron.facturen?.length ?? 0) + bron.bonnen.length + bron.kassa.length },
    };
}

export async function laadJaar(sb: Sb, orgId: string, jaar: number, nu: Date) {
    const j = await laadJaaromzet(sb, orgId, jaar);
    return {
        jaar, omzet: euroTekst(j.totaal), kassa: euroTekst(j.kassa), webshop: euroTekst(j.webshop), facturen: euroTekst(j.facturen),
        loopt_nog: jaar === Number(amsterdamDatum(nu).slice(0, 4)),
        per_maand: j.maanden.filter((m) => m.totaal !== 0).map((m) => ({ maand: maandNaam(m.maand), omzet: euroTekst(m.totaal), waaruit: herkomst(m) })),
        ...(j.kassabonVragen.length ? { facturen_met_kassabon_nakijken: j.kassabonVragen } : {}),
        uitleg: `${OMZET_UITLEG} Zeg er altijd bij dat het zonder btw is.`,
        bron: { tabel: 'facturen, kassa en webshop', van: `${jaar}-01-01`, tot: `${jaar}-12-31`, regels: j.aantalFacturen },
    };
}

/** De kantoortabellen hebben geen eigen toegangsregels: dit leest met de serversleutel, dus alleen voor de eigenaar aanroepen. */
export async function laadBord(svc: Sb, orgId: string) {
    return { ...bordVoorGesprek(bouwStand(await laadBronnen(svc, orgId))), uitleg: 'Wat op Mathijs wacht, handelt hij zelf af in het kantoor. Jij kunt niets beslissen of goedkeuren.', bron: { tabel: 'het kantoor', regels: 0 } };
}
