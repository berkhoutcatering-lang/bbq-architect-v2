'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { openBestelKaartjes } from '@/lib/souschef/weergave';
import type { Uitslag } from '@/lib/souschef/uitvoeren';
import { bevestigVoorstel } from '../acties';
import type { Bubbel } from '../_lib/useSouschef';
import BonKaart from './BonKaart';
import GmailKaart from './GmailKaart';
import ReceptKaart from './ReceptKaart';
import VoorstelKaart, { type KaartStaat } from './VoorstelKaart';
import s from './souschef.module.css';
import Button from '@/components/Button';
import { wieZoekt } from '@/lib/kantoor/wieZoekt';
import Link from 'next/link';
import { chefLink } from '@/lib/chef/verwijs';
import { useOnderdelen } from '@/lib/useOnderdelen';

function Voorlees({ tekst }: { tekst: string }) {
    const kan = useSyncExternalStore(() => () => {}, () => 'speechSynthesis' in window, () => false);
    const [praat, setPraat] = useState(false);
    if (!kan || !tekst.trim()) return null;
    function klik() {
        const synth = window.speechSynthesis;
        if (praat) { synth.cancel(); setPraat(false); return; }
        synth.cancel();
        const u = new SpeechSynthesisUtterance(tekst.replace(/[*_#`]/g, ''));
        u.lang = 'nl-NL';
        const stem = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('nl'));
        if (stem) u.voice = stem;
        u.onend = () => setPraat(false);
        u.onerror = () => setPraat(false);
        setPraat(true);
        synth.speak(u);
    }
    return <Button variant="ghost" type="button" className={s.voorlees} onClick={klik}>{praat ? '■ Stop' : '▶ Voorlees'}</Button>;
}

/**
 * "Alles klopt": bij meer dan één open bestelkaartje bevestigt deze knop ze
 * één voor één, met dezelfde Ja als op elk kaartje. Wat niet lukt blijft op
 * zijn eigen kaartje staan, met de reden.
 */
function AllesKlopt({ ids, bevestig, bezig, uitslag }: { ids: string[]; bevestig: () => void; bezig: boolean; uitslag: string | null }) {
    if (uitslag) return <div className={`${s.melding} ${s.allesKlopt}`}>{uitslag}</div>;
    return (
        <div className={`${s.knoppen} ${s.allesKlopt}`}>
            <Button variant="ghost" type="button" className={`${s.knop} ${s.knopHoofd}`} disabled={bezig} onClick={bevestig}>
                {bezig ? 'Bezig…' : `Alles klopt (${ids.length} bestellingen)`}
            </Button>
        </div>
    );
}

/** "Gevraagd aan Cijfers", en zolang hij zoekt wat hij doet. */
function Wie({ zoekt, nu }: { zoekt?: string; nu: boolean }) {
    const w = wieZoekt(zoekt);
    if (!w) return null;
    return <div className={s.wie}>{nu ? `${w.zoekt}…` : `Gevraagd aan ${w.kamer.naam}`}</div>;
}

/** Een vraag over smaak, bereiding of een proef: door naar de chef, met de vraag al ingevuld. */
function NaarChef({ vraag }: { vraag: string }) {
    const { werkruimtes } = useOnderdelen();
    const href = chefLink(vraag);
    const aan = werkruimtes.some((w) => w.children.some((i) => i.href === '/keuken/chef'));
    return href && aan ? <div className={s.knoppen}><Link className="btn btn-ghost" href={href}>Vraag dit aan de chef</Link></div> : null;
}

/** Het gesprek van vandaag. Scrolt mee naar beneden terwijl het antwoord binnenkomt. */
/** `ingebed`: de chat staat als blok op een pagina (Vandaag). Dan schuift alleen de lijst zelf mee, niet de hele pagina.
    `kantoor`: het gesprek op /kantoor/gesprek, met erbij welke kamer het uitzocht. */
export default function Berichten({ berichten, bezig, leeg, ingebed = false, kantoor = false }: { berichten: Bubbel[]; bezig: boolean; leeg: React.ReactNode; ingebed?: boolean; kantoor?: boolean }) {
    const einde = useRef<HTMLDivElement>(null);
    const laatste = berichten.at(-1);
    useEffect(() => {
        if (kantoor && berichten.length === 0) return;
        if (!ingebed) { einde.current?.scrollIntoView({ block: 'end' }); return; }
        const lijst = einde.current?.parentElement;
        if (lijst && berichten.length > 0) lijst.scrollTop = lijst.scrollHeight;
    }, [ingebed, kantoor, berichten.length, laatste?.tekst, laatste?.kaarten.length]);

    /* Per kaartje: open, aan het aanpassen of klaar (de kaartjes melden het zelf). */
    const [staat, setStaat] = useState<Record<string, KaartStaat>>({});
    const meld = useCallback((id: string, st: KaartStaat) => setStaat((o) => (o[id] === st ? o : { ...o, [id]: st })), []);
    const [extern, setExtern] = useState<Record<string, 'bezig' | Uitslag>>({});
    const [allesBezig, setAllesBezig] = useState(false);
    const [allesUit, setAllesUit] = useState<string | null>(null);
    /* Tijdens en na "Alles klopt" blijft de knop op zijn plek staan, met de uitslag; een nieuw bericht ruimt hem op. */
    const [lopend, setLopend] = useState<string[] | null>(null);
    const [vorigAantal, setVorigAantal] = useState(berichten.length);
    if (berichten.length !== vorigAantal) { setVorigAantal(berichten.length); setLopend(null); setAllesUit(null); }
    const open = bezig ? [] : openBestelKaartjes(berichten, staat);
    const toon = lopend ?? open;
    /* De knop staat onder de bubbel met het laatste kaartje dat hij bevestigt. */
    const knopBij = toon.length > 1 ? berichten.findLastIndex((b) => b.kaarten.some((k) => k.soort === 'voorstel' && toon.includes(k.voorstelId))) : -1;

    async function allesBevestigen() {
        if (allesBezig) return;
        const ids = open;
        setLopend(ids);
        setAllesBezig(true);
        setAllesUit(null);
        let gelukt = 0;
        for (const id of ids) {
            setExtern((o) => ({ ...o, [id]: 'bezig' }));
            const uit = await bevestigVoorstel({ id }).catch((): Uitslag => ({ ok: false, fout: 'Geen verbinding. Probeer het opnieuw.' }));
            setExtern((o) => ({ ...o, [id]: uit }));
            if (uit.ok) gelukt++;
        }
        setAllesBezig(false);
        setAllesUit(gelukt === ids.length ? `Alle ${ids.length} bestellingen staan erin.` : `${gelukt} van de ${ids.length} staan erin. Bij de rest staat op het kaartje wat er misging.`);
    }

    return (
        <div className={s.berichten}>
            {berichten.length === 0 && leeg}
            {berichten.map((b, i) => b.rol === 'jij' ? (
                <div key={i} className={s.jij}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {b.fotoUrl ? <img className={s.fotoKlein} src={b.fotoUrl} alt="Foto" /> : b.foto ? <span className={s.fotoLabel}>Foto gestuurd</span> : null}
                    {b.tekst}
                </div>
            ) : (
                <div key={i} className={s.souschef}>
                    {kantoor && <Wie zoekt={b.zoekt} nu={bezig && i === berichten.length - 1} />}
                    {b.tekst && <div className={s.antwoord}>{b.tekst}</div>}
                    {b.kaarten.map((k, j) => k.soort === 'recept'
                        ? <ReceptKaart key={`${i}-${j}`} recept={k} />
                        : k.soort === 'bon'
                            ? <BonKaart key={`${i}-${j}`} bon={k} />
                            : k.soort === 'gmail'
                            ? <GmailKaart key={`${i}-${j}`} kaart={k} />
                            : <VoorstelKaart key={k.voorstelId} kaart={k} extern={extern[k.voorstelId]} onStaat={meld} />)}
                    {i === knopBij && <AllesKlopt ids={toon} bevestig={allesBevestigen} bezig={allesBezig} uitslag={allesUit} />}
                    {!(bezig && i === berichten.length - 1) && berichten[i - 1]?.rol === 'jij' && <NaarChef vraag={berichten[i - 1].tekst} />}
                    {b.fout && <div className={s.fout}>{b.fout}</div>}
                    {bezig && i === berichten.length - 1 && !b.fout && (
                        <div className={s.stipjes} aria-label="De souschef denkt na"><span /><span /><span /></div>
                    )}
                    {!(bezig && i === berichten.length - 1) && <Voorlees tekst={b.tekst} />}
                </div>
            ))}
            <div ref={einde} className={s.einde} />
        </div>
    );
}
