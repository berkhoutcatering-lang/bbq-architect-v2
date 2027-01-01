'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, CircleHelp, MoreHorizontal, Search } from 'lucide-react';
import { vindWerkruimte } from '@/lib/navigation';
import { kamerdecor } from './kamerdecor';
import '@/styles/blokken.css';
import '@/styles/werkblad.css';

/**
 * Het werkblad: één vaste opbouw voor elk scherm van BBQ Architect.
 *
 *   Kop (één hoofdknop, de rest onder …, uitleg onder ?), met de tekening van
 *   de kamer waar het scherm in hoort
 *   Op jouw tafel (alleen wat van jou is en nu ergens op wacht)
 *   Cijfers (hooguit vier, als één rustige regel)
 *   Tabs of zoekbalk met filters
 *   Inhoud in blokken of één lijst
 *
 * Waarom: elk scherm had een eigen kop, eigen zoekbalk en eigen filterknoppen,
 * en bovenaan een uitlegblok dat een derde van het scherm kostte. Daardoor
 * moest je op elk scherm opnieuw zoeken waar alles zat. Alle stijl staat in
 * src/styles/werkblad.css en gebruikt alleen themakleuren.
 */

export function Werkblad({ children, maat, className = '' }: { children: ReactNode; maat?: 'smal' | 'breed'; className?: string }) {
    return <div className={`wb vd${maat ? ` wb-${maat}` : ''} ${className}`}>{children}</div>;
}

/* ── Zwevend paneel (menu en uitleg) ─────────────────────────────────── */

function useZweef() {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        function buiten(e: MouseEvent) {
            if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
        }
        function toets(e: KeyboardEvent) {
            if (e.key === 'Escape') setOpen(false);
        }
        document.addEventListener('mousedown', buiten);
        document.addEventListener('keydown', toets);
        return () => {
            document.removeEventListener('mousedown', buiten);
            document.removeEventListener('keydown', toets);
        };
    }, [open]);
    return { open, setOpen, ref };
}

export interface MeerItem {
    label: string;
    icon?: ReactNode;
    onClick?: () => void;
    href?: string;
    gevaarlijk?: boolean;
}

/** De knop met drie puntjes: alles wat je niet elke dag doet. */
export function MeerMenu({ items, label = 'Meer acties' }: { items: MeerItem[]; label?: string }) {
    const { open, setOpen, ref } = useZweef();
    /* Onderaan het scherm klapt het menu omhoog, anders valt het buiten beeld. */
    const [omhoog, setOmhoog] = useState(false);
    if (items.length === 0) return null;
    return (
        <div className="wb-zweef" ref={ref}>
            <button
                type="button"
                className="wb-rond"
                aria-label={label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    const nodig = items.length * 42 + 28;
                    setOmhoog(window.innerHeight - r.bottom < nodig && r.top > nodig);
                    setOpen((v) => !v);
                }}
            >
                <MoreHorizontal size={17} aria-hidden="true" />
            </button>
            {open && (
                <div className={`wb-paneel wb-menu${omhoog ? ' wb-omhoog' : ''}`} role="menu">
                    {items.map((m) =>
                        m.href ? (
                            <Link key={m.label} href={m.href} role="menuitem" className="wb-menu-item" onClick={() => setOpen(false)}>
                                {m.icon}{m.label}
                            </Link>
                        ) : (
                            <button key={m.label} type="button" role="menuitem" className={`wb-menu-item${m.gevaarlijk ? ' wb-gevaar' : ''}`} onClick={() => { setOpen(false); m.onClick?.(); }}>
                                {m.icon}{m.label}
                            </button>
                        ),
                    )}
                </div>
            )}
        </div>
    );
}

export interface Uitleg {
    intro: string;
    punten?: { lead?: string; text: string }[];
}

/** Het vraagteken: de uitleg van het scherm, zonder dat hij ruimte kost. */
export function UitlegKnop({ uitleg }: { uitleg: Uitleg }) {
    const { open, setOpen, ref } = useZweef();
    return (
        <div className="wb-zweef" ref={ref}>
            <button type="button" className="wb-rond" aria-label="Wat kun je hier" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                <CircleHelp size={17} aria-hidden="true" />
            </button>
            {open && (
                <div className="wb-paneel wb-uitleg" role="dialog" aria-label="Wat kun je hier">
                    <p className="wb-uitleg-intro">{uitleg.intro}</p>
                    {uitleg.punten && uitleg.punten.length > 0 && (
                        <ul>
                            {uitleg.punten.map((p, i) => (
                                <li key={i}>{p.lead && <strong>{p.lead} </strong>}{p.text}</li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

/* ── Kop ─────────────────────────────────────────────────────────────── */

interface KopProps {
    titel: string;
    /** Klein getal naast de titel: hoeveel er in de lijst staan. */
    aantal?: number | string | null;
    /** Eén regel onder de titel. Liever een feit ("3 open, € 1.240") dan uitleg. */
    zin?: ReactNode;
    /** Regel boven de titel. Standaard de werkruimte waar je bent. */
    plek?: string;
    /** Terug naar het scherm erboven. `href` voor een echte pagina, `onClick`
     *  als het detail een toestand van hetzelfde scherm is. */
    terug?: { label: string; href?: string; onClick?: () => void };
    /** De ene hoofdknop. */
    actie?: ReactNode;
    /** Hooguit twee stille knoppen ernaast. */
    acties?: ReactNode;
    /** Wat je zelden doet: onder de drie puntjes. */
    meer?: MeerItem[];
    /** De uitleg van het scherm: onder het vraagteken. */
    uitleg?: Uitleg;
}

export function WerkbladKop({ titel, aantal, zin, plek, terug, actie, acties, meer, uitleg }: KopProps) {
    const pathname = usePathname();
    const eigenPlek = plek ?? vindWerkruimte(pathname)?.section.title ?? null;
    const heeftRechts = actie || acties || uitleg || (meer && meer.length > 0);
    return (
        <header className="wb-kop" {...(terug ? {} : kamerdecor(pathname))}>
            <div className="wb-kop-links">
                {(terug || eigenPlek) && (
                    <div className="wb-plek">
                        {terug && terug.href ? (
                            <Link href={terug.href}><ChevronLeft size={13} aria-hidden="true" />{terug.label}</Link>
                        ) : terug ? (
                            <button type="button" className="wb-terug" onClick={terug.onClick}><ChevronLeft size={13} aria-hidden="true" />{terug.label}</button>
                        ) : (
                            <span>{eigenPlek}</span>
                        )}
                    </div>
                )}
                <div className="wb-titelrij">
                    <h1 className="wb-titel">{titel}</h1>
                    {aantal !== undefined && aantal !== null && <span className="wb-aantal">{aantal}</span>}
                </div>
                {zin && <p className="wb-zin">{zin}</p>}
            </div>
            {heeftRechts && (
                <div className="wb-acties">
                    {actie}
                    {acties}
                    {meer && meer.length > 0 && <MeerMenu items={meer} />}
                    {uitleg && <UitlegKnop uitleg={uitleg} />}
                </div>
            )}
        </header>
    );
}

/* ── Op jouw tafel ───────────────────────────────────────────────────── */

export interface TafelTaak {
    /** Een zin in gewone taal: "2 producten zijn bijna op". */
    titel: string;
    sub?: ReactNode;
    /** Naar de plek waar je het doet… */
    href?: string;
    /** …of de lijst eronder filteren. */
    onClick?: () => void;
    /** Dit filter staat nu aan. */
    aan?: boolean;
    /** Eén knop om het meteen te doen, in plaats van het pijltje. */
    knop?: ReactNode;
}

/** Wat er in deze kamer op jou wacht. Geef `false` voor wat er nu niet is; blijft er niets over, dan is de tafel leeg. */
export function Tafel({ taken, laden = false, leeg = 'Niets voor jou op dit moment.' }: { taken: (TafelTaak | false | null | undefined)[]; laden?: boolean; leeg?: string }) {
    const nu = taken.filter((t): t is TafelTaak => Boolean(t));
    /* Een lege tafel is één regel: hij hoort er te staan, maar vraagt geen ruimte. */
    return (
        <section className="wb-lijst wb-tafel" aria-label="Op jouw tafel" data-leeg={laden || nu.length === 0 || undefined}>
            <div className="wb-lijst-kop"><span>Op jouw tafel</span>{!laden && nu.length > 0 && <span className="wb-tafel-aantal">{nu.length}</span>}</div>
            {laden ? <p className="wb-tafel-leeg" role="status">Laden…</p>
                : nu.length === 0 ? <p className="wb-tafel-leeg">{leeg}</p>
                : nu.map((t) => (
                    <div key={t.titel} className="wb-tafel-taak" data-aan={t.aan || undefined}>
                        <Rij titel={t.titel} sub={t.aan ? 'Je ziet alleen deze. Tik om alles te tonen.' : t.sub} href={t.href} onClick={t.onClick} rechts={t.knop} pijl={!t.knop && Boolean(t.href || t.onClick)} />
                    </div>
                ))}
        </section>
    );
}

/* ── Cijfers ─────────────────────────────────────────────────────────── */

export function Cijfers({ children }: { children: ReactNode }) {
    return <div className="vd-raster wb-cijfers">{children}</div>;
}

interface CijferProps {
    kop: string;
    /** Zonder waarde een streepje: liever leeg dan een verzonnen nul. */
    waarde: string | number | null;
    sub?: ReactNode;
    /** Rood getal: hier moet je iets mee. */
    let?: boolean;
    /** Klik brengt je naar het werk… */
    href?: string;
    /** …of filtert de lijst eronder. */
    onClick?: () => void;
    /** Dit cijfer is nu het actieve filter. */
    aan?: boolean;
    breed?: 3 | 4 | 6;
}

/** Eén cijfer. Klikbaar als je er iets mee kunt: naar het werk, of als filter. */
export function Cijfer({ kop, waarde, sub, let: letOp, href, onClick, aan, breed = 3 }: CijferProps) {
    const klikbaar = Boolean(href || onClick);
    const binnen = (
        <>
            <div className="vd-blokkop"><span>{kop}</span>{klikbaar && <ChevronRight size={14} aria-hidden="true" />}</div>
            <div className={`vd-getal${letOp ? ' vd-let' : ''}`}>{waarde ?? '—'}</div>
            {sub && <div className="vd-sub">{sub}</div>}
        </>
    );
    const klas = `vd-blok vd-${breed}${klikbaar ? ' vd-stat' : ''}${aan ? ' wb-stat-aan' : ''}`;
    if (href) return <Link href={href} className={klas}>{binnen}</Link>;
    if (onClick) return <button type="button" className={klas} onClick={onClick} aria-pressed={aan}>{binnen}</button>;
    return <div className={klas}>{binnen}</div>;
}

/* ── Tabbladen binnen een scherm ─────────────────────────────────────── */

export interface TabOptie<T extends string = string> {
    id: T;
    label: string;
    icon?: ReactNode;
    aantal?: number | null;
    /** Rode teller: hier ligt werk. */
    let?: boolean;
    /** Als het tabblad een eigen adres heeft. */
    href?: string;
}

export function Tabs<T extends string>({ opties, actief, onKies, label = 'Onderdelen' }: { opties: TabOptie<T>[]; actief: T; onKies?: (id: T) => void; label?: string }) {
    /* Op de telefoon past niet elke balk: schuif het gekozen tabblad helemaal in beeld. */
    const balk = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const b = balk.current, t = b?.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!b || !t) return;
        const over = t.getBoundingClientRect().right - b.getBoundingClientRect().right, onder = t.getBoundingClientRect().left - b.getBoundingClientRect().left;
        if (over > 0) b.scrollLeft += over + 8;
        else if (onder < 0) b.scrollLeft += onder - 8;
    }, [actief]);
    return (
        <div ref={balk} className="wb-tabs" role="tablist" aria-label={label}>
            {opties.map((o) => {
                const binnen = (
                    <>
                        {o.icon}{o.label}
                        {o.aantal !== undefined && o.aantal !== null && o.aantal > 0 && <span className={`wb-tab-teller${o.let ? ' wb-let' : ''}`}>{o.aantal}</span>}
                    </>
                );
                return o.href ? (
                    <Link key={o.id} href={o.href} role="tab" aria-selected={o.id === actief} className="wb-tab">{binnen}</Link>
                ) : (
                    <button key={o.id} type="button" role="tab" aria-selected={o.id === actief} className="wb-tab" onClick={() => onKies?.(o.id)}>{binnen}</button>
                );
            })}
        </div>
    );
}

/* ── Zoekbalk met filters ────────────────────────────────────────────── */

interface WerkbalkProps {
    zoek?: string;
    onZoek?: (waarde: string) => void;
    zoekTekst?: string;
    /** De filters: meestal <FilterChips />. */
    children?: ReactNode;
    /** Rechts uitgelijnd: sortering, weergave. */
    rechts?: ReactNode;
}

export function Werkbalk({ zoek, onZoek, zoekTekst = 'Zoeken…', children, rechts }: WerkbalkProps) {
    return (
        <div className="wb-balk">
            {onZoek && (
                <label className="wb-zoek">
                    <Search size={16} aria-hidden="true" />
                    <input className="wb-invoer" type="search" value={zoek ?? ''} onChange={(e) => onZoek(e.target.value)} placeholder={zoekTekst} aria-label={zoekTekst} />
                </label>
            )}
            {children}
            {rechts && <div className="wb-balk-rechts">{rechts}</div>}
        </div>
    );
}

export interface ChipOptie<T extends string = string> {
    id: T;
    label: string;
    aantal?: number | null;
    /** Kleur van het bolletje (statuskleur). */
    stip?: string;
}

export function FilterChips<T extends string>({ opties, actief, onKies, label = 'Filter' }: { opties: ChipOptie<T>[]; actief: T; onKies: (id: T) => void; label?: string }) {
    return (
        <div className="wb-chips" role="group" aria-label={label}>
            {opties.map((o) => (
                <button key={o.id} type="button" className="wb-chip" aria-pressed={o.id === actief} onClick={() => onKies(o.id)}>
                    {o.stip && <span className="wb-chip-stip" style={{ background: o.stip }} aria-hidden="true" />}
                    {o.label}
                    {o.aantal !== undefined && o.aantal !== null && <b>{o.aantal}</b>}
                </button>
            ))}
        </div>
    );
}

/* ── Lijst ───────────────────────────────────────────────────────────── */

export function Lijst({ kop, rechts, voet, children }: { kop?: ReactNode; rechts?: ReactNode; voet?: ReactNode; children: ReactNode }) {
    return (
        <div className="wb-lijst">
            {(kop || rechts) && <div className="wb-lijst-kop"><span>{kop}</span>{rechts}</div>}
            {children}
            {voet && <div className="wb-lijst-voet">{voet}</div>}
        </div>
    );
}

interface RijProps {
    /** Icoon, letter of plaatje vooraan. */
    voor?: ReactNode;
    titel: ReactNode;
    sub?: ReactNode;
    /** Tussen tekst en rechterkant; valt weg op de telefoon. */
    midden?: ReactNode;
    /** Bedrag, label, knoppen. */
    rechts?: ReactNode;
    href?: string;
    onClick?: () => void;
    /** Pijltje aan het eind (standaard als de rij klikbaar is). */
    pijl?: boolean;
}

export function Rij({ voor, titel, sub, midden, rechts, href, onClick, pijl }: RijProps) {
    const klikbaar = Boolean(href || onClick);
    const binnen = (
        <>
            {voor !== undefined && <span className="wb-rij-voor" aria-hidden="true">{voor}</span>}
            <span className="wb-rij-tekst">
                <span className="wb-rij-titel">{titel}</span>
                {sub && <span className="wb-rij-sub">{sub}</span>}
            </span>
            {midden && <span className="wb-rij-midden wb-alleen-breed">{midden}</span>}
            {rechts && <span className="wb-rij-rechts">{rechts}</span>}
            {(pijl ?? klikbaar) && <ChevronRight size={16} className="wb-pijl wb-alleen-breed" aria-hidden="true" />}
        </>
    );
    if (href) return <Link href={href} className="wb-rij">{binnen}</Link>;
    if (onClick) {
        /* Een div met knoprol: in de rij mogen zo ook echte knoppen staan. */
        return (
            <div className="wb-rij wb-klikbaar" role="button" tabIndex={0} onClick={onClick}
                onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); } }}>
                {binnen}
            </div>
        );
    }
    return <div className="wb-rij">{binnen}</div>;
}

export type LabelToon = 'goed' | 'let' | 'fout' | 'info' | 'merk' | 'stil';

export function Label({ toon = 'stil', children }: { toon?: LabelToon; children: ReactNode }) {
    return <span className={`wb-label${toon !== 'stil' ? ` wb-${toon}` : ''}`}>{children}</span>;
}

export function Leeg({ icoon, titel, tekst, actie }: { icoon?: ReactNode; titel: string; tekst?: ReactNode; actie?: ReactNode }) {
    return (
        <div className="wb-leeg">
            {icoon && <div className="wb-leeg-icoon" aria-hidden="true">{icoon}</div>}
            <b>{titel}</b>
            {tekst && <p>{tekst}</p>}
            {actie}
        </div>
    );
}

/** Eén regel boven de inhoud als er iets niet klopt, met wat je eraan doet. */
export function Melding({ icoon, children, actie }: { icoon?: ReactNode; children: ReactNode; actie?: ReactNode }) {
    return (
        <div className="wb-melding" role="status">
            {icoon}<span>{children}</span>{actie}
        </div>
    );
}

export { Blok } from '@/components/dashboard/today/Blokken';
