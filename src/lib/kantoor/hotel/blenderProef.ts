/**
 * Voorbeelddata voor de testpagina /e2e-test/blender. Geen database: alles hier
 * is nep en alleen bedoeld om animaties en samenwerking tussen kamers te testen.
 *
 * Een poppetje laat zien wat de status van zijn opdracht is (rijVoorStatus).
 */
import type { OpdrachtStatus } from './blender';

export type PopType = 'personage' | 'robot' | 'manager' | 'reviewer' | 'monteur' | 'postbode' | 'baas';

export interface ProefPop {
    id: string;
    /** Bestandsnaam van de spritesheet (public/beeld/blender/poppetjes/<sheet>.png). */
    sheet: string;
    naam: string;
    type: PopType;
    kamer: string;
    rol: string;
    opdracht: string;
    status: OpdrachtStatus | null;
    /** Testfase: geel hesje erover. */
    hesje?: boolean;
}

export const TYPE_UITLEG: Record<PopType, string> = {
    personage: 'AI-agent',
    robot: 'Software-agent',
    manager: 'Manager (software, stuurt de volgorde)',
    reviewer: 'Reviewer',
    monteur: 'Monteur (Onderhoud)',
    postbode: 'Postbode (buizenpost)',
    baas: 'CEO',
};

export const STATUS_UITLEG: Record<OpdrachtStatus | 'geen', string> = {
    wacht: 'Wacht in de rij',
    bezig: 'Bezig',
    klaar: 'Klaar',
    vast: 'Zit vast',
    wacht_op_jou: 'Wacht op jou',
    geen: 'Geen opdracht',
};

export const SECRETARIAAT_POPPEN: ProefPop[] = [
    { id: 'twijfelrechter', sheet: 'noor', naam: 'Noor', type: 'personage', kamer: 'secretariaat', rol: 'Twijfelrechter', opdracht: 'Mail van De Meteoor: welke ketting?', status: 'bezig', hesje: true },
    { id: 'poortwachter', sheet: 'robot-messing', naam: 'Poortwachter', type: 'robot', kamer: 'secretariaat', rol: 'Poortwachter', opdracht: 'Factuur Elings 2026-1184 herkennen', status: 'bezig' },
    { id: 'verdeler', sheet: 'robot-koper', naam: 'Verdeler', type: 'robot', kamer: 'secretariaat', rol: 'Verdeler', opdracht: 'Werkbonnen voor levering speciaalbier', status: 'wacht' },
    { id: 'manager-secretariaat', sheet: 'manager-1', naam: 'Manager', type: 'manager', kamer: 'secretariaat', rol: 'Manager van het Secretariaat', opdracht: 'Volgorde: Poortwachter → Twijfelrechter → Verdeler', status: 'bezig' },
];

export type StapStand = 'klaar' | 'let_op' | 'nog';

export interface DossierStap {
    kamer: string;
    titel: string;
    /** Wat de kamer doet, één zin. */
    wat: string;
    /** De plek (voorwerp-id) waar het poppetje heen loopt als de capsule binnen is. */
    plek: string;
    /** Wie het werk doet. */
    pop: { sheet: string; naam: string; type: PopType };
    /** Optioneel: een probleem dat deze stap meldt (🟡). */
    letOp?: string;
}

/** Nep-dossier: een levering speciaalbier door het hotel (stap 5 van de proef). */
export const BIERLEVERING: { titel: string; stappen: DossierStap[] } = {
    titel: 'Levering speciaalbier (voorbeeld)',
    stappen: [
        { kamer: 'secretariaat', titel: 'Secretariaat', wat: 'Factuur herkend en verdeeld', plek: 'secretariaat.stempel', pop: { sheet: 'robot-messing', naam: 'Poortwachter', type: 'robot' } },
        { kamer: 'factuur-prijs', titel: 'Factuur & prijs', wat: '12 regels gelezen, prijzen berekend', plek: 'factuur-prijs.rekenmachine', pop: { sheet: 'bram', naam: 'Bram', type: 'personage' } },
        { kamer: 'ontvangst', titel: 'Ontvangst', wat: 'Uitgepakt en gescand', plek: 'ontvangst.pallet', pop: { sheet: 'tess', naam: 'Tess', type: 'personage' }, letOp: '1 blik kapot: creditnota vragen?' },
        { kamer: 'bierkenner', titel: 'Bierkenner', wat: 'Feiten en smaak in het paspoort', plek: 'bierkenner.proefglazen', pop: { sheet: 'bente', naam: 'Bente', type: 'personage' } },
        { kamer: 'etalage', titel: 'Etalage', wat: 'Kaartjes, kassa, site en post als concept', plek: 'etalage.kaartjesrek', pop: { sheet: 'fleur', naam: 'Fleur', type: 'personage' } },
        { kamer: 'penthouse', titel: 'Penthouse', wat: 'Gouden dossier: jouw akkoord', plek: 'penthouse.telefoon', pop: { sheet: 'mathijs', naam: 'Mathijs', type: 'baas' } },
    ],
};

/** Stand van elke stap als de capsule in kamer `nu` is (index), en `nuKlaar` of die kamer al klaar is. */
export function dossierStanden(stappen: DossierStap[], nu: number, nuKlaar: boolean): StapStand[] {
    return stappen.map((s, i) => {
        if (i < nu || (i === nu && nuKlaar)) return s.letOp ? 'let_op' : 'klaar';
        return 'nog';
    });
}

export const STAP_TEKEN: Record<StapStand, string> = { klaar: '✅', let_op: '🟡', nog: '⏳' };
