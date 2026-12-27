import { blokkades, geraakt, proefUitslag, type ProefUitslag } from './dossier';
import type { ChefData } from './laden';
import type { Besluit, Portie, Proef, Run, Sleutel, Variant, Voorspelling } from './types';

export interface ProefScherm {
    proef: Proef; productNaam: string; varianten: Variant[]; voorspellingen: Voorspelling[]; geproefd: string[]; besluit: Besluit | null;
    /** Hoeveel bakjes er voor deze proef zijn. */
    aantalPorties: number;
    /** Partijen waar bakjes uit te halen zijn. */
    partijen: Pick<Run, 'id' | 'nummer' | 'dag'>[];
    /** Alleen bij het inpakken en na het onthullen; tijdens het proeven altijd leeg. */
    sleutel: Sleutel[]; porties: Pick<Portie, 'id' | 'code'>[];
    uitslag: ProefUitslag | null;
    /** Iets dat mogelijk onveilig is: dan wordt er niet geproefd. */
    onveilig: string | null;
    open: number;
}

/**
 * Wat er over een proef naar het toestel gaat. Tijdens het proeven gaan de sleutel, de
 * tussenstand én de partij van elk bakje niet mee: uit de partij is de variant ook af te leiden.
 */
export function proefVoorScherm(data: ChefData, proef: Proef, sleutel: Sleutel[]): ProefScherm {
    const porties = data.porties.filter((p) => p.proef_id === proef.id);
    const versies = data.versies.filter((v) => v.product_id === proef.product_id);
    const runs = data.runs.filter((r) => versies.some((v) => v.id === r.versie_id) && r.is_fictief === proef.is_fictief && r.status !== 'ingetrokken');
    const eigenRuns = new Set(porties.map((p) => p.run_id));
    const dicht = proef.status === 'bezig';
    const voorspellingen = data.voorspellingen.filter((v) => v.proef_id === proef.id);
    const varianten = data.varianten.filter((v) => v.proef_id === proef.id).sort((a, b) => a.letter.localeCompare(b.letter));
    const onthuld = proef.status === 'onthuld' || proef.status === 'besloten';
    const vast = versies.filter((v) => v.status === 'vastgelegd').sort((a, b) => b.nummer - a.nummer)[0];
    return {
        proef, productNaam: data.producten.find((p) => p.id === proef.product_id)?.naam ?? 'Product', varianten, voorspellingen,
        geproefd: data.geproefd[proef.id] ?? [], besluit: data.besluiten.find((b) => b.proef_id === proef.id) ?? null, aantalPorties: porties.length,
        partijen: dicht ? [] : runs.filter((r) => proef.status === 'concept' || eigenRuns.has(r.id)).map(({ id, nummer, dag }) => ({ id, nummer, dag })),
        sleutel: dicht ? [] : sleutel, porties: dicht ? [] : porties.map(({ id, code }) => ({ id, code })),
        uitslag: onthuld ? proefUitslag(proef, varianten, sleutel, data.beoordelingen.filter((b) => b.proef_id === proef.id), voorspellingen, porties, data.runs) : null,
        onveilig: data.afwijkingen.find((a) => a.veiligheid && !a.afgesloten_at && geraakt(a.run_id, data.runs, data.porties, data.afstamming).runs.some((r) => eigenRuns.has(r.id)))?.wat ?? null,
        open: vast ? blokkades(vast, data.regels, data.controles, data.afwijkingen, data.runs).length : 0,
    };
}
