// Mail ophalen uit Gmail: de eerste keer de laatste 14 dagen, daarna alleen wat er veranderde (history).
// Altijd in porties die meteen worden opgeslagen, in een tempo dat binnen het tegoed van Google blijft.
// Gmail en de database komen binnen als twee kleine kastjes, zodat dit zonder netwerk te testen is.
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { GmailTeDrukFout, type Gmail } from './gmailApi';
import { leesFeiten, leesTekst, vanMij, type MailFeiten } from './bericht';
import { LEGE_CONTEXT, SORTEER_VERSIE, sorteerMetRegels, type Keuze, type Map, type SorteerContext } from './sorteer';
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

export interface TeHersorteren { id: string; gmailId: string; map: Map; bron: 'regel' | 'ai'; heeftBijlage: boolean }

export interface MailOpslag {
    /** `sorteerVersie`: met welke versie van de vaste regels (SORTEER_VERSIE) de wachtende mail is gesorteerd. */
    stand(): Promise<{ historyId: string | null; labels: Record<string, string>; sorteerVersie?: number } | null>;
    /**
     * `gelezenOp`: het begin van de ronde, dus wanneer hij Gmail las. Mail die daarna binnenkwam zit er nog niet in.
     * `tussenstand`: de ronde is nog niet klaar, maar tot hier is alles verwerkt. Dat telt niet als "alles is opgehaald":
     * het tijdstip van de laatste volledige ronde blijft staan.
     */
    bewaarStand(s: { historyId: string; labels: Record<string, string>; eersteKeer: boolean; gelezenOp: Date; tussenstand?: boolean; sorteerVersie?: number }): Promise<void>;
    bestaand(o: { gmailIds: string[]; threadIds: string[]; messageIds: string[] }): Promise<Bestaand[]>;
    context(feiten: MailFeiten[]): Promise<ReadonlyMap<string, { sorteer: SorteerContext; koppels: Koppels }>>;
    voegToe(rijen: NieuweRij[]): Promise<void>;
    handelAfGmail(ids: string[]): Promise<void>;
    /** Wachtende mail waarvan het mapje van de regels of de AI komt, nieuwste eerst. Wat hij zelf ergens neerzette hoort hier niet bij. */
    teHersorteren(max: number): Promise<TeHersorteren[]>;
    /** Geeft false als de mail intussen door hemzelf is verplaatst (of weg is): dan is er niets veranderd. */
    zetMapOpnieuw(id: string, keuze: Keuze & { bron: 'regel' | 'ai' }): Promise<boolean>;
    bewaarSorteerVersie(versie: number): Promise<void>;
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
export async function perStuk<T, U>(lijst: T[], n: number, f: (x: T) => Promise<U>): Promise<U[]> {
    const uit: U[] = [];
    for (let i = 0; i < lijst.length; i += n) uit.push(...(await Promise.all(lijst.slice(i, i + n).map(f))));
    return uit;
}

/** Het begin van de tekst per mail, voor de AI die het mapje kiest. */
type Teksten = ReadonlyMap<string, string>;

/**
 * `volledig`: welke mails halen we in de volledige vorm? Die is drie keer zo duur bij Google, maar alleen daarin
 * staan de bijlagen (zonder herkennen we geen factuur) en de hele tekst. De korte vorm geeft kopregels en het eerste stukje.
 */
async function haalFeiten(bron: MailBron, ids: string[], volledig: (id: string) => boolean): Promise<{ feiten: MailFeiten[]; teksten: Teksten }> {
    const ruw = (await perStuk(ids, 4, (id) => (volledig(id) ? bron.haalVol(id) : bron.haalMeta(id)))).filter((b): b is NonNullable<typeof b> => !!b);
    const teksten = new Map<string, string>();
    const feiten = ruw.map((b) => { const f = leesFeiten(b); teksten.set(f.gmailId, leesTekst(b).slice(0, 1500)); return f; }).filter((f) => telt(f.labels));
    return { feiten, teksten };
}

async function sorteer(feiten: MailFeiten[], teksten: Teksten, ctx: Awaited<ReturnType<MailOpslag['context']>>, aiKies: AiKies) {
    return perStuk(feiten, 8, async (f) => {
        const c = ctx.get(f.gmailId);
        const regel = sorteerMetRegels(f, c?.sorteer ?? LEGE_CONTEXT);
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

/** Breekt een ronde af, dan krijgt wat al is opgeslagen toch zijn label in Gmail. Niet als Gmail om rust vroeg of de koppeling weg is. */
async function labelsNaFout(bron: MailBron, rijen: NieuweRij[], bekend: Record<string, string>, fout: unknown): Promise<void> {
    if (rijen.length && !(fout instanceof GmailTeDrukFout) && !(fout instanceof GmailToegangFout)) await zetLabels(bron, rijen, bekend);
}

/**
 * Onbekende zoektreffers ophalen. Volledig waar een bijlage in zit (alleen daar staat de bijlage in: zonder mist de
 * paperclip en herkennen we geen factuur), de rest in de korte vorm. Concepten, spam en prullenbak doen niet mee.
 */
export async function haalTreffers(bron: Pick<MailBron, 'lijstBerichten' | 'haalVol' | 'haalMeta'>, zoek: string, ids: string[]): Promise<MailFeiten[]> {
    let metBijlage = new Set<string>();
    try {
        metBijlage = new Set(await bron.lijstBerichten(`(${zoek}) has:attachment`, 25));
    } catch (e) {
        if (e instanceof GmailToegangFout) throw e;
        console.error('[mail/zoeken-bijlagen]', e instanceof Error ? e.message : e); // dan alles in de korte vorm
    }
    const ruw = (await Promise.all(ids.map((id) => (metBijlage.has(id) ? bron.haalVol(id) : bron.haalMeta(id))))).filter((b): b is NonNullable<typeof b> => !!b);
    return ruw.map(leesFeiten).filter((f) => !f.labels.some((l) => l === 'DRAFT' || l === 'SPAM' || l === 'TRASH'));
}

export interface OphaalUitslag {
    nieuw: number; afgehandeld: number; eersteKeer: boolean;
    /** Mails die nog niet binnen zijn omdat de tijd van deze ronde op was. De volgende ronde gaat daar verder. */
    nogTeDoen: number;
}

export interface OphaalOpties {
    nu: Date;
    aiKies: AiKies;
    /** Duurt deze ronde lang genoeg? Dan stopt hij na de portie waar hij mee bezig is; wat binnen is, blijft staan. */
    tijdOp?: () => boolean;
}

/** Versturen en afvinken duren seconden; wat na tien minuten nog "bezig" is, is afgebroken. */
const claimGrens = (nu: Date) => new Date(nu.getTime() - 10 * 60_000);

/** Zoveel mails per portie. Na elke portie staat het resultaat in de database: een ronde die stopt of stukloopt verliest hooguit één portie. */
export const PORTIE = 20;

type BeginStand = (f: MailFeiten, map: Map, alBeantwoord: boolean) => Pick<NieuweRij, 'status' | 'hoe'>;

/**
 * Nieuwe mail binnenhalen, portie voor portie: ophalen, sorteren, opslaan. Wat al in de database staat wordt niet
 * opnieuw bij Gmail opgevraagd, dus een volgende ronde gaat verder waar deze ophield.
 * `rijen`: hier komt bij wat is opgeslagen. Van de aanroeper, zodat die ook na een fout weet wat er al staat.
 */
async function voegToeInPorties(bron: MailBron, opslag: MailOpslag, o: OphaalOpties, ids: string[], volledig: (id: string) => boolean, beginStand: BeginStand, rijen: NieuweRij[]): Promise<{ afgehandeld: number; nogTeDoen: number }> {
    const alle = [...new Set(ids)];
    const erAl = alle.length ? new Set((await opslag.bestaand({ gmailIds: alle, threadIds: [], messageIds: [] })).map((b) => b.gmailId)) : new Set<string>();
    const teDoen = alle.filter((id) => !erAl.has(id));
    let afgehandeld = 0;
    let gedaan = 0;
    while (gedaan < teDoen.length) {
        const portie = teDoen.slice(gedaan, gedaan + PORTIE);
        const { feiten, teksten } = await haalFeiten(bron, portie, volledig);
        const bestaand = await opslag.bestaand({ gmailIds: feiten.map((f) => f.gmailId), threadIds: feiten.map((f) => f.threadId), messageIds: feiten.map((f) => f.messageId).filter((x): x is string => !!x) });
        const plan = planSync(feiten.map((f) => ({ soort: 'nieuw' as const, gmailId: f.gmailId, threadId: f.threadId, labels: f.labels })), bestaand, new Map(feiten.map((f) => [f.gmailId, f])));
        /* Zijn laatste eigen bericht per gesprek: uit de database (eerdere porties en rondes) en uit deze portie. */
        const laatstEigen = new Map<string, number>();
        const eigen = (gesprek: string, wanneer: number) => laatstEigen.set(gesprek, Math.max(laatstEigen.get(gesprek) ?? 0, wanneer));
        for (const b of bestaand) if (b.vanMij && b.ontvangen) eigen(b.threadId, b.ontvangen);
        for (const f of feiten) if (vanMij(f)) eigen(f.threadId, f.ontvangen.getTime());
        const gesorteerd = await sorteer(plan.toevoegen, teksten, await opslag.context(plan.toevoegen), o.aiKies);
        const nieuw: NieuweRij[] = gesorteerd.map(({ f, keuze, koppels }) => ({ feiten: f, keuze, koppels, ...beginStand(f, keuze.map, (laatstEigen.get(f.threadId) ?? 0) > f.ontvangen.getTime()) }));
        /* Eerst sluiten, dan opslaan: breekt het hiertussen af, dan haalt de volgende ronde deze portie opnieuw op en sluit hij alsnog. */
        if (plan.afhandelenGmail.length) await opslag.handelAfGmail(plan.afhandelenGmail);
        await opslag.voegToe(nieuw);
        rijen.push(...nieuw);
        afgehandeld += plan.afhandelenGmail.length;
        gedaan += portie.length;
        if (gedaan < teDoen.length && o.tijdOp?.()) break;
    }
    return { afgehandeld, nogTeDoen: teDoen.length - gedaan };
}

const isNieuw = (g: HistorieGebeurtenis): g is Extract<HistorieGebeurtenis, { soort: 'nieuw' }> => g.soort === 'nieuw' && telt(g.labels);
const nieuweIds = (gs: HistorieGebeurtenis[]) => gs.filter(isNieuw).map((g) => g.gmailId);

/**
 * De meldingen van Gmail in stukken van ongeveer één portie nieuwe mail. Een stuk eindigt tussen twee punten in de
 * geschiedenis; `tot` is het laatste punt van het stuk. Na een stuk kan de ronde dat punt onthouden, zodat de volgende
 * daar verder gaat. Zonder dat zou mail die hij in Gmail al weggooide elke ronde opnieuw worden opgevraagd.
 */
function inStukken(gebeurtenissen: HistorieGebeurtenis[]): { gebeurtenissen: HistorieGebeurtenis[]; tot: string | null }[] {
    const stukken: { gebeurtenissen: HistorieGebeurtenis[]; tot: string | null }[] = [];
    let huidig: HistorieGebeurtenis[] = [];
    let nieuw = 0;
    gebeurtenissen.forEach((g, i) => {
        huidig.push(g);
        if (isNieuw(g)) nieuw++;
        const volgende = gebeurtenissen[i + 1];
        const opGrens = !!g.historieId && !!volgende?.historieId && volgende.historieId !== g.historieId;
        if (nieuw >= PORTIE && opGrens) { stukken.push({ gebeurtenissen: huidig, tot: g.historieId ?? null }); huidig = []; nieuw = 0; }
    });
    if (huidig.length) stukken.push({ gebeurtenissen: huidig, tot: null });
    return stukken;
}

/** "Uit de inbox gehaald" in Gmail: de mail is daar afgehandeld. Geeft terug hoeveel wachtende mails daardoor dicht gingen. */
async function uitDeInbox(bron: MailBron, opslag: MailOpslag, gebeurtenissen: HistorieGebeurtenis[]): Promise<number> {
    const weg = gebeurtenissen.filter((g) => g.soort === 'label_weg' && g.labels.includes('INBOX'));
    if (!weg.length) return 0;
    /* Het kan een oude melding zijn (afgehandeld en daarna ongedaan gemaakt): kijk hoe het er nu voor staat. */
    const bestaand = await opslag.bestaand({ gmailIds: weg.map((g) => g.gmailId), threadIds: [], messageIds: [] });
    const openIds = new Set(bestaand.filter((b) => b.status === 'open').map((b) => b.gmailId));
    const twijfel = [...new Set(weg.map((g) => g.gmailId).filter((id) => openIds.has(id)))];
    const nu = await perStuk(twijfel, 4, async (id) => ((await bron.haalMeta(id))?.labelIds?.includes('INBOX') ? id : null));
    const plan = planSync(weg, bestaand, new Map(), { nogInInbox: new Set(nu.filter((x): x is string => !!x)) });
    if (plan.afhandelenGmail.length) await opslag.handelAfGmail(plan.afhandelenGmail);
    return plan.afhandelenGmail.length;
}

export async function haalMailOp(bron: MailBron, opslag: MailOpslag, o: OphaalOpties): Promise<OphaalUitslag> {
    const stand = await opslag.stand();
    const historie = stand?.historyId ? await bron.historieSinds(stand.historyId) : null;

    /* ── Eerste keer (of Gmail kent de oude stand niet meer) ─────────────── */
    if (!historie || 'te_oud' in historie) {
        const historyId = await bron.huidigeHistoryId(); // vóór het lijsten: dan mist er niets
        const [inbox, sent, metBijlage, recent] = await Promise.all([
            bron.lijstBerichten('in:inbox newer_than:14d', 1000), bron.lijstBerichten('in:sent newer_than:14d', 400),
            bron.lijstBerichten('newer_than:14d has:attachment', 500), bron.lijstBerichten('in:inbox newer_than:3d', 500),
        ]);
        /* Volledig alleen waar het telt: mail met een bijlage (facturen) en mail van de laatste drie dagen (die komt als wachtend binnen). */
        const volledig = new Set([...metBijlage, ...recent]);
        /* Verstuurd eerst: dan weten we bij elke vraag of hij al antwoordde. Daarna de inbox, nieuwste eerst. */
        const rijen: NieuweRij[] = [];
        const r = await voegToeInPorties(bron, opslag, o, [...sent, ...inbox], (id) => volledig.has(id), (f, map, alBeantwoord) => {
            const status = beginStatus(f, map, { nu: o.nu, antwoordVanMijInGesprek: alBeantwoord });
            return { status, hoe: map === 'verstuurd' ? 'verstuurd' : status === 'afgehandeld' ? 'voor_start' : null };
        }, rijen).catch(async (e: unknown) => { await labelsNaFout(bron, rijen, stand?.labels ?? {}, e); throw e; });
        const labels = await zetLabels(bron, rijen, stand?.labels ?? {});
        await opslag.laatOudeClaimsLos(claimGrens(o.nu));
        /* Pas als alles binnen is onthouden we waar we zijn; tot dan begint elke ronde weer bij de lijst en slaat hij over wat er al staat. */
        /* De allereerste ronde sorteert alles met de regels van nu. Stond er al mail (Gmail kent de oude stand niet meer), dan zegt dat niets over die mail. */
        const sorteerVersie = stand?.historyId ? undefined : SORTEER_VERSIE;
        if (r.nogTeDoen === 0) await opslag.bewaarStand({ historyId, labels, eersteKeer: true, gelezenOp: o.nu, ...(sorteerVersie != null ? { sorteerVersie } : {}) });
        return { nieuw: rijen.length, afgehandeld: r.afgehandeld, eersteKeer: true, nogTeDoen: r.nogTeDoen };
    }

    /* ── Bijhouden via history ────────────────────────────────────────────── */
    const beginStand: BeginStand = (_f, map, alBeantwoord) => (map === 'verstuurd'
        ? { status: 'afgehandeld', hoe: 'verstuurd' }
        : alBeantwoord ? { status: 'afgehandeld', hoe: 'gmail' }
        : { status: 'open', hoe: null });
    const stukken = inStukken(historie.gebeurtenissen);
    const rijen: NieuweRij[] = [];
    let labels = stand?.labels ?? {};
    let gelabeld = 0; // tot hier hebben de rijen hun label in Gmail
    let afgehandeld = 0;
    let nogTeDoen = 0;
    let klaar = true;
    try {
        for (let i = 0; i < stukken.length; i++) {
            const stuk = stukken[i];
            const rest = () => stukken.slice(i + 1).reduce((n, st) => n + nieuweIds(st.gebeurtenissen).length, 0);
            const r = await voegToeInPorties(bron, opslag, o, nieuweIds(stuk.gebeurtenissen), () => true, beginStand, rijen);
            afgehandeld += r.afgehandeld;
            /* De tijd was op midden in dit stuk: de stand blijft staan, de volgende ronde slaat over wat er al is. */
            if (r.nogTeDoen > 0) { nogTeDoen = r.nogTeDoen + rest(); klaar = false; break; }
            /* Pas als de nieuwe mail van dit stuk binnen is: anders sluit een oude melding een mail die we nog niet kennen. */
            afgehandeld += await uitDeInbox(bron, opslag, stuk.gebeurtenissen);
            if (!stuk.tot) continue; // het laatste stuk: de eindstand hieronder
            /* Dit stuk is helemaal verwerkt: onthoud het punt, dan vraagt de volgende ronde het niet opnieuw op. */
            labels = await zetLabels(bron, rijen.slice(gelabeld), labels);
            gelabeld = rijen.length;
            await opslag.bewaarStand({ historyId: stuk.tot, labels, eersteKeer: false, gelezenOp: o.nu, tussenstand: true });
            if (rest() > 0 && o.tijdOp?.()) { nogTeDoen = rest(); klaar = false; break; }
        }
    } catch (e) {
        await labelsNaFout(bron, rijen.slice(gelabeld), labels, e);
        throw e;
    }
    await opslag.laatOudeClaimsLos(claimGrens(o.nu)); // ná het afhandelen: wat echt verstuurd is, is dan al dicht
    if (rijen.length > gelabeld) labels = await zetLabels(bron, rijen.slice(gelabeld), labels);
    if (klaar) await opslag.bewaarStand({ historyId: historie.historyId, labels, eersteKeer: false, gelezenOp: o.nu });
    return { nieuw: rijen.length, afgehandeld, eersteKeer: false, nogTeDoen };
}

/** Zoveel wachtende mails gaan in één keer opnieuw langs de regels, nieuwste eerst. Ruim genoeg voor een volle inbox, en het past in één ronde binnen het tegoed van Google. */
const MAX_HERSORTEREN = 150;

type Verplaatst = { gmailId: string; van: Exclude<Map, 'verstuurd'>; naar: Exclude<Map, 'verstuurd'> };

/** Het label van het oude mapje eraf, dat van het nieuwe erbij: één verzoek per paar mapjes. Net als bij ophalen zijn labels extra. */
async function wisselLabels(bron: MailBron, verplaatst: Verplaatst[], bekend: Record<string, string>): Promise<Record<string, string>> {
    if (!verplaatst.length) return bekend;
    try {
        const ontbreekt = Object.values(LABELNAAM).filter((n) => !bekend[n]);
        const labels = ontbreekt.length ? { ...bekend, ...(await bron.zorgVoorLabels(ontbreekt)) } : bekend;
        const groepen = new Map<string, Verplaatst[]>();
        for (const v of verplaatst) groepen.set(`${v.van}>${v.naar}`, [...(groepen.get(`${v.van}>${v.naar}`) ?? []), v]);
        for (const groep of groepen.values()) {
            await bron.labelsVoorVeel(groep.map((v) => v.gmailId), { erbij: [labels[LABELNAAM[groep[0].naar]]], eraf: [labels[LABELNAAM[groep[0].van]]] });
        }
        return labels;
    } catch (e) {
        console.error('[mail/labels]', e instanceof Error ? e.message : e);
        return bekend;
    }
}

/**
 * De vaste regels zijn veranderd (SORTEER_VERSIE is verhoogd): wachtende mail gaat er opnieuw langs. De feiten waar de
 * regels op letten (bijlagen, afmeldlink, labels van Gmail) staan niet in de database, dus die halen we opnieuw op.
 * Wat hij zelf ergens neerzette blijft staan. Koos de AI eerder en beslist er nog steeds geen regel, dan blijft dat ook
 * staan: opnieuw vragen geeft alleen onrust. Stopt het halverwege (Google vraagt om rust, de koppeling of de database
 * is weg), dan is de versie niet bewaard en maakt de volgende ronde het af; wat al verplaatst is komt er dan hetzelfde uit.
 * Geeft Gmail op een mail een gewone fout, dan blijft die portie zoals hij was: één kapotte mail mag dit niet bij elke
 * ronde opnieuw laten beginnen.
 */
export async function hersorteer(bron: MailBron, opslag: MailOpslag, aiKies: AiKies): Promise<{ bekeken: number; verplaatst: number }> {
    const stand = await opslag.stand();
    if (!stand || (stand.sorteerVersie ?? 0) >= SORTEER_VERSIE) return { bekeken: 0, verplaatst: 0 };
    const rijen = await opslag.teHersorteren(MAX_HERSORTEREN);
    let labels = stand.labels;
    let verplaatst = 0;
    for (let i = 0; i < rijen.length; i += PORTIE) {
        const portie = new Map(rijen.slice(i, i + PORTIE).map((r) => [r.gmailId, r]));
        let gehaald: Awaited<ReturnType<typeof haalFeiten>>;
        try {
            gehaald = await haalFeiten(bron, [...portie.keys()], (id) => !!portie.get(id)?.heeftBijlage);
        } catch (e) {
            if (e instanceof GmailTeDrukFout || e instanceof GmailToegangFout) throw e;
            console.error('[mail/hersorteren]', `portie overgeslagen: ${e instanceof Error ? e.message : e}`);
            continue;
        }
        const { feiten, teksten } = gehaald;
        const ctx = await opslag.context(feiten);
        const gewisseld: Verplaatst[] = [];
        try {
            for (const f of feiten) {
                const oud = portie.get(f.gmailId);
                if (!oud || oud.map === 'verstuurd') continue;
                const regel = sorteerMetRegels(f, ctx.get(f.gmailId)?.sorteer ?? LEGE_CONTEXT);
                if (!regel && oud.bron === 'ai') continue;
                const keuze = regel ? { ...regel, bron: 'regel' as const } : { ...(await aiKies(f, `${f.onderwerp}\n\n${teksten.get(f.gmailId) || f.stukje}`)), bron: 'ai' as const };
                if (keuze.map === oud.map || keuze.map === 'verstuurd') continue;
                if (await opslag.zetMapOpnieuw(oud.id, keuze)) gewisseld.push({ gmailId: f.gmailId, van: oud.map, naar: keuze.map });
            }
        } finally {
            /* Ook als het hier afbreekt: wat al in een ander mapje staat krijgt zijn label, want de volgende ronde ziet daar geen verschil meer. */
            labels = await wisselLabels(bron, gewisseld, labels);
            verplaatst += gewisseld.length;
        }
    }
    await opslag.bewaarSorteerVersie(SORTEER_VERSIE);
    return { bekeken: rijen.length, verplaatst };
}
