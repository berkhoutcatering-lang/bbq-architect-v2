'use client';

/**
 * Fotostraat: foto's van producten uploaden, voor en na vergelijken en kiezen.
 * Eerst maakt software de foto voorzichtig lichter. Op verzoek kijkt AI mee en
 * kiest betere standen; dat kost geld. Een keuze zet niets op de site.
 */
import { useCallback, useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import '@/styles/menu-hub.css';
import '@/styles/fotostraat.css';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { Label, Leeg, Lijst, Melding, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { RUIMTE_WAARSCHUWING, type Fotoregel, type Keuze, type Productkeuze } from '@/lib/kantoor/fotostraat/gedeeld';
import NieuweFoto from './NieuweFoto';
import { post } from './uploaden';
import Vergelijk from './Vergelijk';

interface Stand { fotos: Fotoregel[]; producten: Productkeuze[]; bytes: number }

const dag = (iso: string) => new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
const KEUZE = { na: 'Na gekozen', voor: 'Voor gekozen' } as const;

export default function FotostraatClient() {
    const toast = useToast();
    const [stand, setStand] = useState<Stand | null>(null);
    const [fout, setFout] = useState<string | null>(null);
    const [nieuw, setNieuw] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const [bezig, setBezig] = useState<Keuze | null>(null);

    const [kijkt, setKijkt] = useState(false);

    const laad = useCallback(async () => {
        try {
            const r = await fetch('/api/kantoor/fotostraat', { cache: 'no-store' });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error);
            setStand(j);
            setFout(null);
        } catch {
            setFout('De foto’s zijn niet te laden.');
        }
    }, []);
    useEffect(() => { void laad(); }, [laad]);

    const kies = async (keuze: Keuze) => {
        if (!open) return;
        setBezig(keuze);
        try {
            await post('/api/kantoor/fotostraat/kies', { id: open, keuze });
            setOpen(null);
            await laad();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Dit lukte niet.', 'error');
        } finally {
            setBezig(null);
        }
    };

    const slim = async () => {
        if (!open) return;
        setKijkt(true);
        try {
            await post('/api/kantoor/fotostraat/slim', { id: open });
        } catch (e) {
            toast(e instanceof Error ? e.message : 'Dit lukte niet.', 'error');
        } finally {
            /* Ook na een fout: een gebruikte poging moet meteen te zien zijn. */
            await laad();
            setKijkt(false);
        }
    };

    const fotos = stand?.fotos ?? [], teKiezen = fotos.filter((f) => f.status === 'concept'), gekozen = fotos.filter((f) => f.status !== 'concept');
    const gekozenFoto = fotos.find((f) => f.id === open);
    const sluitVergelijk = useCallback(() => setOpen(null), []);
    const rij = (f: Fotoregel) => (
        <Rij
            key={f.id}
            onClick={() => setOpen(f.id)}
            /* eslint-disable-next-line @next/next/no-img-element -- tijdelijke link uit de privé-opslag */
            voor={(f.keuze === 'voor' ? f.voorUrl : f.naUrl) ? <img className="fs-mini" src={(f.keuze === 'voor' ? f.voorUrl : f.naUrl)!} alt="" loading="lazy" /> : <Camera size={16} />}
            titel={f.product.naam}
            sub={dag(f.gemaakt)}
            rechts={f.status === 'concept' ? <Label toon="let">Kies</Label> : f.keuze ? <Label toon="goed">{KEUZE[f.keuze]}</Label> : <Label>Geen van beide</Label>}
        />
    );

    return (
        <Werkblad>
            <WerkbladKop
                titel="Fotostraat"
                zin="Stuur een foto van een product. Je ziet voor en na, en kiest zelf."
                actie={<Button icon={<Camera size={16} />} disabled={!stand} onClick={() => setNieuw(true)}>Foto toevoegen</Button>}
                uitleg={{
                    intro: 'De foto wordt eerst voorzichtig lichter gemaakt. Met de knop “Beter bewerken met AI” kiest AI het licht per foto, en kijkt daarna of het er nog echt uitziet.',
                    punten: [{ text: 'De AI tekent of verandert niets; de software past alleen licht en kleur aan en zet een fles recht.' }, { text: 'Je origineel blijft altijd bewaard.' }, { text: 'Een gekozen foto gaat niet vanzelf naar de site of de kassa.' }],
                }}
            />
            {fout && <Melding actie={<Button size="sm" variant="ghost" onClick={() => void laad()}>Opnieuw</Button>}>{fout}</Melding>}
            {stand && stand.bytes > RUIMTE_WAARSCHUWING && (
                <Melding>De foto’s hier nemen {Math.round(stand.bytes / 1024 / 1024)} MB in. De gratis opslag van BBQ Architect raakt vol.</Melding>
            )}
            {!stand && !fout && <p className="fs-uitleg" role="status">Laden…</p>}
            {teKiezen.length > 0 && <Lijst kop={`Nog kiezen (${teKiezen.length})`}>{teKiezen.map(rij)}</Lijst>}
            {gekozen.length > 0 && <Lijst kop="Gekozen">{gekozen.map(rij)}</Lijst>}
            {stand && fotos.length === 0 && (
                <Lijst><Leeg icoon={<Camera size={20} />} titel="Nog geen foto’s" tekst="Maak een foto van een product in de winkel en voeg hem toe." /></Lijst>
            )}
            {nieuw && stand && <NieuweFoto producten={stand.producten} onSluit={() => setNieuw(false)} onKlaar={(ids) => { void laad().then(() => { if (ids.length === 1) setOpen(ids[0]!); }); }} />}
            {gekozenFoto && !nieuw && <Vergelijk key={gekozenFoto.id} foto={gekozenFoto} bezig={bezig} kijkt={kijkt} onSlim={() => void slim()} onKies={(k) => void kies(k)} onSluit={sluitVergelijk} />}
        </Werkblad>
    );
}
