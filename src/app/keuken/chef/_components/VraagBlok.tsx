'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { Label, Leeg, Lijst, Melding, Rij } from '@/components/werkblad/Werkblad';
import type { Bundel, BewijsStuk } from '@/lib/chef/bewijs';
import type { ChefAntwoord } from '@/lib/chef/keuring';
import type { StelUitkomst } from '@/lib/chef/stel';
import { KENNIS, STERKTES } from '@/lib/chef/types';
import { oordeelVraag } from '../actions';
import ProefLade from './ProefLade';
import { useBewaar } from './deel';

export default function VraagBlok({ productId, productNaam, begin = '' }: { productId?: string; productNaam?: string; begin?: string }) {
    const toast = useToast();
    const [vraag, setVraag] = useState(begin);
    const [bezig, setBezig] = useState<'vraag' | 'tegen' | null>(null);
    const [uit, setUit] = useState<{ vraag: string; u: StelUitkomst } | null>(null);
    const [tegen, setTegen] = useState<StelUitkomst | null>(null);
    const nr = useRef(0);
    async function stel(tekst: string, tegenlezen: boolean) {
        const ik = ++nr.current;
        setBezig(tegenlezen ? 'tegen' : 'vraag');
        if (!tegenlezen) { setUit(null); setTegen(null); }
        try {
            const r = await fetch('/api/keuken/chef', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vraag: tekst, product_id: productId ?? null, tegenlezen }) });
            const j = (await r.json().catch(() => null)) as (StelUitkomst & { error?: string }) | null;
            if (ik !== nr.current) return;
            if (!r.ok || !j) { toast(j?.error ?? 'Dat lukte niet. Probeer het nog eens.', 'error'); return; }
            if (tegenlezen) setTegen(j); else setUit({ vraag: tekst, u: j });
        } catch { if (ik === nr.current) toast('Geen verbinding.', 'error'); } finally { if (ik === nr.current) setBezig(null); }
    }
    return (
        <>
            <div className="wb-lijst"><form className="ch-stuk ch-vraag" onSubmit={(e) => { e.preventDefault(); if (vraag.trim().length > 2) void stel(vraag.trim(), false); }}>
                <textarea className="kf-input" rows={2} maxLength={1500} aria-label="Je vraag aan de chef" placeholder={productNaam ? `Vraag iets over ${productNaam.toLowerCase()}` : 'Vraag iets over smaak, bereiding of een proef'} value={vraag} onChange={(e) => setVraag(e.target.value)} />
                <Button size="touch" type="submit" loading={bezig === 'vraag'} disabled={vraag.trim().length < 3}>Vraag</Button>
            </form>{bezig === 'vraag' && <p className="ch-stuk ch-stil" role="status">Ik zoek het op. Dit kan een minuut duren.</p>}</div>
            <div aria-live="polite">
                {uit && <Antwoord u={uit.u} />}
                {uit && uit.u.status === 'goed' && !tegen && <div className="ch-knoppen" style={{ marginBottom: 14 }}><Button size="touch" variant="ghost" loading={bezig === 'tegen'} onClick={() => stel(uit.vraag, true)}>Laat tegenlezen</Button></div>}
                {tegen && <><h2 className="ch-stil">Tweede lezer</h2><Antwoord u={tegen} /></>}
            </div>
        </>
    );
}

function Nummers({ nrs, bundel }: { nrs: string[]; bundel: Bundel }) {
    return <>{nrs.map((n) => { const s = bundel.stukken.find((x) => x.nr === n); return s && <span key={n}> <a className="ch-bron" href={`#bewijs-${n}`} title={s.label}>{n}</a></span>; })}</>;
}
/** Een nummer tussen haken in lopende tekst wordt een verwijzing naar het bewijs eronder. */
function Tekst({ t, bundel }: { t: string; bundel: Bundel }) {
    return <>{t.split(/(\[\s*\d+\s*\])/).map((d, i) => { const n = d.match(/^\[\s*(\d+)\s*\]$/)?.[1]; return n ? <Nummers key={i} nrs={[n]} bundel={bundel} /> : d; })}</>;
}

export function Antwoord({ u }: { u: StelUitkomst }) {
    if (u.status === 'veiligheid' || u.status === 'grens') return (
        <div className="wb-lijst"><div className="ch-stuk ch-antwoord">
            {u.status === 'veiligheid' && <Melding icoon={<AlertTriangle size={16} />}>Veiligheid gaat voor.</Melding>}
            <p className="ch-oordeel">{u.vast.titel}</p><p>{u.vast.tekst}</p><ol className="ch-stappen">{u.vast.stappen.map((s) => <li key={s}>{s}</li>)}</ol>
            {u.vast.link && <div className="ch-knoppen" style={{ marginTop: 14 }}><Link className="btn btn-brand btn-touch" href={u.vast.link.href}>{u.vast.link.naam}</Link></div>}
        </div></div>
    );
    const o = u as Extract<StelUitkomst, { bundel: Bundel }>;
    return <>
        {o.status === 'goed' && o.antwoord ? <GoedAntwoord a={o.antwoord} bundel={o.bundel} id={o.id} productId={o.productId} />
            : <Melding>{o.status === 'afgekeurd' ? 'Hier heb ik geen goed antwoord op. Dit staat wel vast:' : o.reden}</Melding>}
        <Bewijs bundel={o.bundel} dicht={o.status === 'goed'} />
    </>;
}

function GoedAntwoord({ a, bundel, id, productId }: { a: ChefAntwoord; bundel: Bundel; id: string | null; productId: string | null }) {
    const { bewaar, bezig } = useBewaar();
    const [gezegd, setGezegd] = useState(false);
    const [proef, setProef] = useState(false);
    const zeg = async (oordeel: 'goed' | 'fout') => { if (id && await bewaar(() => oordeelVraag({ id, oordeel }), 'Dank je')) setGezegd(true); };
    return <div className="wb-lijst"><div className="ch-stuk ch-antwoord">
        <p className="ch-oordeel"><Tekst t={a.oordeel} bundel={bundel} /></p><p><Tekst t={a.waarom} bundel={bundel} /></p>
        <h2>Wat je nu kunt doen</h2><p><Tekst t={a.nu} bundel={bundel} /></p>
        {a.weten.length > 0 && <><h2>Dit weten we</h2><ul>{a.weten.map((w, i) => <li key={i}><Tekst t={w.tekst} bundel={bundel} /><Nummers nrs={w.nrs} bundel={bundel} /></li>)}</ul></>}
        {a.niet_weten.length > 0 && <><h2>Dit weten we niet</h2><ul>{a.niet_weten.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
        {a.mogelijkheden.length > 0 && <><h2>Mogelijkheden</h2><ul>{a.mogelijkheden.map((m, i) => <li key={i}><b>{m.naam}.</b> <Tekst t={m.tekst} bundel={bundel} /></li>)}</ul></>}
        <h2>Wat ertegen pleit</h2><p><Tekst t={a.tegenargument} bundel={bundel} /></p>
        <h2>De kleinste proef <Label toon="info">Voorstel</Label></h2><ul><li>Eén verschil: {a.proef.verschil}</li><li>Zo: {a.proef.uitvoering}</li><li>Meet: {a.proef.meten}</li><li>Verwachting: {a.proef.verwachting}</li></ul>
        <div className="ch-knoppen" style={{ marginTop: 16 }}>
            {productId && <Button size="touch" onClick={() => setProef(true)}>Maak hier een proef van</Button>}
            {id && !gezegd && <><Button size="touch" variant="ghost" loading={bezig} onClick={() => zeg('goed')}>Klopt</Button><Button size="touch" variant="ghost" loading={bezig} onClick={() => zeg('fout')}>Klopt niet</Button></>}
        </div>
        {proef && productId && <ProefLade productId={productId} begin={{ titel: a.proef.verschil.slice(0, 80), vraag: bundel.vraag, gelijk_houden: a.proef.uitvoering, beslissing: `Verwachting van de chef: ${a.proef.verwachting}` }} onSluit={() => setProef(false)} />}
    </div></div>;
}

const toonVan = (s: BewijsStuk) => (s.sterkte === 'groen' || s.sterkte === 'officieel' || (s.soort === 'M' && s.bevestigd) ? 'goed' as const : s.sterkte === 'oranje' ? 'let' as const : s.sterkte === 'eigen' ? 'info' as const : 'stil' as const);
export function Bewijs({ bundel, dicht }: { bundel: Bundel; dicht: boolean }) {
    const inhoud = <>
        {bundel.berekeningen.map((t) => <Rij key={t} titel={t} sub="Uitgerekend door de software" rechts={<Label toon="goed">Berekend</Label>} />)}
        {bundel.stukken.map((s) => <div key={s.nr} id={`bewijs-${s.nr}`} className="ch-stuk ch-bewijs"><span className="ch-bron">{s.nr}</span><div><p>{s.tekst}</p><p className="ch-stil">{s.href ? (s.href.startsWith('/') ? <Link href={s.href}>{s.label}</Link> : <a href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>) : s.label}{s.beperking && ` · ${s.beperking}`}</p></div><Label toon={toonVan(s)}>{KENNIS[s.soort]}, {s.soort === 'M' && !s.bevestigd ? 'nog niet bevestigd' : STERKTES[s.sterkte]}</Label></div>)}
        {bundel.stukken.length + bundel.berekeningen.length === 0 && <Leeg titel="Hier heb ik niets over" tekst="Er staat nog niets over dit onderwerp in de kennis of in je dossier." />}
    </>;
    return <>
        {dicht ? <details className="wb-lijst"><summary className="wb-lijst-kop" style={{ cursor: 'pointer' }}>Waar het op rust ({bundel.stukken.length + bundel.berekeningen.length})</summary>{inhoud}</details> : <Lijst kop="Wat er vaststaat">{inhoud}</Lijst>}
        {bundel.blokkades.length > 0 && <Lijst kop="Nog dicht voor verkoop">{bundel.blokkades.map((b) => <Rij key={b} titel={b} />)}</Lijst>}
    </>;
}
