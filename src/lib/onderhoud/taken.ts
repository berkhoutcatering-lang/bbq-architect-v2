/**
 * Alle geplande taken, met hun rooster en waar hun logregels staan.
 *
 * - Vercel-taken: het rooster uit vercel.json, de regels in `cron_runs`
 *   (geschreven door metLogboek in src/lib/cron/logboek.ts).
 * - Taken in de database (pg_cron): de souschef-bel roept een route aan die
 *   zelf in `cron_runs` schrijft; opruimen is pure SQL en staat in het eigen
 *   logboek van pg_cron (`cron.job_run_details`).
 *
 * Komt er een taak bij in vercel.json, dan staat hij hier vanzelf in. Zonder
 * naam in PAD_NAAR_TAAK krijgt hij de laatste stukjes van zijn pad als naam;
 * die moet dan gelijk zijn aan de naam in metLogboek('…').
 *
 * Eén taak kan twee keer in het rooster staan (zomer- en wintertijd, met
 * `?klok=…` achter het pad). Dat blijft één taak met één logboek.
 */
import vercel from '../../../vercel.json';

export type Bron = 'cron_runs' | 'pg_cron';

export interface GeplandeTaak {
    taak: string;
    /** Alleen leeg als deze taak uitsluitend op aanroep werkt. */
    rooster: string;
    opAanroep?: boolean;
    bron: Bron;
    /** Korte uitleg in gewone taal, voor het scherm. */
    wat: string;
    /** Tweede rooster van dezelfde taak (zomer- en wintertijd). Alleen het moment dat op `uurNL` valt, doet echt iets. */
    ookRooster?: string;
    uurNL?: number;
}

/** Zo laat in Nederland zet de ochtendlijst zichzelf klaar; de aanroep op de andere kloktijd doet niets. */
export const LIJST_UUR = 7;
const UUR_NL: Record<string, number> = { 'kantoor-lijst': LIJST_UUR };

const WAT: Record<string, string> = {
    'anonymize-floor-plan-guests': 'Gastnamen op plattegronden anoniem maken',
    'prijslijsten-poll': 'Prijslijsten van leveranciers verwerken',
    'financien-summary': 'Financieel overzicht bijwerken',
    'recipe-cost-recompute': 'Kostprijzen van recepten herberekenen',
    'marge-alerts-scan': 'Marges controleren',
    'market-pulse-refresh': 'Marktprijzen bijwerken',
    'weekendmail': 'Bevestigingen en goedgekeurde weekendmail verwerken',
    'mail-ophalen': 'Mail ophalen en sorteren',
    'calendar-google-sync': 'Google Agenda bijwerken',
    'ritten-vergeten': 'Vergeten ritten nalopen (maandelijks)',
    'bestellingen-koppelen': 'Bestellingen aan de agenda koppelen',
    'voorraad-dagstart': 'Voorraad bij de dagstart',
    'kerst-mails': 'Kerstmails versturen',
    'kantoor-drankketen': 'Drankketen (schaduw)',
    'kantoor-levering': 'Facturen meelezen (schaduw)',
    'kantoor-publiceren': 'Nieuw bier keuren en op de site zetten',
    'prijzen-lezen': 'Prijzen van andere winkels lezen',
    'kantoor-receptie': 'Nieuwe mail langs de receptie',
    'kantoor-lijst': 'Ochtendlijst klaarzetten',
    'facturen-kistje': 'Factuurmails in het bonnenkistje klaarzetten',
    'koppelingwachter': 'Koppelingen controleren',
    'onderhoud': 'Onderhoud: bolletjes en foutuitleg',
    'souschef-bel': 'Herinneringen van de souschef',
    'souschef_opruimen': 'Oude souschef-gesprekken opruimen',
    'logboek_opruimen': 'Logboek ouder dan 90 dagen opruimen',
};

/** De naam van een taak is het laatste stuk van zijn adres. rooster-poort.test.ts bewaakt dat dat klopt. */
export function taakVanPad(pad: string): string {
    const kaal = pad.split('?')[0];
    return kaal.split('/').filter(Boolean).pop() ?? kaal;
}

/** Taken die niet in vercel.json staan maar in pg_cron. */
export const DATABASE_TAKEN: GeplandeTaak[] = [
    { taak: 'souschef-bel', rooster: '*/5 * * * *', bron: 'cron_runs', wat: WAT['souschef-bel'] },
    { taak: 'souschef_opruimen', rooster: '15 3 * * *', bron: 'pg_cron', wat: WAT['souschef_opruimen'] },
    { taak: 'logboek_opruimen', rooster: '20 3 * * *', bron: 'pg_cron', wat: WAT['logboek_opruimen'] },
];

export function alleTaken(crons: { path: string; schedule: string }[] = vercel.crons): GeplandeTaak[] {
    const per = new Map<string, GeplandeTaak>();
    for (const c of crons) {
        const taak = taakVanPad(c.path);
        const eerder = per.get(taak);
        per.set(taak, {
            taak, rooster: c.schedule, bron: 'cron_runs', wat: WAT[taak] ?? taak,
            ...(eerder && { ookRooster: eerder.rooster }), ...(UUR_NL[taak] !== undefined && { uurNL: UUR_NL[taak] }),
        });
    }
    // Een proef zonder tijdschema verschijnt pas na een echte logregel.
    // Een later ingepland rooster neemt de bewaking automatisch over.
    if (!per.has('weekendmail')) per.set('weekendmail', {
        taak: 'weekendmail', rooster: '', bron: 'cron_runs', wat: WAT.weekendmail, opAanroep: true,
    });
    return [...per.values(), ...DATABASE_TAKEN];
}
