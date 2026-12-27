/**
 * Een e-mailadres van een leverancier zoeken in je eigen mail. Puur. Wat hier
 * uitkomt is een voorstel met de vindplaats erbij; Mathijs neemt het over of
 * niet. Een adres waar niemand meeleest of alleen de boekhouding, stellen we
 * niet voor.
 */
import { langeDag } from '@/lib/kantoor/week/week';
import { amsterdamDag } from '@/lib/today/vandaagBlokken';

export interface MailRij { van_naam: string | null; van_email: string; aan: string; onderwerp: string; ontvangen_at: string; van_mij: boolean }
export interface GevondenAdres { email: string; /** 'Mail van dinsdag 1 december, "Onderwerp"'. */ vindplaats: string }

/* Deze woorden tellen overal in het adres, ook vastgeplakt: "ordernoreply", "verkoopfacturen", "e.factuur". Punten en streepjes tellen dan niet mee. */
const NIET = /(no|donot|dont)(reply|respond|answer)|(niet|geen)(be)?antwoord|(?<!manu)factu|faktur|invoic|billing|rekening|admin(?!ton)|debit|credit|boekhoud|financ|incasso|betaal|betaling|payment|salaris|accountan|accounting|accounts|nieuwsbrief|newsletter|mailing|mailer|marketing|unsubscribe|afmeld|notif|automatis|bounce|postmaster|daemon/;
/* Deze korte alleen als een woord ermee begint; middenin zeggen ze niets. */
const NIET_VOORAAN = /(^|[._+-])(account|promo|alert|(news|adm|fact)([._+-]|$))/;
const BESTEL = /(bestel|order|verkoop|sales)/;
const ADRES = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/;
/* Woorden die in elke bedrijfsnaam kunnen staan, zeggen niets over wie het is. */
const GEWOON = new Set(['bv', 'nv', 'vof', 'the', 'van', 'der', 'den', 'het', 'een', 'and', 'groothandel', 'slagerij', 'bakkerij', 'brouwerij', 'leverancier', 'nederland', 'holland', 'food', 'foods', 'horeca', 'vlees', 'wijnen', 'bieren', 'dranken', 'handel']);

const kaal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function bruikbaarAdres(email: string): boolean {
    const naam = email.split('@')[0].toLowerCase();
    return ADRES.test(email) && !NIET.test(naam.replace(/[^a-z]/g, '')) && !NIET_VOORAAN.test(naam);
}

/** De woorden waaraan je deze leverancier herkent; het langste woord eerst. Leeg = de naam is te algemeen om op te zoeken. */
export function zoekwoorden(naam: string): string[] {
    const w = [...new Set(kaal(naam).split(/[^a-z0-9]+/).filter((x) => x.length >= 3 && !GEWOON.has(x)))].sort((a, b) => b.length - a.length);
    return w.some((x) => x.length >= 4) ? w : [];
}

function adressenUit(aan: string): { naam: string; email: string }[] {
    return aan.split(/[,;]/).map((deel) => {
        const m = /<([^>]+)>/.exec(deel), email = (m ? m[1] : deel).trim().toLowerCase();
        return { naam: m ? deel.slice(0, m.index).replace(/"/g, '').trim() : '', email };
    });
}

export function vindAdressen(leverancier: string, mails: readonly MailRij[]): GevondenAdres[] {
    const woorden = zoekwoorden(leverancier);
    if (!woorden.length) return [];
    const gevonden = new Map<string, { m: MailRij; keer: number }>();
    for (const m of [...mails].sort((a, b) => b.ontvangen_at.localeCompare(a.ontvangen_at))) {
        for (const p of m.van_mij ? adressenUit(m.aan) : [{ naam: m.van_naam ?? '', email: m.van_email.trim().toLowerCase() }]) {
            if (!bruikbaarAdres(p.email)) continue;
            /* Alle woorden moeten in de afzender of het domein staan; het onderwerp telt niet, daar kan iedereen een naam noemen. */
            const wie = kaal(`${p.naam} ${p.email.split('@')[1]}`);
            if (!woorden.every((w) => wie.includes(w))) continue;
            const eerder = gevonden.get(p.email);
            gevonden.set(p.email, { m: eerder?.m ?? m, keer: (eerder?.keer ?? 0) + 1 });
        }
    }
    return [...gevonden].sort(([a, x], [b, y]) => Number(BESTEL.test(b.split('@')[0])) - Number(BESTEL.test(a.split('@')[0])) || y.keer - x.keer || y.m.ontvangen_at.localeCompare(x.m.ontvangen_at))
        .slice(0, 3)
        .map(([email, { m }]) => {
            const dag = langeDag(amsterdamDag(new Date(m.ontvangen_at)));
            return { email, vindplaats: `${m.van_mij ? 'Je mail' : 'Mail'} van ${dag.charAt(0).toLowerCase()}${dag.slice(1)}${m.onderwerp.trim() ? `, "${m.onderwerp.trim().slice(0, 70)}"` : ''}` };
        });
}
