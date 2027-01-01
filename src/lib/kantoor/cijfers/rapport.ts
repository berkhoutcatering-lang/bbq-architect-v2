/**
 * Het weekrapport. Puur; de gegevens komen van buiten en elk getal is software.
 *
 * De omzet wordt geteld door dezelfde functie als op de voordeur en de Toonbank,
 * zodat er nooit twee weekbedragen naast elkaar staan. Verstuurde facturen staan
 * apart: een bestelling kan ook door de kassa gegaan zijn, dus optellen zou
 * dubbel kunnen tellen. Noemt een factuur zijn kassabon, dan zeggen we dat.
 */
import { noemtKassabon } from '@/lib/factuurBijKassabon';
import { formatEur } from '@/lib/format';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { maandagVan, omzetOverzicht, plusDagen, type KassaBon, type OnlineBetaling } from '@/lib/today/vandaagBlokken';
import { isCadeaubon } from '@/lib/toonbank/ingetikt';
import { dagVanBon } from '@/lib/toonbank/verkoopdag';
import { calcLineTotals } from '@/lib/utils';

export interface VerkoopRegel { naam: string | null; bedrag_cents: number; bedrijfsdag: string }
export interface FactuurRij { status: string | null; datum: string | null; items: unknown }
export interface RapportBron { bonnen: readonly KassaBon[]; online: readonly OnlineBetaling[]; regels: readonly VerkoopRegel[]; facturen: readonly FactuurRij[] }

export interface Weekrapport {
    van: string; tot: string;
    /** Zondag: maandagochtend is hij pas echt af. */
    voorlopig: boolean;
    /** Incl. btw: kassa plus wat online vooraf betaald is. */
    cents: number; onlineCents: number; bonnen: number;
    vorigeCents: number;
    perBonCents: number | null;
    /** Op de dag dat er echt verkocht is; het weektotaal telt op de kassadag. */
    dagen: { dag: string; cents: number }[];
    /** Waarom de dagen samen anders kunnen zijn dan het weektotaal: een kassadag stond over de weekgrens open. */
    verschoven?: { naDeWeekCents: number; bijVorigeCents: number };
    beste: { dag: string; cents: number } | null;
    best: { naam: string; cents: number }[];
    /** `bijKassabon` = hoeveel ervan een kassabon noemen. */
    facturen: { aantal: number; cents: number; bijKassabon: number };
}

/** De laatste week die af is, maandag tot en met zondag. Op zondag alvast de week van nu. */
export function rapportWeek(vandaag: string): { van: string; tot: string; voorlopig: boolean } {
    const voorlopig = soortDag(vandaag) === 'zondag';
    const van = plusDagen(maandagVan(vandaag), voorlopig ? 0 : -7);
    return { van, tot: plusDagen(van, 6), voorlopig };
}

/** Op bedrag, een retour gaat eraf. Een cadeaubon is geen omzet en een regel zonder naam zegt niets. */
export function bestVerkocht(regels: readonly VerkoopRegel[], van: string, tot: string): { naam: string; cents: number }[] {
    const per = new Map<string, number>();
    for (const r of regels) {
        const naam = r.naam?.trim();
        if (!naam || r.bedrijfsdag < van || r.bedrijfsdag > tot || isCadeaubon(naam)) continue;
        per.set(naam, (per.get(naam) ?? 0) + r.bedrag_cents);
    }
    return [...per].map(([naam, cents]) => ({ naam, cents })).filter((r) => r.cents > 0).sort((a, b) => b.cents - a.cents || a.naam.localeCompare(b.naam, 'nl')).slice(0, 5);
}

export function weekrapport({ bonnen, online, regels, facturen }: RapportBron, vandaag: string): Weekrapport {
    const { van, tot, voorlopig } = rapportWeek(vandaag);
    const nu = omzetOverzicht(bonnen, online, tot), { cents, onlineCents, bonnen: aantal } = nu.week;
    const dagen = nu.dagen.filter((d) => d.cents !== 0 || soortDag(d.dag) === 'werk');
    const top = [...dagen].sort((a, b) => b.cents - a.cents)[0];
    const som = (mag: (kassadag: string, echt: string) => boolean) => bonnen.filter((b) => b.status !== 'geannuleerd' && mag(b.bedrijfsdag, dagVanBon(b))).reduce((n, b) => n + Number(b.omzet_incl_cents ?? 0), 0);
    const inWeek = (d: string) => d >= van && d <= tot;
    const verschoven = { naDeWeekCents: som((k, e) => inWeek(k) && !inWeek(e)), bijVorigeCents: som((k, e) => !inWeek(k) && inWeek(e)) };
    const verstuurd = facturen.filter((f) => f.datum && f.datum.slice(0, 10) >= van && f.datum.slice(0, 10) <= tot && f.status !== 'concept' && f.status !== 'geannuleerd');
    return {
        van, tot, voorlopig, cents, onlineCents, bonnen: aantal,
        vorigeCents: omzetOverzicht(bonnen, online, plusDagen(van, -1)).week.cents,
        perBonCents: aantal > 0 ? Math.round((cents - onlineCents) / aantal) : null,
        dagen, ...(verschoven.naDeWeekCents || verschoven.bijVorigeCents ? { verschoven } : {}), beste: top && top.cents > 0 ? top : null,
        best: bestVerkocht(regels, van, tot),
        facturen: {
            aantal: verstuurd.length,
            cents: verstuurd.reduce((s, f) => s + Math.round(calcLineTotals(f.items as Parameters<typeof calcLineTotals>[0]).totaal * 100), 0),
            bijKassabon: verstuurd.filter((f) => noemtKassabon(f as Parameters<typeof noemtKassabon>[0])).length,
        },
    };
}

/** Waarom de dagen niet precies optellen tot het weektotaal. */
export function verschovenZin(w: Pick<Weekrapport, 'verschoven'>): string | null {
    const v = w.verschoven;
    if (!v) return null;
    const bedrag = (c: number) => formatEur(c / 100);
    return [
        v.naDeWeekCents ? `Het weektotaal telt ${bedrag(v.naDeWeekCents)} mee die in een andere week is verkocht, omdat de kassadag toen nog openstond.` : '',
        v.bijVorigeCents ? `Van de dagen hierboven telt ${bedrag(v.bijVorigeCents)} bij een andere week, omdat de kassadag van die week nog openstond.` : '',
    ].filter(Boolean).join(' ');
}

export function verschilZin(cents: number, vorigeCents: number): string {
    if (vorigeCents === 0) return 'De week ervoor was er geen omzet';
    if (cents === vorigeCents) return 'Precies evenveel als de week ervoor';
    return `${formatEur(Math.abs(cents - vorigeCents) / 100)} ${cents > vorigeCents ? 'meer' : 'minder'} dan de week ervoor`;
}
