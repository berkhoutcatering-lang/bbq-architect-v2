// Gmail voor de souschef en het mailscherm. Inloggen bij Google, mails zoeken, een bijlage ophalen.
// Het Google-sleuteltje (refresh token) staat versleuteld in google_koppelingen; de sleutel
// daarvoor wordt afgeleid van GOOGLE_CLIENT_SECRET, zodat er geen extra geheim nodig is.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';
import { amsterdamDatum } from './tijd';

const G = 'https://www.googleapis.com/auth/gmail.';
/** Oude koppelingen (alleen lezen) hebben deze. */
export const GMAIL_SCOPE = `${G}readonly`;
/** Wat BBQ Architect nu vraagt: lezen + sorteren + gelezen/archiveren (modify) en versturen (send). */
export const GMAIL_SCOPES = [`${G}modify`, `${G}send`];

const scopes = (s: string) => new Set(s.split(/\s+/));
/** Mag deze koppeling mail lezen? (readonly of modify) */
export function heeftLeesrecht(scope: string): boolean {
    const s = scopes(scope);
    return s.has(GMAIL_SCOPE) || s.has(`${G}modify`);
}
/** Mag deze koppeling sorteren, afhandelen en versturen? */
export function magMailen(scope: string): boolean {
    const s = scopes(scope);
    return GMAIL_SCOPES.every((x) => s.has(x));
}
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

/** Alleen wat de bonnenlezer kan lezen. */
const BRUIKBAAR = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

/* ── Versleutelen ──────────────────────────────────────────────────────── */

function sleutel(geheim: string): Buffer {
    return Buffer.from(hkdfSync('sha256', geheim, 'bbq-architect', 'gmail-refresh-token', 32));
}

export function versleutel(tekst: string, geheim: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', sleutel(geheim), iv);
    const data = Buffer.concat([c.update(tekst, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function ontsleutel(v: string, geheim: string): string {
    const [versie, iv, tag, data] = v.split('.');
    if (versie !== 'v1' || !iv || !tag || !data) throw new Error('Onbekend formaat');
    const d = createDecipheriv('aes-256-gcm', sleutel(geheim), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}

/* ── Inloggen bij Google ───────────────────────────────────────────────── */

export function googleInlogUrl(o: { clientId: string; redirectUri: string; staat: string }): string {
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.search = new URLSearchParams({
        client_id: o.clientId,
        redirect_uri: o.redirectUri,
        response_type: 'code',
        scope: ['openid', 'email', ...GMAIL_SCOPES].join(' '),
        access_type: 'offline',
        prompt: 'consent',
        state: o.staat,
    }).toString();
    return u.toString();
}

export interface GoogleTokens { access_token: string; refresh_token?: string; scope?: string; id_token?: string }

async function tokenVerzoek(velden: Record<string, string>): Promise<GoogleTokens> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(velden),
    });
    const j = await res.json().catch(() => null) as (GoogleTokens & { error?: string }) | null;
    if (!res.ok || !j?.access_token) throw new Error(j?.error ?? `Google gaf ${res.status}`);
    return j;
}

export function wisselCode(o: { code: string; clientId: string; geheim: string; redirectUri: string }): Promise<GoogleTokens> {
    return tokenVerzoek({ code: o.code, client_id: o.clientId, client_secret: o.geheim, redirect_uri: o.redirectUri, grant_type: 'authorization_code' });
}

export async function toegang(o: { refresh: string; clientId: string; geheim: string }): Promise<string> {
    return (await tokenVerzoek({ refresh_token: o.refresh, client_id: o.clientId, client_secret: o.geheim, grant_type: 'refresh_token' })).access_token;
}

/** Het mailadres uit het id_token (komt rechtstreeks van Google, over https). */
export function mailUitIdToken(idToken?: string): string | null {
    try {
        const p = JSON.parse(Buffer.from((idToken ?? '').split('.')[1] ?? '', 'base64url').toString('utf8')) as { email?: string };
        return typeof p.email === 'string' ? p.email : null;
    } catch { return null; }
}

/* ── Mails lezen ───────────────────────────────────────────────────────── */

export interface Deel { partId?: string; mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { attachmentId?: string; size?: number; data?: string }; parts?: Deel[] }
export interface RuwBericht { id: string; threadId?: string; labelIds?: string[]; historyId?: string; snippet?: string; internalDate?: string; payload?: Deel }

export interface Mail {
    id: string;
    van: string;
    onderwerp: string;
    datum: string | null;
    stukje: string;
    bijlagen: { id: string; naam: string; soort: string; kb: number }[];
}

export function* delen(d: Deel | undefined): Generator<Deel> {
    if (!d) return;
    yield d;
    for (const p of d.parts ?? []) yield* delen(p);
}

const bruikbaar = (d: Deel) => !!d.filename && !!d.body?.attachmentId && BRUIKBAAR.has((d.mimeType ?? '').toLowerCase());

export function leesBericht(b: RuwBericht): Mail {
    const kop = (naam: string) => b.payload?.headers?.find((h) => h.name.toLowerCase() === naam)?.value ?? '';
    const ms = Number(b.internalDate);
    return {
        id: b.id,
        van: kop('from'),
        onderwerp: kop('subject'),
        datum: Number.isFinite(ms) && ms > 0 ? amsterdamDatum(new Date(ms)) : null,
        stukje: (b.snippet ?? '').slice(0, 200),
        bijlagen: [...delen(b.payload)].filter(bruikbaar).map((d) => ({
            id: d.partId ?? '', naam: d.filename!, soort: d.mimeType!.toLowerCase(), kb: Math.round((d.body?.size ?? 0) / 1024),
        })),
    };
}

/** Gmail geeft bij elk ophalen een nieuwe bijlage-sleutel; het onderdeel-nummer blijft gelijk. */
export function vindBijlage(b: RuwBericht, deelId: string): { naam: string; soort: string; sleutel: string } | null {
    const d = [...delen(b.payload)].find((x) => x.partId === deelId);
    return d && bruikbaar(d) ? { naam: d.filename!, soort: d.mimeType!.toLowerCase(), sleutel: d.body!.attachmentId! } : null;
}

async function gmail<T>(token: string, pad: string): Promise<T> {
    const res = await fetch(`${API}${pad}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 || res.status === 403) throw new GmailToegangFout();
    if (!res.ok) throw new Error(`Gmail gaf ${res.status}`);
    return res.json() as Promise<T>;
}

export class GmailToegangFout extends Error { constructor() { super('Gmail weigert de toegang'); } }

export async function zoekMails(token: string, zoek: string, max = 5): Promise<Mail[]> {
    const lijst = await gmail<{ messages?: { id: string }[] }>(token, `/messages?${new URLSearchParams({ q: zoek, maxResults: String(max) })}`);
    const berichten = await Promise.all((lijst.messages ?? []).map((m) => haalBericht(token, m.id)));
    return berichten.map(leesBericht);
}

export function haalBericht(token: string, id: string): Promise<RuwBericht> {
    return gmail<RuwBericht>(token, `/messages/${encodeURIComponent(id)}?format=full`);
}

/** De bijlage als data-URL, klaar voor de bonnenlezer. */
export async function haalBijlage(token: string, mailId: string, deelId: string): Promise<{ dataUrl: string; naam: string } | null> {
    const b = await haalBericht(token, mailId);
    const d = vindBijlage(b, deelId);
    if (!d) return null;
    const j = await gmail<{ data?: string }>(token, `/messages/${encodeURIComponent(mailId)}/attachments/${encodeURIComponent(d.sleutel)}`);
    if (!j.data) return null;
    const base64 = Buffer.from(j.data, 'base64url').toString('base64');
    return { dataUrl: `data:${d.soort === 'image/jpg' ? 'image/jpeg' : d.soort};base64,${base64}`, naam: d.naam };
}
