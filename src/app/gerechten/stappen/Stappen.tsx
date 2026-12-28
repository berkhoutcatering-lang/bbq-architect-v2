'use client';

/** De tien best verkochte gerechten, elk met een voorstel voor de stappen uit het eigen recept. Er wordt niets bewaard zonder een tik. */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, X } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { Label, Leeg, Lijst, Melding, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { minutenZin } from '@/lib/keukenplanner/duur';
import type { GerechtVoorstel, StappenStand } from '@/lib/keukenplanner/topTienLaden';
import type { BewaarUitkomst } from './actions';
import s from './stappen.module.css';

const DATUM = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const datum = (dag: string) => DATUM.format(new Date(`${dag}T12:00:00Z`));
const getal = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 2 });

/** Winkel en opdrachten naast elkaar: het zijn stuks en personen, dus nooit één getal. */
function verkoopZin(v: GerechtVoorstel['verkoop']): string {
    if (!v) return 'Staat niet in de top tien';
    const { keer, personen, onbekend } = v.opdrachten;
    const opdracht = !keer ? 'niet bij opdrachten' : `opdrachten: ${personen ? `${getal.format(personen)} personen in ` : ''}${keer} keer${onbekend ? ` (${onbekend === keer ? 'aantal personen onbekend' : `bij ${onbekend} is het aantal personen onbekend`})` : ''}`;
    return `${v.winkel ? `Winkel: ${getal.format(v.winkel)} stuks` : 'Niet in de winkel'}, ${opdracht}`;
}

const tijdZin = (zonder: number) => (zonder ? `${zonder} zonder tijd` : 'overal staat een tijd bij');

interface Regel { nr: number; tekst: string; actief: string; wachten: string; graden: string }
const uitGetal = (n: number | null) => (n == null ? '' : String(n));
const naarGetal = (t: string) => (t.trim() ? Number(t.replace(',', '.')) : null);
const heel = (n: number | null) => n === null || (Number.isInteger(n) && n > 0);

function Lade({ gerecht, bewaar, sluit }: { gerecht: GerechtVoorstel; bewaar: (input: unknown) => Promise<BewaarUitkomst>; sluit: (goed: boolean) => void }) {
    const toast = useToast();
    const [regels, setRegels] = useState<Regel[]>(() => gerecht.stappen.map((x) => ({ nr: x.nr, tekst: x.tekst, actief: uitGetal(x.actiefMin), wachten: uitGetal(x.passiefMin), graden: uitGetal(x.tempC) })));
    const [bezig, setBezig] = useState(false);
    const [fout, setFout] = useState<string | null>(null);
    const dicht = useRef<HTMLButtonElement>(null), lade = useRef<HTMLElement>(null);
    useEffect(() => { dicht.current?.focus(); }, []);
    useEffect(() => {
        const toets = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !bezig) sluit(false);
            if (e.key !== 'Tab' || !lade.current) return;
            /* De lade ligt over de lijst: tab blijft erbinnen. */
            const dingen = [...lade.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, a[href]')], eerste = dingen[0], laatste = dingen.at(-1);
            if (e.shiftKey && document.activeElement === eerste) { e.preventDefault(); laatste?.focus(); } else if (!e.shiftKey && document.activeElement === laatste) { e.preventDefault(); eerste?.focus(); }
        };
        window.addEventListener('keydown', toets);
        return () => window.removeEventListener('keydown', toets);
    }, [sluit, bezig]);

    const bij = new Map(gerecht.stappen.map((x) => [x.nr, x]));
    const zet = (nr: number, deel: Partial<Regel>) => setRegels((r) => r.map((x) => (x.nr === nr ? { ...x, ...deel } : x)));
    const fouten = regels.some((r) => !r.tekst.trim() || !heel(naarGetal(r.actief)) || !heel(naarGetal(r.wachten)) || (r.graden.trim() && !(naarGetal(r.graden)! > 0)));
    const zonder = regels.filter((r) => !r.actief.trim() && !r.wachten.trim()).length;
    const stuur = async () => {
        if (bezig) return;
        setBezig(true); setFout(null);
        const uit = await bewaar({ gerechtId: gerecht.id, gezien: gerecht.stappen.map((x) => x.tekst), stappen: regels.map((r) => ({ nr: r.nr, tekst: r.tekst.trim(), actiefMin: naarGetal(r.actief), passiefMin: naarGetal(r.wachten), tempC: naarGetal(r.graden) })) }).catch(() => ({ error: 'Dat lukte niet. Kijk of je internet hebt.' }));
        setBezig(false);
        if ('error' in uit) { setFout(uit.error); return; }
        toast(uit.data.let ?? `${uit.data.stappen === 1 ? 'De stap staat' : `${uit.data.stappen} stappen staan`} bij ${gerecht.naam}.`, uit.data.let ? 'info' : 'success');
        sluit(true);
    };
    return (
        <>
            <div className={s.waas} onClick={() => { if (!bezig) sluit(false); }} aria-hidden />
            <aside ref={lade} className={s.lade} role="dialog" aria-modal="true" aria-label={`Stappen van ${gerecht.naam}`}>
                <header className={s.kop}>
                    <h2>{gerecht.naam}</h2>
                    <button ref={dicht} type="button" className={s.dicht} onClick={() => sluit(false)} disabled={bezig} aria-label="Sluiten"><X size={20} aria-hidden /></button>
                </header>
                <p className={s.uitleg}>Zo staat het in het recept{gerecht.porties ? ` (voor ${gerecht.porties} porties, kijk dat ook even na)` : ' (voor hoeveel porties staat er niet)'}. Een tijd die er niet staat is leeg. Weet je hem, vul hem dan in; anders laat je hem leeg.</p>
                <ol className={s.stappen}>
                    {regels.map((r, i) => {
                        const was = bij.get(r.nr)!, leeg = !r.actief.trim() && !r.wachten.trim();
                        return (
                            <li key={r.nr}>
                                <div className={s.stapkop}><strong>Stap {i + 1}</strong>{was.bouwsteen && <span>{was.bouwsteen}</span>}<button type="button" onClick={() => setRegels(regels.filter((x) => x.nr !== r.nr))} aria-label={`Stap ${i + 1} weghalen`}>Weghalen</button></div>
                                <textarea aria-label={`Tekst van stap ${i + 1}`} rows={2} maxLength={2000} value={r.tekst} onChange={(e) => zet(r.nr, { tekst: e.target.value })} />
                                <div className={s.velden}>
                                    <label>Werk<span><input inputMode="numeric" value={r.actief} placeholder="leeg" aria-invalid={!heel(naarGetal(r.actief)) || undefined} onChange={(e) => zet(r.nr, { actief: e.target.value })} /> min</span></label>
                                    <label>Wachten<span><input inputMode="numeric" value={r.wachten} placeholder="leeg" aria-invalid={!heel(naarGetal(r.wachten)) || undefined} onChange={(e) => zet(r.nr, { wachten: e.target.value })} /> min</span></label>
                                    <label>Stand<span><input inputMode="numeric" value={r.graden} placeholder="leeg" onChange={(e) => zet(r.nr, { graden: e.target.value })} /> °C</span></label>
                                </div>
                                {leeg && <p className={s.nog}>Tijd nog invullen.{was.let ? ` ${was.let}` : ''}</p>}
                                {!leeg && (naarGetal(r.wachten) ?? 0) >= 60 && heel(naarGetal(r.wachten)) && <p className={s.klein}>Dat is {minutenZin(naarGetal(r.wachten)!)} wachten.</p>}
                            </li>
                        );
                    })}
                </ol>
                {!regels.length && <p className={s.uitleg}>Je hebt alles weggehaald. <button type="button" className={s.terug} onClick={() => sluit(false)}>Sluit zonder te bewaren</button></p>}
                <footer className={s.voet}>
                    {fout && <p className={s.fout} role="alert">{fout}</p>}
                    <p className={s.klein}>{regels.length} {regels.length === 1 ? 'stap' : 'stappen'}, {tijdZin(zonder)}. Allergenen en houdbaarheid veranderen niet.</p>
                    <Button className={s.ja} icon={<Check size={18} aria-hidden />} loading={bezig} disabled={!regels.length || fouten} onClick={() => void stuur()}>Klopt, zet bij het gerecht</Button>
                </footer>
            </aside>
        </>
    );
}

const STATUS = { voorstel: { tekst: 'Voorstel klaar', toon: 'let' }, heeft: { tekst: 'Heeft al stappen', toon: 'goed' }, geen: { tekst: 'Geen bereiding gevonden', toon: 'stil' } } as const;

function Los({ stand }: { stand: StappenStand }) {
    const { artikelen, menunamen, zonderMenu } = stand.nietGekoppeld;
    if (!artikelen.length && !menunamen.length && !zonderMenu) return null;
    const eerste = (namen: string[]) => `${namen.slice(0, 5).join(', ')}${namen.length > 5 ? ` en nog ${namen.length - 5}` : ''}`;
    return (
        <Lijst kop="Telt niet mee">
            {artikelen.length > 0 && <Rij titel={`${artikelen.length} ${artikelen.length === 1 ? 'winkelartikel hoort' : 'winkelartikelen horen'} nog niet bij een gerecht`} sub={eerste(artikelen.map((a) => `${a.naam} (${getal.format(a.aantal)})`))} />}
            {menunamen.length > 0 && <Rij titel={`${menunamen.length} ${menunamen.length === 1 ? 'naam' : 'namen'} op een menu zonder gerecht`} sub={eerste(menunamen.map((m) => m.naam))} />}
            {zonderMenu > 0 && <Rij titel={`${zonderMenu} ${zonderMenu === 1 ? 'opdracht' : 'opdrachten'} zonder menu`} sub="Daarvan weten we niet wat er gegeten is." />}
        </Lijst>
    );
}

export default function Stappen({ stand, open: beginOpen, bewaar }: { stand: StappenStand | null; open: string | null; bewaar: (input: unknown) => Promise<BewaarUitkomst> }) {
    const router = useRouter();
    const [open, setOpen] = useState<string | null>(beginOpen);
    const gerecht = stand?.gerechten.find((g) => g.id === open && g.status === 'voorstel');
    const klaar = stand?.gerechten.filter((g) => g.status === 'voorstel').length ?? 0, top = stand?.gerechten.filter((g) => g.verkoop).length ?? 0;
    return (
        <Werkblad>
            <WerkbladKop titel="Stappen bij gerechten" terug={{ label: 'Gerechten', href: '/gerechten' }} zin={!stand ? undefined : klaar ? `${klaar} ${klaar === 1 ? 'voorstel ligt' : 'voorstellen liggen'} klaar om na te kijken.` : 'Er ligt geen voorstel klaar.'}
                uitleg={{ intro: 'Met stappen bij een gerecht kan het kantoor een grote klus verdelen in kleine taken. Het voorstel komt woord voor woord uit je eigen recept.', punten: [{ text: 'Een tijd staat er alleen als hij in die zin staat. Anders is hij leeg.' }, { text: 'Er wordt niets bewaard zonder dat jij op de knop tikt.' }] }} />
            {!stand && <Melding>De gerechten konden niet gelezen worden. Ververs de pagina om het nog eens te proberen.</Melding>}
            {stand && stand.mist.length > 0 && <Melding>Niet te lezen: {stand.mist.join(', ')}. De volgorde klopt dus misschien niet.</Melding>}
            {stand && <>
                <Lijst kop={top === 10 ? 'De tien best verkochte gerechten' : 'De best verkochte gerechten'} rechts={top || undefined}>
                    {stand.gerechten.map((g) => (
                        <Rij key={g.id} titel={g.naam} sub={<span className={s.sub}>{verkoopZin(g.verkoop)}{g.status === 'voorstel' ? `. ${g.stappen.length} ${g.stappen.length === 1 ? 'stap' : 'stappen'}, ${tijdZin(g.stappen.filter((x) => x.actiefMin == null && x.passiefMin == null).length)}` : g.status === 'heeft' ? `. ${g.aantal} ${g.aantal === 1 ? 'stap' : 'stappen'}` : '. Vul eerst de bereiding in bij het gerecht'}</span>}
                            rechts={<Label toon={STATUS[g.status].toon}>{STATUS[g.status].tekst}</Label>} {...(g.status === 'voorstel' ? { onClick: () => setOpen(g.id) } : { href: `/gerechten/${g.id}` })} />
                    ))}
                    {!stand.gerechten.length && <Leeg titel="Nog niets te laten zien" tekst="Er is in deze periode geen verkoop gevonden die bij een gerecht hoort." />}
                </Lijst>
                <p className={s.klein}>Geteld van {datum(stand.van)} tot en met {datum(stand.tot)}{top > 0 && top < 10 ? `. Er zijn er ${top}, want meer gerechten met verkoop zijn er niet gevonden` : ''}. De volgorde is stuks en personen bij elkaar.</p>
                <Los stand={stand} />
            </>}
            {gerecht && <Lade key={gerecht.id} gerecht={gerecht} bewaar={bewaar} sluit={(goed) => { setOpen(null); if (goed) router.refresh(); }} />}
        </Werkblad>
    );
}
