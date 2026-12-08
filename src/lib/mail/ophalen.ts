// Mail ophalen uit Gmail: de eerste keer de laatste 14 dagen, daarna alleen wat er veranderde (history).
// Gmail en de database komen binnen als twee kleine kastjes, zodat dit zonder netwerk te testen is.
import type { Gmail } from './gmailApi';
import { leesFeiten, leesTekst, vanMij, type MailFeiten } from './bericht';
import { sorteerMetRegels, type Keuze, type Map, type SorteerContext } from './sorteer';
import { beginStatus, planSync, type Bestaand, type HistorieGebeurtenis } from './sync';

export type MailBron = Pick<Gmail, 'lijstBerichten' | 'haalVol' | 'haalMeta' | 'historieSinds' | 'huidigeHistoryId' | 'zorgVoorLabels' | 'labelsVoorVeel'>;

export interface Koppels { klantId: number | null; leadId: number | null; offerteId: number | null; eventId: number | null; winkelOrderId: number | null; leverancierId: number | null }

export interface NieuweRij {
    feiten: MailFeiten;
    keuze: Keuze & { bron: 'regel' | 'ai' };
    status: 'open' | 'afgehandeld';
    hoe: 'voor_start' | 'verstuurd' | 'gmail' | null;
    koppels: Koppels;
}

export interface MailOpslag {
    stand(): Promise<{ historyId: string | null; labels: Record<string, string> } | null>;
    bewaarStand(s: { historyId: string; labels: Record<string, string>; eersteKeer: boolean }): Promise<void>;
    bestaand(o: { gmailIds: string[]; threadIds: string[]; messageIds: string[] }): Promise<Bestaand[]>;
    context(feiten: MailFeiten[]): Promise<ReadonlyMap<string, { sorteer: SorteerContext; koppels: Koppels }>>;
    voegToe(rijen: NieuweRij[]): Promise<void>;
    handelAfGmail(ids: string[]): Promise<void>;
    /** Mails die langer dan dit in "bezig" hangen (versturen of afvinken werd afgebroken) weer open zetten. */
    laatOudeClaimsLos(ouderDan: Date): Promise<void>;
}

export type AiKies = (f: MailFeiten, tekst: string) => Promise<Keuze>;

export const LABELNAAM: Record<Exclude<Map, 'verstuurd'>, string> = {
    aanvragen: 'BBQ/Aanvragen', offertes: 'BBQ/Offertes', facturen: 'BBQ/Facturen', vragen: 'BBQ/Vragen', overig: 'BBQ/Overig',
};

/** Alleen echte mail in Postvak IN of Verzonden; geen concepten, spam of prullenbak. */
const telt = (labels: string[]) => (labels.includes('INBOX') || labels.includes('SENT')) && !labels.some((l) => l === 'DRAFT' || l === 'SPAM' || l === 'TRASH');

/** Een paar tegelijk, niet honderd: Gmail en de AI hebben grenzen. */
async function perStuk<T, U>(lijst: T[], n: number, f: (x: T) => Promise<U>): Promise<U[]> {
    const uit: U[] = [];
    for (let i = 0; i < lijst.length; i += n) uit.push(...(await Promise.all(lijst.slice(i, i + n).map(f))));
    return uit;
}

/** Het begin van de tekst per mail, voor de AI die het mapje kiest. */
type Teksten = ReadonlyMap<string, string>;

/* De volledige vorm: de korte (format=metadata) geeft geen bijlagen, en dan wordt geen enkele factuur herkend. */
async function haalFeiten(bron: MailBron, ids: string[]): Promise<{ feiten: MailFeiten[]; teksten: Teksten }> {
    /* Vijf tegelijk: Gmail telt per gebruiker, en met tien tegelijk loopt een eerste ronde van honderden mails tegen de limiet. */
    const ruw = (await perStuk([...new Set(ids)], 5, (id) => bron.haalVol(id))).filter((b): b is NonNullable<typeof b> => !!b);
    const teksten = new Map<string, string>();
    const feiten = ruw.map((b) => { const f = leesFeiten(b); teksten.set(f.gmailId, leesTekst(b).slice(0, 1500)); return f; }).filter((f) => telt(f.labels));
    return { feiten, teksten };
}

async function sorteer(feiten: MailFeiten[], teksten: Teksten, ctx: Awaited<ReturnType<MailOpslag['context']>>, aiKies: AiKies) {
    return perStuk(feiten, 8, async (f) => {
        const c = ctx.get(f.gmailId);
        const regel = sorteerMetRegels(f, c?.sorteer ?? { eigenRegel: null, isAanvraagformulier: false, openLeadZonderOfferte: false, openOfferte: false, gesprekOverOfferte: false, isLeverancier: false });
        const keuze = regel ? { ...regel, bron: 'regel' as const } : { ...(await aiKies(f, `${f.onderwerp}\n\n${teksten.get(f.gmailId) || f.stukje}`)), bron: 'ai' as const };
        return { f, keuze, koppels: c?.koppels ?? { klantId: null, leadId: null, offerteId: null, eventId: null, winkelOrderId: null, leverancierId: null } };
    });
}

async function zetLabels(bron: MailBron, rijen: NieuweRij[], bekend: Record<string, string>): Promise<Record<string, string>> {
    try {
        const labels = { ...bekend, ...(await bron.zorgVoorLabels(Object.values(LABELNAAM).filter((n) => !bekend[n]))) };
        for (const [map, naam] of Object.entries(LABELNAAM)) {
            const ids = rijen.filter((r) => r.keuze.map === map).map((r) => r.feiten.gmailId);
            if (ids.length) await bron.labelsVoorVeel(ids, { erbij: [labels[naam]] });
        }
        return labels;
    } catch (e) {
        console.error('[mail/labels]', e instanceof Error ? e.message : e); // labels zijn extra; ophalen gaat door
        return bekend;
    }
}

export interface OphaalUitslag { nieuw: number; afgehandeld: number; eersteKeer: boolean }

/** Versturen en afvinken duren seconden; wat na tien minuten nog "bezig" is, is afgebroken. */
const claimGrens = (nu: Date) => new Date(nu.getTime() - 10 * 60_000);

export async function haalMailOp(bron: MailBron, opslag: MailOpslag, o: { nu: Date; aiKies: AiKies }): Promise<OphaalUitslag> {
    const stand = await opslag.stand();
    const historie = stand?.historyId ? await bron.historieSinds(stand.historyId) : null;

    /* ── Eerste keer (of Gmail kent de oude stand niet meer) ─────────────── */
    if (!historie || 'te_oud' in historie) {
        const historyId = await bron.huidigeHistoryId(); // vóór het lijsten: dan mist er niets
        const [inbox, sent] = await Promise.all([bron.lijstBerichten('in:inbox newer_than:14d', 1000), bron.lijstBerichten('in:sent newer_than:14d', 400)]);
        const { feiten, teksten } = await haalFeiten(bron, [...inbox, ...sent]);
        const bestaand = await opslag.bestaand({ gmailIds: feiten.map((f) => f.gmailId), threadIds: [], messageIds: feiten.map((f) => f.messageId).filter((x): x is string => !!x) });
        const { toevoegen } = planSync(feiten.map((f) => ({ soort: 'nieuw' as const, gmailId: f.gmailId, threadId: f.threadId, labels: f.labels })), bestaand, new Map(feiten.map((f) => [f.gmailId, f])));
        /* Laatste eigen antwoord per gesprek: daarmee weten we of hij al antwoordde. */
        const laatstVerstuurd = new Map<string, number>();
        for (const f of feiten) if (vanMij(f)) laatstVerstuurd.set(f.threadId, Math.max(laatstVerstuurd.get(f.threadId) ?? 0, f.ontvangen.getTime()));
        const gesorteerd = await sorteer(toevoegen, teksten, await opslag.context(toevoegen), o.aiKies);
        const rijen: NieuweRij[] = gesorteerd.map(({ f, keuze, koppels }) => {
            const status = beginStatus(f, keuze.map, { nu: o.nu, antwoordVanMijInGesprek: (laatstVerstuurd.get(f.threadId) ?? 0) > f.ontvangen.getTime() });
            return { feiten: f, keuze, koppels, status, hoe: keuze.map === 'verstuurd' ? 'verstuurd' : status === 'afgehandeld' ? 'voor_start' : null };
        });
        await opslag.voegToe(rijen);
        const labels = await zetLabels(bron, rijen, stand?.labels ?? {});
        await opslag.laatOudeClaimsLos(claimGrens(o.nu));
        await opslag.bewaarStand({ historyId, labels, eersteKeer: true });
        return { nieuw: rijen.length, afgehandeld: 0, eersteKeer: true };
    }

    /* ── Bijhouden via history ────────────────────────────────────────────── */
    const nieuweIds = historie.gebeurtenissen.filter((g): g is Extract<HistorieGebeurtenis, { soort: 'nieuw' }> => g.soort === 'nieuw' && telt(g.labels)).map((g) => g.gmailId);
    const { feiten, teksten } = await haalFeiten(bron, nieuweIds);
    const bestaand = await opslag.bestaand({
        gmailIds: [...feiten.map((f) => f.gmailId), ...historie.gebeurtenissen.filter((g) => g.soort === 'label_weg').map((g) => g.gmailId)],
        threadIds: feiten.map((f) => f.threadId),
        messageIds: feiten.map((f) => f.messageId).filter((x): x is string => !!x),
    });
    /* "Uit de inbox" kan een oude melding zijn (afgehandeld en daarna ongedaan gemaakt): kijk hoe het er nu voor staat. */
    const openIds = new Set(bestaand.filter((b) => b.status === 'open').map((b) => b.gmailId));
    const twijfel = [...new Set(historie.gebeurtenissen.filter((g) => g.soort === 'label_weg' && g.labels.includes('INBOX') && openIds.has(g.gmailId)).map((g) => g.gmailId))];
    const nu = await perStuk(twijfel, 10, async (id) => ((await bron.haalMeta(id))?.labelIds?.includes('INBOX') ? id : null));
    const plan = planSync(historie.gebeurtenissen, bestaand, new Map(feiten.map((f) => [f.gmailId, f])), { nogInInbox: new Set(nu.filter((x): x is string => !!x)) });
    const beantwoord = new Set(plan.alBeantwoord);
    const gesorteerd = await sorteer(plan.toevoegen, teksten, await opslag.context(plan.toevoegen), o.aiKies);
    const rijen: NieuweRij[] = gesorteerd.map(({ f, keuze, koppels }) => keuze.map === 'verstuurd'
        ? { feiten: f, keuze, koppels, status: 'afgehandeld', hoe: 'verstuurd' }
        : beantwoord.has(f.gmailId) ? { feiten: f, keuze, koppels, status: 'afgehandeld', hoe: 'gmail' }
        : { feiten: f, keuze, koppels, status: 'open', hoe: null });
    await opslag.voegToe(rijen);
    if (plan.afhandelenGmail.length) await opslag.handelAfGmail(plan.afhandelenGmail);
    await opslag.laatOudeClaimsLos(claimGrens(o.nu)); // ná het afhandelen: wat echt verstuurd is, is dan al dicht
    const labels = rijen.length ? await zetLabels(bron, rijen, stand?.labels ?? {}) : (stand?.labels ?? {});
    await opslag.bewaarStand({ historyId: historie.historyId, labels, eersteKeer: false });
    return { nieuw: rijen.length, afgehandeld: plan.afhandelenGmail.length, eersteKeer: false };
}
