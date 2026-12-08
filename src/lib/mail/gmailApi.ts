// De Gmail-aanroepen van het mailscherm. Eén object per toegangssleutel; fetch is in te wisselen voor tests.
import { GmailToegangFout, type RuwBericht } from '@/lib/souschef/gmail';
import type { HistorieGebeurtenis } from './sync';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const META_KOPPEN = ['From', 'Reply-To', 'To', 'Subject', 'Message-ID', 'References', 'List-Unsubscribe', 'Date'];

interface HistorieRij {
    messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[];
    labelsRemoved?: { message: { id: string; threadId: string }; labelIds?: string[] }[];
}

export type Gmail = ReturnType<typeof maakGmail>;

/** Wachttijden voor een nieuwe poging; daarna geven we het op. */
const PAUZES = [500, 1500];
/** Gmail meldt "te veel verzoeken" soms als 403. Dat is geen verlopen koppeling. */
const TE_DRUK = /rate.?limit|quota|limit.?exceeded|resource_exhausted/i;

async function redenVan(res: Response): Promise<string> {
    const j = (await res.json().catch(() => null)) as { error?: { status?: string; message?: string; errors?: { reason?: string }[] } } | null;
    return [j?.error?.errors?.[0]?.reason, j?.error?.status, j?.error?.message].filter(Boolean).join(' ');
}

export function maakGmail(token: string, f: typeof fetch = fetch, wacht: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms))) {
    /**
     * `nogEens`: mag dit na een storing bij Gmail (5xx) opnieuw? Standaard alleen lezen. Labels zetten ook (twee keer kan geen kwaad).
     * Versturen nooit: na een storing weten we niet of de mail al weg is. Bij "te druk" (429) is hij nog niet aangenomen, dan mag het altijd.
     */
    async function vraag<T>(pad: string, init?: { methode?: string; body?: unknown; mag404?: boolean; nogEens?: boolean }): Promise<T | null> {
        const naStoring = init?.nogEens ?? (init?.methode ?? 'GET') === 'GET';
        for (let poging = 0; ; poging++) {
            const res = await f(`${API}${pad}`, {
                method: init?.methode ?? 'GET',
                headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
                body: init?.body ? JSON.stringify(init.body) : undefined,
            });
            if (res.status === 401) throw new GmailToegangFout();
            if (res.status === 404 && init?.mag404) return null;
            if (res.ok) return (await res.json().catch(() => ({}))) as T;
            const reden = res.status === 403 ? await redenVan(res) : '';
            const teDruk = res.status === 429 || (res.status === 403 && TE_DRUK.test(reden));
            if (res.status === 403 && !teDruk) throw new GmailToegangFout();
            if ((teDruk || (res.status >= 500 && naStoring)) && poging < PAUZES.length) { await wacht(PAUZES[poging]); continue; }
            throw new Error(`Gmail gaf ${res.status}${teDruk && res.status === 403 ? ' (te veel verzoeken)' : ''}`);
        }
    }
    const zeker = async <T>(pad: string, init?: { methode?: string; body?: unknown; nogEens?: boolean }) => (await vraag<T>(pad, init)) as T;
    const id = encodeURIComponent;

    return {
        /** Berichten-ids voor een Gmail-zoekopdracht, nieuwste eerst, hooguit `max`. */
        async lijstBerichten(q: string, max: number): Promise<string[]> {
            const ids: string[] = [];
            let pagina: string | undefined;
            do {
                const p = new URLSearchParams({ q, maxResults: String(Math.min(100, max - ids.length)) });
                if (pagina) p.set('pageToken', pagina);
                const j = await zeker<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${p}`);
                ids.push(...(j.messages ?? []).map((m) => m.id));
                pagina = j.nextPageToken;
            } while (pagina && ids.length < max);
            return ids.slice(0, max);
        },
        /** Alleen kopregels en labels (snel). Geen tekst en geen bijlagen: gebruik haalVol om een mail te sorteren. Null als het bericht weg is. */
        haalMeta(gmailId: string): Promise<RuwBericht | null> {
            const p = new URLSearchParams({ format: 'metadata' });
            META_KOPPEN.forEach((k) => p.append('metadataHeaders', k));
            return vraag<RuwBericht>(`/messages/${id(gmailId)}?${p}`, { mag404: true });
        },
        haalVol(gmailId: string): Promise<RuwBericht | null> {
            return vraag<RuwBericht>(`/messages/${id(gmailId)}?format=full`, { mag404: true });
        },
        async haalGesprek(threadId: string): Promise<RuwBericht[]> {
            const j = await vraag<{ messages?: RuwBericht[] }>(`/threads/${id(threadId)}?format=full`, { mag404: true });
            return j?.messages ?? [];
        },
        /** Wat er veranderde sinds historyId; te_oud als Gmail die niet meer kent. */
        async historieSinds(historyId: string): Promise<{ gebeurtenissen: HistorieGebeurtenis[]; historyId: string } | { te_oud: true }> {
            const gebeurtenissen: HistorieGebeurtenis[] = [];
            let nieuwste = historyId;
            let pagina: string | undefined;
            do {
                const p = new URLSearchParams({ startHistoryId: historyId, maxResults: '500' });
                p.append('historyTypes', 'messageAdded');
                p.append('historyTypes', 'labelRemoved');
                if (pagina) p.set('pageToken', pagina);
                const j = await vraag<{ history?: HistorieRij[]; historyId?: string; nextPageToken?: string }>(`/history?${p}`, { mag404: true });
                if (!j) return { te_oud: true };
                for (const h of j.history ?? []) {
                    for (const a of h.messagesAdded ?? []) gebeurtenissen.push({ soort: 'nieuw', gmailId: a.message.id, threadId: a.message.threadId, labels: a.message.labelIds ?? [] });
                    for (const r of h.labelsRemoved ?? []) gebeurtenissen.push({ soort: 'label_weg', gmailId: r.message.id, labels: r.labelIds ?? [] });
                }
                if (j.historyId) nieuwste = j.historyId;
                pagina = j.nextPageToken;
            } while (pagina);
            return { gebeurtenissen, historyId: nieuwste };
        },
        async huidigeHistoryId(): Promise<string> {
            return (await zeker<{ historyId: string }>('/profile')).historyId;
        },
        async wijzigLabels(gmailId: string, o: { erbij?: string[]; eraf?: string[] }): Promise<void> {
            await zeker(`/messages/${id(gmailId)}/modify`, { methode: 'POST', nogEens: true, body: { addLabelIds: o.erbij ?? [], removeLabelIds: o.eraf ?? [] } });
        },
        /** Labels voor veel berichten tegelijk (Gmail batchModify, 1000 per keer). */
        async labelsVoorVeel(gmailIds: string[], o: { erbij?: string[]; eraf?: string[] }): Promise<void> {
            for (let i = 0; i < gmailIds.length; i += 1000) {
                await zeker('/messages/batchModify', { methode: 'POST', nogEens: true, body: { ids: gmailIds.slice(i, i + 1000), addLabelIds: o.erbij ?? [], removeLabelIds: o.eraf ?? [] } });
            }
        },
        /** Label-ids per naam; ontbrekende labels worden aangemaakt. */
        async zorgVoorLabels(namen: string[]): Promise<Record<string, string>> {
            const j = await zeker<{ labels?: { id: string; name: string }[] }>('/labels');
            const uit: Record<string, string> = {};
            for (const naam of namen) {
                const er = j.labels?.find((l) => l.name === naam);
                uit[naam] = er ? er.id : (await zeker<{ id: string }>('/labels', { methode: 'POST', body: { name: naam, labelListVisibility: 'labelShow', messageListVisibility: 'show' } })).id;
            }
            return uit;
        },
        /** De adressen waarmee hij kan versturen (Gmail-adres en aliassen als info@hop-bites.nl). */
        async verstuurAdressen(): Promise<{ adres: string; naam: string | null; standaard: boolean; geverifieerd: boolean }[]> {
            const j = await zeker<{ sendAs?: { sendAsEmail: string; displayName?: string; isDefault?: boolean; isPrimary?: boolean; verificationStatus?: string }[] }>('/settings/sendAs');
            return (j.sendAs ?? []).map((s) => ({
                adres: s.sendAsEmail.toLowerCase(), naam: s.displayName || null, standaard: !!s.isDefault,
                geverifieerd: !!s.isPrimary || s.verificationStatus === 'accepted',
            }));
        },
        async verstuur(raw: string, threadId?: string | null): Promise<{ id: string; threadId: string }> {
            const j = await zeker<{ id: string; threadId: string }>('/messages/send', { methode: 'POST', body: threadId ? { raw, threadId } : { raw } });
            return { id: j.id, threadId: j.threadId };
        },
        /** Een bijlage als bytes. */
        async bijlage(gmailId: string, sleutel: string): Promise<Buffer | null> {
            const j = await vraag<{ data?: string }>(`/messages/${id(gmailId)}/attachments/${id(sleutel)}`, { mag404: true });
            return j?.data ? Buffer.from(j.data, 'base64url') : null;
        },
    };
}
