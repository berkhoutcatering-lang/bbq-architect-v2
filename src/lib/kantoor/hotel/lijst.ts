/**
 * Mijn lijstje: alles wat op Mathijs wacht op één plek. Zuiver.
 *
 * Twee bronnen die er al waren: het kantoor (keuzes, facturen, leveringen) en
 * de dringende dingen van Vandaag (winkel, notities, mail, facturen te laat).
 * Er komt geen eigen administratie bij; elke regel wijst naar het scherm waar
 * je hem echt afhandelt. Proefwerk staat er nooit op. Betalingsherinneringen
 * staan altijd bovenaan.
 */
import type { Taak } from '@/lib/today/taken-samenvoegen';
import { KAMERS } from './register';
import type { Bronnen } from './stand';
import { alsTitel } from './taal';

export interface KantoorTaak { id: string; kamer: string; soort: 'herinnering' | 'keuze' | 'factuur' | 'tellen' | 'levering'; titel: string; onder: string; href: string }

/** Echte vragen die niet op het lijstje van vandaag staan (daar passen er hooguit drie op). */
export function vragenLater(b: Pick<Bronnen, 'keuzes' | 'ketens'>): number {
    return Math.max(0, b.ketens.filter((k) => k.status === 'wacht_op_jou' && !k.proef).length - b.keuzes.filter((k) => !k.gekozen).length);
}

export function kantoorTaken(b: Pick<Bronnen, 'keuzes' | 'facturen' | 'ketens' | 'teUitpakken' | 'herinneringen'>): KantoorTaak[] {
    const uit: KantoorTaak[] = (b.herinneringen ?? []).map((h) => ({ id: `herinnering-${h.mailId}`, kamer: 'factuur-prijs', soort: 'herinnering', titel: h.titel, onder: h.onder, href: `/mailbox?mail=${h.mailId}` }));
    const keuzes = b.keuzes.filter((k) => !k.gekozen);
    keuzes.forEach((k, n) => uit.push({ id: `keuze-${n}`, kamer: 'penthouse', soort: 'keuze', titel: alsTitel(k.vraag), onder: 'Kies A, B of C', href: '/kantoor/vandaag' }));

    let geteld = 0;
    for (const f of b.facturen ?? []) {
        if (f.status !== 'wacht_op_jou') continue;
        const basis = { id: `factuur-${f.id}`, kamer: f.kamer, onder: [f.onderwerp ?? 'Factuur', f.mail].filter(Boolean).join(' · ') };
        if (f.kamer !== 'ontvangst') uit.push({ ...basis, soort: 'factuur', titel: f.fout ?? 'Factuur nakijken', href: '/kantoor/besluiten' });
        else if (f.fout?.startsWith('Klaarzetten')) uit.push({ ...basis, soort: 'levering', titel: 'Klaarzetten om te tellen?', href: '/kantoor/besluiten' });
        /* Is alles geteld, dan telt teUitpakken hem niet mee. */
        else if (f.fout?.includes('verschil') || f.fout?.startsWith('Geteld')) uit.push({ ...basis, soort: 'tellen', titel: f.fout, href: '/kantoor/besluiten' });
        else {
            geteld++;
            uit.push({ ...basis, soort: 'tellen', titel: 'Levering uitpakken en tellen', href: '/m/uitpakken' });
        }
    }
    const los = b.teUitpakken - geteld;
    if (los > 0) uit.push({ id: 'uitpakken', kamer: 'ontvangst', soort: 'tellen', titel: los === 1 ? '1 levering uitpakken' : `${los} leveringen uitpakken`, onder: 'Tellen en scannen', href: '/m/uitpakken' });

    /* Meer vragen dan er op het ochtendlijstje passen (hooguit drie). */
    const rest = vragenLater(b);
    if (rest > 0) uit.push({ id: 'meer-vragen', kamer: 'secretariaat', soort: 'keuze', titel: `Nog ${rest} ${rest === 1 ? 'vraag' : 'vragen'} van het kantoor`, onder: 'Komt op je volgende ochtendlijstje', href: '/kantoor/ruimte/penthouse' });
    return uit;
}

export type Plaatje = 'krat' | 'reken' | 'doos' | 'brief' | 'steekwagen' | 'boek';
export interface LijstTaak {
    id: string;
    titel: string;
    onder: string;
    /** Bij welke kamer of welk onderdeel het hoort. */
    waar: string;
    plaatje: Plaatje;
    actie: string;
    href: string | null;
    opKlik?: () => void;
}

const KANTOOR: Record<KantoorTaak['soort'], { plaatje: Plaatje; actie: string }> = {
    herinnering: { plaatje: 'brief', actie: 'Open de mail' },
    keuze: { plaatje: 'boek', actie: 'Keuze bekijken' },
    factuur: { plaatje: 'reken', actie: 'Factuur bekijken' },
    levering: { plaatje: 'steekwagen', actie: 'Levering bekijken' },
    tellen: { plaatje: 'krat', actie: 'Levering bekijken' },
};

export function vanVandaag(t: Taak): LijstTaak {
    const [waar, plaatje]: [string, Plaatje] = t.bron === 'winkel' ? ['Winkel', 'doos']
        : t.bron === 'notitie' ? ['Notitie', 'boek']
        : t.href === '/mailbox' ? ['Mail', 'brief'] : ['Facturen', 'reken'];
    return { id: t.id, titel: t.titel, onder: [t.tijd, t.detail].filter(Boolean).join(' · '), waar, plaatje, actie: t.actie, href: t.opKlik ? null : t.href, opKlik: t.opKlik };
}

export function vanKantoor(t: KantoorTaak): LijstTaak {
    return { id: t.id, titel: t.titel, onder: t.onder, waar: t.kamer === 'penthouse' ? 'Penthouse' : KAMERS.find((k) => k.slug === t.kamer)?.naam ?? 'Kantoor', ...KANTOOR[t.soort], href: t.href };
}

export function mijnLijst(kantoor: readonly KantoorTaak[], vandaag: readonly Taak[]): LijstTaak[] {
    const eigen = kantoor.filter((t) => t.soort !== 'herinnering').map(vanKantoor);
    return [...kantoor.filter((t) => t.soort === 'herinnering').map(vanKantoor), ...vandaag.filter((t) => t.urgentie === 'nu').map(vanVandaag), ...eigen, ...vandaag.filter((t) => t.urgentie !== 'nu').map(vanVandaag)];
}
