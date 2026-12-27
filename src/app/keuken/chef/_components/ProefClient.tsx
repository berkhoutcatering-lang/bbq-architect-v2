'use client';

import { useState } from 'react';
import { AlertTriangle, Check, Eye } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import SlideOverPanel from '@/components/SlideOverPanel';
import { Label, Leeg, Lijst, Melding, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import type { ProefScherm } from '@/lib/chef/proefscherm';
import { dagKort } from '@/lib/chef/tonen';
import { PROEFSTATUS, SCHALEN, UITSLAGEN, type Uitslag } from '@/lib/chef/types';
import { wachtOordelen } from '@/lib/chef/wachtrij';
import { besluit, haalPresentatie, voorspel, zetProefStatus } from '../actions';
import { GroteVeld, Keuzes, nieuweSleutel, useBewaar, useInvoer, Veld, Vink, WachtMelding } from './deel';
import ProefLade from './ProefLade';

type Lade = null | 'aanpassen' | 'voorspel' | 'onthul' | 'stop' | 'besluit';
const SCHUILNAMEN = ['Eik', 'Beuk', 'Berk', 'Kers', 'Appel', 'Els'];
const DEFECTEN = ['geen', 'droog', 'taai', 'papperig', 'oude smaak', 'te zout', 'flauw', 'zuur', 'vet', 'te veel rook'];
const PROFIEL = ['rook', 'zout', 'zuur', 'zoet', 'vlees', 'mals'];

export default function ProefClient({ s }: { s: ProefScherm }) {
    const { proef: p } = s;
    const [lade, setLade] = useState<Lade>(null);
    const dicht = () => setLade(null);
    const { bewaar, bezig } = useBewaar();
    const toast = useToast();
    /** Onthullen of stoppen laat oordelen vervallen die nog op dit toestel staan. */
    const naVersturen = (stap: Lade) => { const n = wachtOordelen(window.localStorage, p.id); if (n) toast(`Er ${n === 1 ? 'staat nog 1 oordeel' : `staan nog ${n} oordelen`} op dit toestel. Verstuur ${n === 1 ? 'dat' : 'die'} eerst.`, 'error'); else setLade(stap); };
    const eigen = s.voorspellingen.filter((v) => v.wie === 'mathijs');
    const verdeeld = new Set(s.sleutel.map((k) => k.variant_id)).size;
    const klaarOmTeProeven = eigen.length > 0 && s.varianten.length > 1 && verdeeld === s.varianten.length;
    return (
        <Werkblad maat="smal">
            <WerkbladKop titel={p.titel} terug={{ label: s.productNaam, href: `/keuken/chef/product/${p.product_id}?tab=proeven` }} zin={p.vraag}
                acties={<><Label toon="merk">{PROEFSTATUS[p.status]}</Label>{p.is_fictief && <Label toon="info">Oefening</Label>}</>}
                meer={p.status === 'concept' || p.status === 'bezig' ? [...(p.status === 'concept' ? [{ label: 'Aanpassen', onClick: () => setLade('aanpassen') }] : []), { label: 'Stop de proef', onClick: () => naVersturen('stop'), gevaarlijk: true }] : []} />
            <WachtMelding />
            {s.onveilig && <Melding icoon={<AlertTriangle size={16} />}>Niet proeven. {s.onveilig}. Is dit een open melding, sluit die dan eerst af. Is de partij ingetrokken, stop dan de proef.</Melding>}
            {p.status === 'gestopt' && <Melding>Gestopt: {p.status_reden}</Melding>}

            {p.status === 'concept' && (<>
                <Lijst kop="1. Wat verwacht je?" voet="Schrijf dit op vóór je proeft. Daarna gaat het op slot.">
                    <Voorspellingen s={s} />
                    <div className="ch-stuk"><Button size="touch" variant={eigen.length ? 'ghost' : 'brand'} onClick={() => setLade('voorspel')}>{eigen.length ? 'Nog een verwachting' : 'Schrijf je verwachting op'}</Button></div>
                </Lijst>
                <Lijst kop="2. Bakjes met codes">
                    {s.varianten.map((v) => { const codes = s.sleutel.filter((k) => k.variant_id === v.id).map((k) => k.code); return <Rij key={v.id} titel={`${v.letter}. ${v.naam}`} sub={codes.length ? codes.join(', ') : 'Nog geen bakjes'} rechts={v.is_referentie ? <Label>Vergelijken met</Label> : undefined} />; })}
                    <div className="ch-stuk">{s.partijen.length ? <><p className="ch-stil">Verdeel de bakjes bij de partij waar ze uit komen. Wie inpakt kent de codes en proeft dus niet echt blind.</p><div className="ch-knoppen">{s.partijen.slice(-4).reverse().map((r) => <a key={r.id} className="btn btn-ghost btn-touch" href={`/keuken/chef/partij/${r.id}`}>{r.nummer}</a>)}</div></> : <p className="ch-stil">Er is nog geen {p.is_fictief ? 'oefenpartij' : 'partij'} van dit product. Start die eerst.</p>}</div>
                </Lijst>
                <Lijst kop="3. Proeven"><div className="ch-stuk">
                    <p className="ch-stil">{klaarOmTeProeven ? 'Alles staat klaar. Hierna zie je niet meer welke code wat is.' : 'Dit kan als je verwachting er staat en elke variant een bakje heeft.'}</p>
                    <Button size="touch" loading={bezig} disabled={!klaarOmTeProeven || Boolean(s.onveilig)} onClick={() => bewaar(() => zetProefStatus({ id: p.id, status: 'bezig' }), 'Het proeven kan beginnen')}>Begin met proeven</Button>
                </div></Lijst>
            </>)}

            {p.status === 'bezig' && !s.onveilig && (<>
                <Proeven s={s} />
                <Lijst kop="Klaar met proeven?"><div className="ch-stuk"><p className="ch-stil">{s.geproefd.length ? `Geproefd: ${s.geproefd.join(', ')}.` : 'Er is nog niet geproefd.'}</p><Button size="touch" variant="ghost" icon={<Eye size={16} />} onClick={() => naVersturen('onthul')}>Laat zien wat wat was</Button></div></Lijst>
            </>)}

            {s.uitslag && <UitslagBlok s={s} />}
            {p.status === 'onthuld' && <Lijst kop="Besluit"><div className="ch-stuk"><Button size="touch" onClick={() => setLade('besluit')}>Neem een besluit</Button></div></Lijst>}
            {s.besluit && <Lijst kop="Besluit"><Rij titel={UITSLAGEN.find((u) => u.id === s.besluit!.uitkomst)?.naam} sub={`${s.besluit.reden}${s.besluit.volgende ? ` Daarna: ${s.besluit.volgende}` : ''}`} rechts={dagKort(s.besluit.created_at)} /></Lijst>}
            {s.uitslag && s.open > 0 && <p className="ch-stil">Voor verkoop staan nog {s.open} punten open. Een goede score verandert daar niets aan.</p>}

            <Lijst kop="Opzet"><div className="ch-stuk ch-stil">
                <p>Vooral op letten: {p.hoofdmaat}. Cijfers van {SCHALEN[p.schaal].laag} tot en met {SCHALEN[p.schaal].hoog}.</p>
                {p.beslissing && <p>Wat we ermee doen: {p.beslissing}</p>}{p.gelijk_houden && <p>Gelijk houden: {p.gelijk_houden}</p>}{p.stopregel && <p>Stoppen: {p.stopregel}</p>}
            </div></Lijst>

            {lade === 'aanpassen' && <ProefLade productId={p.product_id} proef={p} varianten={s.varianten} onSluit={dicht} />}
            {lade === 'voorspel' && <VoorspelLade s={s} onSluit={dicht} />}
            {lade === 'onthul' && <StatusLade titel="Laat zien wat wat was" tekst="Hierna kan niemand meer proeven in deze proef." knop="Onthul" label="Heeft niet iedereen alles geproefd? Zeg waarom je nu al kijkt." verplicht={false} bezig={bezig} onSluit={dicht} doe={(reden) => bewaar(() => zetProefStatus({ id: p.id, status: 'onthuld', reden }), 'Onthuld')} />}
            {lade === 'stop' && <StatusLade titel="Stop de proef" tekst="Een gestopte proef blijft bewaard, maar geeft geen uitslag." knop="Stop" label="Waarom?" verplicht bezig={bezig} onSluit={dicht} doe={(reden) => bewaar(() => zetProefStatus({ id: p.id, status: 'gestopt', reden }), 'Gestopt')} />}
            {lade === 'besluit' && <BesluitLade s={s} onSluit={dicht} />}
        </Werkblad>
    );
}

function Voorspellingen({ s }: { s: ProefScherm }) {
    return <>{s.voorspellingen.map((v) => <Rij key={v.id} titel={v.verwachting} sub={[v.waarom && `Omdat: ${v.waarom}`, v.weerlegging && `Fout als: ${v.weerlegging}`].filter(Boolean).join(' · ')} rechts={<>{v.zeker_procent !== null && `${v.zeker_procent}%`} {v.wie === 'chef' && <Label toon="info">Chef</Label>}</>} />)}</>;
}

function VoorspelLade({ s, onSluit }: { s: ProefScherm; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [v, zet] = useState({ variant: '', verwachting: '', waarom: '', weerlegging: '' });
    const [zeker, setZeker] = useState<number | null>(null);
    const [nu, setNu] = useState(false);
    return <SlideOverPanel isOpen onClose={onSluit} title="Wat verwacht je?" subtitle="Dit kun je later niet meer veranderen">
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (!nu) { setNu(true); return; } if (await bewaar(() => voorspel({ proef_id: s.proef.id, variant_id: v.variant || null, verwachting: v.verwachting, waarom: v.waarom, weerlegging: v.weerlegging, zeker_procent: zeker }), 'Je verwachting ligt vast')) onSluit(); }}>
            <Keuzes label="Welke wint?" waarde={v.variant} onKies={(variant) => zet({ ...v, variant })} opties={[...s.varianten.map((x) => ({ id: x.id, naam: `${x.letter}. ${x.naam}` })), { id: '', naam: 'Geen verschil' }]} />
            <GroteVeld label="Wat verwacht je precies?" value={v.verwachting} onChange={(e) => zet({ ...v, verwachting: e.target.value })} required />
            <GroteVeld label="Waarom?" value={v.waarom} onChange={(e) => zet({ ...v, waarom: e.target.value })} />
            <Veld breed label="Wanneer had je het fout?" value={v.weerlegging} onChange={(e) => zet({ ...v, weerlegging: e.target.value })} />
            <Keuzes label="Hoe zeker ben je?" waarde={zeker} onKies={setZeker} opties={[50, 60, 70, 80, 90].map((id) => ({ id, naam: `${id}%` }))} />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>{nu ? 'Ja, leg vast' : 'Leg vast'}</Button>{nu && <span className="ch-stil">Klopt het zo? Daarna is het op slot.</span>}</div>
        </form></SlideOverPanel>;
}

type Bakje = { portie_id: string; code: string; volgorde: number };
/** Proeven op één telefoon: om de beurt, onder een schuilnaam, in de volgorde die de server geeft. */
function Proeven({ s }: { s: ProefScherm }) {
    const { invoeren, bezig } = useInvoer();
    const { bewaar, bezig: laden } = useBewaar();
    const [proever, setProever] = useState('');
    const [bakjes, setBakjes] = useState<Bakje[] | null>(null);
    const leeg = { score: null as number | null, defect: '', hap: null as 'ja' | 'nee' | 'twijfel' | null, herkend: false, geen: '', kanNiet: false, profiel: {} as Record<string, number>, vol: false };
    const [v, zet] = useState(leeg);
    const [sleutel, setSleutel] = useState(nieuweSleutel);
    const schaal = SCHALEN[s.proef.schaal];
    const cijfers = Array.from({ length: schaal.hoog - schaal.laag + 1 }, (_, i) => ({ id: schaal.laag + i, naam: String(schaal.laag + i) }));
    async function begin() {
        const uit = await bewaar(() => haalPresentatie({ proef_id: s.proef.id, proever }));
        if (uit) { setBakjes(uit.data.filter((b) => !b.gedaan)); zet(leeg); }
    }
    if (!bakjes) return <Lijst kop="Wie proeft er nu?" voet="Neem tussendoor een slok water. Praat er pas over als iedereen klaar is.">
        <form className="ch-stuk ch-form" onSubmit={(e) => { e.preventDefault(); void begin(); }}>
            <Keuzes label="Schuilnaam" waarde={proever} onKies={setProever} opties={SCHUILNAMEN.map((n) => ({ id: n, naam: s.geproefd.includes(n) ? `${n} ✓` : n }))} />
            <Veld breed label="Of een andere schuilnaam" value={proever} onChange={(e) => setProever(e.target.value)} maxLength={30} />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={laden} disabled={!proever.trim()}>Geef mij de bakjes</Button></div>
        </form></Lijst>;
    const nu = bakjes[0];
    if (!nu) return <Lijst kop={proever}><Leeg icoon={<Check size={20} />} titel="Klaar, dank je" tekst="Geef de telefoon door aan de volgende." actie={<Button size="touch" onClick={() => { setBakjes(null); setProever(''); }}>Volgende proever</Button>} /></Lijst>;
    return <Lijst kop={`${proever}, nog ${bakjes.length} ${bakjes.length === 1 ? 'bakje' : 'bakjes'}`}>
        <form className="ch-stuk ch-form" onSubmit={async (e) => {
            e.preventDefault();
            const ok = await invoeren([{ soort: 'oordeel', wat: `bakje ${nu.code} van ${proever}`, invoer: { proef_id: s.proef.id, portie_id: nu.portie_id, proever, volgorde: nu.volgorde, score: v.kanNiet ? null : v.score, geen_oordeel: v.kanNiet ? v.geen : null, defect: v.defect && v.defect !== 'geen' ? v.defect : null, tweede_hap: v.hap, herkend: v.herkend, profiel: v.vol && Object.keys(v.profiel).length ? v.profiel : null, sleutel } }]);
            setSleutel(nieuweSleutel());
            if (ok) { setBakjes(bakjes.slice(1)); zet({ ...leeg, vol: v.vol }); window.scrollTo({ top: 0 }); }
        }}>
            <div className="ch-breed"><div className="ch-stil" style={{ textAlign: 'center' }}>Pak bakje</div><div className="ch-code">{nu.code}</div></div>
            {!v.kanNiet && <Keuzes score label={`${s.proef.hoofdmaat}: ${schaal.laag} is slecht, ${schaal.hoog} is top`} waarde={v.score} onKies={(score) => zet({ ...v, score })} opties={cijfers} />}
            <Keuzes label="Wat stoort het meest?" waarde={v.defect} onKies={(defect) => zet({ ...v, defect })} opties={DEFECTEN.map((id) => ({ id, naam: id }))} />
            <Keuzes label="Zin in nog een hap?" waarde={v.hap} onKies={(hap) => zet({ ...v, hap })} opties={[{ id: 'ja', naam: 'Ja' }, { id: 'twijfel', naam: 'Twijfel' }, { id: 'nee', naam: 'Nee' }]} />
            <div className="ch-breed ch-knoppen"><Vink label="Ik herken dit bakje" aan={v.herkend} onZet={(herkend) => zet({ ...v, herkend })} /><Vink label="Ik kan dit niet beoordelen" aan={v.kanNiet} onZet={(kanNiet) => zet({ ...v, kanNiet })} /><Vink label="Alles beoordelen" aan={v.vol} onZet={(vol) => zet({ ...v, vol })} /></div>
            {v.kanNiet && <Veld breed label="Waarom niet?" value={v.geen} onChange={(e) => zet({ ...v, geen: e.target.value })} required />}
            {v.vol && PROFIEL.map((k) => <Keuzes key={k} score label={k} waarde={v.profiel[k] ?? null} onKies={(w) => zet({ ...v, profiel: { ...v.profiel, [k]: w } })} opties={cijfers} />)}
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig} disabled={!v.kanNiet && v.score === null}>{bakjes.length > 1 ? 'Volgende bakje' : 'Klaar'}</Button></div>
        </form></Lijst>;
}

function UitslagBlok({ s }: { s: ProefScherm }) {
    const u = s.uitslag!;
    return <>
        <Lijst kop="Uitslag">
            <div className="ch-stuk"><p><b>{u.winnaar ? `${u.winnaar.letter}. ${u.winnaar.naam} werd het vaakst gekozen.` : 'Geen duidelijke winnaar.'}</b> {u.proevers} {u.proevers === 1 ? 'proever' : 'proevers'}, {u.productiedagen} {u.productiedagen === 1 ? 'productiedag' : 'productiedagen'}.</p>
                {s.proef.status_reden && <p className="ch-stil">Eerder onthuld, omdat: {s.proef.status_reden}</p>}
                <div style={{ overflowX: 'auto' }}><table className="ch-tabel"><thead><tr><th>Variant</th><th>Cijfers</th><th className="ch-getal">Gekozen</th><th className="ch-getal">Nog een hap</th></tr></thead><tbody>{u.perVariant.map((v) => <tr key={v.variant.id}><td>{v.variant.letter}. {v.variant.naam}{v.defecten.length > 0 && <div className="ch-stil">{[...new Set(v.defecten)].map((d) => `${d}${v.defecten.filter((x) => x === d).length > 1 ? ` ${v.defecten.filter((x) => x === d).length}×` : ''}`).join(', ')}</div>}<div className="ch-stil">{s.sleutel.filter((k) => k.variant_id === v.variant.id).map((k) => k.code).join(', ')}</div></td><td>{v.scores.length ? v.scores.join(', ') : '—'}</td><td className="ch-getal">{v.voorkeur}×</td><td className="ch-getal">{v.nogEenHap.van ? `${v.nogEenHap.ja} van ${v.nogEenHap.van}` : '—'}</td></tr>)}</tbody></table></div></div>
        </Lijst>
        <Lijst kop="Wat dit wel en niet zegt"><div className="ch-stuk"><ul className="ch-stappen" style={{ listStyle: 'disc' }}>{u.lezen.map((l) => <li key={l}>{l}</li>)}</ul></div></Lijst>
        {u.voorspeld.length > 0 && <Lijst kop="Wat je verwachtte">{u.voorspeld.map(({ v, klopt, telt }) => <Rij key={v.id} titel={v.verwachting} sub={v.waarom ?? undefined} rechts={!telt ? <Label>Telt niet mee</Label> : klopt === null ? <Label>Niet te zeggen</Label> : klopt ? <Label toon="goed">Klopte</Label> : <Label toon="let">Klopte niet</Label>} />)}</Lijst>}
    </>;
}

function StatusLade({ titel, tekst, knop, label, verplicht, bezig, onSluit, doe }: { titel: string; tekst: string; knop: string; label: string; verplicht: boolean; bezig: boolean; onSluit: () => void; doe: (reden: string) => Promise<unknown> }) {
    const [reden, setReden] = useState('');
    return <SlideOverPanel isOpen onClose={onSluit} title={titel} subtitle={tekst}><form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await doe(reden)) onSluit(); }}>
        <GroteVeld label={label} value={reden} onChange={(e) => setReden(e.target.value)} required={verplicht} /><div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>{knop}</Button></div></form></SlideOverPanel>;
}

function BesluitLade({ s, onSluit }: { s: ProefScherm; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [v, zet] = useState({ uitkomst: '' as Uitslag | '', reden: '', volgende: '' });
    return <SlideOverPanel isOpen onClose={onSluit} title="Wat besluit je?" subtitle="Een besluit ligt vast. Later kun je een nieuw besluit nemen.">
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (v.uitkomst && await bewaar(() => besluit({ product_id: s.proef.product_id, proef_id: s.proef.id, uitkomst: v.uitkomst as Uitslag, reden: v.reden, volgende: v.volgende }), 'Besluit vastgelegd')) onSluit(); }}>
            <Keuzes label="Besluit" waarde={v.uitkomst} onKies={(uitkomst) => zet({ ...v, uitkomst })} opties={UITSLAGEN} />
            <GroteVeld label="Waarom?" value={v.reden} onChange={(e) => zet({ ...v, reden: e.target.value })} required />
            <GroteVeld label="Wat verandert dit aan de volgende proef?" value={v.volgende} onChange={(e) => zet({ ...v, volgende: e.target.value })} />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig} disabled={!v.uitkomst}>Leg vast</Button></div>
        </form></SlideOverPanel>;
}
