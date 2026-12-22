'use client';

/**
 * Het gebouw: bovenin de kamer waar je bent, eronder de lift met alle getekende
 * kamers. Er is altijd maar één kamer geladen. Alleen lezen.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Button from '@/components/Button';
import type { KamerView, PopSoort } from '@/lib/kantoor/hotel/bezetting';
import KamerDoek, { WOORD } from './KamerDoek';
import h from './hotel.module.css';
import s from './gebouw.module.css';

const SOORT: Record<PopSoort, string> = { software: 'Software', ai: 'AI-medewerker', manager: 'Manager (software)', reviewer: 'Controle', mens: 'Mensenwerk', post: 'Post tussen kamers' };
const tijd = (iso: string) => new Date(iso).toLocaleString('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Elke minuut de stand opnieuw ophalen, alleen als het scherm open staat. */
export function useVerversing(aan: boolean) {
    const router = useRouter();
    useEffect(() => {
        if (!aan) return;
        const t = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, 60_000);
        return () => clearInterval(t);
    }, [aan, router]);
}

/** De getekende kamer met het bord eronder en het kaartje per poppetje. */
export function GetekendeKamer({ view, avond }: { view: KamerView; avond?: boolean }) {
    const [open, setOpen] = useState<string | null>(null);
    useEffect(() => {
        if (!open) return;
        const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
        window.addEventListener('keydown', esc);
        return () => window.removeEventListener('keydown', esc);
    }, [open]);
    const p = view.poppen.find((x) => x.id === open);
    const regels = ([['Wacht op jou', view.tel.wacht_op_jou, 'wacht_op_jou'], ['Vast', view.tel.vast, 'vast'], ['Bezig', view.tel.bezig, 'bezig'], ['In de rij', view.tel.wacht, 'wacht'], ['Klaar vandaag', view.tel.klaar, 'klaar']] as const).filter((r) => r[1] > 0);
    return (
        <>
            <KamerDoek view={view} kies={setOpen} avond={avond} />
            {regels.length > 0 && (view.slug === 'penthouse' || view.slug === 'lobby') ? (
                <p className={s.rustig}>{view.zin}</p>
            ) : regels.length > 0 ? (
                <ul className={s.tel} aria-label={`Bord van ${view.naam}`}>
                    {regels.map(([w, n, st]) => <li key={st} data-status={st}><b>{n}</b> {w}</li>)}
                    {view.buitenBeeld > 0 && <li>Nog <b>{view.buitenBeeld}</b> buiten beeld</li>}
                </ul>
            ) : (
                <p className={s.rustig}>{view.letOp ? `${view.zin}. ${view.letOp}` : view.slug === 'penthouse' ? 'Rustig. Er is niets dat op jou wacht.' : view.slug === 'lobby' ? 'Rustig. Er is niets onderweg.' : view.slug === 'bibliotheek' ? 'Hier staan jouw regels. Elke kamer werkt hiernaar.' : view.zin === 'Staat uit' ? 'Deze kamer is klaar, maar staat nog uit.' : 'Rustig. Geen opdrachten in deze kamer.'}</p>
            )}
            {p && (
                <>
                    <div className={h.kaartachter} onClick={() => setOpen(null)} aria-hidden />
                    <div className={h.kaart} role="dialog" aria-modal="true" aria-label={p.naam}>
                        <div className={h.kaartkop}>
                            <h2 className={h.kaarttitel}>{p.naam}</h2>
                            <Button type="button" variant="ghost" size="sm" className={h.sluit} onClick={() => setOpen(null)}>Sluiten</Button>
                        </div>
                        <p className={s.soort}>{SOORT[p.soort]} · {view.naam}</p>
                        <dl className={h.velden}>
                            {p.rol !== p.naam && (<><dt>Rol</dt><dd>{p.rol}</dd></>)}
                            <dt>Nu</dt><dd>{p.opdracht.onderwerp}</dd>
                            <dt>Status</dt><dd>{WOORD[p.status]}{p.opdracht.fout ? `: ${p.opdracht.fout}` : ''}</dd>
                            <dt>Sinds</dt><dd>{tijd(p.opdracht.sinds)}</dd>
                            <dt>Kosten</dt><dd>€ {(p.opdracht.kostenCents / 100).toFixed(2).replace('.', ',')}</dd>
                        </dl>
                    </div>
                </>
            )}
        </>
    );
}

export default function HotelGebouw({ views, voorbeeld, vers = true, avond }: { views: KamerView[]; voorbeeld: boolean; vers?: boolean; avond?: boolean }) {
    const [slug, setSlug] = useState(views[0].slug);
    useVerversing(vers && !voorbeeld);
    const view = views.find((v) => v.slug === slug) ?? views[0];
    const vb = voorbeeld ? '?voorbeeld=1' : '';
    const boven = useRef<HTMLElement>(null);
    /* De lift is langer dan het scherm: na een keuze de kamer weer in beeld. */
    const ga = (naar: KamerView['slug']) => {
        setSlug(naar);
        if ((boven.current?.getBoundingClientRect().top ?? 0) < 0) boven.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    const verder = view.slug === 'penthouse' ? { href: '/kantoor/vandaag', tekst: 'Naar mijn lijstje' } : view.slug === 'lobby' ? null : view.slug === 'bibliotheek' ? { href: `/kantoor/bibliotheek${vb}`, tekst: 'Lees de regels' } : { href: `/kantoor/kamer/${view.slug}${vb}`, tekst: `Open ${view.naam}` };
    return (
        <section aria-label="Het gebouw" ref={boven}>
            <GetekendeKamer key={view.slug} view={view} avond={avond} />
            {verder && <Link href={verder.href} className={`${h.knop} ${s.verder}`}>{verder.tekst}</Link>}
            <nav className={s.lift} aria-label="Lift: kies een kamer">
                {views.map((v) => (
                    <Button key={v.slug} type="button" variant="ghost" className={s.etage} aria-pressed={v.slug === view.slug} onClick={() => ga(v.slug)}>
                        <span className={s.lamp} data-status={v.lampje ?? 'leeg'} />
                        <span className={s.naam}>{v.naam}</span>
                        <span className={s.zin}>{v.zin}</span>
                    </Button>
                ))}
            </nav>
        </section>
    );
}
