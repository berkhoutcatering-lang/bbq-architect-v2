'use client';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Smartphone, X } from 'lucide-react';
import Button from '@/components/Button';
import { beginschermWijze, safariLink, startPad } from '@/lib/souschef/beginscherm';
import s from './souschef.module.css';

type InstalleerVraag = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

interface Toestel { standalone: boolean; startPad: string | null; ios: boolean }

function leesToestel(): Toestel {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const ua = nav.userAgent;
    let kluis: Storage | null = null;
    try { kluis = window.sessionStorage; } catch { /* geen opslag */ }
    return {
        standalone: window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true,
        startPad: startPad(kluis, window.location.pathname),
        /* Een iPad meldt zich als Mac; die herken je aan het aanraakscherm. */
        ios: /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document),
    };
}

/* Het toestel verandert niet tijdens een bezoek: één keer lezen, en op de server is het onbekend. */
let bewaard: Toestel | null = null;
const toestelNu = () => (bewaard ??= leesToestel());
const geenAbonnement = () => () => {};

/** Het toestel waarop de souschef draait; null zolang dat nog niet bekend is (op de server). */
export function useToestel(): Toestel | null {
    return useSyncExternalStore(geenAbonnement, toestelNu, () => null);
}

/**
 * De knop "Op beginscherm" in de kop van de souschef, met de uitleg die bij dit toestel past.
 * Staat de souschef er al (geopend vanaf zijn eigen icoon), dan is er geen knop.
 */
export default function Beginscherm({ meteenOpen = false }: { meteenOpen?: boolean }) {
    const toestel = useToestel();
    const [vraag, setVraag] = useState<InstalleerVraag | null>(null);
    const [open, setOpen] = useState(meteenOpen);
    const [gelukt, setGelukt] = useState(false);
    const [gekopieerd, setGekopieerd] = useState<boolean | null>(null);
    const titel = useId();

    useEffect(() => {
        const url = new URL(window.location.href);
        if (url.searchParams.has('beginscherm')) {
            /* Het adres weer kaal: wat de telefoon op het beginscherm zet is het adres van dit moment. */
            url.searchParams.delete('beginscherm');
            window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        }
        const opVraag = (e: Event) => { e.preventDefault(); setVraag(e as InstalleerVraag); };
        const opKlaar = () => { setGelukt(true); setVraag(null); };
        window.addEventListener('beforeinstallprompt', opVraag);
        window.addEventListener('appinstalled', opKlaar);
        return () => { window.removeEventListener('beforeinstallprompt', opVraag); window.removeEventListener('appinstalled', opKlaar); };
    }, []);

    useEffect(() => {
        if (!open) return;
        const toets = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', toets);
        return () => window.removeEventListener('keydown', toets);
    }, [open]);

    if (!toestel) return null;
    const wijze = beginschermWijze({ ...toestel, prompt: vraag !== null });
    if (wijze === 'staat-er-al' || (gelukt && !open)) return null;

    const adres = `${window.location.origin}/souschef`;

    async function installeer() {
        if (!vraag) return;
        await vraag.prompt();
        const keuze = await vraag.userChoice;
        setVraag(null);
        if (keuze.outcome === 'accepted') setGelukt(true);
    }

    async function kopieer() {
        try { await navigator.clipboard.writeText(adres); setGekopieerd(true); } catch { setGekopieerd(false); }
    }

    const kopieerKnop = (
        <>
            <div className={s.bladAdres}>{adres.replace(/^https?:\/\//, '')}</div>
            <div className={s.knoppen}>
                <Button variant="ghost" type="button" className={s.knop} onClick={kopieer}>{gekopieerd ? 'Gekopieerd' : 'Kopieer de link'}</Button>
            </div>
            {gekopieerd === false && <div className={`${s.melding} ${s.fout}`}>Kopiëren lukte niet. Typ het adres hierboven over.</div>}
        </>
    );

    let inhoud;
    if (gelukt) {
        inhoud = <p>Gelukt. De Souschef staat nu als eigen app tussen je andere apps.</p>;
    } else if (wijze === 'direct') {
        inhoud = (
            <>
                <p>Eén tik en de Souschef staat als eigen app tussen je andere apps.</p>
                <div className={s.knoppen}>
                    <Button variant="ghost" type="button" className={`${s.knop} ${s.knopHoofd}`} onClick={installeer}>Zet op beginscherm</Button>
                </div>
            </>
        );
    } else if (wijze === 'iphone') {
        inhoud = (
            <>
                <ol className={s.stappen}>
                    <li>Tik op de deelknop van je browser: het vierkantje met de pijl omhoog. Zie je hem niet, tik dan eerst op de drie puntjes.</li>
                    <li>Schuif omlaag en kies <b>Zet op beginscherm</b>.</li>
                    <li>Tik rechtsboven op <b>Voeg toe</b>.</li>
                </ol>
                <p className={s.melding}>Daarna open je de Souschef met zijn eigen icoon. Het kan zijn dat je daar één keer opnieuw moet inloggen.</p>
            </>
        );
    } else if (wijze === 'andere-browser') {
        inhoud = (
            <>
                <p>Je zit nu in de app van BBQ Architect. Een eigen icoon voor de Souschef maak je in {toestel.ios ? 'Safari' : 'je gewone browser'}: open daar deze pagina en tik opnieuw op &ldquo;Op beginscherm&rdquo;.</p>
                {toestel.ios && (
                    <div className={s.knoppen}>
                        <a className={`${s.knop} ${s.knopHoofd}`} href={safariLink(window.location.origin)}>Open in Safari</a>
                    </div>
                )}
                <p className={s.melding}>{toestel.ios ? 'Gebeurt er niets? Kopieer dan de link en plak hem in Safari.' : 'Kopieer de link en plak hem in je browser.'}</p>
                {kopieerKnop}
            </>
        );
    } else {
        inhoud = (
            <>
                <p>Open het menu van je browser (de drie puntjes) en kies <b>Toevoegen aan startscherm</b> of <b>App installeren</b>.</p>
                <p className={s.melding}>Zit je achter de computer? Open deze link dan op je telefoon en tik daar op &ldquo;Op beginscherm&rdquo;.</p>
                {kopieerKnop}
            </>
        );
    }

    return (
        <>
            {open && (
                <div className={s.bladAchter} onClick={() => setOpen(false)}>
                    <div className={s.blad} role="dialog" aria-modal="true" aria-labelledby={titel} onClick={(e) => e.stopPropagation()}>
                        <div className={s.bladKop}>
                            <div id={titel} className={s.kaartTitel}>Souschef op je beginscherm</div>
                            <Button variant="ghost" type="button" className={s.bladSluit} aria-label="Sluiten" onClick={() => setOpen(false)}><X size={20} aria-hidden="true" /></Button>
                        </div>
                        {inhoud}
                    </div>
                </div>
            )}
            {!gelukt && (
                <Button variant="ghost" type="button" className={s.kopKnop} onClick={() => { setGekopieerd(null); setOpen(true); }}>
                    <Smartphone size={15} aria-hidden="true" /> Op beginscherm
                </Button>
            )}
        </>
    );
}
