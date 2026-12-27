'use client';

import { useState } from 'react';
import { ChefHat, MessageCircle, Plus, Printer } from 'lucide-react';
import Button from '@/components/Button';
import { FilterChips, Label, Leeg, Lijst, Rij, Tafel, Werkbalk, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { blokkadesVan, volgendeStap } from '@/lib/chef/dossier';
import type { ChefData } from '@/lib/chef/laden';
import { PROEFSTATUS, type Product } from '@/lib/chef/types';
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
type Soort = 'alles' | 'mijn' | 'idee' | 'winkel' | 'event';
const SOORTEN: { id: Soort; label: string }[] = [{ id: 'alles', label: 'Alles' }, { id: 'mijn', label: 'Van jou' }, { id: 'idee', label: 'Ideeën' }, { id: 'winkel', label: 'Voor de winkel' }, { id: 'event', label: 'Alleen event' }];
const hoortBij = (p: Product, s: Soort) => s === 'alles' || (s === 'mijn' ? p.status !== 'later' : s === 'idee' ? p.status === 'later' : s === 'winkel' ? /winkel/i.test(p.kanaal ?? '') : /event/i.test(p.kanaal ?? '') && !/winkel/i.test(p.kanaal ?? ''));
/** Zoekbalk en filter pas als de lijst te lang wordt om te overzien. */
const VEEL = 12;
const EERSTE = [{ naam: 'Pulled pork', status: 'actief' }, { naam: 'Kippendij', status: 'later' }, { naam: 'Buikspek', status: 'later' }] as const;

export default function ChefOverzicht({ data }: { data: ChefData }) {
    const [nieuw, setNieuw] = useState(false);
    const [zoek, setZoek] = useState('');
    const [soort, setSoort] = useState<Soort>('alles');
    const { bewaar, bezig } = useBewaar();
    if (data.ontbreekt) return <NogNiet />;
    const actief = data.producten.filter((p) => p.status === 'actief');
    const stappen = actief.map((product) => ({ naam: product.naam, stap: volgendeStap({ product, ...vanProduct(data, product.id) }) }));
    const vast = stappen.filter((s) => s.stap.titel === 'Leg je recept vast');
    /* Zes keer dezelfde taak is één taak. */
    const taken = [...stappen.filter((s) => vast.length < 2 || !vast.includes(s)).map((s) => s.stap), ...(vast.length < 2 ? [] : [{ ...vast[0].stap, titel: `Kijk ${vast.length} eigen recepten na en leg ze vast`, sub: vast.map((s) => s.naam).join(', ') }])].sort((a, b) => Number(b.dringend ?? 0) - Number(a.dringend ?? 0));
    const lopend = data.proeven.filter((p) => ['concept', 'bezig', 'onthuld'].includes(p.status));
    const veel = data.producten.length > VEEL, woorden = zoek.toLowerCase().split(/\s+/).filter(Boolean);
    const tekstVan = (p: Product) => { const ids = new Set(data.versies.filter((v) => v.product_id === p.id).map((v) => v.id)); return [p.naam, p.belofte, ...data.regels.filter((r) => ids.has(r.versie_id)).map((r) => r.naam)].join(' ').toLowerCase(); };
    const tonen = data.producten.filter((p) => hoortBij(p, soort) && (woorden.length === 0 || ((t) => woorden.every((w) => t.includes(w)))(tekstVan(p))));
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
                    {veel && <div className="ch-zoek"><Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek op naam of ingrediënt"><FilterChips<Soort> opties={SOORTEN.map((s) => ({ ...s, aantal: data.producten.filter((p) => hoortBij(p, s.id)).length }))} actief={soort} onKies={setSoort} /></Werkbalk></div>}
                    {tonen.length === 0 && <div className="wb-lijst"><Leeg titel="Niets gevonden" tekst="Probeer een ander woord of een ander filter." /></div>}
                    {([['Je producten', tonen.filter((p) => p.status !== 'later')], ['Ideeën, nog niet geproefd', tonen.filter((p) => p.status === 'later')]] as const).map(([kop, lijst]) => lijst.length > 0 && <Lijst key={kop} kop={kop}>{lijst.map((p) => {
                        const d = vanProduct(data, p.id);
                        const vast = d.versies.find((v) => v.status === 'vastgelegd');
                        const open = vast ? blokkadesVan(vast, data).length : null;
                        const echt = d.runs.filter((r) => !r.is_fictief && r.status !== 'ingetrokken').length;
                        return <Rij key={p.id} href={`/keuken/chef/product/${p.id}`} titel={p.naam} sub={vast ? `Versie ${vast.nummer} · ${echt} ${echt === 1 ? 'partij' : 'partijen'}` : d.versies.length ? p.belofte ?? 'Recept nog niet vastgelegd' : 'Nog geen vast recept'}
                            rechts={p.status === 'gestopt' ? <Label>Gestopt</Label> : open ? <Label toon="let">{open} open</Label> : !vast && d.versies.length ? <Label toon="let">{p.status === 'later' ? 'Voorstel' : 'Concept'}</Label> : p.status === 'later' ? <Label>Later</Label> : undefined} />;
                    })}</Lijst>)}
                </>
            )}
            {nieuw && <ProductLade onSluit={() => setNieuw(false)} />}
        </Werkblad>
    );
}
