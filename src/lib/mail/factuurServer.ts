// Facturen uit de mail: de pdf één keer uitlezen met de bestaande bonnenlezer, en naar het bonnenkistje.
// De bonnenlezer leest de ingelogde gebruiker uit de cookies: dit draait dus alleen in een verzoek van hemzelf, niet in de cron.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { vindBijlage } from '@/lib/souschef/gmail';
import type { Uitlezing } from '@/lib/souschef/bon';
import { bewaarGelezenBon, leesBonUit, zetBonInKistje } from '@/lib/souschef/bonServer';
import { leesFeiten } from './bericht';
import { factuurVelden } from './factuur';
import type { Gmail } from './gmailApi';

/** De eerste pdf (anders het eerste plaatje) van een mail als data-URL. */
async function factuurBestand(gmail: Gmail, gmailId: string): Promise<{ dataUrl: string; naam: string } | null> {
    const bericht = await gmail.haalVol(gmailId);
    if (!bericht) return null;
    const bijlagen = leesFeiten(bericht).bijlagen.map((b) => ({ ...b, vind: vindBijlage(bericht, b.deel) })).filter((b) => b.vind);
    const kies = bijlagen.find((b) => b.vind!.soort === 'application/pdf') ?? bijlagen[0];
    if (!kies?.vind) return null;
    const bytes = await gmail.bijlage(gmailId, kies.vind.sleutel);
    if (!bytes || bytes.length > 10_000_000) return null;
    const soort = kies.vind.soort === 'image/jpg' ? 'image/jpeg' : kies.vind.soort;
    return { dataUrl: `data:${soort};base64,${bytes.toString('base64')}`, naam: kies.vind.naam };
}

/** Lees hooguit `max` open facturen die nog niet gelezen zijn. Mislukt = leeg laten, niet opnieuw proberen. */
export async function leesOpenFacturen(svc: SupabaseClient, gmail: Gmail, o: { userId: string; max: number }): Promise<{ gelezen: number }> {
    const { data } = await svc.from('mail_berichten').select('id, gmail_id')
        .eq('user_id', o.userId).eq('map', 'facturen').eq('status', 'open').eq('heeft_bijlage', true).is('factuur_gelezen_at', null)
        .order('ontvangen_at', { ascending: false }).limit(o.max);
    let gelezen = 0;
    for (const rij of data ?? []) {
        const nu = new Date().toISOString();
        const velden: Record<string, unknown> = { factuur_gelezen_at: nu, updated_at: nu };
        try {
            const bestand = await factuurBestand(gmail, rij.gmail_id as string);
            const stap = bestand ? await leesBonUit(bestand.dataUrl, bestand.naam) : null;
            if (stap?.soort === 'lees') {
                const v = factuurVelden(stap.extract);
                Object.assign(velden, { factuur_bedrag_cents: v.bedragCents, factuur_datum: v.datum, factuur_uitlezing: stap.extract });
                gelezen++;
            } else if (stap?.soort === 'klaar') {
                /* Stond al in het kistje: het bedrag van die bon is echt gelezen. */
                const t = stap.kaart.totaal;
                Object.assign(velden, {
                    factuur_bedrag_cents: typeof t === 'number' && t > 0 ? Math.round(t * 100) : null,
                    factuur_datum: /^\d{4}-\d{2}-\d{2}$/.test(stap.kaart.datum ?? '') ? stap.kaart.datum : null,
                    factuur_uitlezing: { al_in_kistje: true, bon_id: stap.kaart.bonId },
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

export type KistjeUitslag = { ok: true; alBewaard: boolean; nakijken: string[] } | { ok: false; fout: string };

/** Naar het bonnenkistje: met wat al gelezen is, anders nu lezen. Het kistje ontdubbelt zelf. */
export async function factuurNaarKistje(svc: SupabaseClient, gmail: Gmail, o: { userId: string; mailId: string }): Promise<KistjeUitslag> {
    const { data: rij } = await svc.from('mail_berichten').select('gmail_id, factuur_uitlezing').eq('id', o.mailId).eq('user_id', o.userId).maybeSingle();
    if (!rij) return { ok: false, fout: 'Deze mail is niet gevonden.' };
    const eerder = rij.factuur_uitlezing as (Uitlezing & { al_in_kistje?: boolean }) | null;
    if (eerder?.al_in_kistje) return { ok: true, alBewaard: true, nakijken: [] };
    const bestand = await factuurBestand(gmail, rij.gmail_id as string);
    if (!bestand) return { ok: false, fout: 'Ik vind geen pdf of foto bij deze mail.' };
    const uit = eerder?.bon_preview ? await bewaarGelezenBon(eerder, bestand.dataUrl, bestand.naam) : await zetBonInKistje(bestand.dataUrl, bestand.naam);
    if (uit.soort === 'fout') return { ok: false, fout: uit.fout };
    return { ok: true, alBewaard: uit.kaart.staat === 'al_bewaard', nakijken: uit.kaart.nakijken };
}
