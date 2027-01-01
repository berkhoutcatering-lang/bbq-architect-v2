import { getal, nieuw, type Pakket, type Product } from './pakket';

type Onderdeel = {
    namen: string[];
    klantnaam: string;
    eenheid: Product['eenheid'];
    per: number;
};
type Idee = { titel: string; zin: string; basis: Onderdeel[]; extra?: Onderdeel[] };

const broodjes: Onderdeel = { namen: ['broodje', 'broodjes'], klantnaam: 'broodje', eenheid: 'stuk', per: 2 };
const kool: Onderdeel = { namen: ['coleslaw', 'cole slaw'], klantnaam: 'coleslaw', eenheid: 'gram', per: 150 };
const komkommer: Onderdeel = {
    namen: ['zoetzure komkommer', 'zoetzuur komkommer'], klantnaam: 'zoetzure komkommer', eenheid: 'gram', per: 40,
};

const ideeen: Idee[] = [
    {
        titel: 'Smokerbox voor twee',
        zin: 'Ik beleg mijn broodje eerst met pulled pork en schep de coleslaw er als laatste op.',
        basis: [
            { namen: ['pulled pork'], klantnaam: 'pulled pork', eenheid: 'gram', per: 300 },
            broodjes, kool,
        ],
        extra: [{ namen: ['saus'], klantnaam: 'saus', eenheid: 'gram', per: 40 }, komkommer],
    },
    {
        titel: 'Borrelplank navulling',
        zin: 'Je hebt de plank al. Ik zou er deze keer droge worst en oude kaas op leggen.',
        basis: [
            { namen: ['droge worst'], klantnaam: 'droge worst', eenheid: 'stuk', per: 1 },
            { namen: ['oude kaas'], klantnaam: 'oude kaas', eenheid: 'gram', per: 100 },
        ],
        extra: [{ namen: ['chutney'], klantnaam: 'chutney', eenheid: 'gram', per: 50 }],
    },
    {
        titel: 'Broodjes gerookte kip',
        zin: 'Voor de lunch zou ik de zoetzure komkommer tussen twee laagjes gerookte kip leggen.',
        basis: [
            { namen: ['gerookte kip'], klantnaam: 'gerookte kip', eenheid: 'gram', per: 200 },
            broodjes, komkommer,
        ],
    },
    {
        titel: 'Pastrami met uiencompote',
        zin: 'Ik zou de pastrami losjes op het broodje vouwen en er een lepel uiencompote op doen.',
        basis: [
            { namen: ['pastrami'], klantnaam: 'pastrami', eenheid: 'gram', per: 200 },
            broodjes,
            { namen: ['uiencompote'], klantnaam: 'uiencompote', eenheid: 'gram', per: 50 },
        ],
    },
    {
        titel: 'Buikspek aan tafel',
        zin: 'Ik zet het buikspek midden op tafel, met de aardappelsalade en de komkommer ernaast.',
        basis: [
            { namen: ['buikspek'], klantnaam: 'buikspek', eenheid: 'gram', per: 300 },
            { namen: ['aardappelsalade'], klantnaam: 'aardappelsalade', eenheid: 'gram', per: 300 },
            komkommer,
        ],
    },
    {
        titel: 'Pulled mushroom met coleslaw',
        zin: 'Voor deze combinatie schep ik de pulled mushroom en de coleslaw samen op een broodje.',
        basis: [
            { namen: ['pulled mushroom', 'pulled mushrooms'], klantnaam: 'pulled mushroom', eenheid: 'gram', per: 250 },
            broodjes, kool,
        ],
    },
];

/** Alternatieven, geen gezamenlijke toezegging. De gekozen opzet gaat nog door bereken(). */
export function bedenk(producten: Product[], vandaag: string, apart: (id:string) => string = () => '0'): Pakket[] {
    const voorstellen: Pakket[] = [];
    if (new Set(producten.map(p => p.id)).size !== producten.length) return voorstellen;

    function zoek(deel: Onderdeel) {
        // Kijk pas na het matchen naar de voorraad. Ook een uitverkochte naamgenoot maakt de keuze dubbelzinnig.
        const opties = producten.filter(p => deel.namen.includes(p.naam.trim().toLowerCase()));
        if (opties.length !== 1) return null;
        const { id, eenheid, vrij } = opties[0];
        if (!id.trim() || id.length > 60 || eenheid !== deel.eenheid || vrij == null ||
            !Number.isSafeInteger(vrij) || vrij < deel.per) return null;
        const regel = { id, eenheid, per: String(deel.per), apart: '0', klantnaam: deel.klantnaam };
        return { regel, sets: Math.floor((vrij - getal(apart(id))) / deel.per) };
    }

    for (const idee of ideeen) {
        const basis = idee.basis.map(zoek).filter(x => x !== null);
        if (basis.length !== idee.basis.length) continue;
        // Een extraatje mag het aantal haalbare pakketten niet beperken.
        const aantal = Math.min(...basis.map(b => b.sets));
        const regels = basis.map(b => b.regel);
        for (const deel of idee.extra ?? []) {
            const extra = zoek(deel);
            if (extra && aantal > 0 && extra.sets >= aantal) regels.push(extra.regel);
        }
        voorstellen.push({ ...nieuw(vandaag), titel: idee.titel, zin: idee.zin, regels });
        if (voorstellen.length === 3) break;
    }
    return voorstellen;
}
