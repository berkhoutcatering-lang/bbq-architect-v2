'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Button from '@/components/Button';
import SlideOverPanel from '@/components/SlideOverPanel';
import type { Product } from '@/lib/chef/types';
import { bewaarProduct } from '../actions';
import { GroteVeld, KiesVeld, useBewaar, Veld } from './deel';

export interface Keuze { id: string; naam: string }
export default function ProductLade({ product, componenten = [], gerechten = [], onSluit }: { product?: Product; componenten?: Keuze[]; gerechten?: Keuze[]; onSluit: () => void }) {
    const router = useRouter();
    const { bewaar, bezig } = useBewaar();
    const [v, zet] = useState({ naam: product?.naam ?? '', belofte: product?.belofte ?? '', kanaal: product?.kanaal ?? '', status: product?.status ?? 'actief', component: String(product?.component_id ?? ''), gerecht: product?.gerecht_id ?? '' });
    const op = (k: keyof typeof v) => (e: { target: { value: string } }) => zet({ ...v, [k]: e.target.value });
    return (
        <SlideOverPanel isOpen onClose={onSluit} title={product ? 'Product aanpassen' : 'Nieuw product'}>
            <form className="ch-form" onSubmit={async (e) => {
                e.preventDefault();
                const uit = await bewaar(() => bewaarProduct({ id: product?.id, naam: v.naam, belofte: v.belofte, kanaal: v.kanaal, status: v.status as Product['status'], component_id: v.component ? Number(v.component) : null, gerecht_id: v.gerecht || null }), 'Bewaard');
                if (!uit) return;
                onSluit();
                if (!product) router.push(`/keuken/chef/product/${uit.data.id}`);
            }}>
                <Veld breed label="Naam" value={v.naam} onChange={op('naam')} required autoFocus />
                <GroteVeld label="Belofte aan de klant" hulp="Eén zin. Wat moet thuis kloppen?" value={v.belofte} onChange={op('belofte')} />
                <Veld label="Waar verkoop je het?" value={v.kanaal} onChange={op('kanaal')} />
                <KiesVeld label="Stand" value={v.status} onChange={op('status')}><option value="actief">Hier werk ik aan</option><option value="later">Later</option><option value="gestopt">Gestopt</option></KiesVeld>
                {componenten.length > 0 && <KiesVeld label="Component" hulp="Hoort bij deze bouwsteen in Gerechten." value={v.component} onChange={op('component')}><option value="">Niet gekoppeld</option>{componenten.map((c) => <option key={c.id} value={c.id}>{c.naam}</option>)}</KiesVeld>}
                {gerechten.length > 0 && <KiesVeld label="Gerecht" value={v.gerecht} onChange={op('gerecht')}><option value="">Niet gekoppeld</option>{gerechten.map((c) => <option key={c.id} value={c.id}>{c.naam}</option>)}</KiesVeld>}
                <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Bewaar</Button></div>
            </form>
        </SlideOverPanel>
    );
}
