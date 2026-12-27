'use client';

import { useState } from 'react';
import { ChefHat, MessageCircle, Plus, Printer } from 'lucide-react';
import Button from '@/components/Button';
import { Label, Leeg, Lijst, Rij, Tafel, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { blokkades, volgendeStap } from '@/lib/chef/dossier';
import type { ChefData } from '@/lib/chef/laden';
import { PROEFSTATUS } from '@/lib/chef/types';
import { bewaarProduct } from '../actions';
import { NogNiet, useBewaar, WachtMelding } from './deel';
import ProductLade from './ProductLade';
import VraagBlok from './VraagBlok';

/** Alles van één product uit het dossier. */
export function vanProduct(data: ChefData, productId: string) {
    const versies = data.versies.filter((v) => v.product_id === productId).sort((a, b) => b.nummer - a.nummer);
    const vIds = new Set(versies.map((v) => v.id));
    const runs = data.runs.filter((r) => vIds.has(r.versie_id)).reverse();
    const rIds = new Set(runs.map((r) => r.id));
    return {
        versies, runs, proeven: data.proeven.filter((p) => p.product_id === productId).reverse(), metingen: data.metingen.filter((m) => rIds.has(m.run_id)),
        afwijkingen: data.afwijkingen.filter((a) => rIds.has(a.run_id)), besluiten: data.besluiten.filter((b) => b.product_id === productId).reverse(),
    };
}
const EERSTE = [{ naam: 'Pulled pork', status: 'actief' }, { naam: 'Kippendij', status: 'later' }, { naam: 'Buikspek', status: 'later' }] as const;

export default function ChefOverzicht({ data }: { data: ChefData }) {
    const [nieuw, setNieuw] = useState(false);
    const { bewaar, bezig } = useBewaar();
    if (data.ontbreekt) return <NogNiet />;
    const actief = data.producten.filter((p) => p.status === 'actief');
    const taken = actief.map((product) => volgendeStap({ product, ...vanProduct(data, product.id) })).sort((a, b) => Number(b.dringend ?? 0) - Number(a.dringend ?? 0));
    const lopend = data.proeven.filter((p) => ['concept', 'bezig', 'onthuld'].includes(p.status));
    return (
        <Werkblad>
            <WerkbladKop titel="Chef" zin="Wat je maakte, wat je proefde en wat je besloot."
                acties={<Button variant="ghost" size="sm" icon={<Plus size={15} />} onClick={() => setNieuw(true)}>Product</Button>}
                meer={[{ label: 'Eerdere vragen', icon: <MessageCircle size={15} />, href: '/keuken/chef/vraag' }, { label: 'Noodkaart printen', icon: <Printer size={15} />, href: '/keuken/chef/noodkaart' }]}
                uitleg={{ intro: 'Per product één dossier. Je legt een recept vast, weegt een partij, proeft blind en neemt een besluit.', punten: [
                    { lead: 'Rekenen', text: 'doet de software. Onbekend blijft een streepje.' },
                    { lead: 'Vastgelegd', text: 'is vast. Verbeteren is altijd een nieuwe regel.' },
                    { lead: 'Los van de kassa:', text: 'dit dossier verandert niets aan verkoop of webshop.' },
                ] }} />
            <WachtMelding />
            {data.producten.length === 0 ? (
                <div className="wb-lijst"><Leeg icoon={<ChefHat size={20} />} titel="Begin met pulled pork" tekst="Ik maak drie dossiers. Kippendij en buikspek staan klaar voor later."
                    actie={<Button size="touch" loading={bezig} onClick={() => bewaar(async () => { for (const p of EERSTE) { const u = await bewaarProduct(p); if ('error' in u) return u; } return { data: null }; }, 'De dossiers staan klaar')}>Maak de dossiers</Button>} /></div>
            ) : (
                <>
                    <Tafel taken={taken} />
                    <VraagBlok />
                    {lopend.length > 0 && <Lijst kop="Proeven die lopen">{lopend.map((p) => (
                        <Rij key={p.id} titel={p.titel} sub={p.vraag} href={`/keuken/chef/proef/${p.id}`} rechts={<Label toon={p.status === 'bezig' ? 'merk' : p.status === 'onthuld' ? 'let' : 'stil'}>{PROEFSTATUS[p.status]}</Label>} />
                    ))}</Lijst>}
                    <Lijst kop="Producten">{data.producten.map((p) => {
                        const d = vanProduct(data, p.id);
                        const vast = d.versies.find((v) => v.status === 'vastgelegd');
                        const open = vast ? blokkades(vast, data.regels, data.controles, data.afwijkingen, data.runs).length : null;
                        const echt = d.runs.filter((r) => !r.is_fictief && r.status !== 'ingetrokken').length;
                        return <Rij key={p.id} href={`/keuken/chef/product/${p.id}`} titel={p.naam} sub={vast ? `Versie ${vast.nummer} · ${echt} ${echt === 1 ? 'partij' : 'partijen'}` : 'Nog geen vast recept'}
                            rechts={p.status !== 'actief' ? <Label>{p.status === 'later' ? 'Later' : 'Gestopt'}</Label> : open ? <Label toon="let">{open} open</Label> : undefined} />;
                    })}</Lijst>
                </>
            )}
            {nieuw && <ProductLade onSluit={() => setNieuw(false)} />}
        </Werkblad>
    );
}
