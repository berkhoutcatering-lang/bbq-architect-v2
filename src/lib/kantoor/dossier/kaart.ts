/**
 * Eén kaart per gelezen factuur voor de telefoon van Mathijs. Zuiver.
 * Leest wat levering.ts in de ketting bewaarde en hoe het dossier er nu voor staat.
 */
import type { Lezing, Natelling } from './lees';
import type { Koppeling } from './plek';

export interface KetenRij { id: string; titel: string; created_at: string; plan: { stap?: string; reden?: string; afzender?: string; dossier_id?: string; lezing?: Partial<Lezing>; natelling?: Natelling; koppeling?: Koppeling } }
export interface DossierRij { id: string; status: string; soort: string; vraag: string | null; leverancier_id: number | null }

export interface Factuurkaart {
    id: string;
    dossierId: string | null;
    afzender: string;
    factuurnummer: string | null;
    datum: string | null;
    /** Met btw. Leeg als het er niet op stond. */
    totaalCents: number | null;
    credit: boolean;
    stand: 'klopt' | 'klopt_niet' | 'niet_gelezen' | 'fout' | 'bezig';
    punten: string[];
    leverancier: string | null;
    vraag: 'leverancier' | 'dubbel' | null;
    vraagtekst: string | null;
    nummers: { kvk: string | null; btw: string | null; iban: string | null };
    regels: { omschrijving: string; aantal: number | null; eenheid: string | null; totaalCents: number | null }[];
}

function koppelpunt(k?: Koppeling): string | null {
    if (k?.soort === 'eigen_bedrijf') return 'Op deze factuur staat ons eigen nummer als leverancier.';
    if (k?.soort === 'iban_afwijkend') return `Het rekeningnummer is anders dan wat we van ${k.naam} kennen. Bel ze op een nummer dat je al had.`;
    if (k?.soort === 'botsing') return 'Deze nummers horen bij meer dan één leverancier.';
    return null;
}

function stand(p: KetenRij['plan']): Factuurkaart['stand'] {
    if (p.stap === 'niet_gelezen' || p.stap === 'fout') return p.stap;
    if (p.stap !== 'geplaatst') return 'bezig';
    return p.natelling?.sluit ? 'klopt' : 'klopt_niet';
}

export function maakKaarten(ketens: KetenRij[], dossiers: DossierRij[], leveranciers: Map<number, string>): Factuurkaart[] {
    const op = new Map(dossiers.map((d) => [d.id, d]));
    const kaarten = ketens.map((k): Factuurkaart & { sinds: string } => {
        const { plan } = k;
        const d = op.get(plan.dossier_id ?? '');
        const kop = plan.lezing?.kop;
        const s = stand(plan);
        const punten = [
            ...(s === 'fout' || s === 'niet_gelezen' ? [plan.reden ?? 'onbekend'] : []),
            ...(s === 'klopt_niet' && plan.natelling?.sluit === false ? plan.natelling.waar : []),
            ...[koppelpunt(plan.koppeling)].filter((x): x is string => x !== null),
            ...(plan.lezing?.verdacht?.length ? ['In de tekst staat een opdracht. Die is genegeerd.'] : []),
        ];
        return {
            id: k.id, sinds: k.created_at, dossierId: d?.id ?? null, afzender: plan.afzender ?? k.titel,
            factuurnummer: kop?.factuurnummer ?? null, datum: kop?.datum ?? null, totaalCents: kop?.totaalInclCents ?? null, credit: plan.lezing?.credit === true,
            stand: s, punten, leverancier: d?.leverancier_id ? leveranciers.get(d.leverancier_id) ?? null : null,
            vraag: d?.status === 'wacht_op_leverancier' ? 'leverancier' : d?.vraag ? 'dubbel' : null, vraagtekst: d?.vraag ?? null,
            nummers: { kvk: kop?.kvk ?? null, btw: kop?.btwNummer ?? null, iban: kop?.iban ?? null },
            regels: (plan.lezing?.regels ?? []).map((r) => ({ omschrijving: r.omschrijving, aantal: r.aantal, eenheid: r.eenheid, totaalCents: r.regeltotaalCents })),
        };
    });
    return kaarten.sort((a, b) => Number(b.vraag !== null) - Number(a.vraag !== null) || b.sinds.localeCompare(a.sinds)).map(({ sinds: _, ...k }) => k);
}
