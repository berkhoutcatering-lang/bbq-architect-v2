'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import Button from '@/components/Button';
import SlideOverPanel from '@/components/SlideOverPanel';
import { SCHALEN, type Proef, type Schaal, type Variant } from '@/lib/chef/types';
import { bewaarProef } from '../actions';
import { GroteVeld, KiesVeld, useBewaar, Veld, Vink } from './deel';

/** De eerste proef: vers tegenover bewaard en opgewarmd. Zonder één getal; die meet Mathijs. */
const NULMETING = {
    titel: 'Nulmeting: vers of bewaard', vraag: 'Wat gaat thuis het meest achteruit na bewaren en opwarmen?', hoofdmaat: 'Sappigheid',
    beslissing: 'Zit het grootste verlies in het bewaren, dan gaan we daar verder. Blijft de basis goed, dan proeven we de afwerking.',
    gelijk_houden: 'Zelfde versie, zelfde bak, zelfde vulgewicht, zelfde manier van opwarmen en uitlekken.', stopregel: 'Stop meteen als iets niet veilig lijkt.',
};
const NAMEN_NUL = [{ naam: 'Vers', is_referentie: true }, { naam: 'Bewaard en opgewarmd', is_referentie: false }];

export interface ProefBegin { titel: string; vraag: string; gelijk_houden: string; beslissing: string }
export default function ProefLade({ productId, nulmeting, begin, proef, varianten, onSluit }: { productId: string; nulmeting?: boolean; begin?: ProefBegin; proef?: Proef; varianten?: Variant[]; onSluit: () => void }) {
    const router = useRouter();
    const { bewaar, bezig } = useBewaar();
    const b = proef ?? (nulmeting ? NULMETING : begin ? { ...begin, hoofdmaat: '', stopregel: NULMETING.stopregel } : null);
    const [v, zet] = useState({ titel: b?.titel ?? '', vraag: b?.vraag ?? '', hoofdmaat: b?.hoofdmaat ?? '', beslissing: b?.beslissing ?? '', gelijk_houden: b?.gelijk_houden ?? '', stopregel: b?.stopregel ?? '', schaal: proef?.schaal ?? 'nul-zes@1', is_fictief: proef?.is_fictief ?? false });
    const [namen, setNamen] = useState(varianten?.length ? varianten.map(({ naam, is_referentie }) => ({ naam, is_referentie })) : nulmeting ? NAMEN_NUL : [{ naam: '', is_referentie: true }, { naam: '', is_referentie: false }]);
    const op = (k: keyof typeof v) => (e: { target: { value: string } }) => zet({ ...v, [k]: e.target.value });
    return (
        <SlideOverPanel isOpen onClose={onSluit} title={proef ? 'Proef aanpassen' : nulmeting ? 'Nulmeting' : 'Nieuwe proef'} subtitle="Eén verschil tegelijk" width="lg">
            <form className="ch-form" onSubmit={async (e) => {
                e.preventDefault();
                const uit = await bewaar(() => bewaarProef({ id: proef?.id, product_id: productId, ...v, schaal: v.schaal as Schaal, varianten: namen }), 'De proef staat klaar');
                if (!uit) return;
                onSluit();
                if (!proef) router.push(`/keuken/chef/proef/${uit.data.id}`);
            }}>
                <Veld breed label="Naam" value={v.titel} onChange={op('titel')} required />
                <GroteVeld label="Wat wil je weten?" value={v.vraag} onChange={op('vraag')} required />
                <GroteVeld label="Wat doe je met de uitkomst?" value={v.beslissing} onChange={op('beslissing')} />
                <Veld label="Waar let je vooral op?" value={v.hoofdmaat} onChange={op('hoofdmaat')} required />
                <KiesVeld label="Cijfers" value={v.schaal} onChange={op('schaal')}>{Object.entries(SCHALEN).map(([id, s]) => <option key={id} value={id}>{s.laag} tot en met {s.hoog}</option>)}</KiesVeld>
                {namen.map((n, i) => <div key={i} className="ch-breed ch-form"><Veld label={`Variant ${'ABCDEF'[i]}`} value={n.naam} onChange={(e) => setNamen(namen.map((x, j) => (j === i ? { ...x, naam: e.target.value } : x)))} required />
                    <div className="ch-knoppen" style={{ alignSelf: 'end' }}><Vink label="Hier vergelijk je mee" aan={n.is_referentie} onZet={(aan) => setNamen(namen.map((x, j) => ({ ...x, is_referentie: aan && j === i })))} />{namen.length > 2 && <Button type="button" variant="ghost" size="sm" onClick={() => setNamen(namen.filter((_, j) => j !== i))}>Weg</Button>}</div></div>)}
                {namen.length < 6 && <div className="ch-breed"><Button type="button" variant="ghost" size="sm" icon={<Plus size={14} />} onClick={() => setNamen([...namen, { naam: '', is_referentie: false }])}>Variant erbij</Button></div>}
                <GroteVeld label="Wat houd je gelijk?" value={v.gelijk_houden} onChange={op('gelijk_houden')} />
                <Veld breed label="Wanneer stop je?" value={v.stopregel} onChange={op('stopregel')} />
                {!proef && <div className="ch-breed"><Vink label="Dit is een oefening" aan={v.is_fictief} onZet={(is_fictief) => zet({ ...v, is_fictief })} /></div>}
                <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Bewaar</Button></div>
            </form>
        </SlideOverPanel>
    );
}
