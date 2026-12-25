'use client';

/** /kantoor/schermen — alle schermen van BBQ Architect, per kamer. Alles wat er was, is hier te vinden. */
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { useOnderdelen } from '@/lib/useOnderdelen';
import Schermlijst from '../_voordeur/Schermlijst';

export default function AlleSchermen() {
    const { opties } = useOnderdelen();
    return (
        <Werkblad>
            <WerkbladKop plek="Kantoor" titel="Alle schermen" zin="Per kamer. Wat je bij Onderdelen uitzet, staat hier niet." />
            <Schermlijst opties={opties} />
        </Werkblad>
    );
}
