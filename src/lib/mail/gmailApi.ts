// De Gmail-aanroepen van het mailscherm. Eén object per toegangssleutel; fetch is in te wisselen voor tests.
import { GmailToegangFout, type RuwBericht } from '@/lib/souschef/gmail';
import type { HistorieGebeurtenis } from './sync';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const META_KOPPEN = ['From', 'Reply-To', 'To', 'Subject', 'Message-ID', 'References', 'List-Unsubscribe', 'Date'];

interface HistorieRij {
    /** Het punt in de geschiedenis van de mailbox waar dit bij hoort; loopt op. */
    id?: string;
    messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[];
    labelsRemoved?: { message: { id: string; threadId: string }; labelIds?: string[] }[];
}

export type Gmail = ReturnType<typeof maakGmail>;

/** Google weigert omdat we te veel vragen. Nog meer vragen (ook labels zetten) maakt het alleen erger. */
export class GmailTeDrukFout extends Error {
    constructor(bericht: string) { super(bericht); this.name = 'GmailTeDrukFout'; }
}

/** Gmail gaf een foutcode. Onder de 500 is het verzoek geweigerd; vanaf 500 weten we niet wat er al gebeurd is. */
export class GmailStatusFout extends Error {
    constructor(readonly status: number) { super(`Gmail gaf ${status}`); this.name = 'GmailStatusFout'; }
}

/** De mail is naar Gmail gestuurd, maar er kwam geen duidelijk antwoord terug. Hij kan dus al weg zijn. */
export class MailOnzekerFout extends Error {
    constructor(bericht: string) { super(bericht); this.name = 'MailOnzekerFout'; }
}

/** Wachttijden na een storing bij Gmail (5xx); daarna geven we het op. */
const PAUZES = [500, 1500];
/** Wachttijden na "te veel verzoeken", zoals Google voorschrijft: beginnen bij een seconde en steeds verdubbelen, elk met een willekeurig stukje erbij. */
const PAUZES_DRUK = [1000, 2000, 4000, 8000, 16000];
/** Gmail meldt "te veel verzoeken" soms als 403. Dat is geen verlopen koppeling. */
const TE_DRUK = /rate.?limit|quota|limit.?exceeded|resource_exhausted/i;

/**
 * Google rekent elke aanroep in eenheden en staat er 6000 per gebruiker per minuut toe. Een volledige mail kost
 * drie keer zoveel als alleen de kopregels. Op 8 december 2026 liep de eerste ophaalronde hierop stuk: honderden
 * volledige mails achter elkaar, en Google weigerde na een paar seconden.
 */
const KOST = { lijst: 5, kop: 20, vol: 60, gesprek: 120, historie: 2, profiel: 1, label: 5, labelsVeel: 50, labelLijst: 1, labelMaken: 5, afzenders: 1, verstuur: 100, bijlage: 20 } as const;
/**
 * Ruim onder de grens: 50 per seconde is 3000 per minuut. Het scherm vraagt in aanroepen van een halve minuut, en elke
 * aanroep mag opnieuw 600 vooruit: twee in één minuut is 4200, drie 4800. De rest is voor wat hij intussen zelf doet
 * (een mail openen kost 120 plus 20 per bijlage, zoeken tot 1500).
 */
const PER_SECONDE = 50;
/** Zoveel mag vooruit, zonder wachten: tien volledige mails achter elkaar. Een gewone ronde merkt het tempo dus niet. */
const VOORUIT = 600;
/** Google weigert ook bij te veel verzoeken tegelijk. */
const MAX_TEGELIJK = 6;
/** Langer wachten dan dit op één verzoek heeft geen zin; dan stopt de ronde en gaat de volgende verder. */
const MAX_WACHT = 60_000;
/**
 * Een verbinding die blijft hangen breken we af: anders houdt één verzoek de hele ronde vast tot Vercel hem stopt.
 * Alleen bij verzoeken die herhaald mogen worden. Versturen niet: breken we dat af, dan weten we niet of de mail al weg is.
 */
const TIJDSGRENS = 25_000;

async function redenVan(res: Response): Promise<string> {
    const j = (await res.json().catch(() => null)) as { error?: { status?: string; message?: string; errors?: { reason?: string }[] } } | null;
    return [j?.error?.errors?.[0]?.reason, j?.error?.status, j?.error?.message].filter(Boolean).join(' ');
}

interface Vraag { kost: number; methode?: string; body?: unknown; mag404?: boolean; nogEens?: boolean }

export function maakGmail(token: string, f: typeof fetch = fetch, wacht: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)), klok: () => number = Date.now) {
    /* ── Tempo: een tegoed dat met 50 eenheden per seconde terugkomt ─────── */
    /** Wat er al is uitgegeven en nog niet is "terugverdiend". Komt dat boven VOORUIT, dan wachten we tot het weer past. */
    let uitgegeven = 0;
    let gemetenOp = klok();
    const bijwerken = () => {
        const nu = klok();
        uitgegeven = Math.max(0, uitgegeven - ((nu - gemetenOp) / 1000) * PER_SECONDE);
        gemetenOp = nu;
    };
    async function opTempo(kost: number): Promise<void> {
        bijwerken();
        uitgegeven += kost;
        const teVeel = uitgegeven - VOORUIT;
        if (teVeel > 0) await wacht(Math.ceil((teVeel / PER_SECONDE) * 1000));
    }
    /** Na een weigering: ook de andere verzoeken wachten zo lang, anders weigert Google die net zo hard. */
    const rust = (ms: number) => { bijwerken(); uitgegeven = Math.max(uitgegeven, VOORUIT + (ms / 1000) * PER_SECONDE); };

    /* ── Niet te veel tegelijk ───────────────────────────────────────────── */
    let onderweg = 0;
    const rij: (() => void)[] = [];
    const beurt = (): Promise<void> => {
        if (onderweg < MAX_TEGELIJK) { onderweg++; return Promise.resolve(); }
        return new Promise((klaar) => rij.push(klaar));
    };
    const klaar = () => { const volgende = rij.shift(); if (volgende) volgende(); else onderweg--; };

    /**
     * `nogEens`: mag dit na een storing bij Gmail (5xx) opnieuw? Standaard alleen lezen. Labels zetten ook (twee keer kan geen kwaad).
     * Versturen nooit: na een storing weten we niet of de mail al weg is. Bij "te druk" (429) is hij nog niet aangenomen, dan mag het altijd.
     */
    async function vraag<T>(pad: string, init: Vraag): Promise<T | null> {
        const naStoring = init.nogEens ?? (init.methode ?? 'GET') === 'GET';
        await beurt();
        try {
            await opTempo(init.kost);
            for (let storingen = 0, weigeringen = 0; ;) {
                const res = await f(`${API}${pad}`, {
                    method: init.methode ?? 'GET',
                    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
                    body: init.body ? JSON.stringify(init.body) : undefined,
                    signal: naStoring ? AbortSignal.timeout(TIJDSGRENS) : undefined,
                });
                if (res.status === 401) throw new GmailToegangFout();
                if (res.status === 404 && init.mag404) return null;
                if (res.ok) {
                    /* Het hele antwoord lezen. Breekt dat af of is het niet compleet, dan is dat een fout: een half antwoord
                       als "leeg" doorgeven laat een mail stil wegvallen of maakt een lijst korter dan hij is. */
                    const tekst = res.status === 204 ? '' : await res.text();
                    if (!tekst) return {} as T;
                    try { return JSON.parse(tekst) as T; } catch { throw new Error('Gmail gaf een onvolledig antwoord'); }
                }
                const reden = res.status === 403 || res.status === 429 ? await redenVan(res) : '';
                const teDruk = res.status === 429 || (res.status === 403 && TE_DRUK.test(reden));
                if (res.status === 403 && !teDruk) throw new GmailToegangFout();
                if (teDruk && weigeringen < PAUZES_DRUK.length) {
                    /* Google zegt er soms bij tot wanneer: "Retry after 2026-12-08T10:19:15.000Z". Dan wachten we tot dan. */
                    const tot = Date.parse(/retry after (\S+)/i.exec(reden)?.[1] ?? '');
                    const pauze = Math.max(PAUZES_DRUK[weigeringen++], Number.isFinite(tot) ? tot - klok() : 0) + Math.floor(Math.random() * 1000);
                    if (pauze <= MAX_WACHT) { rust(pauze); await wacht(pauze); continue; }
                }
                if (!teDruk && res.status >= 500 && naStoring && storingen < PAUZES.length) { await wacht(PAUZES[storingen++]); continue; }
                if (teDruk) throw new GmailTeDrukFout(`Gmail gaf ${res.status} (te veel verzoeken${reden ? `: ${reden.slice(0, 160)}` : ''})`);
                throw new GmailStatusFout(res.status);
            }
        } finally {
            klaar();
        }
    }
    const zeker = async <T>(pad: string, init: Vraag) => (await vraag<T>(pad, init)) as T;
    const id = encodeURIComponent;

    return {
        /** Berichten-ids voor een Gmail-zoekopdracht, nieuwste eerst, hooguit `max`. */
        async lijstBerichten(q: string, max: number): Promise<string[]> {
            const ids: string[] = [];
            let pagina: string | undefined;
            do {
                const p = new URLSearchParams({ q, maxResults: String(Math.min(100, max - ids.length)) });
                if (pagina) p.set('pageToken', pagina);
                const j = await zeker<{ messages?: { id: string }[]; nextPageToken?: string }>(`/messages?${p}`, { kost: KOST.lijst });
                ids.push(...(j.messages ?? []).map((m) => m.id));
                pagina = j.nextPageToken;
            } while (pagina && ids.length < max);
            return ids.slice(0, max);
        },
        /** Alleen kopregels, labels en het eerste stukje tekst: een derde van de kosten van haalVol. Geen bijlagen. Null als het bericht weg is. */
        haalMeta(gmailId: string): Promise<RuwBericht | null> {
            const p = new URLSearchParams({ format: 'metadata' });
            META_KOPPEN.forEach((k) => p.append('metadataHeaders', k));
            return vraag<RuwBericht>(`/messages/${id(gmailId)}?${p}`, { kost: KOST.kop, mag404: true });
        },
        haalVol(gmailId: string): Promise<RuwBericht | null> {
            return vraag<RuwBericht>(`/messages/${id(gmailId)}?format=full`, { kost: KOST.vol, mag404: true });
        },
        async haalGesprek(threadId: string): Promise<RuwBericht[]> {
            const j = await vraag<{ messages?: RuwBericht[] }>(`/threads/${id(threadId)}?format=full`, { kost: KOST.gesprek, mag404: true });
            return j?.messages ?? [];
        },
        /** Wat er veranderde sinds historyId, in de volgorde waarin het gebeurde; te_oud als Gmail die niet meer kent. */
        async historieSinds(historyId: string): Promise<{ gebeurtenissen: HistorieGebeurtenis[]; historyId: string } | { te_oud: true }> {
            const gebeurtenissen: HistorieGebeurtenis[] = [];
            let nieuwste = historyId;
            let pagina: string | undefined;
            do {
                const p = new URLSearchParams({ startHistoryId: historyId, maxResults: '500' });
                p.append('historyTypes', 'messageAdded');
                p.append('historyTypes', 'labelRemoved');
                if (pagina) p.set('pageToken', pagina);
                const j = await vraag<{ history?: HistorieRij[]; historyId?: string; nextPageToken?: string }>(`/history?${p}`, { kost: KOST.historie, mag404: true });
                if (!j) return { te_oud: true };
                for (const h of j.history ?? []) {
                    for (const a of h.messagesAdded ?? []) gebeurtenissen.push({ soort: 'nieuw', gmailId: a.message.id, threadId: a.message.threadId, labels: a.message.labelIds ?? [], historieId: h.id });
                    for (const r of h.labelsRemoved ?? []) gebeurtenissen.push({ soort: 'label_weg', gmailId: r.message.id, labels: r.labelIds ?? [], historieId: h.id });
                }
                if (j.historyId) nieuwste = j.historyId;
                pagina = j.nextPageToken;
            } while (pagina);
            return { gebeurtenissen, historyId: nieuwste };
        },
        async huidigeHistoryId(): Promise<string> {
            return (await zeker<{ historyId: string }>('/profile', { kost: KOST.profiel })).historyId;
        },
        async wijzigLabels(gmailId: string, o: { erbij?: string[]; eraf?: string[] }): Promise<void> {
            await zeker(`/messages/${id(gmailId)}/modify`, { kost: KOST.label, methode: 'POST', nogEens: true, body: { addLabelIds: o.erbij ?? [], removeLabelIds: o.eraf ?? [] } });
        },
        /** Labels voor veel berichten tegelijk (Gmail batchModify, 1000 per keer). */
        async labelsVoorVeel(gmailIds: string[], o: { erbij?: string[]; eraf?: string[] }): Promise<void> {
            for (let i = 0; i < gmailIds.length; i += 1000) {
                await zeker('/messages/batchModify', { kost: KOST.labelsVeel, methode: 'POST', nogEens: true, body: { ids: gmailIds.slice(i, i + 1000), addLabelIds: o.erbij ?? [], removeLabelIds: o.eraf ?? [] } });
            }
        },
        /** Label-ids per naam; ontbrekende labels worden aangemaakt. */
        async zorgVoorLabels(namen: string[]): Promise<Record<string, string>> {
            const j = await zeker<{ labels?: { id: string; name: string }[] }>('/labels', { kost: KOST.labelLijst });
            const uit: Record<string, string> = {};
            for (const naam of namen) {
                const er = j.labels?.find((l) => l.name === naam);
                uit[naam] = er ? er.id : (await zeker<{ id: string }>('/labels', { kost: KOST.labelMaken, methode: 'POST', body: { name: naam, labelListVisibility: 'labelShow', messageListVisibility: 'show' } })).id;
            }
            return uit;
        },
        /** De adressen waarmee hij kan versturen (Gmail-adres en aliassen als info@hop-bites.nl). */
        async verstuurAdressen(): Promise<{ adres: string; naam: string | null; standaard: boolean; geverifieerd: boolean }[]> {
            const j = await zeker<{ sendAs?: { sendAsEmail: string; displayName?: string; isDefault?: boolean; isPrimary?: boolean; verificationStatus?: string }[] }>('/settings/sendAs', { kost: KOST.afzenders });
            return (j.sendAs ?? []).map((s) => ({
                adres: s.sendAsEmail.toLowerCase(), naam: s.displayName || null, standaard: !!s.isDefault,
                geverifieerd: !!s.isPrimary || s.verificationStatus === 'accepted',
            }));
        },
        async verstuur(raw: string, threadId?: string | null): Promise<{ id: string; threadId: string }> {
            try {
                const j = await zeker<{ id: string; threadId: string }>('/messages/send', { kost: KOST.verstuur, methode: 'POST', body: threadId ? { raw, threadId } : { raw } });
                return { id: j.id, threadId: j.threadId };
            } catch (e) {
                /* Alleen een duidelijke weigering is "niet verstuurd". Een weggevallen verbinding of een storing kan ook ná het aannemen komen. */
                if (e instanceof GmailToegangFout || e instanceof GmailTeDrukFout || (e instanceof GmailStatusFout && e.status < 500)) throw e;
                throw new MailOnzekerFout(e instanceof Error ? e.message : String(e));
            }
        },
        /** Een bijlage als bytes. */
        async bijlage(gmailId: string, sleutel: string): Promise<Buffer | null> {
            const j = await vraag<{ data?: string }>(`/messages/${id(gmailId)}/attachments/${id(sleutel)}`, { kost: KOST.bijlage, mag404: true });
            return j?.data ? Buffer.from(j.data, 'base64url') : null;
        },
    };
}
