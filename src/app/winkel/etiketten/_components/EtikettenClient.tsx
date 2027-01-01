'use client';

/**
 * Etiketten: per winkelproduct wat erin zit en wat er dus op het etiket hoort.
 * Drie lijsten: de producten die je verkoopt, wat je inkoopt (met de
 * allergenen van de verpakking) en wat je zelf maakt.
 */
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Tags, TriangleAlert } from 'lucide-react';
import Button from '@/components/Button';
import { FilterChips, Label, Leeg, Lijst, Melding, Rij, Tabs, Tafel, Werkbalk, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { allergenenTekst } from '@/lib/etiket/allergenen';
import { berekenEtiket, type EtiketStand } from '@/lib/etiket/berekenen';
import { bronnenVan, etiketRegels, type EtiketData, type EtiketProduct, type EtiketRegel } from '@/lib/etiket/gegevens';
import KaartLade, { type KaartBegin } from './KaartLade';
import ReceptuurLade from './ReceptuurLade';
import { STAND } from './stand';
import '@/styles/menu-hub.css';
import '@/styles/winkel.css';
import '@/styles/etiketten.css';

type Tab = 'etiketten' | 'ingekocht' | 'zelf';
type Filter = 'sticker' | 'doen' | 'alle';
type Lade = { soort: 'product'; id: string } | { soort: 'bouwsteen'; id: number } | { soort: 'kaart'; begin: KaartBegin } | null;

/** Wat jou nodig heeft staat bovenaan. */
const VOLGORDE: EtiketStand[] = ['fout', 'klaar', 'mist', 'geen_receptuur', 'anders', 'hand', 'klopt'];
/** Wat er nu op staat, in een paar woorden. */
const staatErop = (p: EtiketProduct) => (p.allergenen[0] === 'geen' ? 'geen allergenen' : p.allergenen.join(', ') || 'ingrediënten, geen allergenen genoemd');
const telt = (n: number, een: string, meer: string) => `${n} ${n === 1 ? een : meer}`;

export default function EtikettenClient({ data, openProductId = null, startTab = 'etiketten' }: { data: EtiketData; openProductId?: string | null; startTab?: Tab }) {
    const router = useRouter();
    const [tab, setTab] = useState<Tab>(startTab);
    const [filter, setFilter] = useState<Filter>('sticker');
    const [zoek, setZoek] = useState('');
    const [lade, setLade] = useState<Lade>(openProductId && data.producten.some((p) => p.id === openProductId) ? { soort: 'product', id: openProductId } : null);

    const regels = useMemo(() => etiketRegels(data).sort((a, b) => VOLGORDE.indexOf(a.stand) - VOLGORDE.indexOf(b.stand) || a.product.naam.localeCompare(b.product.naam, 'nl')), [data]);
    const bronnen = useMemo(() => bronnenVan(data), [data]);
    const gebruikt = useMemo(() => {
        const t = new Map<string, number>();
        for (const l of [...data.producten, ...data.bouwstenen]) for (const id of new Set(l.onderdelen.flatMap((o) => (o.kaart_id ? [o.kaart_id] : [])))) t.set(id, (t.get(id) ?? 0) + 1);
        return t;
    }, [data]);

    const past = (...s: (string | null)[]) => zoek.trim().toLowerCase().split(/\s+/).every((w) => s.filter(Boolean).join(' ').toLowerCase().includes(w));
    /* Een leeg etiket is pas werk als de weegschaal er een sticker van print. */
    const isLeeg = (r: EtiketRegel) => r.stand === 'geen_receptuur' && r.product.opGewicht;
    const moet = (r: EtiketRegel) => r.stand === 'fout' || r.stand === 'klaar' || r.stand === 'mist' || isLeeg(r);
    const inFilter = (r: (typeof regels)[number], f: Filter) => f === 'alle' || (f === 'doen' ? moet(r) : r.product.opGewicht || r.product.onderdelen.length > 0);
    /* Zoeken gaat altijd door alle producten heen. */
    const lijst = regels.filter((r) => (zoek.trim() ? past(r.product.naam) : inFilter(r, filter)));
    const fout = regels.filter((r) => r.stand === 'fout');
    const klaar = regels.filter((r) => r.stand === 'klaar');
    const leeg = regels.filter(isLeeg);
    const nakijken = data.kaarten.filter((k) => !k.bevestigd);
    const kaarten = data.kaarten.filter((k) => past(k.naam, k.etiketnaam, k.leverancier)).sort((a, b) => Number(a.bevestigd) - Number(b.bevestigd) || a.naam.localeCompare(b.naam, 'nl'));
    const zelf = data.bouwstenen.filter((b) => b.zelf && past(b.naam));
    const naar = (t: Tab) => { setTab(t); setZoek(''); };
    const product = lade?.soort === 'product' ? data.producten.find((p) => p.id === lade.id) : undefined;
    const bouwsteen = lade?.soort === 'bouwsteen' ? data.bouwstenen.find((b) => b.id === lade.id) : undefined;
    const klaarMetLade = () => { setLade(null); router.refresh(); };

    return (
        <Werkblad>
            <WerkbladKop
                titel="Etiketten"
                zin="Kies wat erin zit. De ingrediënten en allergenen komen vanzelf op het etiket."
                actie={<Button type="button" icon={<Plus size={16} />} onClick={() => setLade({ soort: 'kaart', begin: { naam: '' } })}>Ingekocht product</Button>}
                uitleg={{
                    intro: 'Van wat je inkoopt naar wat er op je etiket staat.',
                    punten: [
                        { lead: 'Ingekocht.', text: 'Elk product krijgt één keer een kaart met de ingrediënten en allergenen van de verpakking. De app herkent de allergenen in de tekst, jij keurt goed.' },
                        { lead: 'Zelfgemaakt.', text: 'Een rub of saus die je zelf maakt, met de producten die erin gaan.' },
                        { lead: 'Etiketten.', text: 'Per winkelproduct kies je wat erin zit, of dat je het zo inkoopt. Mist er iets, dan staat dat erbij en komt er niets op het etiket.' },
                        { lead: 'Andere saus?', text: 'Pas je een kaart of recept aan, dan verandert het etiket mee. Een etiket dat je zelf invulde blijft staan. Stickers die al geplakt zijn houden hun tekst.' },
                    ],
                }}
            />
            {!data.klaar && <Melding icoon={<TriangleAlert size={16} aria-hidden="true" />}>De database kent dit onderdeel nog niet. Je kunt rondkijken, bewaren lukt nog niet.</Melding>}
            {data.klaar && (
                <Tafel taken={[
                    fout.length > 0 && { titel: `Op ${telt(fout.length, 'etiket mist', 'etiketten missen')} een allergeen`, sub: fout.slice(0, 3).map((r) => `${r.product.naam}: ${r.ontbreekt.join(', ')}`).join(' · '), onClick: () => { naar('etiketten'); setFilter('doen'); } },
                    klaar.length > 0 && { titel: `${telt(klaar.length, 'etiket is', 'etiketten zijn')} klaar om erop te zetten`, sub: klaar.slice(0, 3).map((r) => r.product.naam).join(', '), onClick: () => { naar('etiketten'); setFilter('doen'); } },
                    nakijken.length > 0 && { titel: `${telt(nakijken.length, 'product wacht', 'producten wachten')} op jouw goedkeuring`, sub: nakijken.slice(0, 3).map((k) => k.naam).join(', '), onClick: () => naar('ingekocht') },
                    leeg.length > 0 && { titel: `${telt(leeg.length, 'sticker', 'stickers')} zonder ingrediënten en allergenen`, sub: 'Kies per product wat erin zit, of dat je het zo inkoopt.', onClick: () => { naar('etiketten'); setFilter('doen'); } },
                ]} />
            )}

            <Tabs<Tab> actief={tab} onKies={naar} opties={[
                { id: 'etiketten', label: 'Etiketten', aantal: fout.length, let: true },
                { id: 'ingekocht', label: 'Ingekocht', aantal: nakijken.length },
                { id: 'zelf', label: 'Zelfgemaakt' },
            ]} />
            <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst={tab === 'etiketten' ? 'Zoek een winkelproduct…' : tab === 'ingekocht' ? 'Zoek een ingekocht product…' : 'Zoek een eigen recept…'}>
                {tab === 'etiketten' && !zoek.trim() && (
                    <FilterChips<Filter> actief={filter} onKies={setFilter} opties={[
                        { id: 'sticker', label: 'Met sticker', aantal: regels.filter((r) => inFilter(r, 'sticker')).length },
                        { id: 'doen', label: 'Te doen', aantal: regels.filter(moet).length },
                        { id: 'alle', label: 'Alle producten', aantal: regels.length },
                    ]} />
                )}
            </Werkbalk>

            {tab === 'etiketten' && (lijst.length ? (
                <Lijst>
                    {lijst.map((r) => (
                        <Rij key={r.product.id} titel={r.product.naam} onClick={() => setLade({ soort: 'product', id: r.product.id })}
                            sub={r.stand === 'fout' ? `Mist op het etiket: ${r.ontbreekt.join(', ')}`
                                : r.stand === 'mist' ? `Mist nog: ${r.uitkomst.mist.slice(0, 2).map((m) => m.naam).join(', ')}${r.uitkomst.mist.length > 2 ? ` en nog ${r.uitkomst.mist.length - 2}` : ''}`
                                : r.stand === 'geen_receptuur' ? 'Er staat nog niets op'
                                : r.stand === 'hand' ? `Staat erop: ${staatErop(r.product)}`
                                : r.uitkomst.etiket.allergenen.join(', ') || null}
                            rechts={<Label toon={STAND[r.stand].toon}>{STAND[r.stand].label}</Label>} />
                    ))}
                </Lijst>
            ) : <Leeg icoon={<Tags size={22} />} titel={zoek.trim() ? 'Niets gevonden' : filter === 'doen' ? 'Niets te doen' : 'Nog geen producten met een sticker'} tekst={zoek.trim() ? 'Controleer de naam, of kijk bij Assortiment of het product er staat.' : undefined} />)}

            {tab === 'ingekocht' && (kaarten.length ? (
                <Lijst>
                    {kaarten.map((k) => (
                        <Rij key={k.id} titel={k.naam} onClick={() => setLade({ soort: 'kaart', begin: k })}
                            sub={[allergenenTekst(k.bevat).join(', ') || (k.bevestigd ? 'geen allergenen' : 'allergenen nog niet nagekeken'), k.leverancier].filter(Boolean).join(' · ')}
                            midden={gebruikt.get(k.id) ? `in ${telt(gebruikt.get(k.id)!, 'recept', 'recepten')}` : null}
                            rechts={<Label toon={k.bevestigd ? 'goed' : 'let'}>{k.bevestigd ? 'Goedgekeurd' : 'Nakijken'}</Label>} />
                    ))}
                </Lijst>
            ) : <Leeg icoon={<Tags size={22} />} titel={zoek.trim() ? 'Niets gevonden' : 'Nog geen producten'} tekst={zoek.trim() ? undefined : 'Begin bij een winkelproduct en kies wat erin zit. De producten die je kiest komen hier te staan.'} />)}

            {tab === 'zelf' && (zelf.length ? (
                <Lijst>
                    {zelf.map((b) => {
                        const u = berekenEtiket(b.onderdelen, bronnen, b.id);
                        return (
                            <Rij key={b.id} titel={b.naam} onClick={() => setLade({ soort: 'bouwsteen', id: b.id })}
                                sub={b.onderdelen.length === 0 ? 'Kies wat erin zit' : u.compleet ? allergenenTekst(u.bevat).join(', ') || 'geen allergenen' : `Mist nog: ${u.mist.slice(0, 2).map((m) => m.naam).join(', ')}${u.mist.length > 2 ? ` en nog ${u.mist.length - 2}` : ''}`}
                                rechts={<Label toon={b.onderdelen.length === 0 ? 'stil' : u.compleet ? 'goed' : 'let'}>{b.onderdelen.length === 0 ? 'Nog leeg' : u.compleet ? 'Compleet' : 'Nog niet compleet'}</Label>} />
                        );
                    })}
                </Lijst>
            ) : <Leeg icoon={<Tags size={22} />} titel={zoek.trim() ? 'Niets gevonden' : 'Nog geen eigen recepten'} tekst={zoek.trim() ? undefined : 'Wat je zelf maakt voeg je toe bij Gerechten, onder bouwstenen.'} />)}

            {(product || bouwsteen) && <ReceptuurLade key={product?.id ?? bouwsteen!.id} data={data} product={product} bouwsteen={bouwsteen} onClose={() => setLade(null)} onKlaar={klaarMetLade} />}
            {lade?.soort === 'kaart' && <KaartLade begin={lade.begin} onClose={() => setLade(null)} onBewaard={klaarMetLade} />}
        </Werkblad>
    );
}
