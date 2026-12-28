'use server';
/**
 * /inkoop Server Actions
 * ──────────────────────
 * - updateOverride: gebruiker schoof een qty / koos andere leverancier / removed
 * - sendOrderToSupplier: snapshot items → PDF → Storage → email → status='sent'
 *
 * Conventies (zelfde als andere actions.ts in dit project):
 *   - Re-auth in elke action body.
 *   - Tenant uit session, nooit uit client-input.
 *   - Returnt { ok: boolean, ... } shape voor client-side toast.
 *   - Geen 'next-safe-action' lib — handgeschreven wrapper conform pattern.
 */
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { Resend } from 'resend';
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer';
import React, { type ReactElement } from 'react';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { setOverride as setOverrideDAL } from '@/lib/dal/orderOverrides';
import {
    ensureConceptOrder,
    getConceptOrderById,
    markOrderSent,
    markOrderReceived,
    type ConceptInkoopOrder,
    type OrderItemSnapshot,
} from '@/lib/dal/inkoopOrders';
import { WINKEL_BESTELLING, buildBestelvoorstel, type BestelvoorstelItem } from '@/lib/dal/bestelvoorstel';
import { resolveVakje } from '@/lib/dal/vakje';
import { MisschienGemaildFout, claimMail, eisLeveringBeantwoord, eisNietGemaild, legVast, mailStand, orderRegels, ruimKlaarOp, stopMail, wisEigenAantallen, wisHandmatig, zetBesteld } from '@/lib/kantoor/bestellen/klaarzetten';
import { andereLeveringen } from '@/lib/kantoor/bestellen/blad';
import { netDoorKantoor } from '@/lib/kantoor/dossier/netGeboekt';
import { InkoopOrderPdf, determineBtwPct } from '@/lib/pdf/InkoopOrderPdf';

import { formatEur } from '@/lib/format';

// ── Auth helper ───────────────────────────────────────────────────────
async function getAuthContext() {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) throw new Error('Niet ingelogd');
    const { data: member } = await sb
        .from('organization_members')
        .select('organization_id, role')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .single();
    if (!member) throw new Error('Geen actieve organisatie');
    return { sb, user, orgId: member.organization_id as string, role: member.role as string };
}

// ── updateOverride ────────────────────────────────────────────────────
const overrideSchema = z.object({
    concept_order_id: z.string().uuid(),
    inventory_id: z.number().int().positive(),
    override_qty: z.number().nonnegative().nullable().optional(),
    override_leverancier_id: z.number().int().positive().nullable().optional(),
    removed: z.boolean().optional(),
    note: z.string().max(500).nullable().optional(),
});

export async function updateOverrideAction(input: unknown) {
    try {
        const parsed = overrideSchema.parse(input);
        const { sb, orgId } = await getAuthContext();

        // Authz: concept_order moet bij deze org horen.
        const order = await getConceptOrderById(sb, parsed.concept_order_id);
        if (!order || order.organization_id !== orgId) {
            throw new Error('Geen toegang tot deze order');
        }
        if (order.status !== 'concept') {
            throw new Error('Deze order is al verzonden — wijzigen niet meer mogelijk');
        }

        await setOverrideDAL(sb, orgId, parsed.concept_order_id, parsed.inventory_id, {
            override_qty: parsed.override_qty,
            override_leverancier_id: parsed.override_leverancier_id,
            removed: parsed.removed,
            note: parsed.note,
        });

        revalidatePath('/inkoop');
        return { ok: true as const };
    } catch (e) {
        console.error('[inkoop/updateOverride]', e);
        return { ok: false as const, error: e instanceof Error ? e.message : 'Override mislukt' };
    }
}

// ── zetEigenAantallen ────────────────────────────────────────────────────
// Van dit ingrediënt weet niemand hoeveel er ligt, dus rekent de app geen aantal
// uit. Vul je er zelf een in, dan komt het op de lijst van zijn leverancier. Eén, of alles in één keer.
const eigenSchema = z.object({
    regels: z.array(z.object({
        inventory_id: z.number().int().positive(),
        aantal: z.number().positive('Vul een aantal boven nul in').max(100_000),
    })).min(1).max(500),
    vakje: z.string().max(80).nullable().default(null),
});

export async function zetEigenAantallenAction(input: unknown) {
    try {
        const { regels, vakje: sleutel } = eigenSchema.parse(input);
        const { sb, orgId } = await getAuthContext();
        const vakje = sleutel ? await resolveVakje(sb, orgId, sleutel) : null;
        if (sleutel && !vakje) throw new Error('Dit vakje bestaat niet meer. Herlaad de pagina.');
        const s = await buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, vakje, plek: 'keuken' });
        const zonder = new Map((s.keuken_zonder_aantal ?? []).map(function (k) { return [k.inventory_id, k]; }));
        if (regels.some(function (r) { return !zonder.has(r.inventory_id); })) throw new Error(regels.length === 1 ? 'Dit product staat hier niet meer. Herlaad de pagina.' : 'De lijst is intussen veranderd. Er is niets op de lijst gezet. Herlaad de pagina.');
        const orders = new Map<number | null, string>();
        for (const r of regels) {
            const lev = zonder.get(r.inventory_id)!.leverancier_id;
            const order = orders.get(lev) ?? await ensureConceptOrder(sb, orgId, lev, s.window.start, s.window.end, vakje ? { sleutel: vakje.sleutel, label: vakje.label } : null);
            orders.set(lev, order);
            await setOverrideDAL(sb, orgId, order, r.inventory_id, { override_qty: r.aantal });
        }
        revalidatePath('/inkoop');
        return { ok: true as const };
    } catch (e) {
        console.error('[inkoop/zetEigenAantallen]', e);
        return { ok: false as const, error: e instanceof z.ZodError ? e.issues[0].message : e instanceof Error ? e.message : 'Dat lukte niet' };
    }
}

// ── assignSupplierToUnmatched ─────────────────────────────────────────
// Klassieker uit MissingSupplierBanner: gebruiker kiest een leverancier voor
// een ingredient dat niet in inventory zit (of leverancier_id is null).
// We koppelen 'm aan inventory.leverancier_id, niet aan een specifieke order.
const assignSchema = z.object({
    inventory_id: z.number().int().positive(),
    leverancier_id: z.number().int().positive(),
});

export async function assignSupplierAction(input: unknown) {
    try {
        const { inventory_id, leverancier_id } = assignSchema.parse(input);
        const { sb } = await getAuthContext();
        const { error } = await sb
            .from('inventory')
            .update({ leverancier_id })
            .eq('id', inventory_id);
        if (error) throw new Error(error.message);
        revalidatePath('/inkoop');
        return { ok: true as const };
    } catch (e) {
        console.error('[inkoop/assignSupplier]', e);
        return { ok: false as const, error: e instanceof Error ? e.message : 'Toewijzen mislukt' };
    }
}

// ── linkSupplierProduct ───────────────────────────────────────────────
// Koppelt een voorraad-item aan een specifiek leverancier-product
// (inventory.preferred_supplier_product_id). Daarna kent de bestellijst het
// product + de web-URL → "Bestel op <leverancier>" wordt een 1-klik-actie, en de
// pakmaat voor de afronding komt uit dat product.
const linkSchema = z.object({
    inventory_id: z.number().int().positive(),
    supplier_product_id: z.number().int().positive(),
});

export async function linkSupplierProductAction(input: unknown) {
    try {
        const { inventory_id, supplier_product_id } = linkSchema.parse(input);
        const { sb, orgId } = await getAuthContext();
        // Product + voorraad-item moeten bij deze org horen (authz naast RLS).
        const { data: sp } = await sb
            .from('supplier_products')
            .select('id')
            .eq('id', supplier_product_id)
            .eq('organization_id', orgId)
            .maybeSingle();
        if (!sp) throw new Error('Leverancier-product niet gevonden');
        const { error } = await sb
            .from('inventory')
            .update({ preferred_supplier_product_id: supplier_product_id })
            .eq('id', inventory_id)
            .eq('organization_id', orgId);
        if (error) throw new Error(error.message);
        revalidatePath('/inkoop');
        return { ok: true as const };
    } catch (e) {
        console.error('[inkoop/linkSupplierProduct]', e);
        return { ok: false as const, error: e instanceof Error ? e.message : 'Koppelen mislukt' };
    }
}

type Sb = Awaited<ReturnType<typeof getAuthContext>>['sb'];
const btwVan = (it: BestelvoorstelItem) => (it.btw_pct_vast === 9 || it.btw_pct_vast === 21 ? it.btw_pct_vast : determineBtwPct(it.categorie));

/* De lijst van nu voor deze order, vers uitgerekend met dezelfde keuze als op het
   scherm. Kon niet alles gelezen worden, dan kloppen de aantallen misschien niet
   en gaat er niets door. */
async function lijstVan(sb: Sb, orgId: string, order: ConceptInkoopOrder, winkelId: number | null) {
    const opWinkel = order.vakje === WINKEL_BESTELLING;
    const vakje = order.vakje && !opWinkel ? await resolveVakje(sb, orgId, order.vakje) : null;
    if (order.vakje && !opWinkel && !vakje) throw new Error('Het vakje van deze bestelling bestaat niet meer. Plaats de orders opnieuw in Webshop.');
    const summary = await buildBestelvoorstel(sb, orgId, 14, { persistConcepts: false, winkel: winkelId, vakje, plek: opWinkel ? 'winkel' : 'keuken' });
    if (opWinkel ? summary.winkel_leesfout : summary.keuken_leesfout) throw new Error('Niet alles kon gelezen worden, dus de aantallen kloppen misschien niet. Er is niets besteld. Probeer het zo nog eens.');
    const bucket = summary.per_leverancier.find(function (b) { return b.leverancier_id === order.leverancier_id; });
    if (!bucket || bucket.items.length === 0) throw new Error('Er staat niets meer op deze lijst. Herlaad de pagina.');
    return { bucket, plek: opWinkel ? ('winkel' as const) : ('keuken' as const), gewoon: !vakje };
}

// ── markeerBesteld ────────────────────────────────────────────────────
// Gebeld of zelf ingetikt bij de leverancier. Geen mail, wel onderweg: de regels
// tellen mee in de bestellijst en de ontvangst boekt ze in de voorraad.
const besteldSchema = z.object({
    concept_order_id: z.string().uuid(),
    winkel_id: z.number().int().positive().nullable().optional(),
    /* Wat er op het scherm stond. Is de lijst intussen anders, dan gaat het niet door:
       anders staat er iets onderweg dat je niet besteld hebt. */
    gezien: z.array(z.object({ id: z.string().max(60), aantal: z.number() })).max(2000),
});

export async function markeerBesteldAction(input: unknown) {
    try {
        const { concept_order_id, winkel_id, gezien } = besteldSchema.parse(input);
        const { sb, orgId } = await getAuthContext();
        const order = await getConceptOrderById(sb, concept_order_id);
        if (!order || order.organization_id !== orgId) throw new Error('Geen toegang tot deze order');
        if (order.status !== 'concept') throw new Error('Deze order is al besteld');

        const { bucket, plek, gewoon } = await lijstVan(sb, orgId, order, winkel_id ?? null);
        const nu = new Map(bucket.items.map(function (it) { return [String(it.winkel_product_id ?? it.inventory_id), it.qty_ordered]; }));
        if (gezien.length !== nu.size || gezien.some(function (g) { return !(Math.abs((nu.get(g.id) ?? NaN) - g.aantal) < 0.001); })) {
            throw new Error('De lijst is intussen veranderd. Kijk de aantallen nog eens na en druk dan opnieuw.');
        }

        await legVast(sb, orgId, order.id, bucket.items, btwVan);
        await zetBesteld(sb, orgId, order.id, null);
        if (gewoon) await ruimKlaarOp(sb, orgId, order.leverancier_id, plek, order.id);
        for (const pad of ['/inkoop', '/winkel/bestellijst', '/voorraad/winkel']) revalidatePath(pad);
        return { ok: true as const };
    } catch (e) {
        console.error('[inkoop/markeerBesteld]', e);
        return { ok: false as const, error: e instanceof Error ? e.message : 'Markeren mislukt' };
    }
}

// ── sendOrderToSupplier ───────────────────────────────────────────────
const sendSchema = z.object({
    concept_order_id: z.string().uuid(),
    note: z.string().max(2000).optional(),
    /* Winkel-modus: dezelfde keuze als op het scherm, anders verstuur je de
       "zoals gekoppeld"-lijst terwijl je naar de Sligro-lijst keek. */
    winkel_id: z.number().int().positive().nullable().optional(),
    /** Na de waarschuwing "misschien is deze al gemaild": hij wil het toch. */
    toch: z.boolean().optional(),
});

export async function sendOrderToSupplierAction(input: unknown) {
    /* Gaat er iets mis terwijl de bestelling wordt vastgehouden, dan moet hij weer los. */
    let laatLos: (() => Promise<unknown>) | null = null, misschienWeg = false;
    try {
        const parsed = sendSchema.parse(input);
        const { sb, user, orgId } = await getAuthContext();

        // 1. Order ophalen + authz.
        const order = await getConceptOrderById(sb, parsed.concept_order_id);
        if (!order || order.organization_id !== orgId) throw new Error('Geen toegang tot deze order');
        if (order.status !== 'concept') throw new Error('Deze order is al verzonden');
        eisNietGemaild(mailStand(order.send_note), parsed.toch);
        const apiKey = process.env.RESEND_API_KEY;
        if (apiKey) {
            /* Vasthouden vóór het rekenen. Twee keer gedrukt, of wordt er net vanuit de mailbox gemaild, dan komt alleen de
               eerste erlangs. En wat net daarvoor wegging, telt in de lijst hieronder al mee als onderweg. */
            const versie = await claimMail(sb, orgId, order.id, order.updated_at, parsed.toch);
            laatLos = () => stopMail(sb, orgId, order.id, versie, misschienWeg);
        }

        // 2. Recompute de bestelvoorstel-snapshot zodat we de meest actuele
        //    qty's verzenden (overrides toegepast). We filteren op deze ene
        //    leverancier-bucket. Een vakje-bestelling rekent alleen dat vakje.
        const { bucket, plek, gewoon } = await lijstVan(sb, orgId, order, parsed.winkel_id ?? null);

        // 3. Leverancier-meta voor email-veld + adres.
        let leverancierMeta: { id: number; naam: string; email: string | null; adres: string | null } | null = null;
        if (order.leverancier_id != null) {
            // NB: leveranciers heeft geen adres-kolom — bewust niet selecteren.
            const { data: lev } = await sb
                .from('leveranciers')
                .select('id, naam, email')
                .eq('id', order.leverancier_id)
                .single();
            if (lev) leverancierMeta = { ...(lev as any), adres: null };
        }
        if (!leverancierMeta || !leverancierMeta.email) {
            throw new Error('Deze leverancier heeft geen e-mailadres. Vul het in bij Kantoor, Bestellen.');
        }

        // 4. Afzender-meta. Bedrijfsgegevens + branding staan in de `settings`
        //    tabel (zelfde bron als de offerte-PDF en /q-portal), scoped op
        //    organization_id — NIET op organizations (heeft geen settings-kolom).
        const { data: orgRow } = await sb
            .from('organizations')
            .select('name')
            .eq('id', orgId)
            .single();
        const { data: bedrijf } = await sb
            .from('settings')
            .select('bedrijfsnaam, adres, btw, btw_nummer, kvk, logo_url, brand_primary')
            .eq('organization_id', orgId)
            .maybeSingle();
        const afzender = {
            bedrijfsnaam: bedrijf?.bedrijfsnaam || orgRow?.name || 'BBQ Catering',
            adres: bedrijf?.adres || null,
            btw_nummer: bedrijf?.btw_nummer || bedrijf?.btw || null,
            kvk_nummer: bedrijf?.kvk || null,
            logo_url: bedrijf?.logo_url || null,
            brand_color: bedrijf?.brand_primary || '#c4a35a',
        };

        // 5. Items → snapshot met BTW-split.
        let subtotaal = 0;
        let btwLaag = 0;
        let btwHoog = 0;
        const itemsSnapshot: OrderItemSnapshot[] = bucket.items.map(function (it): OrderItemSnapshot {
            const pct = btwVan(it);
            const line = Math.round(it.est_total_eur * 100) / 100;
            subtotaal += line;
            if (pct === 9) btwLaag += line * 0.09;
            else btwHoog += line * 0.21;
            return {
                inventory_id: it.inventory_id,
                winkel_product_id: it.winkel_product_id ?? null,
                /* Winkelregel: de leverancier ziet "1 krat (24)", niet alleen 24 stuks. */
                naam: it.plek === 'winkel' && it.pack_label ? `${it.naam} — ${it.pack_label}` : it.naam,
                qty: it.qty,
                unit: it.unit,
                unit_price_eur: it.unit_price_eur,
                line_total_eur: line,
                btw_pct: pct,
                categorie: it.categorie ?? null,
                events: it.events,
            };
        });
        subtotaal = Math.round(subtotaal * 100) / 100;
        btwLaag = Math.round(btwLaag * 100) / 100;
        btwHoog = Math.round(btwHoog * 100) / 100;
        const totaal = Math.round((subtotaal + btwLaag + btwHoog) * 100) / 100;

        // 6. PDF renderen.
        const ordernummer = `${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;
        const datum = new Date().toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' });

        // InkoopOrderPdf returnt een <Document>; cast naar DocumentProps zodat
        // @react-pdf/renderer.renderToBuffer signatuur matched (zelfde pattern
        // als /api/menukaart/pdf in dit project).
        const pdfElement = React.createElement(InkoopOrderPdf, {
            ordernummer,
            datum,
            leverancier: {
                naam: leverancierMeta.naam,
                email: leverancierMeta.email,
                adres: leverancierMeta.adres,
            },
            afzender,
            items: itemsSnapshot,
            subtotaal_eur: subtotaal,
            btw_laag_eur: btwLaag,
            btw_hoog_eur: btwHoog,
            totaal_eur: totaal,
            notitie: parsed.note ?? null,
        }) as unknown as ReactElement<DocumentProps>;
        const pdfBuffer = await renderToBuffer(pdfElement);

        // 7. Upload naar Storage. Folder-conventie matcht RLS-policy.
        const storagePath = `${orgId}/${order.id}.pdf`;
        const svc = createServiceSupabase();
        const { error: upErr } = await svc.storage
            .from('inkoop-orders')
            .upload(storagePath, pdfBuffer, {
                contentType: 'application/pdf',
                upsert: true,
            });
        if (upErr) throw new Error('PDF uploaden mislukt: ' + upErr.message);

        // Signed-URL (24u) zodat de UI 'm meteen kan tonen.
        const { data: signed } = await svc.storage
            .from('inkoop-orders')
            .createSignedUrl(storagePath, 60 * 60 * 24);
        const pdfUrl = signed?.signedUrl || storagePath;

        // 8. Mail versturen via Resend (server-side, niet via fetch).
        let emailDelivered = false;
        let emailError: string | null = null;
        if (apiKey) {
            /* Vanaf hier kan de mail weg zijn, tot de mailserver duidelijk weigert. */
            misschienWeg = true;
            try {
                const resend = new Resend(apiKey);
                /* Resend gooit geen fout maar geeft hem terug: zonder deze controle telt een geweigerde mail als verstuurd. */
                const { error: geweigerd } = await resend.emails.send({
                    from: process.env.RESEND_FROM_EMAIL || `${afzender.bedrijfsnaam} <onboarding@resend.dev>`,
                    to: [leverancierMeta.email],
                    subject: `Bestelling ${ordernummer} — ${afzender.bedrijfsnaam}`,
                    html: buildEmailHtml({
                        leverancierNaam: leverancierMeta.naam,
                        ordernummer,
                        totaal: bucket.subtotal_incomplete ? null : totaal,
                        notitie: parsed.note ?? null,
                        bedrijfsnaam: afzender.bedrijfsnaam,
                        brandColor: afzender.brand_color || '#c4a35a',
                    }),
                    attachments: [
                        {
                            filename: `bestelling-${ordernummer}.pdf`,
                            content: pdfBuffer,
                        },
                    ],
                });
                if (geweigerd) {
                    /* Zonder antwoord (geen code) of bij een storing (5xx) weten we het niet. */
                    misschienWeg = !(Number(geweigerd.statusCode ?? 500) < 500);
                    throw new Error(geweigerd.message);
                }
                emailDelivered = true;
            } catch (e: any) {
                emailError = e?.message || 'onbekende fout';
                console.error('[inkoop/send] resend error', e);
                if (misschienWeg) throw new Error('We weten niet of de mail weg is. Vraag het na bij de leverancier. Heeft hij hem, druk dan op Ik heb dit besteld en verstuur hem niet nog eens.');
            }
        } else {
            emailError = 'RESEND_API_KEY niet geconfigureerd';
        }

        /* De mail is niet weg, dus er is niets besteld: de order blijft een concept. */
        if (!emailDelivered) {
            await laatLos?.();
            return { ok: true as const, ordernummer, pdf_url: pdfUrl, email_delivered: false, email_error: emailError };
        }

        // 9. Order op sent zetten + audit-log entry.
        await markOrderSent(sb, order.id, {
            items: itemsSnapshot,
            subtotal_eur: subtotaal,
            btw_laag_eur: btwLaag,
            btw_hoog_eur: btwHoog,
            total_eur: bucket.subtotal_incomplete ? null : totaal,
            sent_to_email: leverancierMeta.email,
            pdf_url: pdfUrl,
            send_note: parsed.note,
        }).catch(function (e: unknown) {
            console.error('[inkoop/send] mail is weg, vastleggen mislukt', e);
            throw new Error('De mail is weg, maar de bestelling staat nog niet bij Onderweg. Druk op Ik heb dit besteld en verstuur hem niet nog eens.');
        });
        laatLos = null;

        // Durable orderregels — bron voor in-flight-verrekening + ontvangst-loop.
        // Best-effort: faalt dit, dan is de order nog steeds verzonden (snapshot in
        // concept_inkoop_orders.items blijft de fallback).
        try {
            const { error: wegErr } = await sb.from('inkoop_order_lines').delete()
                .eq('concept_order_id', order.id)
                .eq('organization_id', orgId);
            if (wegErr) throw wegErr;
            const orderLines = orderRegels(bucket.items, orgId, order.id, btwVan);
            if (orderLines.length > 0) {
                const { error: lineErr } = await sb.from('inkoop_order_lines').insert(orderLines);
                if (lineErr) console.warn('[inkoop/send] inkoop_order_lines insert failed (non-fatal):', lineErr.message);
            }
        } catch (lineErr) {
            console.warn('[inkoop/send] inkoop_order_lines write failed (non-fatal):', lineErr);
        }

        await wisHandmatig(sb, orgId, bucket.items.map(function (it) { return { winkel_product_id: it.winkel_product_id, nodig: it.qty_needed }; }));
        if (gewoon) await wisEigenAantallen(sb, orgId, bucket.items);
        /* Stond er in de kamer Bestellen nog een klaar voor deze leverancier, dan is die nu dubbel. */
        if (gewoon) await ruimKlaarOp(sb, orgId, order.leverancier_id, plek, order.id).catch(function (e) { console.warn('[inkoop/send] klaargezette bestelling opruimen:', e); });

        // Audit log — best-effort, niet de hele action laten falen als ie stuk gaat.
        try {
            // record_id voor audit_log is bigint, dus we hashen de uuid naar een
            // numerieke representatie via timestamp + suffix. Voor audit-trail
            // is dat genoeg om te koppelen via metadata.order_id (echte uuid).
            const fakeRecordId = Number(BigInt('0x' + order.id.replace(/-/g, '').slice(0, 12)));
            await sb.from('audit_log').insert({
                organization_id: orgId,
                record_table: 'concept_inkoop_orders',
                record_id: fakeRecordId,
                action: 'update',
                user_id: user.id,
                changes: {
                    status: { before: 'concept', after: 'sent' },
                    items_count: { before: 0, after: itemsSnapshot.length },
                    total_eur: { before: 0, after: totaal },
                },
                metadata: {
                    bron: 'sendOrderToSupplier',
                    order_id: order.id,
                    ordernummer,
                    leverancier_id: order.leverancier_id,
                    sent_to_email: leverancierMeta.email,
                    email_delivered: emailDelivered,
                    email_error: emailError,
                },
            });
        } catch (auditErr) {
            console.warn('[inkoop/send] audit_log insert failed (non-fatal):', auditErr);
        }

        revalidatePath('/inkoop');
        return {
            ok: true as const,
            ordernummer,
            pdf_url: pdfUrl,
            email_delivered: emailDelivered,
            email_error: emailError,
        };
    } catch (e) {
        console.error('[inkoop/sendOrderToSupplier]', e);
        await laatLos?.();
        return { ok: false as const, error: e instanceof Error ? e.message : 'Versturen mislukt', misschien_weg: e instanceof MisschienGemaildFout };
    }
}

// ── receiveOrderAction ────────────────────────────────────────────────
// Ontvangst boeken: per regel het werkelijk geleverde aantal → voorraad omhoog
// via de atomaire RPC (stock_movements type='receive'); de order gaat op
// 'received' zodra alle regels vol binnen zijn. Sluit de ontvangst-loop.
const receiveSchema = z.object({
    concept_order_id: z.string().uuid(),
    lines: z.array(z.object({
        line_id: z.string().uuid(),
        qty_received: z.number().nonnegative(),
        unit_price_eur: z.number().nonnegative().nullable().optional(),
        reason: z.string().max(300).nullable().optional(),
    })).min(1),
    /** Hij zei net dat het een andere doos is dan die het kantoor al boekte. */
    anders: z.boolean().default(false),
});

/** dubbel: het kantoor boekte een van deze producten net. Is het een andere doos, dan nog eens met anders: true. */
export async function receiveOrderAction(input: unknown) {
    try {
        const parsed = receiveSchema.parse(input);
        const { sb, orgId } = await getAuthContext();

        const order = await getConceptOrderById(sb, parsed.concept_order_id);
        if (!order || order.organization_id !== orgId) throw new Error('Geen toegang tot deze order');
        if (order.status !== 'sent') throw new Error('Alleen verzonden orders kunnen ontvangen worden');

        const gezien = await eisLeveringBeantwoord(sb, orgId, order.id);
        /* Zelfde vangnet als op het scherm Ontvangst: de vraag hierboven kijkt naar de besteldag, en die kan van na de levering zijn. */
        if (!parsed.anders) {
            const { data: regels, error } = await sb.from('inkoop_order_lines').select('id, winkel_product_id, qty_received').eq('concept_order_id', order.id).not('winkel_product_id', 'is', null);
            if (error) throw new Error('Dit kon niet nagekeken worden. Er is niets geboekt. Probeer het nog eens.');
            const erbij = regels.filter((r) => parsed.lines.some((l) => l.line_id === r.id && l.qty_received > Number(r.qty_received ?? 0))).map((r) => r.winkel_product_id as string);
            const net = await netDoorKantoor(sb, orgId, erbij, andereLeveringen(order.send_note)).catch((e) => {
                console.error('[inkoop/receiveOrder] nakijken bij het kantoor', e);
                throw new Error('Dit kon niet nagekeken worden. Er is niets geboekt. Probeer het nog eens.');
            });
            if (net) return { ok: false as const, error: net, dubbel: true as const };
        }
        await markOrderReceived(sb, orgId, order.id, parsed.lines.map(function (l) {
            return {
                line_id: l.line_id,
                qty_received: l.qty_received,
                unit_price_eur: l.unit_price_eur ?? null,
                reason: l.reason ?? null,
            };
        }), gezien);

        revalidatePath('/inkoop');
        revalidatePath('/winkel/bestellijst');
        revalidatePath('/voorraad');
        return { ok: true as const };
    } catch (e) {
        console.error('[inkoop/receiveOrder]', e);
        return { ok: false as const, error: e instanceof Error ? e.message : 'Ontvangen mislukt' };
    }
}

function buildEmailHtml(p: {
    leverancierNaam: string;
    ordernummer: string;
    /** null = van een product is de prijs niet bekend; dan noemen we geen totaal. */
    totaal: number | null;
    notitie: string | null;
    bedrijfsnaam: string;
    brandColor: string;
}): string {
    const escH = (s: string) => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<!DOCTYPE html><html><body style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#222;">
<div style="border-bottom:3px solid ${p.brandColor};padding-bottom:14px;margin-bottom:20px;">
  <h2 style="margin:0;font-weight:600;">${escH(p.bedrijfsnaam)}</h2>
  <p style="margin:4px 0 0;font-size:12px;color:#888;text-transform:uppercase;letter-spacing:1px;">Bestelling ${escH(p.ordernummer)}</p>
</div>
<p>Beste ${escH(p.leverancierNaam)},</p>
<p>In de bijlage vindt u de bestelling voor de komende events.${p.totaal === null ? '' : ` Totaalbedrag incl. BTW: <strong>${formatEur(p.totaal)}</strong>.`}</p>
${p.notitie ? `<div style="background:#fafafa;border-left:3px solid ${p.brandColor};padding:12px 16px;margin:18px 0;font-size:13px;color:#333;">${escH(p.notitie)}</div>` : ''}
<p>Mocht een item niet leverbaar zijn, neem dan even contact op zodat we kunnen aanpassen.</p>
<p style="color:#888;font-size:13px;">Met vriendelijke groet,<br><strong>${escH(p.bedrijfsnaam)}</strong></p>
<p style="margin-top:32px;padding-top:14px;border-top:1px solid #eee;font-size:11px;color:#aaa;">Verzonden via BBQ Architect.</p>
</body></html>`;
}
