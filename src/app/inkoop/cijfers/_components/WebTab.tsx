'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ExternalLink, Globe, RefreshCw } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { FilterChips, Label, Leeg, Lijst, Melding, Werkbalk } from '@/components/werkblad/Werkblad';
import type { InkoopProduct } from '@/lib/inkoop/bonregels';
import type { WebRij } from '@/lib/prijsscan/webprijzen';
import { leesOpnieuw, proefLink, stopLink, volgLink } from '../webActions';
import ProductKeuze from './ProductKeuze';
import { bedrag, dag } from './tekst';

export interface WebGegevens { rijen: WebRij[]; /** Namen van gevolgde links die nu bij geen of bij twee producten passen. */ los: string[]; kanStoppen: boolean }
type Filter = 'alle' | 'duurder' | 'goedkoper' | 'veranderd';
/** Onder dit verschil zit je gewoon gelijk met het midden. */
const GELIJK = 15;

const isVeranderd = (r: WebRij) => r.links.some((l) => l.vorigeCents !== null && !l.oud);

export default function WebTab({ web, producten }: { web: WebGegevens | null; producten: InkoopProduct[] }) {
    const [zoek, setZoek] = useState('');
    const [filter, setFilter] = useState<Filter>('alle');
    const router = useRouter();
    if (!web) return <Melding icoon={<AlertTriangle size={15} />} actie={<Button size="sm" onClick={() => router.refresh()}>Opnieuw proberen</Button>}>De webprijzen konden niet geladen worden.</Melding>;
    const groep: Record<Filter, WebRij[]> = {
        alle: web.rijen,
        duurder: web.rijen.filter((r) => r.verschil !== null && r.verschil > GELIJK),
        goedkoper: web.rijen.filter((r) => r.verschil !== null && r.verschil < -GELIJK),
        veranderd: web.rijen.filter(isVeranderd),
    };
    const q = zoek.trim().toLowerCase(), rijen = groep[filter].filter((r) => !q || r.naam.toLowerCase().includes(q) || r.links.some((l) => l.winkel.toLowerCase().includes(q)));
    return (
        <>
            <NieuweLink producten={producten} />
            {web.los.length > 0 && <Melding>Deze gevolgde namen horen nu bij geen enkel product, of bij twee: {web.los.slice(0, 5).join(', ')}{web.los.length > 5 ? ` en nog ${web.los.length - 5}` : ''}. Is een naam veranderd? Volg de link dan opnieuw bij het goede product.</Melding>}
            <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek product of winkel">
                <FilterChips<Filter> label="Welke producten" actief={filter} onKies={setFilter} opties={[
                    { id: 'alle', label: 'Alle', aantal: groep.alle.length },
                    { id: 'duurder', label: 'Boven het midden', aantal: groep.duurder.length },
                    { id: 'goedkoper', label: 'Onder het midden', aantal: groep.goedkoper.length },
                    { id: 'veranderd', label: 'Prijs veranderd', aantal: groep.veranderd.length },
                ]} />
            </Werkbalk>
            <Lijst kop="Jouw prijs naast andere winkels" voet="Het midden is de middelste prijs van de winkels die jij volgt. Elke link wordt één keer per week gelezen. Jouw eigen prijs verandert hier nooit door.">
                {rijen.length === 0 ? <Leeg icoon={<Globe size={20} />} titel={web.rijen.length ? 'Niets gevonden' : 'Je volgt nog geen prijzen'} tekst={web.rijen.length ? undefined : 'Plak hierboven een link van een andere winkel.'} /> : rijen.map((r) => <ProductRij key={r.productId} r={r} kanStoppen={web.kanStoppen} />)}
            </Lijst>
        </>
    );
}

function ProductRij({ r, kanStoppen }: { r: WebRij; kanStoppen: boolean }) {
    const toast = useToast(), router = useRouter();
    const [bezig, start] = useTransition();
    const [open, setOpen] = useState(false);
    const lees = () => start(async () => {
        const u = await leesOpnieuw({ productId: r.productId });
        if (u.error !== undefined) { toast(u.error, 'error'); return; }
        const { gelezen, nietGelukt } = u.data;
        toast(nietGelukt.length ? `${gelezen} gelezen. Niet gelukt: ${nietGelukt.map((x) => `${x.winkel} (${x.reden})`).join(', ')}.` : `${gelezen} ${gelezen === 1 ? 'prijs' : 'prijzen'} opnieuw gelezen.`, nietGelukt.length ? 'warning' : 'success');
        router.refresh();
    });
    const stop = (url: string, winkel: string) => start(async () => {
        const u = await stopLink({ productId: r.productId, url });
        toast(u.error ?? `${winkel} wordt niet meer gelezen.`, u.error ? 'error' : 'success');
        router.refresh();
    });
    const v = r.verschil;
    return (
        <div className="ik-web">
            <button type="button" className="wb-rij ik-rij ik-webkop" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
                <span className="wb-rij-tekst">
                    <span className="wb-rij-titel">{r.naam}</span>
                    <span className="wb-rij-sub">
                        {r.laag === null ? 'Geen verse prijs, ' : `${r.laag === r.hoog ? bedrag(r.laag) : `${bedrag(r.laag)} tot ${bedrag(r.hoog!)}`} bij `}{r.links.length} {r.links.length === 1 ? 'winkel' : 'winkels'}
                    </span>
                    {r.andereMaat && r.eigenCents !== null && <span className="wb-rij-sub">Niet te vergelijken: jouw prijs is {r.andereMaat}, die van een andere winkel voor een heel pak.</span>}
                    {(v !== null && Math.abs(v) > GELIJK || isVeranderd(r)) && (
                        <span className="ik-labels">
                            {v !== null && v > GELIJK && <Label toon="let">Jij zit {bedrag(v)} boven het midden</Label>}
                            {v !== null && v < -GELIJK && <Label toon="info">Jij zit {bedrag(-v)} onder het midden</Label>}
                            {isVeranderd(r) && <Label toon="stil">Prijs veranderd</Label>}
                        </span>
                    )}
                </span>
                <span className="ik-prijs"><b>{r.eigenCents === null ? 'geen prijs' : bedrag(r.eigenCents)}</b><span>jouw prijs{r.andereMaat ? ` ${r.andereMaat}` : ''}</span></span>
            </button>
            {open && (
                <div className="ik-links">
                    {r.links.map((l) => (
                        <div key={l.url}>
                            <span>
                                <a href={l.url} target="_blank" rel="noopener noreferrer">{l.winkel} <ExternalLink size={13} aria-hidden /></a>
                                <span>{l.oud ? `Al lang niet gelezen, laatst ${dag(l.gezienOp)}` : `Gelezen ${dag(l.gezienOp)}`}{l.vorigeCents !== null ? `, was ${bedrag(l.vorigeCents)} op ${dag(l.vorigeOp!)}` : ''}</span>
                            </span>
                            <b>{bedrag(l.cents)}</b>
                            {kanStoppen && <Button type="button" variant="ghost" size="sm" disabled={bezig} onClick={() => stop(l.url, l.winkel)}>Stop</Button>}
                        </div>
                    ))}
                    <Button variant="ghost" size="sm" icon={<RefreshCw size={14} />} disabled={bezig} loading={bezig} onClick={lees}>Nu opnieuw lezen</Button>
                </div>
            )}
        </div>
    );
}

function NieuweLink({ producten }: { producten: InkoopProduct[] }) {
    const toast = useToast(), router = useRouter();
    const [bezig, start] = useTransition();
    const [productId, setProductId] = useState('');
    const [url, setUrl] = useState('');
    const [gevonden, setGevonden] = useState<{ winkel: string; keuzes: number[] } | null>(null);
    const lees = () => start(async () => {
        const r = await proefLink({ productId, url });
        if (r.error !== undefined) { setGevonden(null); toast(r.error, 'warning'); return; }
        setGevonden(r.data);
    });
    const volg = (cents: number) => start(async () => {
        const r = await volgLink({ productId, url, cents });
        if (r.error !== undefined) { toast(r.error, 'error'); return; }
        toast(`${gevonden?.winkel}: ${bedrag(cents)}. Wordt vanaf nu elke week gelezen.`, 'success');
        setGevonden(null); setUrl('');
        router.refresh();
    });
    return (
        <form className="ik-nieuw" onSubmit={(e) => { e.preventDefault(); if (productId && url && !bezig) lees(); }}>
            <ProductKeuze producten={producten} gekozen={productId} label="Product" onKies={(id) => { setProductId(id); setGevonden(null); }} />
            <input className="kf-input" type="url" inputMode="url" aria-label="Link" placeholder="Plak de link van de productpagina" value={url} onChange={(e) => { setUrl(e.target.value); setGevonden(null); }} />
            {!gevonden && <Button type="submit" loading={bezig} disabled={bezig || !productId || !url.trim()}>Lees de prijs</Button>}
            {gevonden && (
                <div className="ik-gevonden">
                    <span>{gevonden.keuzes.length === 1 ? `${gevonden.winkel} vraagt ${bedrag(gevonden.keuzes[0])}. Klopt dat voor dit product?` : `Bij ${gevonden.winkel} staan meer prijzen. Welke hoort bij dit product?`}</span>
                    {gevonden.keuzes.map((c) => <Button key={c} type="button" size="sm" disabled={bezig} onClick={() => volg(c)}>{gevonden.keuzes.length === 1 ? 'Ja, volgen' : bedrag(c)}</Button>)}
                    <Button type="button" size="sm" variant="ghost" disabled={bezig} onClick={() => setGevonden(null)}>Nee</Button>
                </div>
            )}
        </form>
    );
}
