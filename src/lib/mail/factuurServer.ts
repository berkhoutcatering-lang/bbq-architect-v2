// Facturen uit de mail: de pdf één keer uitlezen met de bestaande bonnenlezer, en naar het bonnenkistje.
// De bonnenlezer leest de ingelogde gebruiker uit de cookies: dit draait dus alleen in een verzoek van hemzelf, niet in de cron.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Uitlezing } from '@/lib/souschef/bon';
import { bewaarGelezenBon, leesBonUit, zetBonInKistje } from '@/lib/souschef/bonServer';
import { leesFeiten, vindMailBijlage } from './bericht';
import { factuurVelden, kiesFactuurBijlagen, vatKistjeSamen, type KistjeUitslag } from './factuur';
import type { Gmail } from './gmailApi';
import type { KistjeStand } from './kistje';
import { pdfTekst } from './kistjeServer';
import { soortDocument, WAAROM_NIET } from './soortDocument';

/** Een factuurbestand als data-URL; null als het te groot of niet op te halen is. `credit`: geld terug, dus nooit als uitgave lezen of bewaren. */
interface FactuurBestand { naam: string; dataUrl: string | null; credit: boolean }

/** De factuurbestanden van een mail: alle pdf's, anders de eerste foto. */
async function factuurBestanden(gmail: Gmail, gmailId: string, max = 5): Promise<FactuurBestand[]> {
    const bericht = await gmail.haalVol(gmailId);
    if (!bericht) return [];
    const uit: FactuurBestand[] = [];
    for (const b of kiesFactuurBijlagen(leesFeiten(bericht).bijlagen).slice(0, max)) {
        const vind = vindMailBijlage(bericht, b.deel);
        const bytes = vind ? await gmail.bijlage(gmailId, vind.sleutel) : null;
        const past = vind && bytes && bytes.length <= 10_000_000;
        const tekst = past && vind.soort === 'application/pdf' ? await pdfTekst(bytes) : null;
        uit.push({ naam: b.naam, dataUrl: past ? `data:${vind.soort};base64,${bytes.toString('base64')}` : null, credit: soortDocument({ tekst, naam: b.naam, onderwerp: '' }) === 'credit' });
    }
    return uit;
}

/** Lees hooguit `max` open facturen die nog niet gelezen zijn. Mislukt = leeg laten, niet opnieuw proberen. */
export async function leesOpenFacturen(svc: SupabaseClient, gmail: Gmail, o: { userId: string; max: number }): Promise<{ gelezen: number }> {
    const { data } = await svc.from('mail_berichten').select('id, gmail_id, factuur_uitlezing')
        .eq('user_id', o.userId).eq('map', 'facturen').eq('status', 'open').eq('heeft_bijlage', true).is('factuur_gelezen_at', null)
        .order('ontvangen_at', { ascending: false }).limit(o.max);
    let gelezen = 0;
    for (const rij of data ?? []) {
        const nu = new Date().toISOString();
        const velden: Record<string, unknown> = { factuur_gelezen_at: nu, updated_at: nu };
        /* Wat de ochtendronde van het bonnenkistje erover zei blijft staan. */
        const kistje = (rij.factuur_uitlezing as { kistje?: KistjeStand } | null)?.kistje;
        const erbij = kistje ? { kistje } : {};
        try {
            /* Het bedrag in de lijst komt uit het eerste bestand; naar het kistje gaan ze allemaal. */
            const [bestand] = await factuurBestanden(gmail, rij.gmail_id as string, 1);
            const stap = bestand?.dataUrl && !bestand.credit ? await leesBonUit(bestand.dataUrl, bestand.naam) : null;
            if (stap?.soort === 'lees') {
                const v = factuurVelden(stap.extract);
                Object.assign(velden, { factuur_bedrag_cents: v.bedragCents, factuur_datum: v.datum, factuur_uitlezing: { ...stap.extract, ...erbij } });
                gelezen++;
            } else if (stap?.soort === 'klaar') {
                /* Stond al in het kistje: het bedrag van die bon is echt gelezen. */
                const t = stap.kaart.totaal;
                Object.assign(velden, {
                    factuur_bedrag_cents: typeof t === 'number' && t > 0 ? Math.round(t * 100) : null,
                    factuur_datum: /^\d{4}-\d{2}-\d{2}$/.test(stap.kaart.datum ?? '') ? stap.kaart.datum : null,
                    factuur_uitlezing: { al_in_kistje: true, bon_id: stap.kaart.bonId, ...erbij },
                });
                gelezen++;
            }
        } catch (e) {
            console.error('[mail/factuur-lezen]', e instanceof Error ? e.message : e);
        }
        await svc.from('mail_berichten').update(velden).eq('id', rij.id).eq('user_id', o.userId);
    }
    return { gelezen };
}

export type { KistjeUitslag };

/** Naar het bonnenkistje, alle factuurbestanden van de mail: met wat al gelezen is, anders nu lezen. Het kistje ontdubbelt zelf. */
export async function factuurNaarKistje(svc: SupabaseClient, gmail: Gmail, o: { userId: string; mailId: string }): Promise<KistjeUitslag> {
    const { data: rij } = await svc.from('mail_berichten').select('gmail_id, factuur_uitlezing').eq('id', o.mailId).eq('user_id', o.userId).maybeSingle();
    if (!rij) return { ok: false, fout: 'Deze mail is niet gevonden.' };
    const eerder = rij.factuur_uitlezing as (Uitlezing & { al_in_kistje?: boolean }) | null;
    const bestanden = await factuurBestanden(gmail, rij.gmail_id as string);
    const uitslagen: Parameters<typeof vatKistjeSamen>[0] = [];
    for (const [i, b] of bestanden.entries()) {
        /* Wat eerder gelezen is hoort bij het eerste bestand (leesOpenFacturen leest alleen dat). */
        if (i === 0 && eerder?.al_in_kistje) uitslagen.push({ naam: b.naam, uit: { soort: 'klaar', kaart: { staat: 'al_bewaard', nakijken: [] } } });
        else if (b.credit) uitslagen.push({ naam: b.naam, uit: { soort: 'fout', fout: WAAROM_NIET.credit } });
        else if (!b.dataUrl) uitslagen.push({ naam: b.naam, uit: { soort: 'fout', fout: 'Dit bestand is te groot of niet op te halen.' } });
        else uitslagen.push({ naam: b.naam, uit: i === 0 && eerder?.bon_preview ? await bewaarGelezenBon(eerder, b.dataUrl, b.naam) : await zetBonInKistje(b.dataUrl, b.naam) });
    }
    return vatKistjeSamen(uitslagen);
}
