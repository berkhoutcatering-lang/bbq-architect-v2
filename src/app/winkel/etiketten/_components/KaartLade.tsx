'use client';

/**
 * De productkaart: wat er op de verpakking van een ingekocht product staat.
 * Je plakt de tekst van de site of typt hem over; de app leest de regels
 * "Bevat" en "Kan bevatten", maar jij drukt op Bevestigen.
 */
import { useState, useTransition, type ReactNode } from 'react';
import { ClipboardPaste, ExternalLink, TriangleAlert } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import Drawer from '@/app/verkoop/webshop/_components/Drawer';
import { ALLERGENEN, SOORTEN, leesLeverancierstekst, nietAangevinkt, ordenAllergenen, zonderOpmaak, type Allergeen } from '@/lib/etiket/allergenen';
import { BRONNEN, type BronSoort, type Kaart } from '@/lib/etiket/gegevens';
import { kortEtiketnaam } from '@/lib/etiket/inkoop';
import { bewaarKaart } from '../actions';
import { meldGevolg } from './melden';

export type KaartBegin = Partial<Kaart> & { naam: string };

/** Eén aan-of-uitknop, zoals bij Houdbaar op het tabblad Sticker. */
function Keuze({ aan, onClick, children }: { aan: boolean; onClick: () => void; children: ReactNode }) {
    return <Button type="button" size="sm" variant={aan ? 'brand' : 'ghost'} aria-pressed={aan} onClick={onClick}>{children}</Button>;
}

function Vinken({ gekozen, onKies, naam }: { gekozen: string[]; onKies: (w: string[]) => void; naam: string }) {
    const heeft = new Set(gekozen);
    const klik = (w: string, groep?: Allergeen) => {
        const n = new Set(heeft);
        if (n.has(w)) { n.delete(w); if (!groep) for (const s of SOORTEN[w as Allergeen] ?? []) n.delete(s); }
        else { n.add(w); if (groep) n.add(groep); }
        onKies(ordenAllergenen(n));
    };
    const aan = (g: Allergeen) => heeft.has(g) || (SOORTEN[g] ?? []).some((s) => heeft.has(s));
    return (
        <div style={{ display: 'grid', gap: 9 }} role="group" aria-label={naam}>
            <div className="et-vinken">
                {ALLERGENEN.map((g) => (
                    <Keuze key={g} aan={aan(g)} onClick={() => (aan(g) && !heeft.has(g) ? onKies(gekozen.filter((w) => !(SOORTEN[g] ?? []).includes(w))) : klik(g))}>{g}</Keuze>
                ))}
            </div>
            {(Object.keys(SOORTEN) as Allergeen[]).filter(aan).map((g) => (
                <div key={g} className="et-soorten">
                    <span className="et-stil">Welke {g === 'gluten' ? 'granen' : 'noten'}?</span>
                    {SOORTEN[g]!.map((s) => <Keuze key={s} aan={heeft.has(s)} onClick={() => klik(s, g)}>{s}</Keuze>)}
                </div>
            ))}
        </div>
    );
}

export default function KaartLade({ begin, onClose, onBewaard }: { begin: KaartBegin; onClose: () => void; onBewaard: (id: string, kaart: { naam: string; etiketnaam: string }) => void }) {
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [naam, setNaam] = useState(begin.naam);
    const [etiketnaam, setEtiketnaam] = useState(begin.etiketnaam ?? kortEtiketnaam(begin.naam));
    /* Zolang je de etiketnaam niet zelf typt, loopt hij mee met de productnaam. */
    const [eigenNaam, setEigenNaam] = useState(begin.etiketnaam != null);
    const [ingredienten, setIngredienten] = useState(begin.ingredienten ?? '');
    const [bevat, setBevat] = useState(begin.bevat ?? []);
    const [kan, setKan] = useState(begin.kan_bevatten ?? []);
    const [bron, setBron] = useState<BronSoort | null>(begin.bron_soort ?? null);
    const [url, setUrl] = useState(begin.bron_url ?? '');
    const [plak, setPlak] = useState('');
    const [gelezen, setGelezen] = useState<string | null>(null);
    const [toch, setToch] = useState(false);
    const puur = bron === 'puur';
    const vergeten = nietAangevinkt(`${etiketnaam} ${puur ? '' : ingredienten}`, bevat);

    function lees(tekst: string) {
        setPlak(tekst);
        if (tekst.trim().length < 3) { setGelezen(null); return; }
        const g = leesLeverancierstekst(tekst);
        if (g.ingredienten) setIngredienten(zonderOpmaak(g.ingredienten));
        if (g.allergenenGevonden) { setBevat(g.bevat); setKan(g.kanBevatten); }
        setToch(false);
        setGelezen([
            g.ingredienten ? 'Ingrediënten overgenomen.' : 'Geen ingrediënten gevonden in deze tekst.',
            g.allergenenGevonden ? 'Allergenen overgenomen. Kijk ze hieronder na.' : 'Er staat geen allergenenregel in deze tekst. Dat is niet hetzelfde als geen allergenen: kijk op de verpakking.',
            g.onbekend.length ? `Niet herkend: ${g.onbekend.join(', ')}.` : '',
        ].filter(Boolean).join(' '));
    }

    function bewaar(bevestig: boolean) {
        start(async () => {
            const r = await bewaarKaart({
                id: begin.id ?? null, naam, etiketnaam, leverancier: begin.leverancier ?? null, artikelnummer: begin.artikelnummer ?? null,
                supplier_product_id: begin.supplier_product_id ?? null, component_id: begin.component_id ?? null,
                ingredienten: puur ? null : ingredienten, bevat, kan_bevatten: kan, bron_soort: bron, bron_url: url.trim() || null, bevestig, toch,
            }).catch(() => ({ error: 'Geen verbinding. Er is niets bewaard.' }));
            if ('error' in r) { toast(r.error, 'error'); return; }
            toast(bevestig ? `${etiketnaam} is bevestigd.` : `${etiketnaam} is bewaard, nog niet bevestigd.`, 'success');
            meldGevolg(toast, r.data);
            onBewaard(r.data.id, { naam, etiketnaam });
        });
    }

    const link = begin.bron_url && url === begin.bron_url ? begin.bron_url : /^https:\/\/\S+$/.test(url) ? url : null;
    return (
        <Drawer
            eyebrow="Productkaart" title={begin.id ? naam : 'Nieuw product'} onClose={onClose}
            subtitle={[begin.leverancier, begin.artikelnummer && `nr. ${begin.artikelnummer}`].filter(Boolean).join(' · ') || undefined}
            footer={
                <div className="et-voet">
                    <Button type="button" variant="ghost" disabled={bezig} onClick={() => bewaar(false)}>Later nakijken</Button>
                    <Button type="button" loading={bezig} disabled={!bron || (vergeten.length > 0 && !toch)} onClick={() => bewaar(true)}>
                        {bevat.length ? 'Bevestigen' : 'Bevestigen: geen allergenen'}
                    </Button>
                </div>
            }
        >
            <div className="et-blok">
                <span className="kf-eyebrow">Waar heb je het gelezen?</span>
                <div className="et-vinken" role="group" aria-label="Bron">
                    {BRONNEN.map((b) => <Keuze key={b.id} aan={bron === b.id} onClick={() => setBron(b.id)}>{b.label}</Keuze>)}
                </div>
                {bron === 'productpagina' && (
                    <div className="kf-field">
                        <label className="kf-label" htmlFor="et-url">Link naar de productpagina</label>
                        <input id="et-url" className="kf-input" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
                    </div>
                )}
                {link && !puur && <a className="et-stil" href={link} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', minHeight: 32 }}><ExternalLink size={14} aria-hidden="true" />Productpagina openen</a>}
            </div>

            {!puur && (
                <div className="et-blok">
                    <label className="kf-eyebrow" htmlFor="et-plak"><ClipboardPaste size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />Tekst plakken</label>
                    <textarea id="et-plak" className="kf-input" rows={3} value={plak} onChange={(e) => lees(e.target.value)} placeholder="Plak hier de ingrediënten en allergenen van de site. De vakken hieronder vullen zich." style={{ resize: 'vertical' }} />
                    {gelezen && <p className="et-stil" role="status">{gelezen}</p>}
                </div>
            )}

            <div className="et-blok">
                <div className="kf-field">
                    <label className="kf-label" htmlFor="et-naam">Product</label>
                    <input id="et-naam" className="kf-input" value={naam} maxLength={200} onChange={(e) => { setNaam(e.target.value); if (!eigenNaam) setEtiketnaam(kortEtiketnaam(e.target.value)); }} />
                </div>
                <div className="kf-field">
                    <label className="kf-label" htmlFor="et-etiketnaam">Zo heet het op je etiket</label>
                    <input id="et-etiketnaam" className="kf-input" value={etiketnaam} maxLength={120} onChange={(e) => { setEtiketnaam(e.target.value); setEigenNaam(true); setToch(false); }} />
                    <div className="kf-help">Kort, zonder inhoud of merk: honing-mosterdsaus.</div>
                </div>
                {!puur && (
                    <div className="kf-field">
                        <label className="kf-label" htmlFor="et-ingr">Ingrediënten</label>
                        <textarea id="et-ingr" className="kf-input" rows={5} value={ingredienten} maxLength={4000} onChange={(e) => { setIngredienten(e.target.value); setToch(false); }} style={{ resize: 'vertical' }} />
                        <div className="kf-help">Zoals op de verpakking. Leeg laten mag als het product maar één ingrediënt is.</div>
                    </div>
                )}
            </div>

            <div className="et-blok">
                <span className="kf-eyebrow">Bevat</span>
                <Vinken naam="Bevat" gekozen={bevat} onKies={(w) => { setBevat(w); setToch(false); }} />
                {vergeten.length > 0 && (
                    <div className="kf-banner kf-banner-warn" role="alert">
                        <TriangleAlert size={16} aria-hidden="true" />
                        <div style={{ display: 'grid', gap: 8 }}>
                            <span>In de tekst staat <strong>{vergeten.join(' en ')}</strong>, maar dat is niet aangevinkt.</span>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                                <Button type="button" size="sm" variant="ghost" onClick={() => setBevat(ordenAllergenen([...bevat, ...vergeten]))}>Vink aan</Button>
                                <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', minHeight: 36 }}><input type="checkbox" checked={toch} onChange={(e) => setToch(e.target.checked)} />Nagekeken, het klopt zo</label>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            <div className="et-blok">
                <span className="kf-eyebrow">Kan sporen bevatten van</span>
                <Vinken naam="Kan sporen bevatten van" gekozen={kan} onKies={setKan} />
            </div>
            {!bron && <p className="et-stil" style={{ marginTop: 16 }}>Kies bovenaan waar je het gelezen hebt. Dan kun je bevestigen.</p>}
        </Drawer>
    );
}
