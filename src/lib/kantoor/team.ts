/**
 * De mensen van een kamer en het bord waar hun werk op staat. Een kamer kan
 * meer teams hebben (Etalage, Penthouse); hier worden ze samengevoegd. Puur.
 */
import { KAMERS, type Kamer } from './hotel/register';
import { zwaarte, type BordRegel, type KamerStand, type PoppetjeStand } from './hotel/stand';
import { RUIMTES, schermenVan, type Ruimte } from './ruimtes';
import { navSections, type ZichtbaarheidOpties } from '@/lib/navigation';

export interface Persoon {
    sleutel: string;
    naam: string;
    /** Welk van de acht gezichten; in de tekening en in de lijst hetzelfde. */
    gezicht: number;
    soort: 'manager' | 'agent' | 'controleur';
    ai: boolean;
    /** Eén gewone zin over wat hij doet. */
    klus: string;
    team: Kamer;
    /** null = de stand is nog niet bekend of niet te lezen. */
    stand: PoppetjeStand | null;
}
export interface Bordrij extends BordRegel { wieNaam: string; team: string }

export const teamsVan = (r: Ruimte): Kamer[] => KAMERS.filter((k) => r.agents.includes(k.slug));

export function personen(team: Kamer, st: KamerStand | null): Persoon[] {
    const alle = [
        { id: 'manager', naam: 'Manager', soort: 'manager' as const, ai: false, klus: 'Zet het team in de juiste volgorde aan het werk. Hij beslist niets.', stand: st?.manager },
        ...team.agents.map((a, n) => ({ id: a.id, naam: a.naam, soort: 'agent' as const, ai: a.ai, klus: a.klus, stand: st?.agents[n] })),
        { id: team.reviewer.id, naam: team.reviewer.naam, soort: 'controleur' as const, ai: team.reviewer.ai, klus: 'Kijkt het werk na voordat het bij jou komt.', stand: st?.reviewer },
    ];
    /* Een team telt hooguit acht mensen, dus niemand lijkt op een collega. */
    return alle.map(({ id, stand, ...p }, n) => ({ ...p, sleutel: `${team.slug}:${id}`, gezicht: (team.nr * 3 + n) % 8, team, stand: stand ?? null }));
}

/** Wie er in de tekening staan: eerst wie jou nodig heeft, dan wie werkt. Een team dat uit staat is er niet. */
export function inBeeld(teams: readonly Kamer[], stand: readonly KamerStand[] | null, hoogstens = 5): Persoon[] {
    const open = teams.flatMap((t) => { const st = stand?.find((k) => k.slug === t.slug); return st?.open ? personen(t, st) : []; });
    return open.map((p, n) => ({ p, n })).sort((a, b) => zwaarte(b.p.stand!) - zwaarte(a.p.stand!) || a.n - b.n).slice(0, hoogstens).map((x) => x.p);
}

export function bordVan(teams: readonly Kamer[], stand: readonly KamerStand[] | null): Bordrij[] {
    const voorop = (r: BordRegel) => (r.status === 'wacht_op_jou' ? 2 : r.status === 'vast' && !r.oud ? 1 : 0);
    return teams.flatMap((t) => (stand?.find((k) => k.slug === t.slug)?.bord ?? []).map((r) => ({
        ...r, team: t.naam, wieNaam: r.wie === t.reviewer.id ? t.reviewer.naam : t.agents.find((a) => a.id === r.wie)?.naam ?? '',
    }))).sort((a, b) => voorop(b) - voorop(a) || b.wanneer.localeCompare(a.wanneer));
}

const TABS = new Set(navSections.flatMap((s) => s.children.map((c) => c.href)));
/** Een scherm dat bij Onderdelen uit staat, is geen deur. Pagina's zonder tabblad (uitpakken, besluiten) altijd wel. */
export const isDeur = (href: string, opties: ZichtbaarheidOpties): boolean => !TABS.has(href) || RUIMTES.some((r) => schermenVan(r, opties).some((s) => s.href === href));
