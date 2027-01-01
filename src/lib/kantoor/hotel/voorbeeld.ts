/**
 * Voorbeelddata voor het hotel (?voorbeeld=1), zolang er nog weinig echte
 * opdrachten zijn. Alles hier is verzonnen; het scherm zegt dat ook.
 */
import { factuurbord, type Bordkaart } from './factuurbord';
import type { Bronnen, OpdrachtRij } from './stand';

const kaart: Bordkaart = {
    id: '', dossierId: null, afzender: 'facturen@voorbeeld.test', factuurnummer: null, datum: null, totaalCents: null, credit: false, stand: 'klopt', punten: [], leverancier: 'Voorbeeldbrouwer',
    vraag: null, vraagtekst: null, vraagjes: [], zelfInvoeren: false, magKlaar: false, nummers: { kvk: null, btw: null, iban: null }, regels: [], sinds: '', telling: null, verschillen: 0,
};

export function voorbeeldBronnen(nu = new Date()): Bronnen {
    const t = (min: number) => new Date(nu.getTime() - min * 60_000).toISOString();
    let n = 0;
    const op = (kamer: string, wie: string, onderwerp: string, status: OpdrachtRij['status'], min: number, fout: string | null = null, kosten = 0): OpdrachtRij => ({
        id: `v${++n}`, keten_id: 'k1', kamer, wie, onderwerp, status, kosten_cents: kosten, fout, created_at: t(min + 5), updated_at: t(min),
    });
    const levering = 'Elings · factuur 90412 (12 bieren)';
    return {
        nu,
        bron: 'voorbeeld',
        nacht: { facturen: 4, mails: 12, eur: 0.28 },
        herinneringen: [{ mailId: 'voorbeeld', van: 'Proefgroothandel Noord', aantal: 2, titel: '2 betalingsherinneringen van Proefgroothandel Noord', onder: '€ 127,40 en het bedrag staat alleen in de bijlage · laatste mail 18 december' }],
        opdrachten: [
            op('factuur-prijs', 'manager', levering, 'klaar', 50),
            op('factuur-prijs', 'factuurlezer', 'Elings 90412', 'klaar', 52, null, 1),
            op('factuur-prijs', 'artikelmatcher', '9 bekend, 3 nieuw', 'klaar', 51),
            op('factuur-prijs', 'elings-ophaler', 'Kessemus, In The Steep, Hero', 'klaar', 51),
            op('factuur-prijs', 'prijsrekenaar', '12 prijzen', 'klaar', 50),
            op('factuur-prijs', 'factuurkeurder', levering, 'klaar', 50),
            op('bierkenner', 'manager', levering, 'bezig', 10),
            op('bierkenner', 'feitenzoeker', 'Hero 0.0', 'vast', 12, 'Alcohol niet op de site van de brouwer', 4),
            op('bierkenner', 'smaakschrijver', 'In The Steep', 'bezig', 2, null, 2),
            op('bierkenner', 'combinatiemaker', 'Kessemus', 'klaar', 15, null, 1),
            op('studio', 'manager', levering, 'bezig', 8),
            op('studio', 'fotozoeker', 'Hero 0.0', 'klaar', 30, null, 6),
            op('studio', 'opzetter', 'Hero 0.0', 'klaar', 28),
            op('studio', 'belichter', 'Hero 0.0', 'bezig', 1, null, 13),
            op('studio', 'keurmeester', 'Kessemus', 'vast', 20, 'Etiket wijkt af van de bron (letter in de naam)', 1),
            op('etalage', 'manager', levering, 'wacht', 50),
            op('ontvangst', 'manager', levering, 'wacht_op_jou', 50),
            op('ontvangst', 'uitpaklijst', levering, 'klaar', 50),
            op('ontvangst', 'barcodekoppelaar', '3 nieuwe barcodes', 'wacht_op_jou', 50, 'Wacht tot jij scant'),
            op('secretariaat', 'poortwachter', 'Elings · factuur 90412', 'klaar', 55),
            op('secretariaat', 'twijfelrechter', 'Mail van Van Beekum', 'klaar', 70, null, 0.1),
        ],
        ketens: [],
        bolletjes: [
            { taak: 'kantoor-receptie', kleur: 'groen', reden: 'Laatste run gelukt.', laatsteRun: t(80) },
            { taak: 'kantoor-lijst', kleur: 'groen', reden: 'Laatste run gelukt.', laatsteRun: t(300) },
            { taak: 'kantoor-drankketen', kleur: 'groen', reden: 'Laatste run gelukt.', laatsteRun: t(55) },
            { taak: 'onderhoud', kleur: 'groen', reden: 'Laatste run gelukt.', laatsteRun: t(200) },
            { taak: 'koppelingwachter', kleur: 'oranje', reden: 'Gemini-sleutel verloopt over 5 dagen.', laatsteRun: t(220) },
            { taak: 'mail-ophalen', kleur: 'groen', reden: 'Laatste run gelukt.', laatsteRun: t(60) },
        ],
        keuzes: [
            { vraag: 'Levering Elings: 9 bieren klaar in kassa, site en schapkaartjes. Alles live?', gekozen: null },
            { vraag: 'Hero 0.0: alcohol niet gevonden. Zelf invullen?', gekozen: null },
            { vraag: 'Bierquiz met 6 vragen klaar. In de Experience-app zetten?', gekozen: null },
        ],
        wachtendOpJou: 4,
        kosten: { vandaagEur: 0.42, veertienEur: 3.18, perKetting: [{ ketting: 'drank', eur: 2.1 }, { ketting: 'studio', eur: 0.74 }, { ketting: 'receptie', eur: 0.34 }] },
        facturen: factuurbord([
            { ...kaart, id: 'f1', factuurnummer: 'VB-101', vraag: 'leverancier', leverancier: null, sinds: t(12) },
            { ...kaart, id: 'f2', factuurnummer: 'VB-102', telling: 'open', verschillen: 2, sinds: t(40) },
            { ...kaart, id: 'f3', factuurnummer: 'VB-103', stand: 'klopt_niet', punten: ['De regels tellen op tot € 96,00, het document zegt € 97,00.'], sinds: t(75) },
        ]),
        teUitpakken: 1,
        paspoorten: [],
        studioFotos: [],
        concepten: [],
    };
}
