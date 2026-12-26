/**
 * Facturen die nooit zijn binnengekomen alsnog uit Gmail halen, tot het begin van het kwartaal waar nog btw-aangifte
 * over kan (akkoord Mathijs 26-12-2026). De gewone ronde begon veertien dagen terug, alleen met de inbox, en volgt daarna
 * alleen nieuwe mail. Wat er al staat slaat hij over, dus hij hoeft niet te weten waar die eerste ronde ophield.
 *
 * Deze mail komt binnen als afgehandeld: hij staat dus niet ineens in de lijst "wachtend". Er gaat niets naar de AI en
 * er verandert niets in Gmail, ook geen labels. Het bonnenkistje pakt de facturen daarna zelf op (kistje.ts).
 */
import { leesFeiten, type MailFeiten } from './bericht';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { GmailTeDrukFout, type Gmail } from './gmailApi';
import { perStuk, PORTIE, type Koppels, type MailOpslag, type NieuweRij } from './ophalen';
import { LEGE_CONTEXT, sorteerMetRegels, type SorteerContext } from './sorteer';
import { OUD_DAGEN, terugkijkVanaf } from './terugkijken';

const DAG = 86_400_000;
const NIET_MEE = new Set(['SENT', 'DRAFT', 'SPAM', 'TRASH']);
const GEEN_KOPPELS: Koppels = { klantId: null, leadId: null, offerteId: null, eventId: null, winkelOrderId: null, leverancierId: null };

export interface OudUitslag { opgehaald: number; facturen: number; /** Nog niet binnen omdat de tijd op was; de volgende ochtend gaat hij verder. */ nogTeDoen: number; /** Niet op te halen door een storing; de volgende ochtend probeert hij ze weer. */ mislukt: number }

/**
 * Alleen de vraag "is dit een factuur?" telt. De rest gaat naar Overig: een oude offerte of vraag hoort niet alsnog in
 * een ander mapje. Of er in Overig toch een factuur zit, ziet het bonnenkistje aan de pdf zelf.
 */
function kiesMap(f: MailFeiten, ctx: SorteerContext): NieuweRij['keuze'] {
    if (ctx.vanEigenSite) return { map: 'verstuurd', reden: 'Door jouw eigen site of BBQ Architect verstuurd', bron: 'regel' };
    const regel = sorteerMetRegels(f, ctx);
    return { ...(regel?.map === 'facturen' ? regel : { map: 'overig' as const, reden: 'In Overig omdat: oude mail met een pdf, geen factuur in herkend' }), bron: 'regel' };
}

export async function haalOudeFacturen(
    bron: Pick<Gmail, 'lijstBerichten' | 'haalVol'>,
    opslag: Pick<MailOpslag, 'stand' | 'bestaand' | 'context' | 'voegToe'>,
    o: { nu: Date; tijdOp?: () => boolean },
): Promise<OudUitslag> {
    const uit: OudUitslag = { opgehaald: 0, facturen: 0, nogTeDoen: 0, mislukt: 0 };
    if (!(await opslag.stand())) return uit;
    const vanaf = terugkijkVanaf(o.nu).getTime();
    const tot = o.nu.getTime() - OUD_DAGEN * DAG;
    if (vanaf >= tot) return uit;

    const sec = (ms: number) => Math.floor(ms / 1000);
    const ids = [...new Set(await bron.lijstBerichten(`filename:pdf -in:sent -in:drafts after:${sec(vanaf)} before:${sec(tot)}`, 500))];
    if (!ids.length) return uit;
    const erAl = new Set((await opslag.bestaand({ gmailIds: ids, threadIds: [], messageIds: [] })).map((b) => b.gmailId));
    const teDoen = ids.filter((id) => !erAl.has(id));

    for (let i = 0; i < teDoen.length; i += PORTIE) {
        const ruw = await perStuk(teDoen.slice(i, i + PORTIE), 4, (id) => bron.haalVol(id).catch((e: unknown) => {
            /* Vraagt Google om rust of is de koppeling weg, dan heeft doorgaan geen zin. Eén kapotte mail mag de rest niet tegenhouden. */
            if (e instanceof GmailTeDrukFout || e instanceof GmailToegangFout) throw e;
            uit.mislukt++;
            return null;
        }));
        const feiten = ruw.flatMap((b) => (b ? [leesFeiten(b)] : [])).filter((f) => !f.labels.some((l) => NIET_MEE.has(l)));
        const messageIds = feiten.flatMap((f) => (f.messageId ? [f.messageId] : []));
        const gezien = new Set((messageIds.length ? await opslag.bestaand({ gmailIds: [], threadIds: [], messageIds }) : []).map((b) => b.messageId));
        const nieuw = feiten.filter((f) => {
            if (!f.messageId) return true;
            if (gezien.has(f.messageId)) return false;
            gezien.add(f.messageId);
            return true;
        });
        const ctx = await opslag.context(nieuw);
        const rijen = nieuw.map((f): NieuweRij => {
            const c = ctx.get(f.gmailId);
            return { feiten: f, keuze: kiesMap(f, c?.sorteer ?? LEGE_CONTEXT), koppels: c?.koppels ?? GEEN_KOPPELS, status: 'afgehandeld', hoe: 'voor_start' };
        });
        await opslag.voegToe(rijen);
        uit.opgehaald += rijen.length;
        uit.facturen += rijen.filter((r) => r.keuze.map === 'facturen').length;
        uit.nogTeDoen = Math.max(0, teDoen.length - i - PORTIE);
        if (o.tijdOp?.()) break;
    }
    return uit;
}
