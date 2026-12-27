'use client';

import { useState } from 'react';
import { Lock, Pencil, Plus } from 'lucide-react';
import Button from '@/components/Button';
import SlideOverPanel from '@/components/SlideOverPanel';
import { Label, Leeg, Lijst, Melding, Rij, Tabs, Tafel, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { blokkades, eigenOpbrengst, runCijfers, standenNu, versieVerschil, versieZout, volgendeStap, type Blokkade } from '@/lib/chef/dossier';
import type { ChefData } from '@/lib/chef/laden';
import { SCHAALREGELS } from '@/lib/chef/rekenen';
import { dagKort, gram, mist, toon } from '@/lib/chef/tonen';
import { CONTROLES, KENNIS, ONDERDELEN, ONTBREEKT, PROEFSTATUS, STANDEN, STERKTES, UITSLAGEN, type Bewering, type ControleSoort, type Onderdeel, type PassageMetBron, type Product, type Versie, type Versieregel } from '@/lib/chef/types';
import { bewaarRegel, bewaarVersie, legVersieVast, nieuweVersie, wisRegel, zetControle, zetStand } from '../actions';
import { vanProduct } from './ChefOverzicht';
import { GroteVeld, KiesVeld, Keuzes, TERUG, useBewaar, Veld, Vink, WachtMelding } from './deel';
import ProductLade, { type Keuze } from './ProductLade';
import ProefLade from './ProefLade';
import StartLade from './StartLade';
import VraagBlok from './VraagBlok';

type Tab = 'stand' | 'recept' | 'partijen' | 'proeven';
type Lade = null | 'product' | 'start' | 'proef' | 'nulmeting' | 'versie' | { stand: Onderdeel } | { controle: ControleSoort } | { regel: Versieregel | null } | { tekst: Versie };

export default function ProductClient({ product, data, componenten, gerechten, materieel, beweringen, passages, startTab }: {
    product: Product; data: ChefData; componenten: Keuze[]; gerechten: Keuze[]; materieel: Keuze[]; beweringen: Bewering[]; passages: PassageMetBron[]; startTab?: string;
}) {
    const [tab, setTab] = useState<Tab>(() => (['recept', 'partijen', 'proeven'] as Tab[]).find((t) => t === startTab) ?? 'stand');
    const [lade, setLade] = useState<Lade>(null);
    const dicht = () => setLade(null);
    const { bewaar, bezig } = useBewaar();
    const d = vanProduct(data, product.id);
    const vast = d.versies.find((v) => v.status === 'vastgelegd') ?? null;
    const concept = d.versies.find((v) => v.status === 'concept') ?? null;
    const open: Blokkade[] = vast ? blokkades(vast, data.regels, data.controles, data.afwijkingen, data.runs) : [];
    const standen = standenNu(data.standen.filter((s) => s.product_id === product.id));
    const eigen = eigenOpbrengst(d.runs, d.metingen);
    const regelsVan = (v: Versie) => data.regels.filter((r) => r.versie_id === v.id).sort((a, b) => a.volgorde - b.volgorde);
    const p = `/keuken/chef/product/${product.id}`;
    const buren = [product.gerecht_id && { naam: gerechten.find((g) => g.id === product.gerecht_id)?.naam, href: `/gerechten/${product.gerecht_id}` }, product.component_id && { naam: componenten.find((c) => c.id === String(product.component_id))?.naam, href: '/gerechten/componenten' }].filter((b): b is { naam: string; href: string } => Boolean(b && b.naam));

    return (
        <Werkblad>
            <WerkbladKop titel={product.naam} terug={TERUG} zin={product.belofte ?? undefined}
                actie={vast ? <Button size="touch" onClick={() => setLade('start')}>Start partij</Button> : undefined}
                meer={[
                    { label: 'Product aanpassen', icon: <Pencil size={15} />, onClick: () => setLade('product') },
                    ...(vast ? [{ label: 'Keukenkaart', href: `${p}/kaart?soort=keuken` }, { label: 'Klantkaart', href: `${p}/kaart?soort=klant` }, { label: 'Cijfers', href: `${p}/kaart?soort=cijfers` }] : []),
                    { label: 'Alles downloaden', href: `${p}/export` },
                ]} />
            <WachtMelding />
            <Tafel taken={[volgendeStap({ product, ...d })]} />
            <Tabs<Tab> actief={tab} onKies={setTab} opties={[{ id: 'stand', label: 'Stand' }, { id: 'recept', label: 'Recept' }, { id: 'partijen', label: 'Partijen', aantal: d.runs.length }, { id: 'proeven', label: 'Proeven', aantal: d.proeven.length }]} />

            {tab === 'stand' && (<>
                <VraagBlok productId={product.id} productNaam={product.naam} />
                <Lijst kop={vast ? `Nog dicht voor verkoop, versie ${vast.nummer}` : 'Verkoop'} voet="Dit gaat alleen over dit dossier. De kassa en de webshop veranderen hier niet door.">
                    {!vast ? <Leeg titel="Nog geen vast recept" tekst="Leg eerst een versie vast. Dan zie je hier wat er nog nodig is." />
                        : open.length === 0 ? <Leeg titel="Alle punten zijn nagekeken" tekst="Of je het verkoopt, beslis jij." />
                        : open.map((b, i) => <Rij key={i} voor={<Lock size={15} />} titel={b.naam} sub={<>{b.waarom} Nodig: {b.nodig}</>} rechts={<Label toon="fout">Dicht</Label>} pijl
                            {...(b.soort === 'afwijking' ? { href: `/keuken/chef/partij/${data.afwijkingen.find((a) => a.wat === b.waarom)?.run_id}` } : { onClick: () => setLade({ controle: b.soort as ControleSoort }) })} />)}
                </Lijst>
                <Lijst kop="Wat weet je al zelf?">{ONDERDELEN.map((o) => {
                    const s = standen[o.id];
                    return <Rij key={o.id} titel={o.naam} sub={s?.reden ?? 'Nog niets vastgelegd.'} onClick={() => setLade({ stand: o.id })} rechts={<Label toon={!s || s.stand === 0 ? 'stil' : s.stand === 1 ? 'info' : 'goed'}>{STANDEN[s?.stand ?? 0]}</Label>} />;
                })}</Lijst>
                {d.besluiten.length > 0 && <Lijst kop="Besluiten">{d.besluiten.map((b) => <Rij key={b.id} titel={UITSLAGEN.find((u) => u.id === b.uitkomst)?.naam} sub={`${b.reden}${b.volgende ? ` Daarna: ${b.volgende}` : ''}`} rechts={dagKort(b.created_at)} {...(b.proef_id ? { href: `/keuken/chef/proef/${b.proef_id}` } : {})} />)}</Lijst>}
                {beweringen.length > 0 && <Lijst kop="Waar het op rust">{beweringen.map((b) => {
                    const pas = passages.find((x) => x.id === b.passage_id);
                    return pas && <Rij key={b.id} titel={b.tekst} sub={`${pas.bron.titel}, ${pas.vindplaats} · ${KENNIS[pas.soort]}, ${STERKTES[pas.sterkte]}${pas.beperking ? ` · ${pas.beperking}` : ''}`} rechts={<Label toon={b.verhouding === 'steunt' ? 'goed' : b.verhouding === 'beperkt' ? 'let' : 'fout'}>{b.verhouding === 'steunt' ? 'Steunt' : b.verhouding === 'beperkt' ? 'Beperkt' : 'Spreekt tegen'}</Label>} />;
                })}</Lijst>}
                {buren.length > 0 && <Lijst kop="Hoort bij">{buren.map((b) => <Rij key={b.href} titel={b.naam} href={b.href} />)}</Lijst>}
            </>)}

            {tab === 'recept' && (<>
                {!concept && <div className="ch-knoppen" style={{ marginBottom: 14 }}><Button size="touch" variant={vast ? 'ghost' : 'brand'} icon={<Plus size={16} />} loading={bezig} onClick={() => (vast ? setLade('versie') : bewaar(() => nieuweVersie({ product_id: product.id }), 'Concept klaar'))}>{vast ? 'Nieuwe versie' : 'Recept invullen'}</Button></div>}
                {d.versies.length === 0 && <div className="wb-lijst"><Leeg titel="Nog geen recept" tekst="Vul in hoe je het nu maakt. Wat je niet weet, laat je open met een reden." /></div>}
                {d.versies.map((v, i) => <VersieBlok key={v.id} versie={v} regels={regelsVan(v)} verschil={versieVerschil(d.versies[i + 1] ? { versie: d.versies[i + 1], regels: regelsVan(d.versies[i + 1]) } : null, { versie: v, regels: regelsVan(v) })} open={i === 0 || v === vast}
                    bezig={bezig} opTekst={() => setLade({ tekst: v })} opRegel={(r) => setLade({ regel: r })} opVast={() => bewaar(() => legVersieVast({ id: v.id }), `Versie ${v.nummer} ligt vast`)} />)}
            </>)}

            {tab === 'partijen' && (<>
                <Lijst kop="Eigen gaaropbrengst" voet="Oefenpartijen en ingetrokken partijen tellen niet mee.">
                    {eigen.dagen === 0 ? <Leeg titel="Nog niets gemeten" tekst="Weeg rauw en gaar bij de volgende partij." />
                        : <div className="ch-stuk"><p>{eigen.mediaan !== null ? `Meestal ${eigen.mediaan.toLocaleString('nl-NL')}% (van ${eigen.laag?.toLocaleString('nl-NL')}% tot ${eigen.hoog?.toLocaleString('nl-NL')}%), over ${eigen.dagen} productiedagen.` : `${eigen.perDag.map((x) => `${x.waarde.toLocaleString('nl-NL')}% op ${dagKort(x.dag)}`).join(', ')}. ${eigen.dagen === 1 ? 'Eén productiedag is een aanwijzing.' : 'Vanaf drie productiedagen zie je hier een gemiddelde lijn.'}`}</p></div>}
                </Lijst>
                <Lijst kop="Partijen">{d.runs.length === 0 ? <Leeg titel="Nog geen partijen" tekst={vast ? 'Start er een als je gaat koken.' : 'Leg eerst je recept vast.'} />
                    : d.runs.map((r) => {
                        const c = runCijfers(d.metingen.filter((m) => m.run_id === r.id), 0);
                        return <Rij key={r.id} href={`/keuken/chef/partij/${r.id}`} titel={r.nummer} sub={`${dagKort(r.dag)} · versie ${d.versies.find((v) => v.id === r.versie_id)?.nummer} · gaar ${toon(c.gaar)}`}
                            rechts={r.is_fictief ? <Label toon="info">Oefening</Label> : r.status === 'ingetrokken' ? <Label toon="fout">Ingetrokken</Label> : r.status === 'bezig' ? <Label toon="merk">Bezig</Label> : <Label toon="goed">Klaar</Label>} />;
                    })}</Lijst>
            </>)}

            {tab === 'proeven' && (<>
                <div className="ch-knoppen" style={{ marginBottom: 14 }}>
                    {d.proeven.length === 0 && <Button size="touch" onClick={() => setLade('nulmeting')}>Zet de nulmeting klaar</Button>}
                    <Button size="touch" variant="ghost" icon={<Plus size={16} />} onClick={() => setLade('proef')}>Nieuwe proef</Button>
                </div>
                <Lijst kop="Proeven">{d.proeven.length === 0 ? <Leeg titel="Nog geen proeven" tekst="De nulmeting vergelijkt vers met bewaard en opgewarmd. Daar begint alles." />
                    : d.proeven.map((x) => <Rij key={x.id} href={`/keuken/chef/proef/${x.id}`} titel={x.titel} sub={x.vraag} rechts={<Label toon={x.status === 'besloten' ? 'goed' : x.status === 'gestopt' ? 'stil' : 'merk'}>{x.is_fictief ? 'Oefening · ' : ''}{PROEFSTATUS[x.status]}</Label>} />)}</Lijst>
            </>)}

            {lade === 'product' && <ProductLade product={product} componenten={componenten} gerechten={gerechten} onSluit={dicht} />}
            {lade === 'start' && vast && <StartLade versie={vast} materieel={materieel} onSluit={dicht} />}
            {(lade === 'proef' || lade === 'nulmeting') && <ProefLade productId={product.id} nulmeting={lade === 'nulmeting'} onSluit={dicht} />}
            {lade === 'versie' && <NieuweVersieLade productId={product.id} onSluit={dicht} />}
            {lade && typeof lade === 'object' && 'stand' in lade && <StandLade productId={product.id} onderdeel={lade.stand} nu={standen[lade.stand]?.stand ?? 0} onSluit={dicht} />}
            {lade && typeof lade === 'object' && 'controle' in lade && vast && <ControleLade versie={vast} soort={lade.controle} onSluit={dicht} />}
            {lade && typeof lade === 'object' && 'regel' in lade && concept && <RegelLade versieId={concept.id} regel={lade.regel} volgorde={regelsVan(concept).length} onSluit={dicht} />}
            {lade && typeof lade === 'object' && 'tekst' in lade && <TekstLade versie={lade.tekst} onSluit={dicht} />}
        </Werkblad>
    );
}

export function RegelTabel({ regels }: { regels: Versieregel[] }) {
    return (
        <table className="ch-tabel"><thead><tr><th>Wat</th><th className="ch-getal">Hoeveel</th><th className="wb-alleen-breed">Groter maken</th></tr></thead>
            <tbody>{regels.map((r) => <tr key={r.id}><td>{r.naam}{r.functie && <div className="ch-stil">{r.functie}</div>}{!r.etiket_gelezen && <div className="ch-stil">Etiket nog niet gelezen</div>}</td>
                <td className="ch-getal">{r.gram === null ? (r.ontbreekt ? ONTBREEKT[r.ontbreekt] : '—') : gram(r.gram)}</td><td className="ch-stil wb-alleen-breed">{SCHAALREGELS[r.schaalregel as keyof typeof SCHAALREGELS]}</td></tr>)}</tbody></table>
    );
}

function VersieBlok({ versie: v, regels, verschil, open, bezig, opTekst, opRegel, opVast }: { versie: Versie; regels: Versieregel[]; verschil: ReturnType<typeof versieVerschil>; open: boolean; bezig: boolean; opTekst: () => void; opRegel: (r: Versieregel | null) => void; opVast: () => void }) {
    const concept = v.status === 'concept';
    const zout = versieZout(regels, v.basis_gram);
    const [zeker, setZeker] = useState(false);
    return (
        <div className="wb-lijst"><details open={open}>
            <summary className="wb-lijst-kop" style={{ cursor: 'pointer' }}><span>Versie {v.nummer}{v.reden ? `: ${v.reden}` : ''}</span><Label toon={concept ? 'let' : 'goed'}>{concept ? 'Concept' : `Vast sinds ${dagKort(v.vastgelegd_at ?? v.created_at)}`}</Label></summary>
            {verschil.length > 0 && <div className="ch-stuk"><p className="ch-stil">Veranderd ten opzichte van versie {v.nummer - 1}</p><table className="ch-tabel"><tbody>{verschil.map((x) => <tr key={x.naam}><td>{x.naam}</td><td className="ch-stil">{x.van}</td><td>{x.naar}</td></tr>)}</tbody></table></div>}
            {concept ? regels.map((r) => <Rij key={r.id} titel={r.naam} sub={r.functie ?? (r.etiket_gelezen ? undefined : 'Etiket nog niet gelezen')} rechts={r.gram === null ? (r.ontbreekt ? ONTBREEKT[r.ontbreekt] : '—') : gram(r.gram)} onClick={() => opRegel(r)} />) : regels.length > 0 && <div className="ch-stuk"><RegelTabel regels={regels} /></div>}
            {concept && <div className="ch-stuk ch-knoppen"><Button size="touch" variant="ghost" icon={<Plus size={16} />} onClick={() => opRegel(null)}>Ingrediënt</Button></div>}
            <div className="ch-stuk">
                <p>{zout.waarde !== null ? `Zout: ${gram(zout.waarde)}${zout.procent !== null ? `, dat is ${zout.procent.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}% van ${gram(v.basis_gram)}` : ''}.` : regels.length ? `Zout: totaal onbekend. Bekend is ${gram(zout.bekendGram)}. ${mist(zout)}` : 'Zout: nog geen regels.'}</p>
                <p className="ch-stil">{[['Rekenbasis', v.basis_gram ? gram(v.basis_gram) : null], ['Verpakking', v.verpakking], ['Route', v.route], ['Verkoop', v.kanaal]].map(([k, w]) => `${k}: ${w ?? 'leeg'}`).join(' · ')}</p>
                {v.stappen.length > 0 && <ol className="ch-stappen">{v.stappen.map((s, i) => <li key={i}>{s.tekst}{[s.apparaat, s.stand, s.klaar_als && `klaar als ${s.klaar_als}`].filter(Boolean).length > 0 && <div className="ch-stil">{[s.apparaat, s.stand, s.klaar_als && `klaar als ${s.klaar_als}`].filter(Boolean).join(' · ')}</div>}</li>)}</ol>}
                {v.thuis && <p style={{ marginTop: 10 }}>Thuis: {v.thuis}</p>}
            </div>
            {concept && <div className="ch-stuk ch-knoppen">
                <Button size="touch" variant="ghost" onClick={opTekst}>Werkwijze en verpakking</Button>
                {zeker ? <><Button size="touch" loading={bezig} onClick={opVast}>Ja, leg vast</Button><Button size="touch" variant="ghost" onClick={() => setZeker(false)}>Nog niet</Button></> : <Button size="touch" icon={<Lock size={16} />} disabled={regels.length === 0} onClick={() => setZeker(true)}>Leg vast</Button>}
                {zeker && <span className="ch-stil">Hierna verandert deze versie niet meer. Aanpassen wordt een nieuwe versie.</span>}
            </div>}
        </details></div>
    );
}

function NieuweVersieLade({ productId, onSluit }: { productId: string; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [reden, setReden] = useState('');
    return <SlideOverPanel isOpen onClose={onSluit} title="Nieuwe versie" subtitle="Begint als kopie van de laatste. Alle controles gaan weer open.">
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await bewaar(() => nieuweVersie({ product_id: productId, reden }), 'Concept klaar')) onSluit(); }}>
            <GroteVeld label="Wat verander je, en waarom?" value={reden} onChange={(e) => setReden(e.target.value)} required autoFocus />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Maak concept</Button></div>
        </form></SlideOverPanel>;
}

function RegelLade({ versieId, regel, volgorde, onSluit }: { versieId: string; regel: Versieregel | null; volgorde: number; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const nl = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
    const [v, zet] = useState({ naam: regel?.naam ?? '', hoeveelheid: regel?.ruw ?? '', eenheid: regel?.eenheid === 'kg' ? 'kg' : 'g', ontbreekt: regel?.ontbreekt ?? '', functie: regel?.functie ?? '', fase: regel?.fase ?? '', schaalregel: regel?.schaalregel ?? 'lineair', zout: nl(regel?.zout_per_100g), etiket: regel?.etiket_gelezen ?? false, basis: regel?.basis ?? 'rauw_vlees' });
    const op = (k: keyof typeof v) => (e: { target: { value: string } }) => zet({ ...v, [k]: e.target.value });
    return <SlideOverPanel isOpen onClose={onSluit} title={regel ? 'Ingrediënt aanpassen' : 'Ingrediënt erbij'}>
        <form className="ch-form" onSubmit={async (e) => {
            e.preventDefault();
            const invoer = { id: regel?.id, versie_id: versieId, naam: v.naam, hoeveelheid: v.hoeveelheid, eenheid: v.eenheid, ontbreekt: v.ontbreekt || null, functie: v.functie, fase: v.fase, schaalregel: v.schaalregel, zout_per_100g: v.zout, etiket_gelezen: v.etiket, basis: v.basis, volgorde: regel?.volgorde ?? volgorde };
            if (await bewaar(() => bewaarRegel(invoer as Parameters<typeof bewaarRegel>[0]), 'Bewaard')) onSluit();
        }}>
            <Veld breed label="Wat" value={v.naam} onChange={op('naam')} required autoFocus />
            <Veld label="Hoeveel" inputMode="decimal" value={v.hoeveelheid} onChange={op('hoeveelheid')} />
            <KiesVeld label="Eenheid" value={v.eenheid} onChange={op('eenheid')}><option value="g">gram</option><option value="kg">kilo</option></KiesVeld>
            {!v.hoeveelheid && <KiesVeld breed label="Waarom ontbreekt de hoeveelheid?" value={v.ontbreekt} onChange={op('ontbreekt')}><option value="">Kies een reden</option>{Object.entries(ONTBREEKT).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</KiesVeld>}
            <Veld label="Zout per 100 gram" hulp="Van het etiket. Onbekend? Laat leeg." inputMode="decimal" value={v.zout} onChange={op('zout')} />
            <Veld label="Wat doet het?" value={v.functie} onChange={op('functie')} />
            <KiesVeld label="Hoort bij het gewicht van" value={v.basis} onChange={op('basis')}><option value="rauw_vlees">rauw vlees</option><option value="gaar_vlees">gaar vlees</option><option value="totale_mix">de hele mix</option><option value="saus">de saus</option><option value="verkoopmassa">het hele bakje</option></KiesVeld>
            <KiesVeld label="Bij een grotere partij" value={v.schaalregel} onChange={op('schaalregel')}>{Object.entries(SCHAALREGELS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</KiesVeld>
            <div className="ch-breed"><Vink label="Ik heb het etiket zelf gelezen" aan={v.etiket} onZet={(etiket) => zet({ ...v, etiket })} /></div>
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Bewaar</Button>{regel && <Button size="touch" type="button" variant="ghost" onClick={async () => { if (await bewaar(() => wisRegel({ id: regel.id }), 'Weggehaald')) onSluit(); }}>Haal weg</Button>}</div>
        </form></SlideOverPanel>;
}

function TekstLade({ versie, onSluit }: { versie: Versie; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [v, zet] = useState({ basis: versie.basis_gram ? String(versie.basis_gram).replace('.', ',') : '', verpakking: versie.verpakking ?? '', route: versie.route ?? '', kanaal: versie.kanaal ?? '', thuis: versie.thuis ?? '' });
    const [stappen, setStappen] = useState(versie.stappen.length ? versie.stappen : [{ tekst: '' }]);
    const op = (k: keyof typeof v) => (e: { target: { value: string } }) => zet({ ...v, [k]: e.target.value });
    const stap = (i: number, k: string, w: string) => setStappen(stappen.map((s, j) => (j === i ? { ...s, [k]: w } : s)));
    return <SlideOverPanel isOpen onClose={onSluit} title="Werkwijze en verpakking" width="lg">
        <form className="ch-form" onSubmit={async (e) => {
            e.preventDefault();
            const vol = stappen.filter((s) => s.tekst.trim()).map((s) => ({ tekst: s.tekst, apparaat: s.apparaat ?? null, stand: s.stand ?? null, klaar_als: s.klaar_als ?? null }));
            if (await bewaar(() => bewaarVersie({ id: versie.id, basis_gram: v.basis, verpakking: v.verpakking, route: v.route, kanaal: v.kanaal, thuis: v.thuis, stappen: vol }), 'Bewaard')) onSluit();
        }}>
            <Veld label="Rekenbasis in gram" hulp="Het gewicht waar dit recept voor is." inputMode="decimal" value={v.basis} onChange={op('basis')} />
            <Veld label="Verkoop via" value={v.kanaal} onChange={op('kanaal')} placeholder="winkel, markt, catering" />
            <Veld breed label="Verpakking" hulp="Bak, folie en maat, precies zoals op de doos." value={v.verpakking} onChange={op('verpakking')} />
            <Veld breed label="Route" hulp="Van gaar tot bord: koelen, vriezen, ontdooien, opwarmen." value={v.route} onChange={op('route')} />
            {stappen.map((s, i) => <div key={i} className="ch-form ch-breed">
                <GroteVeld label={`Stap ${i + 1}`} value={s.tekst} onChange={(e) => stap(i, 'tekst', e.target.value)} />
                <Veld label="Apparaat en stand" value={[s.apparaat, s.stand].filter(Boolean).join(', ')} onChange={(e) => { setStappen(stappen.map((x, j) => (j === i ? { ...x, apparaat: e.target.value, stand: null } : x))); }} />
                <Veld label="Klaar als" value={s.klaar_als ?? ''} onChange={(e) => stap(i, 'klaar_als', e.target.value)} />
            </div>)}
            <div className="ch-breed"><Button type="button" variant="ghost" icon={<Plus size={16} />} onClick={() => setStappen([...stappen, { tekst: '' }])}>Stap erbij</Button></div>
            <GroteVeld label="Wat doet de klant thuis?" hulp="Pas op de klantkaart als je het zelf getest hebt." value={v.thuis} onChange={op('thuis')} />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Bewaar</Button></div>
        </form></SlideOverPanel>;
}

function StandLade({ productId, onderdeel, nu, onSluit }: { productId: string; onderdeel: Onderdeel; nu: number; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const [stand, setStand] = useState(nu);
    const [reden, setReden] = useState('');
    return <SlideOverPanel isOpen onClose={onSluit} title={ONDERDELEN.find((o) => o.id === onderdeel)!.naam} subtitle="Hoe zeker ben je hiervan?">
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await bewaar(() => zetStand({ product_id: productId, onderdeel, stand, reden }), 'Bewaard')) onSluit(); }}>
            <Keuzes label="Stand" waarde={stand} onKies={setStand} opties={STANDEN.map((naam, id) => ({ id, naam }))} />
            <p className="ch-stil ch-breed">&quot;Zelf vergeleken&quot; kan na een eigen proef met een besluit. &quot;Herhaald&quot; na proeven op minstens twee productiedagen.</p>
            <GroteVeld label="Waar rust dit op?" value={reden} onChange={(e) => setReden(e.target.value)} required />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Bewaar</Button></div>
        </form></SlideOverPanel>;
}

function ControleLade({ versie, soort, onSluit }: { versie: Versie; soort: ControleSoort; onSluit: () => void }) {
    const { bewaar, bezig } = useBewaar();
    const c = CONTROLES.find((x) => x.id === soort)!;
    const [v, zet] = useState({ status: 'goed' as 'goed' | 'afgekeurd' | 'ingetrokken', onderbouwing: '', door: '' });
    return <SlideOverPanel isOpen onClose={onSluit} title={c.naam} subtitle={`Versie ${versie.nummer} · ${versie.verpakking ?? 'geen verpakking'} · ${versie.kanaal ?? 'geen verkoopkanaal'}`}>
        <form className="ch-form" onSubmit={async (e) => { e.preventDefault(); if (await bewaar(() => zetControle({ versie_id: versie.id, soort, status: v.status, onderbouwing: v.onderbouwing, beoordeeld_door: v.door }), 'Bewaard')) onSluit(); }}>
            <div className="ch-breed"><Melding>{c.nodig} De chef vult dit nooit voor je in.</Melding></div>
            <Keuzes label="Uitkomst" waarde={v.status} onKies={(status) => zet({ ...v, status })} opties={[{ id: 'goed', naam: 'Nagekeken en goed' }, { id: 'afgekeurd', naam: 'Afgekeurd' }, { id: 'ingetrokken', naam: 'Goedkeuring intrekken' }]} />
            <GroteVeld label="Waar rust dit op?" hulp="Noem het document, de test of het etiket." value={v.onderbouwing} onChange={(e) => zet({ ...v, onderbouwing: e.target.value })} required />
            <Veld breed label="Wie keek het na?" value={v.door} onChange={(e) => zet({ ...v, door: e.target.value })} required />
            <div className="ch-knoppen"><Button size="touch" type="submit" loading={bezig}>Leg vast</Button></div>
        </form></SlideOverPanel>;
}
