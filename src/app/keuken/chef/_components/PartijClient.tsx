'use client';

import { useState } from 'react';
import { AlertTriangle, Ban, Check, Printer } from 'lucide-react';
import Button from '@/components/Button';
import SlideOverPanel from '@/components/SlideOverPanel';
import { Label, Leeg, Lijst, Melding, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { geldig, geraakt, ouders, runCijfers } from '@/lib/chef/dossier';
import type { ChefData } from '@/lib/chef/laden';
import { dagKort, euro, gram, mist, toon } from '@/lib/chef/tonen';
import { MOMENTEN, type Afwijking, type Meting, type Moment, type Portie, type Run } from '@/lib/chef/types';
import type { Wachtend } from '@/lib/chef/wachtrij';
import { bewaarAfstamming, bewaarMeting, maakPorties, werkAfwijkingBij, zetBestemming, zetRunStatus, type MetingInvoer } from '../actions';
import { GroteVeld, Keuzes, KiesVeld, nieuweSleutel, Uitvouw, useBewaar, useInvoer, useKlok, Veld, Vink, WachtMelding } from './deel';
import WeegVeld, { alsInvoer, legeWeging, type Weging } from './WeegVeld';

type Lade = null | 'verdelen' | 'mis' | 'intrekken' | 'eruit' | 'bestemming' | { portie: Portie } | { verbeter: Meting } | { afwijking: Afwijking };

const toonMeting = (m: Meting) => (m.grootheid === 'gewicht' ? (m.netto_gram !== null ? gram(m.netto_gram) : `${gram(m.waarde)} met bak`) : m.grootheid === 'temperatuur' ? `${m.waarde.toLocaleString('nl-NL')} °C` : m.grootheid === 'bedrag' ? euro(m.waarde) : m.waarde.toLocaleString('nl-NL'));

export default function PartijClient({ run, data }: { run: Run; data: ChefData }) {
    const [lade, setLade] = useState<Lade>(null);
    const dicht = () => setLade(null);
    const { bewaar, bezig } = useBewaar();
    const versie = data.versies.find((v) => v.id === run.versie_id)!;
    const product = data.producten.find((p) => p.id === versie.product_id)!;
    const alle = data.metingen.filter((m) => m.run_id === run.id);
    const nu = geldig(alle);
    const porties = data.porties.filter((p) => p.run_id === run.id).sort((a, b) => a.volgnummer - b.volgnummer);
    const blind = data.verborgen[run.id] ?? 0;
    const c = runCijfers(alle, porties.length + blind);
    const afwijkingen = data.afwijkingen.filter((a) => a.run_id === run.id);
    const weg = run.status === 'ingetrokken';
    const verder = geraakt(run.id, data.runs, data.porties, data.afstamming);
    const komtUit = ouders(run.id, data.runs, data.porties, data.afstamming);
    const kinderen = verder.runs.filter((r) => r.id !== run.id);
    const heeft = (m: Moment) => nu.some((x) => x.moment === m && !x.portie_id);
    const onveilig = afwijkingen.some((a) => a.veiligheid && !a.afgesloten_at);
    const meting = { run, metingen: nu, weg, opVerbeter: (m: Meting) => setLade({ verbeter: m }) };

    return (
        <Werkblad maat="smal">
            <WerkbladKop titel={run.nummer} terug={{ label: product.naam, href: `/keuken/chef/product/${product.id}?tab=partijen` }}
                zin={[dagKort(run.dag), `versie ${versie.nummer}`, run.apparaat, run.stand].filter(Boolean).join(' · ')}
                acties={run.is_fictief ? <Label toon="info">Oefening</Label> : weg ? <Label toon="fout">Ingetrokken</Label> : run.status === 'klaar' ? <Label toon="goed">Klaar</Label> : undefined}
                meer={[...(porties.length ? [{ label: 'Codes printen', icon: <Printer size={15} />, href: `/keuken/chef/product/${product.id}/kaart?soort=porties&partij=${run.id}` }] : []), ...(weg ? [] : [{ label: 'Trek partij in', icon: <Ban size={15} />, onClick: () => setLade('intrekken'), gevaarlijk: true }])]} />
            <WachtMelding />
            {weg && <Melding icoon={<Ban size={16} />}>Ingetrokken: {run.ingetrokken_reden}. Hieronder staat alles wat ermee gemaakt is.</Melding>}
            {onveilig && <Melding icoon={<AlertTriangle size={16} />}>Mogelijk onveilig. Niet proeven en niet verkopen. Houd het apart tot jij het afsluit.</Melding>}

            {weg && <Geraakt runs={verder.runs} porties={verder.porties} />}

            <Lijst kop="1. Rauw en gaar">
                <div className="ch-stuk"><Metingen {...meting} momenten={['rauw_in', 'gaar', 'jus']} hoofd /></div>
                <div className="ch-stuk ch-stil">Gaaropbrengst: <b>{toon(c.gaar)}</b> van het rauwe gewicht. {mist(c.gaar)}{c.onverklaard.waarde !== null && ` Weg zonder dat je weet waarheen: ${toon(c.onverklaard)} (verdampt, geplakt of gemorst).`}{c.gewicht('jus') !== null && c.gaar.waarde !== null && c.onverklaard.waarde === null && ' Er komt meer uit dan erin ging. Kijk de wegingen na.'}</div>
                <Uitvouw titel="Meer wegen: ingekocht, kern, jus terug, saus, snijrest"><Metingen {...meting} momenten={['ingekocht', 'kern', 'jus_terug', 'saus_erbij', 'snijrest']} /></Uitvouw>
            </Lijst>

            <Lijst kop="2. Bakjes" rechts={porties.length + blind ? `${porties.length + blind}` : undefined}>
                {blind > 0 && <div className="ch-stuk ch-stil">{blind} {blind === 1 ? 'bakje zit' : 'bakjes zitten'} in een proef die nu loopt. Welke codes dat zijn, zie je na het onthullen. Trek je de partij in, dan zie je ze meteen.</div>}
                {porties.length === 0 && blind > 0 ? null : porties.length === 0 ? <Leeg titel="Nog niet verdeeld" tekst="De codes maakt de app. Ze zeggen niets over wat erin zit." actie={weg || onveilig ? undefined : <Button size="touch" onClick={() => setLade('verdelen')}>Verdeel over bakjes</Button>} />
                    : <div className="ch-stuk">
                        <p className="ch-stil">Tik op een code om te wegen.</p>
                        <div className="ch-codes">{porties.map((p) => {
                            const aantal = nu.filter((m) => m.portie_id === p.id).length;
                            return <button key={p.id} type="button" className="ch-keuze" onClick={() => setLade({ portie: p })}>{p.code}<small>{p.bestemming ?? (aantal ? `${aantal}× gewogen` : 'nog niets')}</small></button>;
                        })}</div>
                        <div className="ch-knoppen" style={{ marginTop: 14 }}>{!weg && !onveilig && <Button variant="ghost" size="touch" onClick={() => setLade('verdelen')}>Meer bakjes</Button>}<Button variant="ghost" size="touch" onClick={() => setLade('bestemming')}>Waar gingen ze heen?</Button></div>
                    </div>}
                {c.opwarmen.length > 0 && <div className="ch-stuk"><table className="ch-tabel"><thead><tr><th>Bakje</th><th className="ch-getal">Verlies</th><th className="ch-getal">Los vocht</th></tr></thead><tbody>{c.opwarmen.map((o) => <tr key={o.portieId}><td>{porties.find((p) => p.id === o.portieId)?.code}</td><td className="ch-getal">{toon(o.verlies)}</td><td className="ch-getal">{toon(o.vrijVocht)}</td></tr>)}</tbody></table><p className="ch-stil" style={{ marginTop: 8 }}>Dit zijn gewichten. Of het sappig is, zegt alleen proeven.</p></div>}
            </Lijst>

            <Lijst kop="3. Er ging iets mis">
                {afwijkingen.map((a) => <Rij key={a.id} titel={a.wat} sub={`${a.fase} · ${dagKort(a.created_at)}${a.sluiting ? ` · ${a.sluiting}` : ''}`} onClick={() => setLade({ afwijking: a })} rechts={a.afgesloten_at ? <Label toon="goed">Opgelost</Label> : <Label toon={a.blokkeert ? 'fout' : 'let'}>{a.veiligheid ? 'Mogelijk onveilig' : a.blokkeert ? 'Houdt tegen' : 'Open'}</Label>} />)}
                <div className="ch-stuk"><Button variant="ghost" size="touch" icon={<AlertTriangle size={16} />} onClick={() => setLade('mis')}>Meld iets</Button></div>
            </Lijst>

            <Lijst kop="Kosten" voet="Alles zonder btw.">
                <div className="ch-stuk"><p>{c.kosten.perVerkoopbaarCenten.waarde !== null ? `${euro(c.kosten.perVerkoopbaarCenten.waarde)} per verkoopbaar bakje, ${euro(c.kosten.perGemaaktCenten.waarde)} per gemaakt bakje.` : `Per bakje: nog niet te zeggen. Bekend is ${euro(c.kosten.bekendCenten)}. ${mist(c.kosten.perVerkoopbaarCenten)}`}</p></div>
                <Uitvouw titel="Kosten invullen"><Metingen {...meting} momenten={['grondstof', 'arbeid', 'energie', 'verpakking_stuk', 'gemaakt', 'afgekeurd']} /></Uitvouw>
            </Lijst>

            <Lijst kop="Waar komt het vandaan, waar ging het heen">
                {run.grondstof_partij && <Rij titel={`Slager: ${run.grondstof_partij}`} sub="Partij van de grondstof" />}
                {komtUit.map((o) => <Rij key={o.run.id} titel={o.run.nummer} sub={`Hier zit ${gram(o.gram)} van in`} href={`/keuken/chef/partij/${o.run.id}`} />)}
                {!weg && kinderen.map((k) => <Rij key={k.id} titel={k.nummer} sub="Gemaakt met deze partij" href={`/keuken/chef/partij/${k.id}`} />)}
                {!weg && <div className="ch-stuk"><Button variant="ghost" size="touch" onClick={() => setLade('eruit')}>Er zit iets van een andere partij in</Button></div>}
            </Lijst>

            <Lijst kop="Afronden">
                <div className="ch-stuk">
                    {c.invoerSeconden !== null && <p className="ch-stil">Invullen kostte je tot nu toe {c.invoerSeconden} seconden. Doel: hooguit 90.</p>}
                    {run.status === 'bezig' && <Button size="touch" icon={<Check size={16} />} loading={bezig} disabled={!heeft('rauw_in') || !heeft('gaar')} onClick={() => bewaar(() => zetRunStatus({ id: run.id, status: 'klaar' }), 'Partij is klaar')}>Partij is klaar</Button>}
                    {run.status === 'bezig' && (!heeft('rauw_in') || !heeft('gaar')) && <p className="ch-stil" style={{ marginTop: 8 }}>Dit kan als rauw en gaar gewogen zijn.</p>}
                </div>
            </Lijst>
            {alle.length > 0 && <div className="wb-lijst"><Uitvouw titel="Alle wegingen, ook de verbeterde"><table className="ch-tabel"><tbody>{alle.map((m) => <tr key={m.id}><td>{MOMENTEN[m.moment].naam}{m.portie_id && ` · ${porties.find((p) => p.id === m.portie_id)?.code}`}{!nu.includes(m) && <div className="ch-stil">Later verbeterd</div>}{m.reden && <div className="ch-stil">Verbeterd: {m.reden}</div>}</td><td className="ch-getal">{toonMeting(m)}</td><td className="ch-stil">{new Date(m.gemeten_at).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' })}</td></tr>)}</tbody></table></Uitvouw></div>}

            {lade === 'verdelen' && <VerdeelLade run={run} data={data} productId={product.id} onSluit={dicht} />}
            {lade === 'mis' && <MisLade run={run} porties={porties} onSluit={dicht} />}
            {lade === 'intrekken' && <IntrekLade run={run} blind={verder.runs.reduce((s, r) => s + (data.verborgen[r.id] ?? 0), 0)} porties={verder.porties} runs={verder.runs} onSluit={dicht} />}
            {lade === 'eruit' && <HerkomstLade run={run} data={data} onSluit={dicht} />}
            {lade === 'bestemming' && <BestemmingLade porties={porties.filter((p) => !p.bestemming)} onSluit={dicht} />}
            {lade && typeof lade === 'object' && 'portie' in lade && <SlideOverPanel isOpen onClose={dicht} title={`Bakje ${lade.portie.code}`} subtitle="Zelfde bak, zelfde manier van uitlekken">
                <Metingen {...meting} metingen={nu} portie={lade.portie} momenten={['vullen', 'voor_opwarmen', 'na_opwarmen', 'uitgelekt']} hoofd /></SlideOverPanel>}
            {lade && typeof lade === 'object' && 'verbeter' in lade && <VerbeterLade meting={lade.verbeter} onSluit={dicht} />}
            {lade && typeof lade === 'object' && 'afwijking' in lade && <AfwijkingLade afwijking={lade.afwijking} onSluit={dicht} />}
        </Werkblad>
    );
}

export function Geraakt({ runs, porties }: { runs: Run[]; porties: Portie[] }) {
    return <Lijst kop={`Geraakt: ${runs.length} ${runs.length === 1 ? 'partij' : 'partijen'}, ${porties.length} bakjes`} voet="Bakjes zonder bestemming zijn niet vastgelegd. Zoek die zelf op.">
        {runs.map((r) => {
            const van = porties.filter((p) => p.run_id === r.id);
            const waar = new Map<string, string[]>();
            for (const p of van) waar.set(p.bestemming ?? 'bestemming onbekend', [...(waar.get(p.bestemming ?? 'bestemming onbekend') ?? []), p.code]);
            return <Rij key={r.id} titel={r.nummer} href={`/keuken/chef/partij/${r.id}`} sub={van.length ? [...waar].map(([w, codes]) => `${w}: ${codes.join(', ')}`).join(' · ') : 'Geen bakjes'} />;
        })}
    </Lijst>;
}

/** Invullen wat nog niet gemeten is, met één knop. Wat er al staat verbeter je apart, met een reden. */
function Metingen({ run, metingen, momenten, portie, weg, hoofd, opVerbeter }: { run: Run; metingen: Meting[]; momenten: Moment[]; portie?: Portie; weg: boolean; hoofd?: boolean; opVerbeter: (m: Meting) => void }) {
    const { invoeren, bezig } = useInvoer();
    const klok = useKlok();
    const [v, zet] = useState<Partial<Record<Moment, Weging>>>({});
    const [verstuurd, setVerstuurd] = useState<Moment[]>([]);
    const [sleutels, setSleutels] = useState<Partial<Record<Moment, string>>>({});
    const staat = (m: Moment) => metingen.filter((x) => x.moment === m && (x.portie_id ?? null) === (portie?.id ?? null));
    const open = weg ? [] : momenten.filter((m) => (m === 'kern' || staat(m).length === 0) && !verstuurd.includes(m));
    const vol = open.filter((m) => v[m]?.waarde.trim());
    async function bewaar() {
        const tijd = klok.stop(), at = new Date().toISOString();
        const s = { ...sleutels };
        vol.forEach((m) => { s[m] ??= nieuweSleutel(); });
        setSleutels(s);
        const items: Wachtend[] = vol.map((m, i) => {
            const g = MOMENTEN[m].grootheid, w = v[m]!;
            const invoer: MetingInvoer = { run_id: run.id, portie_id: portie?.id ?? null, moment: m, ...(g === 'gewicht' ? alsInvoer(w) : { waarde: w.waarde, eenheid: g === 'temperatuur' ? 'C' as const : g === 'aantal' ? 'stuks' as const : 'euro' as const }), seconden: i === 0 ? tijd : null, gemeten_at: at, sleutel: s[m]! };
            return { soort: 'meting', wat: `${MOMENTEN[m].naam} ${w.waarde}${portie ? ` (bakje ${portie.code})` : ''}`, invoer };
        });
        const goed = await invoeren(items);
        setSleutels({});
        if (!goed) return;
        zet({}); setVerstuurd([...verstuurd, ...vol.filter((m) => m !== 'kern')]);
    }
    return (
        <form className="ch-form" onFocus={klok.raak} onSubmit={(e) => { e.preventDefault(); void bewaar(); }}>
            {momenten.flatMap((m) => staat(m).map((x) => <div key={x.id} className="ch-gemeten ch-breed"><span>{MOMENTEN[m].naam}</span><span><b>{toonMeting(x)}</b>{!weg && <> <Button type="button" size="sm" variant="ghost" onClick={() => opVerbeter(x)}>Verbeter</Button></>}</span></div>))}
            {open.map((m) => MOMENTEN[m].grootheid === 'gewicht'
                ? <WeegVeld key={m} label={MOMENTEN[m].naam} hulp={MOMENTEN[m].uitleg} waarde={v[m] ?? legeWeging(Boolean(portie))} onZet={(w) => zet({ ...v, [m]: w })} />
                : <Veld key={m} label={`${MOMENTEN[m].naam}${MOMENTEN[m].grootheid === 'temperatuur' ? ' (°C)' : MOMENTEN[m].grootheid === 'bedrag' ? ' (€)' : ''}`} hulp={MOMENTEN[m].uitleg} inputMode={MOMENTEN[m].grootheid === 'temperatuur' ? 'text' : 'decimal'} value={v[m]?.waarde ?? ''} onChange={(e) => zet({ ...v, [m]: { ...legeWeging(), waarde: e.target.value } })} />)}
            {open.length > 0 && <div className="ch-knoppen"><Button size="touch" variant={hoofd ? 'brand' : 'ghost'} type="submit" loading={bezig} disabled={vol.length === 0}>Bewaar</Button></div>}
        </form>
    );
}

function VerbeterLade({ meting: m, onSluit }: { meting: Meting; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [sleutel] = useState(nieuweSleutel);
    const [w, setW] = useState<Weging>({ waarde: '', eenheid: m.eenheid === 'kg' ? 'kg' : 'g', bak: m.bruto_netto === 'bruto', tarra: m.tarra_gram ? String(m.tarra_gram).replace('.', ',') : '' });
    const [reden, setReden] = useState('');
    return <SlideOverPanel isOpen onClose={onSluit} title={`${MOMENTEN[m.moment].naam} verbeteren`} subtitle={`Er staat nu ${toonMeting(m)}. Die waarde blijft bewaard.`}>
        <form className="ch-form" onSubmit={async (e) => {
            e.preventDefault();
            const deel = m.grootheid === 'gewicht' ? alsInvoer(w) : { waarde: w.waarde, eenheid: m.grootheid === 'temperatuur' ? 'C' as const : m.grootheid === 'aantal' ? 'stuks' as const : 'euro' as const };
            if (await bewaar(() => bewaarMeting({ run_id: m.run_id, portie_id: m.portie_id, moment: m.moment, ...deel, herstelt_id: m.id, reden, sleutel }), 'Verbeterd')) onSluit();
        }}>
            {m.grootheid === 'gewicht' ? <WeegVeld label="Het goede gewicht" waarde={w} onZet={setW} /> : <Veld breed label="De goede waarde" inputMode={m.grootheid === 'temperatuur' ? 'text' : 'decimal'} value={w.waarde} onChange={(e) => setW({ ...w, waarde: e.target.value })} required />}
            <Veld breed label="Wat klopte er niet?" value={reden} onChange={(e) => setReden(e.target.value)} required />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Bewaar</Button></div>
        </form></SlideOverPanel>;
}

function VerdeelLade({ run, data, productId, onSluit }: { run: Run; data: ChefData; productId: string; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [sleutel] = useState(nieuweSleutel);
    const proeven = data.proeven.filter((p) => p.product_id === productId && p.status === 'concept' && p.is_fictief === run.is_fictief);
    const [proef, setProef] = useState(proeven[0]?.id ?? '');
    const varianten = data.varianten.filter((v) => v.proef_id === proef).sort((a, b) => a.letter.localeCompare(b.letter));
    const [aantal, setAantal] = useState<Record<string, string>>({});
    const rijen = proef ? varianten.map((v) => ({ id: v.id, naam: `${v.letter}. ${v.naam}` })) : [{ id: '', naam: 'Aantal bakjes' }];
    return <SlideOverPanel isOpen onClose={onSluit} title="Verdeel over bakjes" subtitle="Je krijgt per bakje een willekeurige code">
        <form className="ch-form" onSubmit={async (e) => {
            e.preventDefault();
            const verdeling = rijen.filter((r) => aantal[r.id]?.trim()).map((r) => ({ variant_id: r.id || null, aantal: Number(aantal[r.id]) }));
            if (await bewaar(() => maakPorties({ run_id: run.id, proef_id: proef || null, verdeling, sleutel }), 'De codes zijn gemaakt')) onSluit();
        }}>
            {proeven.length > 0 && <KiesVeld breed label="Voor welke proef?" value={proef} onChange={(e) => { setProef(e.target.value); setAantal({}); }}><option value="">Geen proef</option>{proeven.map((p) => <option key={p.id} value={p.id}>{p.titel}</option>)}</KiesVeld>}
            {rijen.map((r) => <Veld key={r.id} breed label={r.naam} inputMode="numeric" value={aantal[r.id] ?? ''} onChange={(e) => setAantal({ ...aantal, [r.id]: e.target.value.replace(/\D/g, '') })} />)}
            {proef && <p className="ch-stil ch-breed">Welke code bij welke variant hoort, zie je bij de proef zolang je inpakt. Zodra het proeven begint gaat dat dicht. Komt een variant uit een andere partij? Verdeel daar dan die bakjes.</p>}
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig} disabled={!rijen.some((r) => aantal[r.id]?.trim())}>Maak codes</Button></div>
        </form></SlideOverPanel>;
}

function MisLade({ run, porties, onSluit }: { run: Run; porties: Portie[]; onSluit: () => void }) {
    const { invoeren, bezig } = useInvoer();
    const [sleutel] = useState(nieuweSleutel);
    const [v, zet] = useState({ fase: 'garen', wat: '', verwacht: '', portie: '', groot: false, onveilig: false, blokkeert: false });
    return <SlideOverPanel isOpen onClose={onSluit} title="Er ging iets mis">
        <form className="ch-form" onSubmit={async (e) => {
            e.preventDefault();
            if (await invoeren([{ soort: 'afwijking', wat: v.wat.slice(0, 60), invoer: { run_id: run.id, portie_id: v.portie || null, fase: v.fase, wat: v.wat, verwacht: v.verwacht, ernst: v.groot || v.onveilig ? 'groot' : 'klein', veiligheid: v.onveilig, blokkeert: v.blokkeert || v.onveilig, sleutel } }])) onSluit();
        }}>
            <GroteVeld label="Wat zag, rook of mat je?" value={v.wat} onChange={(e) => zet({ ...v, wat: e.target.value })} required autoFocus />
            <Keuzes label="Wanneer?" waarde={v.fase} onKies={(fase) => zet({ ...v, fase })} opties={['voorbereiden', 'garen', 'verdelen', 'bewaren', 'opwarmen', 'proeven'].map((id) => ({ id, naam: id }))} />
            <div className="ch-breed ch-knoppen"><Vink label="Kan onveilig zijn" aan={v.onveilig} onZet={(onveilig) => zet({ ...v, onveilig })} /><Vink label="Houd deze partij tegen" aan={v.blokkeert || v.onveilig} onZet={(blokkeert) => zet({ ...v, blokkeert })} /><Vink label="Grote fout" aan={v.groot || v.onveilig} onZet={(groot) => zet({ ...v, groot })} /></div>
            {v.onveilig && <div className="ch-breed"><Melding icoon={<AlertTriangle size={16} />}>Niet proeven. Zet het apart en schrijf erop dat het dicht staat. De noodkaart zegt wat je daarna doet.</Melding></div>}
            <Veld breed label="Wat had je verwacht?" value={v.verwacht} onChange={(e) => zet({ ...v, verwacht: e.target.value })} />
            {porties.length > 0 && <KiesVeld breed label="Eén bakje of alles?" value={v.portie} onChange={(e) => zet({ ...v, portie: e.target.value })}><option value="">De hele partij</option>{porties.map((p) => <option key={p.id} value={p.id}>Bakje {p.code}</option>)}</KiesVeld>}
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Meld</Button></div>
        </form></SlideOverPanel>;
}

function AfwijkingLade({ afwijking: a, onSluit }: { afwijking: Afwijking; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [oorzaken, setOorzaken] = useState(a.oorzaken.length ? a.oorzaken.map((o) => ({ oorzaak: o.oorzaak, voor: o.voor ?? '', tegen: o.tegen ?? '' })) : [{ oorzaak: '', voor: '', tegen: '' }]);
    const [maatregel, setMaatregel] = useState(a.maatregel ?? '');
    const [sluiting, setSluiting] = useState('');
    const zetO = (i: number, k: 'oorzaak' | 'voor' | 'tegen', w: string) => setOorzaken(oorzaken.map((o, j) => (j === i ? { ...o, [k]: w } : o)));
    if (a.afgesloten_at) return <SlideOverPanel isOpen onClose={onSluit} title={a.wat} subtitle={`Opgelost op ${dagKort(a.afgesloten_at)}`}>
        {a.oorzaken.map((o, i) => <p key={i}>Mogelijke oorzaak: {o.oorzaak}. {o.voor && `Pleit ervoor: ${o.voor}. `}{o.tegen && `Pleit ertegen: ${o.tegen}.`}</p>)}<p>Gedaan: {a.maatregel}</p><p>Afgesloten omdat: {a.sluiting}</p></SlideOverPanel>;
    const stuur = (sluiten: boolean) => bewaar(() => werkAfwijkingBij({ id: a.id, oorzaken: oorzaken.filter((o) => o.oorzaak.trim()), maatregel, sluiting, sluiten }), sluiten ? 'Afgesloten' : 'Bewaard').then((u) => u && onSluit());
    return <SlideOverPanel isOpen onClose={onSluit} title={a.wat} subtitle={a.verwacht ? `Verwacht: ${a.verwacht}` : a.fase}>
        <form className="ch-form" onSubmit={(e) => { e.preventDefault(); void stuur(false); }}>
            {oorzaken.map((o, i) => <div key={i} className="ch-form ch-breed"><Veld breed label={`Mogelijke oorzaak ${i + 1}`} value={o.oorzaak} onChange={(e) => zetO(i, 'oorzaak', e.target.value)} /><Veld label="Wat pleit ervoor?" value={o.voor} onChange={(e) => zetO(i, 'voor', e.target.value)} /><Veld label="Wat pleit ertegen?" value={o.tegen} onChange={(e) => zetO(i, 'tegen', e.target.value)} /></div>)}
            {oorzaken.length < 6 && <div className="ch-breed"><Button type="button" size="sm" variant="ghost" onClick={() => setOorzaken([...oorzaken, { oorzaak: '', voor: '', tegen: '' }])}>Nog een oorzaak</Button></div>}
            <GroteVeld label="Wat heb je gedaan?" value={maatregel} onChange={(e) => setMaatregel(e.target.value)} />
            <GroteVeld label="Waarom is het opgelost?" hulp="Alleen invullen als je het wilt afsluiten." value={sluiting} onChange={(e) => setSluiting(e.target.value)} />
            <div className="ch-knoppen"><Button size="touch" variant="ghost" type="submit" loading={bezig}>Bewaar</Button><Button size="touch" type="button" loading={bezig} disabled={!sluiting.trim() || !maatregel.trim()} onClick={() => stuur(true)}>Sluit af</Button></div>
        </form></SlideOverPanel>;
}

function IntrekLade({ run, runs, porties, blind, onSluit }: { run: Run; blind: number; runs: Run[]; porties: Portie[]; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [reden, setReden] = useState('');
    return <SlideOverPanel isOpen onClose={onSluit} title={`${run.nummer} intrekken`} subtitle="Dit kun je niet terugdraaien">
        <Geraakt runs={runs} porties={porties} />
        {blind > 0 && <p className="ch-stil">Er {blind === 1 ? 'zit nog 1 bakje' : `zitten nog ${blind} bakjes`} in een lopende proef. Die stopt hiermee, en dan zie je ook welke codes dat zijn.</p>}
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await bewaar(() => zetRunStatus({ id: run.id, status: 'ingetrokken', reden }), 'Partij ingetrokken')) onSluit(); }}>
            <GroteVeld label="Waarom?" value={reden} onChange={(e) => setReden(e.target.value)} required />
            <p className="ch-stil ch-breed">Dit haalt niets uit de kassa of de webshop. Haal de bakjes zelf weg.</p>
            <div className="ch-knoppen"><Button size="touch" variant="red" type="submit" loading={bezig}>Trek in</Button></div>
        </form></SlideOverPanel>;
}

function BestemmingLade({ porties, onSluit }: { porties: Portie[]; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [kies, setKies] = useState<string[]>([]);
    const [waar, setWaar] = useState('');
    return <SlideOverPanel isOpen onClose={onSluit} title="Waar gingen ze heen?">
        {porties.length === 0 ? <Leeg titel="Alle bakjes hebben een bestemming" /> : <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await bewaar(() => zetBestemming({ portie_ids: kies, bestemming: waar }), 'Vastgelegd')) onSluit(); }}>
            <div className="ch-breed ch-codes">{porties.map((p) => <button key={p.id} type="button" className="ch-keuze" aria-pressed={kies.includes(p.id)} onClick={() => setKies(kies.includes(p.id) ? kies.filter((x) => x !== p.id) : [...kies, p.id])}>{p.code}</button>)}</div>
            <div className="ch-breed"><Button type="button" size="sm" variant="ghost" onClick={() => setKies(porties.map((p) => p.id))}>Alles</Button></div>
            <Keuzes label="Snel kiezen" waarde={waar} onKies={setWaar} opties={['geproefd', 'vriezer', 'weggegooid', 'teruggehouden'].map((id) => ({ id, naam: id }))} />
            <Veld breed label="Of schrijf het op" value={waar} onChange={(e) => setWaar(e.target.value)} required />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig} disabled={!kies.length}>Leg vast</Button></div>
        </form>}</SlideOverPanel>;
}

function HerkomstLade({ run, data, onSluit }: { run: Run; data: ChefData; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [sleutel] = useState(nieuweSleutel);
    const [v, zet] = useState({ van: '', gram: '' });
    const kan = data.runs.filter((r) => r.id !== run.id && r.is_fictief === run.is_fictief && r.status !== 'ingetrokken').reverse();
    return <SlideOverPanel isOpen onClose={onSluit} title="Uit een andere partij">
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await bewaar(() => bewaarAfstamming({ van_run_id: v.van, naar_run_id: run.id, gram: v.gram, sleutel }), 'Vastgelegd')) onSluit(); }}>
            <KiesVeld breed label="Welke partij?" value={v.van} onChange={(e) => zet({ ...v, van: e.target.value })} required><option value="">Kies</option>{kan.map((r) => <option key={r.id} value={r.id}>{r.nummer}</option>)}</KiesVeld>
            <Veld breed label="Hoeveel gram ging erin?" inputMode="decimal" value={v.gram} onChange={(e) => zet({ ...v, gram: e.target.value })} required />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Leg vast</Button></div>
        </form></SlideOverPanel>;
}
