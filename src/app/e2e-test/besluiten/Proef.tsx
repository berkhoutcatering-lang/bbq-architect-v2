'use client';
import { useMemo, useRef, useState } from 'react';
import Besluiten, { type Acties } from '@/app/kantoor/besluiten/Besluiten';
import type { Kaart, Lijst, Schapkaartje } from '@/app/kantoor/besluiten/laad';
import { AL_JA, nepJa, OP, SCHAP, stukkenVan, VEL } from './schap';

const basis: Kaart = {
    id: 'a', dossierId: 'd1', afzender: 'facturen@brouwerij.test', factuurnummer: 'VF-9', datum: '2026-12-20', totaalCents: 12345, credit: false,
    stand: 'klopt', punten: [], leverancier: null, vraag: 'leverancier', vraagtekst: null, vraagjes: [], zelfInvoeren: false, magKlaar: false, telling: null, tellingStand: null, alleenGekeken: false, waarom: [], afmaken: false, nummers: { kvk: '12345678', btw: 'NL999999999B01', iban: 'GB82 WEST 1234 5698 7654 32' },
    regels: [{ omschrijving: 'Testblond 24 x 33 cl met een erg lange omschrijving erbij', aantal: 2, eenheid: 'doos', totaalCents: 9600 }, { omschrijving: 'Vracht', aantal: null, eenheid: null, totaalCents: 603 }],
    keuzes: [], nieuweNummers: null, voorstel: 1,
};
const LIJST: Lijst = {
    echt: true,
    leveranciers: [{ id: 1, naam: 'Brouwerij Test' }, { id: 2, naam: 'Groothandel Proef' }],
    besluiten: [{
        dossierId: 'd9', titel: 'Brouwerij Test, factuur VF-7', ineens: [{ besluitId: 'x', versie: 1 }, { besluitId: 'y', versie: 1 }],
        besluiten: [{ id: 'x', versie: 1, vraag: 'Testblond: 48 verwacht, 47 geteld. Met 47 verder?', waarschuwing: null }, { id: 'y', versie: 1, vraag: 'Testdubbel: 24 verwacht, 24 geteld.', waarschuwing: null }, { id: 'z', versie: 2, vraag: 'Testtripel: 12 verwacht, 14 geteld.', waarschuwing: 'Er is meer geteld dan er op de factuur staat.' }],
    }],
    kaarten: [
        basis,
        { ...basis, id: 'g', dossierId: 'd6', factuurnummer: 'VF-9', vraagtekst: 'zelfde factuur' },
        { ...basis, id: 'b', dossierId: 'd2', leverancier: 'Brouwerij Test', factuurnummer: 'VF-10', vraag: 'dubbel', vraagtekst: 'x', keuzes: [{ dossier: 'd3', vraag: 'factuurnummer VF-10 lijkt op VF-010: is dit dezelfde factuur?', zelfdeFactuur: true }, { dossier: 'd12', vraag: 'hoort factuur VF-10 bij de levering die al geboekt is?', zelfdeFactuur: false }] },
        { ...basis, id: 'c', dossierId: 'd4', leverancier: 'Groothandel Proef', factuurnummer: 'G-1', zelfToegevoegd: true, vraag: null, nieuweNummers: basis.nummers },
        { ...basis, id: 'h', dossierId: 'd7', leverancier: 'Groothandel Proef', factuurnummer: 'G-3', vraag: null, magKlaar: true },
        { ...basis, id: 'i', dossierId: 'd8', leverancier: 'Groothandel Proef', factuurnummer: 'G-4', vraag: null, telling: 'x', tellingStand: 'geteld', magTerug: true },
        { ...basis, id: 'k', dossierId: 'd11', leverancier: 'Groothandel Proef', factuurnummer: 'G-5', vraag: null, hoortBij: true, magTerug: true },
        { ...basis, id: 'l', dossierId: 'd13', leverancier: 'Brouwerij Test', factuurnummer: 'VF-12', vraag: null, stand: 'dubbel' },
        { ...basis, id: 'm', dossierId: null, leverancier: null, factuurnummer: null, totaalCents: null, datum: null, vraag: null, stand: 'fout', zelfInvoeren: true, magOpnieuw: true, punten: ['het lezen lukte drie keer niet'], regels: [], nummers: { kvk: null, btw: null, iban: null } },
        { ...basis, id: 'e', dossierId: 'd5', leverancier: 'Groothandel Proef', factuurnummer: 'G-2', vraag: null, stand: 'klopt_niet', magKlaar: true, punten: ['De regels tellen op tot € 96,00, het document zegt € 97,00.'] },
        { ...basis, id: 'j', dossierId: 'd10', leverancier: 'Brouwerij Test', factuurnummer: 'VF-11', vraag: null, stand: 'klopt_niet', magKlaar: true, punten: ['regel 1: prijs ontbreekt', 'geen totaal met btw gevonden'],
            vraagjes: [{ veld: 'regel1.prijsCents', tekst: 'Regel 1, Testblond 24 x 33 cl: wat is de prijs?', soort: 'bedrag' }, { veld: 'kop.totaalInclCents', tekst: 'Wat is het totaal met btw?', soort: 'bedrag' }] },
        { ...basis, id: 'f', dossierId: null, totaalCents: null, factuurnummer: null, datum: null, vraag: null, zelfInvoeren: true, stand: 'niet_gelezen', punten: ['een scan: die lees ik nog niet'], regels: [], nummers: { kvk: null, btw: null, iban: null } },
    ],
};
const goed = async () => ({ ok: 'Bewaard.' });
const acties: Acties = { kiesLeverancier: goed, isAndere: goed, hoortBij: goed, isDubbel: goed, bewaarFactuurnummers: async () => ({ fout: 'Dit nummer hoort al bij een andere leverancier.' }), beslis: goed, allesGoed: goed, wasAlIngevoerd: goed, zetKlaar: async (i) => ((i as { apart?: string }).apart ? { ok: 'Staat klaar bij Uitpakken.' } : { vraag: 'Op 18 december voerde je zelf al een ontvangst in van Groothandel Proef. Is dat deze levering?', ketenId: 'h', invoerId: 'x' }), vulFactuurIn: goed, leverancierTerug: goed, tochNiet: goed, opnieuwLezen: goed,
    jaSchap: goed, neeSchap: goed, kijkOpnieuw: goed, sluitKaart: goed, schapstukken: async () => ({ data: [...stukkenVan('p9', 'Testblond'), VEL(1)] }) };

/** Alleen het schap. De knoppen doen na wat de server doet, zodat de hele weg te lopen is: wijzigen, waarschuwing, tweede tik, klaar. */
function Schapproef({ deel }: { deel: string }) {
    const [schap, setSchap] = useState<Schapkaartje[]>(() => { const alle = { ...SCHAP, ...AL_JA }; return deel === 'alles' ? Object.values(alle) : deel in alle ? [alle[deel]] : []; });
    const [op, setOp] = useState(OP);
    const [verschil, setVerschil] = useState(deel === 'alles' || deel === 'd9');
    const nu = useRef(schap);
    const nep: Acties = useMemo(() => {
        const doe = (ja: boolean) => async (i: unknown) => {
            const v = i as { besluitId: string; wijzigingen?: ({ regel: number } & Record<string, unknown>)[] };
            await new Promise((klaar) => setTimeout(klaar, 400));
            const u = nepJa(nu.current.find((x) => x.besluitId === v.besluitId)!, v.wijzigingen ?? [], ja);
            nu.current = nu.current.flatMap((x) => (x.besluitId !== v.besluitId ? [x] : u.x ? [{ ...u.x, veranderd: false }] : []));
            setSchap(nu.current);
            if (u.op) setOp((o) => [u.op!, ...o]);
            return u.uit;
        };
        const weg = (id: string) => { nu.current = nu.current.filter((x) => x.besluitId !== id); setSchap(nu.current); };
        return { ...acties, jaSchap: doe(true), kijkOpnieuw: doe(false), neeSchap: async (i) => { weg((i as { besluitId: string }).besluitId); return { ok: 'Dit gaat niet naar het schap.' }; },
            sluitKaart: async (i) => { weg((i as { besluitId: string }).besluitId); return { ok: 'De kaart is weg. Aan de winkel is niets veranderd.' }; },
            allesGoed: async () => { weg('s-d9'); setVerschil(false); setOp((o) => [{ dossierId: 'd9', titel: 'Brouwerij Test, factuur VF-7', op: '2026-12-27T10:00:00Z' }, ...o]); return { ok: '2 goedgekeurd. De levering staat in de voorraad. Er staat 1 product klaar op de kassa.' }; } };
    }, []);
    const d9 = { dossierId: 'd9', titel: 'Brouwerij Test, factuur VF-7', besluiten: [LIJST.besluiten[0].besluiten[0]], ineens: [{ besluitId: 'x', versie: 1 }, ...schap.filter((x) => x.dossierId === 'd9' && !x.kaart.waarschuwing).map((x) => ({ besluitId: x.besluitId, versie: x.versie }))] };
    return <Besluiten lijst={{ ...LIJST, kaarten: [], besluiten: verschil ? [d9] : [], schap, opSchap: op }} acties={nep} />;
}

export default function Proef({ schap }: { schap?: string }) { return schap ? <Schapproef deel={schap} /> : <Besluiten lijst={LIJST} acties={acties} />; }
