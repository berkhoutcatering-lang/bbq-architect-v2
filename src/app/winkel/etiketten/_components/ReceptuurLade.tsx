'use client';

/**
 * Wat zit erin? De receptuur van een winkelproduct (daar komt een etiket uit)
 * of van iets wat je zelf maakt, zoals een rub. Je kiest producten; de
 * ingrediënten en allergenen tellen zichzelf op.
 */
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ChevronDown, CircleAlert, PackageCheck, Plus, TriangleAlert, X } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import { Label, Rij } from '@/components/werkblad/Werkblad';
import { MAX_INGREDIENTEN_TEKENS } from '@/lib/winkel/opGewicht';
import { berekenEtiket, etiketStand, type Onderdeel } from '@/lib/etiket/berekenen';
import { bronnenVan, leesGram, type Bouwsteen, type EtiketData, type EtiketProduct } from '@/lib/etiket/gegevens';
import { artikelSleutel } from '@/lib/etiket/inkoop';
import { bewaarReceptuur, zoekInkoop, type InkoopUitslag } from '../actions';
import KaartLade, { type KaartBegin } from './KaartLade';
import { meldGevolg } from './melden';
import StickerTekst from './StickerTekst';
import { STAND, mistZin } from './stand';

interface Regel extends Onderdeel { sleutel: number; gramTekst: string }

/** Vaste sleutels, zodat een regel zijn invoer houdt als je hem verschuift. */
let teller = 0;
const maak = (o: Onderdeel): Regel => ({ ...o, sleutel: teller++, gramTekst: o.gram == null ? '' : String(o.gram).replace('.', ',') });

export default function ReceptuurLade({ data, product, bouwsteen, onClose, onKlaar }: {
    data: EtiketData;
    product?: EtiketProduct;
    bouwsteen?: Bouwsteen;
    onClose: () => void;
    onKlaar: () => void;
}) {
    const toast = useToast();
    const router = useRouter();
    const [bezig, start] = useTransition();
    const begin = (product ?? bouwsteen)!.onderdelen;
    const [regels, setRegels] = useState<Regel[]>(() => begin.map(maak));
    const [zoek, setZoek] = useState('');
    const [inkoop, setInkoop] = useState<({ voor: string; fout: string | null } & InkoopUitslag) | null>(null);
    /** Alle gevonden artikelen tonen, niet alleen de eerste tien. Geldt voor één zoekwoord. */
    const [alleVoor, setAlleVoor] = useState<string | null>(null);
    /** Voor welke regel kies je een product? null = een nieuwe regel. */
    const [kiesVoor, setKiesVoor] = useState<number | null>(null);
    const [kaart, setKaart] = useState<{ begin: KaartBegin; regel: number | null; heel?: boolean } | null>(null);
    const zoekRef = useRef<HTMLInputElement>(null);

    const bronnen = useMemo(() => bronnenVan(data), [data]);
    const onderdelen: Onderdeel[] = regels.map((r) => ({ naam: r.naam, gram: r.gram, kaart_id: r.kaart_id, component_id: r.component_id }));
    const u = berekenEtiket(onderdelen, bronnen, bouwsteen?.id ?? null);
    const nu = product ? etiketStand(onderdelen, u, product) : null;
    const veranderd = JSON.stringify(onderdelen) !== JSON.stringify(begin);
    const fouteGram = regels.some((r) => r.gramTekst.trim() !== '' && r.gram == null);

    /* Zoeken bij de groothandel, met een korte pauze na het typen. */
    const term = zoek.trim();
    useEffect(() => {
        if (term.length < 3) return;
        let weg = false;
        const t = setTimeout(async () => {
            const r = await zoekInkoop(term).catch(() => ({ error: 'Geen verbinding. Zoeken bij de groothandel lukt nu niet.' }));
            if (!weg) setInkoop('data' in r ? { voor: term, fout: null, ...r.data } : { voor: term, fout: r.error, treffers: [], meer: false });
        }, 300);
        return () => { weg = true; clearTimeout(t); };
    }, [term]);

    const past = (naam: string) => term.toLowerCase().split(/\s+/).every((w) => naam.toLowerCase().includes(w));
    const kaarten = term ? data.kaarten.filter((k) => past(`${k.naam} ${k.etiketnaam}`)).slice(0, 8) : [];
    const zelf = term ? data.bouwstenen.filter((b) => b.zelf && b.id !== bouwsteen?.id && past(b.naam)).slice(0, 6) : [];
    const heeftKaart = new Set(data.kaarten.flatMap((k) => (k.supplier_product_id ? [k.supplier_product_id] : [])));
    const heeftArtikel = new Set(data.kaarten.flatMap((k) => artikelSleutel(k) ?? []));
    const bouwKaart = new Set(data.kaarten.flatMap((k) => (k.component_id ? [k.component_id] : [])));
    const ingekocht = term ? data.bouwstenen.filter((b) => !b.zelf && !bouwKaart.has(b.id) && past(b.naam)).slice(0, 6) : [];
    const uitslag = inkoop?.voor === term ? inkoop : null;
    const gevonden = (uitslag?.treffers ?? []).filter((i) => !heeftKaart.has(i.id) && !heeftArtikel.has(artikelSleutel(i) ?? ''));
    const groothandel = alleVoor === term ? gevonden : gevonden.slice(0, 10);

    function kies(deel: Pick<Onderdeel, 'naam' | 'kaart_id' | 'component_id'>, voor = kiesVoor) {
        setRegels((l) => (voor == null ? [...l, maak({ gram: null, ...deel })] : l.map((r) => (r.sleutel === voor ? { ...r, ...deel } : r))));
        setZoek(''); setKiesVoor(null);
    }
    function open(r: Regel) {
        const k = r.kaart_id ? data.kaarten.find((x) => x.id === r.kaart_id) : null;
        if (k) { setKaart({ begin: k, regel: r.sleutel }); return; }
        setKiesVoor(r.sleutel); setZoek(r.naam); zoekRef.current?.focus();
    }
    const nieuwBegin = (b: KaartBegin) => setKaart({ begin: b, regel: kiesVoor });
    /* Kant-en-klaar ingekocht: één kaart is het hele product. Heb je die al en is hij goedgekeurd, dan pakken we die. */
    function koopZoIn() {
        const naam = product!.naam.trim().toLowerCase();
        const al = data.kaarten.find((k) => k.naam.trim().toLowerCase() === naam);
        if (al?.bevestigd) kies({ naam: al.etiketnaam, kaart_id: al.id, component_id: null }, null);
        else setKaart({ begin: al ?? { naam: product!.naam }, regel: null, heel: true });
    }
    const schuif = (i: number, naar: number) => setRegels((l) => { const n = [...l]; const [r] = n.splice(i, 1); n.splice(naar, 0, r!); return n; });

    function bewaar(zet: boolean, lijst: Onderdeel[] = onderdelen) {
        start(async () => {
            const r = await bewaarReceptuur({ product_id: product?.id ?? null, component_id: bouwsteen?.id ?? null, regels: lijst, zet })
                .catch(() => ({ error: 'Geen verbinding. Kijk of het bewaard is voordat je het opnieuw doet.' }));
            if ('error' in r) { toast(r.error, 'error'); return; }
            if (r.data.melding) toast(r.data.melding, 'error');
            else toast(r.data.gezet ? 'Goedgekeurd, en het staat op het etiket.' : 'Bewaard.', 'success');
            meldGevolg(toast, r.data);
            onKlaar();
        });
    }
    function sluit() {
        if (kaart) return;
        if (veranderd && !window.confirm('Je hebt iets veranderd en nog niet bewaard. Toch sluiten?')) return;
        onClose();
    }

    const gebruiktIn = (r: Regel) => {
        if (r.component_id != null) {
            const b = data.bouwstenen.find((x) => x.id === r.component_id);
            const ok = b && berekenEtiket(b.onderdelen, bronnen, b.id).compleet;
            return { tekst: ok ? 'Zelfgemaakt' : 'Zelfgemaakt, recept nog niet compleet', mist: !ok };
        }
        const k = r.kaart_id ? data.kaarten.find((x) => x.id === r.kaart_id) : null;
        if (!k) return { tekst: 'Kies welk product je gebruikt', mist: true };
        return { tekst: k.bevestigd ? [k.naam, k.leverancier].filter(Boolean).join(' · ') : 'Nog niet goedgekeurd. Tik om na te kijken.', mist: !k.bevestigd };
    };
    const heeftNu = product && (product.ingredienten.length > 0 || product.allergenen.length > 0);
    const alleGram = regels.length > 1 && regels.every((r) => r.gram != null);

    return (
        <>
            <Drawer
                eyebrow={product ? 'Etiket' : 'Zelfgemaakt'} title={(product ?? bouwsteen)!.naam} onClose={sluit}
                subtitle={nu ? <Label toon={STAND[nu.stand].toon}>{STAND[nu.stand].label}</Label> : undefined}
                footer={
                    <div className="et-voet">
                        {product && u.compleet ? (
                            <>
                                <Button type="button" variant="ghost" disabled={bezig || fouteGram || !veranderd} onClick={() => bewaar(false)}>Alleen bewaren</Button>
                                <Button type="button" loading={bezig} disabled={fouteGram || (nu?.stand === 'klopt' && !veranderd)} onClick={() => bewaar(true)}>Zet op etiket</Button>
                            </>
                        ) : <Button type="button" loading={bezig} disabled={fouteGram || !veranderd} onClick={() => bewaar(false)}>Bewaren</Button>}
                    </div>
                }
            >
                {!data.klaar && <div className="kf-banner kf-banner-warn" style={{ marginBottom: 16 }}><TriangleAlert size={16} aria-hidden="true" /><span>De database kent dit nog niet. Je kunt alles proberen, maar bewaren lukt pas als die is bijgewerkt.</span></div>}
                {nu?.stand === 'fout' && (
                    <div className="kf-banner et-rood" role="alert" style={{ marginBottom: 16 }}>
                        <CircleAlert size={16} aria-hidden="true" />
                        <span>Op het etiket van nu mist <strong>{nu.ontbreekt.join(' en ')}</strong>. {u.compleet ? 'Zet het nieuwe etiket erop en print de stickers opnieuw.' : 'Maak de lijst hieronder compleet, of vul het nu al aan bij Assortiment.'}</span>
                    </div>
                )}

                <div className="et-blok">
                    <span className="kf-eyebrow">Wat zit erin?</span>
                    {regels.length === 0 && product && (
                        <>
                            <Button type="button" variant="ghost" icon={<PackageCheck size={16} />} onClick={koopZoIn}>Dit koop ik zo in</Button>
                            <p className="et-stil">Voor wat je kant-en-klaar verkoopt, zoals kaas of een salade. De ingrediënten van de leverancier komen er dan direct op. Maak je het zelf? Zoek hieronder wat erin gaat.</p>
                        </>
                    )}
                    {regels.length === 0 && !product && <p className="et-stil">Nog niets. Zoek hieronder het eerste product.</p>}
                    {regels.map((r, i) => {
                        const s = gebruiktIn(r);
                        return (
                            <div key={r.sleutel} className="et-regel" data-mist={s.mist || undefined}>
                                <Rij titel={r.naam} sub={kiesVoor === r.sleutel ? 'Kies hieronder het product' : s.tekst} onClick={() => open(r)} pijl={false} />
                                <label className="et-gram">
                                    <input className="kf-input" inputMode="decimal" aria-label={`Gram ${r.naam}`} placeholder="–" value={r.gramTekst}
                                        onChange={(e) => { const gramTekst = e.target.value; setRegels((l) => l.map((x) => (x.sleutel === r.sleutel ? { ...x, gramTekst, gram: leesGram(gramTekst) } : x))); }} />
                                    <i>g</i>
                                </label>
                                <span className="et-knoppen">
                                    {!alleGram && regels.length > 1 && <Button type="button" size="icon" variant="ghost" disabled={i === 0} aria-label={`${r.naam} omhoog`} onClick={() => schuif(i, i - 1)}><ArrowUp size={15} /></Button>}
                                    {!alleGram && regels.length > 1 && <Button type="button" size="icon" variant="ghost" disabled={i === regels.length - 1} aria-label={`${r.naam} omlaag`} onClick={() => schuif(i, i + 1)}><ArrowDown size={15} /></Button>}
                                    <Button type="button" size="icon" variant="ghost" aria-label={`${r.naam} weghalen`} onClick={() => { setRegels((l) => l.filter((x) => x.sleutel !== r.sleutel)); if (kiesVoor === r.sleutel) setKiesVoor(null); }}><X size={15} /></Button>
                                </span>
                            </div>
                        );
                    })}
                    {fouteGram && <p className="et-stil" style={{ color: 'var(--status-danger-text)' }}>Vul bij het gewicht een getal in, of laat het leeg.</p>}
                    {regels.length > 1 && <p className="et-stil">{alleGram ? 'Het zwaarste staat vooraan op het etiket.' : 'Zet het meeste bovenaan, of vul overal het gewicht in.'}</p>}
                    {bouwsteen && regels.length === 0 && bouwsteen.voorstel.length > 0 && (
                        <Button type="button" size="sm" variant="ghost" onClick={() => setRegels(bouwsteen.voorstel.map((v) => maak({ ...v, kaart_id: null, component_id: null })))}>
                            Neem {bouwsteen.voorstel.length} {bouwsteen.voorstel.length === 1 ? 'regel' : 'regels'} uit je recept over
                        </Button>
                    )}

                    <input ref={zoekRef} className="kf-input" type="search" value={zoek} onChange={(e) => setZoek(e.target.value)}
                        placeholder={kiesVoor == null ? 'Product of eigen recept toevoegen…' : 'Welk product gebruik je hiervoor?'} aria-label="Product zoeken" />
                    {term && (
                        <div className="et-treffers">
                            {kaarten.length > 0 && <h4>Jouw producten</h4>}
                            {kaarten.map((k) => <Rij key={k.id} titel={<>{k.naam}</>} sub={<>{k.bevestigd ? 'Goedgekeurd' : 'Nog niet goedgekeurd'}{k.leverancier ? ` · ${k.leverancier}` : ''}</>} onClick={() => kies({ naam: k.etiketnaam, kaart_id: k.id, component_id: null })} rechts={<Plus size={16} aria-hidden="true" />} pijl={false} />)}
                            {zelf.length > 0 && <h4>Zelfgemaakt</h4>}
                            {zelf.map((b) => <Rij key={b.id} titel={<>{b.naam}</>} onClick={() => kies({ naam: b.naam, kaart_id: null, component_id: b.id })} rechts={<Plus size={16} aria-hidden="true" />} pijl={false} />)}
                            {ingekocht.length > 0 && <h4>Uit je bouwstenen, nog geen kaart</h4>}
                            {ingekocht.map((b) => <Rij key={`b${b.id}`} titel={<>{b.naam}</>} onClick={() => nieuwBegin({ naam: b.naam, component_id: b.id })} rechts={<Plus size={16} aria-hidden="true" />} pijl={false} />)}
                            {term.length >= 3 && <h4>Catalogus van je groothandel</h4>}
                            {groothandel.map((g) => <Rij key={g.id} titel={<>{g.naam}</>} sub={<>{[g.leverancier, g.artikelnummer].filter(Boolean).join(' · ') || 'Groothandel'}</>} onClick={() => nieuwBegin({ naam: g.naam, leverancier: g.leverancier, artikelnummer: g.artikelnummer, supplier_product_id: g.id, bron_url: g.url, bron_soort: g.url ? 'productpagina' : null })} rechts={<Plus size={16} aria-hidden="true" />} pijl={false} />)}
                            {groothandel.length < gevonden.length && <Rij titel={<>Toon er nog {gevonden.length - groothandel.length}</>} onClick={() => setAlleVoor(term)} rechts={<ChevronDown size={16} aria-hidden="true" />} pijl={false} />}
                            {term.length >= 3 && (!uitslag || uitslag.fout || gevonden.length === 0 || (uitslag.meer && groothandel.length === gevonden.length)) && (
                                <p className="et-stil et-uitleg" role="status">
                                    {!uitslag ? 'Zoeken…' : uitslag.fout ? uitslag.fout
                                        : gevonden.length === 0 ? (uitslag.treffers.length ? 'Wat hier gevonden is, staat al bij jouw producten.' : 'Niets gevonden. Het merk staat vaak niet in de naam. Zoek op wat het is, of op het artikelnummer van je factuur.')
                                        : 'Er zijn er nog meer. Typ een woord erbij om te verfijnen.'}
                                </p>
                            )}
                            <h4>Staat het er niet bij?</h4>
                            <Rij titel={<>Nieuw product: {term}</>} onClick={() => nieuwBegin({ naam: term })} rechts={<Plus size={16} aria-hidden="true" />} pijl={false} />
                            {kiesVoor == null && <Rij titel={<>Alleen opschrijven: {term}</>} sub={<>Product kies je later</>} onClick={() => kies({ naam: term, kaart_id: null, component_id: null })} rechts={<Plus size={16} aria-hidden="true" />} pijl={false} />}
                        </div>
                    )}
                </div>

                {regels.length > 0 && u.mist.length > 0 && (
                    <div className="et-blok">
                        <span className="kf-eyebrow">Mist nog</span>
                        <ul className="et-herkomst">{u.mist.map((m, i) => <li key={i}>{mistZin(m)}</li>)}</ul>
                    </div>
                )}

                {regels.length > 0 && (
                    <div className="et-blok">
                        <span className="kf-eyebrow">{u.compleet ? 'Allergenen' : 'Allergenen tot nu toe'}</span>
                        {u.herkomst.length === 0 && u.kanBevatten.length === 0 && <p className="et-stil">{u.compleet ? 'Geen.' : 'Nog niets gevonden, maar de lijst is niet compleet.'}</p>}
                        <ul className="et-herkomst">
                            {u.herkomst.map((h) => <li key={h.allergeen}><b>{h.allergeen}</b> <span>uit {h.uit.join(', ')}</span></li>)}
                            {u.kanBevatten.length > 0 && <li><span>Kan sporen bevatten van</span> <b>{u.kanBevatten.join(', ')}</b></li>}
                        </ul>
                    </div>
                )}

                {product && u.compleet && (
                    <div className="et-blok">
                        <span className="kf-eyebrow">Zo komt het op het etiket</span>
                        <StickerTekst {...u.etiket} />
                        {u.teLang && <p className="et-stil" style={{ color: 'var(--status-warning-text)' }}>De hele lijst is {u.tekens} tekens, op de sticker passen er {MAX_INGREDIENTEN_TEKENS}. Alleen de allergenen komen erop.</p>}
                        {!product.opGewicht && <p className="et-stil">Dit product krijgt geen sticker van de weegschaal. De tekst komt bij het product te staan.</p>}
                    </div>
                )}
                {product && heeftNu && nu?.stand !== 'klopt' && (
                    <div className="et-blok">
                        <span className="kf-eyebrow">Staat er nu op</span>
                        <StickerTekst ingredienten={product.ingredienten} allergenen={product.allergenen} />
                    </div>
                )}
            </Drawer>
            {kaart && (
                <KaartLade begin={kaart.begin} heel={kaart.heel && product ? product : undefined} onClose={() => setKaart(null)} onBewaard={(id, k, goedgekeurd) => {
                    const voor = kaart.regel;
                    setKaart(null);
                    if (kaart.heel) {
                        /* Eén keer goedkeuren is genoeg: de koppeling en het etiket gaan meteen mee. Lukt dat niet, dan staat de regel er nog. */
                        const regel: Onderdeel = { naam: k.etiketnaam, gram: null, kaart_id: id, component_id: null };
                        setRegels([maak(regel)]);
                        router.refresh();
                        bewaar(goedgekeurd, [regel]);
                        return;
                    }
                    kies({ naam: k.etiketnaam, kaart_id: id, component_id: null }, voor);
                    router.refresh();
                }} />
            )}
        </>
    );
}
