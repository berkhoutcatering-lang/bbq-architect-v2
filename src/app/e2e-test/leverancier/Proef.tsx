'use client';
import { useState } from 'react';
import NummersLade from '@/app/leveranciers/_components/NummersLade';
import { keurNummers } from '@/lib/kantoor/leverancier';

const BEGIN = { kvk: '1234 5678', btw: 'NL999999999B01', iban: 'GB82 WEST 1234 5698 7654 32' };

export default function Proef() {
    const [klaar, setKlaar] = useState(false);
    if (klaar) return <p>Bewaard</p>;
    return (
        <NummersLade leverancierId={1} naam="Brouwerij Test" begin={BEGIN} onClose={() => {}} onBewaard={() => setKlaar(true)}
            opslaan={async (input) => {
                const v = input as typeof BEGIN & { ibanVan?: string };
                const fouten = keurNummers(v, [], [{ kvk: '11111111' }]);
                if (Object.keys(fouten).length) return { fouten };
                return v.iban !== BEGIN.iban && !v.ibanVan ? { vraag: { oud: BEGIN.iban, nieuw: v.iban } } : { data: true };
            }} />
    );
}
