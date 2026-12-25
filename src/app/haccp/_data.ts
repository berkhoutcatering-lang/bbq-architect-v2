// Types en vaste namen van het HACCP-scherm. Hier horen geen klussen, gerechten
// of metingen in: die komen uit de database, of het scherm is leeg.

export type HaccpCheckType =
    | 'ontvangst'
    | 'bewaring'
    | 'kern'
    | 'uitgifte'
    | 'regenereren';

export type RiskLevel = 'hoog' | 'middel' | 'laag';

/** Wat niet in de agenda staat is leeg ('' of null), nooit een aanname. */
export interface HaccpEvent {
    id: string;
    title: string;
    /** YYYY-MM-DD, of leeg. */
    date: string;
    dayLabel?: string;
    /** HH:MM, of leeg. */
    servingTime: string;
    servingHour: number | null;
    guests: number | null;
    location?: string;
    type: string;
    status: string | null;
    isDish?: boolean;
}

export interface HaccpDish {
    id: string;
    name: string;
}

export interface HaccpCitation {
    sum: string;
    src: string;
    ref: string;
}

export interface HaccpCheck {
    id: string;
    dishIds: string[];
    /** Meestal een HaccpCheckType; oude metingen kunnen een ander soort hebben. */
    type: string;
    label: string;
    target: string;
    time: string;
    hour: number;
    risk: RiskLevel;
    enabled?: boolean;
    cite?: HaccpCitation;
}

export interface HaccpLogEntry {
    at: string;
    val: string;
    /** 'genoteerd' = wel gedaan, maar zonder temperatuur om te beoordelen. */
    status: 'ok' | 'afwijking' | 'genoteerd';
    by: string;
    anomaly?: string;
    recordId?: number;
}

export type CitationMode = 'tooltip' | 'inline' | 'expandable';

export const CHECK_TYPES: Record<HaccpCheckType, { label: string; color: string; bg: string }> = {
    ontvangst:   { label: 'Ontvangst',   color: '#3b82f6', bg: 'rgba(59,130,246,.12)' },
    bewaring:    { label: 'Bewaring',    color: '#a78bfa', bg: 'rgba(167,139,250,.12)' },
    kern:        { label: 'Kerntemp',    color: '#f59e0b', bg: 'rgba(245,158,11,.12)' },
    uitgifte:    { label: 'Uitgifte',    color: '#22c55e', bg: 'rgba(34,197,94,.12)' },
    regenereren: { label: 'Regenereren', color: '#f97316', bg: 'rgba(249,115,22,.12)' },
};

/* Metingen uit de veldmodus en van de keukentablet gebruiken eigen namen. */
const ANDERE_TYPES: Record<string, HaccpCheckType> = {
    kerntemp: 'kern', bereiding: 'kern', koeling: 'bewaring', koeltemp: 'bewaring', opslag: 'bewaring', vriezer: 'bewaring', serveer: 'uitgifte',
};
const ANDERE_NAMEN: Record<string, string> = {
    bereiding: 'Bereiding', koeling: 'Koeling', koeltemp: 'Koeling', opslag: 'Opslag', vriezer: 'Vriezer', serveer: 'Serveren',
    tijd_uit_koeling: 'Tijd uit koeling', handhygiene: 'Handhygiëne', kruisbesmetting: 'Kruisbesmetting', oppervlakte_reiniging: 'Reiniging',
};

/** Naam, kleur en soort van een controle, ook als het soort hier niet bekend is. */
export function typeInfo(type: string): { soort: HaccpCheckType | null; label: string; color: string; bg: string } {
    const soort = type in CHECK_TYPES ? (type as HaccpCheckType) : (ANDERE_TYPES[type] ?? null);
    const basis = soort ? CHECK_TYPES[soort] : { label: 'Overig', color: 'var(--muted)', bg: 'rgba(130,130,130,.12)' };
    return { soort, ...basis, label: ANDERE_NAMEN[type] ?? basis.label };
}

export const STEP_META = [
    { label: 'Kies',      icon: 'hand' },
    { label: 'AI Plan',   icon: 'sparkles' },
    { label: 'Aanpassen', icon: 'sliders-horizontal' },
    { label: 'Loggen',    icon: 'clipboard-check' },
    { label: 'Dossier',   icon: 'folder-check' },
] as const;
