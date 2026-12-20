/**
 * Reparatiebouwer, versie 1 (Mathijs, 20 dec 2026: "issue met plan").
 *
 * Kies je bij een melding "bouwen", dan maakt deze code een GitHub-issue klaar
 * met een plan voor Claude Code: wat er mis is, waar je moet kijken, wat klaar
 * betekent en de vaste afspraken. Geen API-sleutel nodig: de knop opent het
 * nieuwe issue al ingevuld, jij drukt op "Submit" en start daarna Claude Code.
 * Live zetten blijft een aparte stap (niveau 2).
 *
 * Zuiver: geen netwerk.
 */
import type { Uitleg } from './foutuitleg';

export const REPO = 'berkhoutcatering-lang/bbq-architect-v2';

export interface ReparatieMelding {
    taak: string;
    wat: string;
    reden: string;
    fout: string | null;
    laatsteGelukt: string | null;
    uitleg: Uitleg | null;
}

/** Waar de code van een taak staat, voor het plan. */
export function bestandVoor(taak: string): string {
    if (taak === 'souschef-bel') return 'src/app/api/telegram/herinneringen/route.ts';
    if (taak === 'prijslijsten-poll') return 'src/app/api/pricelists/batch/poll/route.ts';
    if (taak === 'financien-summary') return 'src/app/api/financien/summary/route.ts';
    if (taak.includes('_')) return `pg_cron-taak "${taak}" (supabase/migrations)`;
    return `src/app/api/cron/${taak}/route.ts`;
}

export function issueTitel(m: ReparatieMelding): string {
    return `Reparatie: ${m.taak} — ${m.uitleg?.oorzaak.split(/[.!?]/)[0]?.slice(0, 70) || m.reden}`;
}

export function issuePlan(m: ReparatieMelding): string {
    return [
        `## Wat er mis is`,
        `Taak **${m.taak}** (${m.wat}). ${m.reden}`,
        m.fout ? `\nLaatste foutmelding:\n\n\`\`\`\n${m.fout.slice(0, 1500)}\n\`\`\`` : '',
        `Laatst gelukt: ${m.laatsteGelukt ?? 'nooit (sinds het logboek)'}.`,
        m.uitleg ? `\n**Foutuitleg (Claude, zeker: ${m.uitleg.zeker}):** ${m.uitleg.oorzaak}\n**Raakt:** ${m.uitleg.raakt}` : '',
        ``,
        `## Plan voor Claude Code`,
        `1. Lees \`${bestandVoor(m.taak)}\` en de logregels van deze taak in \`cron_runs\`.`,
        `2. Zoek de oorzaak. Schrijf eerst een test die de fout laat zien.`,
        `3. Repareer de oorzaak, niet het symptoom. Raak niets anders aan.`,
        `4. \`npx tsc --noEmit\`, \`npx vitest run\` en lint groen.`,
        `5. Pull request als **testversie**, met in de beschrijving: oorzaak, wat je veranderde, hoe je testte.`,
        ``,
        `## Klaar als`,
        `- De taak schrijft weer een gelukte regel in \`cron_runs\` (op de preview of na live zetten).`,
        `- Het bolletje op /systeem/onderhoud wordt groen.`,
        ``,
        `## Afspraken`,
        `- Niets live zonder akkoord van Mathijs (niveau 2: live zetten wordt apart gevraagd).`,
        `- Deploypoort: geen productie in een bevriezing of buiten ma–wo.`,
        `- Betaalde AI: eerst één test, nooit tientallen keren.`,
        ``,
        `_Klaargezet door de Reparatiebouwer (onderhoud)._`,
    ].filter((r) => r !== '').join('\n');
}

/** De link die het issue ingevuld opent. GitHub kapt hele lange links af; het plan blijft daarom kort. */
export function issueLink(m: ReparatieMelding): string {
    const q = new URLSearchParams({ title: issueTitel(m), body: issuePlan(m), labels: 'reparatie' });
    return `https://github.com/${REPO}/issues/new?${q.toString()}`;
}
