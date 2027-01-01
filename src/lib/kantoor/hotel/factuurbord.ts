/**
 * Gelezen facturen op het bord van Secretariaat, Factuur & prijs en Ontvangst. Zuiver.
 * Dezelfde kaarten als de besluitenlijst, dus geen tweede administratie.
 */
import type { Factuurkaart } from '../dossier/kaart';
import type { OpdrachtRij } from './stand';
import { heeftMail } from './taal';

export interface Bordkaart extends Factuurkaart { sinds: string; telling: 'open' | 'geteld' | 'geboekt' | null; /** Leveringen staan op echt: na het tellen hoort er geboekt te worden. */ echt?: boolean; verschillen: number; /** Het voorstel voor het schap wacht op zijn ja. */ schap?: boolean; /** Na zijn ja bleef er een product liggen: er mist nog iets wat hij moet invullen. */ schapRest?: boolean; /** Er staan nummers op die bij deze leverancier nog leeg zijn. */ nieuweNummers?: boolean }

export function factuurbord(kaarten: Bordkaart[]): OpdrachtRij[] {
    const rijen = kaarten.flatMap((k) => {
        /* Geen leverancier bekend: dan de naam van de afzender, en nooit zijn mailadres als titel. */
        const mail = !k.leverancier && heeftMail(k.afzender) ? k.afzender : undefined;
        const onderwerp = [k.leverancier ?? (mail ? 'Onbekende afzender' : k.afzender || 'Factuur'), k.factuurnummer].filter(Boolean).join(' ');
        const rij = (kamer: string, wie: string, status: OpdrachtRij['status'], fout: string | null = null): OpdrachtRij =>
            ({ id: `${k.id}:${kamer}:${wie}`, keten_id: k.id, kamer, wie, onderwerp, status, kosten_cents: null, fout, created_at: k.sinds, ...(mail ? { mail } : {}) });
        if (k.stand === 'dubbel') return [rij('secretariaat', 'manager', 'klaar')];

        const vraag = k.vraag === 'dubbel' || (k.vraag === 'leverancier' && k.vraagtekst) ? 'Stond deze factuur er al?' : k.vraag === 'leverancier' ? 'Van welke leverancier is deze factuur?' : k.nieuweNummers ? 'Horen deze nummers bij deze leverancier?' : null;
        const lezen: OpdrachtRij['status'] = k.stand === 'bezig' ? 'bezig' : k.stand === 'klopt' || k.alIngevoerd ? 'klaar' : 'vast';
        const punt = lezen === 'vast' ? k.punten[0] ?? 'De factuur telt niet op.' : null;
        const uit = [
            rij('secretariaat', 'manager', vraag ? 'wacht_op_jou' : 'klaar', vraag),
            /* Dezelfde voorwaarde als op Besluiten: daar staan de vakjes om in te vullen. */
            k.vraag === null && k.vraagjes.length > 0 ? rij('factuur-prijs', 'manager', 'wacht_op_jou', 'Vul in wat ik niet kon lezen') : rij('factuur-prijs', 'manager', lezen, punt),
            rij('factuur-prijs', k.stand === 'klopt_niet' ? 'factuurkeurder' : 'factuurlezer', lezen, punt),
        ];
        if (k.magKlaar && k.telling === null) uit.push(rij('ontvangst', 'manager', 'wacht_op_jou', 'Klaarzetten om te tellen? Dat doe je op de besluitenlijst'));
        /* Eén regel per levering: ligt er nog iets anders van dezelfde levering, dan staat dat er, en op Besluiten staat het schap erbij. */
        const klaar = () => k.schap ? rij('ontvangst', 'manager', 'wacht_op_jou', 'Geteld. Mag dit naar het schap?') : k.schapRest ? rij('ontvangst', 'manager', 'wacht_op_jou', 'Naar het schap: bij een product mist nog iets') : rij('ontvangst', 'manager', 'klaar');
        if (k.telling === 'geboekt') uit.push(klaar());
        /* Kijkt het kantoor alleen mee, dan is het na het tellen klaar. Op echt wacht er nog iets: anders was er al geboekt. */
        if (k.telling === 'geteld' && !k.verschillen) uit.push(k.echt ? rij('ontvangst', 'manager', 'wacht_op_jou', 'Geteld, maar nog niet geboekt. Bij Besluiten staat waarom') : klaar());
        if (k.telling === 'open' || (k.telling === 'geteld' && k.verschillen)) uit.push(rij('ontvangst', 'manager', 'wacht_op_jou', k.verschillen ? `${k.verschillen} ${k.verschillen === 1 ? 'verschil wacht' : 'verschillen wachten'} op jouw besluit` : 'Wacht op uitpakken en tellen'));
        return uit;
    });
    /* Kwam de factuur in twee mails, dan is het nog steeds één levering: één keer tellen, één keer beslissen. */
    const dossier = new Map(kaarten.map((k) => [k.id, k.dossierId])), gehad = new Set<string>();
    return rijen.filter((r) => {
        const d = r.kamer === 'ontvangst' ? dossier.get(r.keten_id ?? '') : null;
        if (!d) return true;
        if (gehad.has(d)) return false;
        gehad.add(d);
        return true;
    });
}
