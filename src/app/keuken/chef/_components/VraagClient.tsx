'use client';

import { useState } from 'react';
import SlideOverPanel from '@/components/SlideOverPanel';
import { Label, Lijst, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import type { StelUitkomst } from '@/lib/chef/stel';
import { dagKort } from '@/lib/chef/tonen';
import VraagBlok, { Antwoord } from './VraagBlok';

export interface OudeVraag { id: string; vraag: string; op: string; u: StelUitkomst }
export default function VraagClient({ begin, oud, terug }: { begin: string; oud: OudeVraag[]; terug: { label: string; href: string } }) {
    const [open, setOpen] = useState<OudeVraag | null>(null);
    return <Werkblad maat="smal">
        <WerkbladKop titel="Vraag de chef" terug={terug} zin="Hij antwoordt alleen met wat er in je dossier en de kennis staat." />
        <VraagBlok begin={begin} />
        {oud.length > 0 && <Lijst kop="Eerder gevraagd">{oud.map((o) => <Rij key={o.id} titel={o.vraag} sub={dagKort(o.op)} onClick={() => setOpen(o)} rechts={o.u.status === 'afgekeurd' ? <Label>Geen antwoord</Label> : o.u.status === 'veiligheid' ? <Label toon="fout">Veiligheid</Label> : undefined} />)}</Lijst>}
        {open && <SlideOverPanel isOpen onClose={() => setOpen(null)} title={open.vraag} subtitle={dagKort(open.op)} width="lg"><Antwoord u={open.u} /></SlideOverPanel>}
    </Werkblad>;
}
