'use client';

/**
 * De datums op Leveringen: alle gestickerde stuks die nog in de winkel liggen, vroegste THT
 * eerst, per product en datum gebundeld. Per bundel (of per stuk): naar de
 * keuken (afwijking keuken_verbruik) of weggooien (derving_tht). Is de datum
 * voorbij, dan kan alleen weggooien. Wat verder weg ligt, staat onder "Later"
 * ingeklapt.
 */
import { Fragment, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarCheck, ChefHat, ChevronDown, Package, Trash2 } from 'lucide-react';
import Button from '@/components/Button';
import { Label, Leeg, Lijst, Rij, type LabelToon } from '@/components/werkblad/Werkblad';
import { useToast } from '@/components/Toast';
import { formatEur, formatNumber } from '@/lib/format';
import type { DatumGroep, Urgentie } from '@/lib/winkel/afdelingen';
import { boekStukAf } from '../actions';
import OpruimLade from './OpruimLade';

const euro = (cents: number) => formatEur(cents / 100);
const datumKort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
const LABEL: Record<Urgentie, string> = { over: 'Over de datum', vandaag: 'Vandaag de laatste dag', morgen: 'Morgen de laatste dag', bijna: 'Over twee dagen', later: 'Later' };
const TOON: Record<Urgentie, LabelToon> = { over: 'fout', vandaag: 'fout', morgen: 'let', bijna: 'let', later: 'stil' };
const weg: React.CSSProperties = { color: 'var(--status-danger-text)' };
/* In de kop van een lijst staat alles in kleine hoofdletters; het telletje niet. */
const gewoon: React.CSSProperties = { textTransform: 'none', letterSpacing: 0 };
const loopt: React.CSSProperties = { whiteSpace: 'normal' };

/** Vanaf zoveel stuks over de datum kun je ze in één keer schoon tellen. */
const OPRUIMEN_VANAF = 5;

export type Groep = DatumGroep & { naam: string; afdeling: string | null };

export default function DatumLijst({ groepen }: { groepen: Groep[] }) {
    const router = useRouter();
    const toast = useToast();
    const [bezig, start] = useTransition();
    const [toonLater, setToonLater] = useState(false);
    const [open, setOpen] = useState<string | null>(null);
    const [opruimen, setOpruimen] = useState(false);

    const urgent = groepen.filter((g) => g.urgentie !== 'later');
    const later = groepen.filter((g) => g.urgentie === 'later');
    const stuksIn = (lijst: Groep[]) => lijst.reduce((n, g) => n + g.stuks.length, 0);

    const afboeken = (ids: string[], wat: 'afgeschreven' | 'naar_keuken', naam: string) => start(async () => {
        const r = await boekStukAf({ stukIds: ids, wat });
        if ('error' in r) { toast(r.error, 'error'); return; }
        toast(wat === 'naar_keuken' ? `${ids.length} × ${naam} naar de keuken.` : `${ids.length} × ${naam} weggegooid (derving).`, 'success');
        router.refresh();
    });

    const rij = (g: Groep) => {
        const sleutel = `${g.product_id}|${g.tht}`;
        const ids = g.stuks.map((s) => s.id);
        /* Een pakje met een prijscode (Veerbeek) heeft geen gewicht: dan tellen we pakjes. */
        const gewogen = g.stuks.filter((x) => x.gewicht_g != null);
        const gewicht = gewogen.reduce((s, x) => s + (x.gewicht_g ?? 0), 0);
        const hoeveel = gewogen.length ? `${formatNumber(gewicht)} g` : `${g.stuks.length} ${g.stuks.length === 1 ? 'pakje' : 'pakjes'}`;
        const waarde = g.stuks.reduce((s, x) => s + x.prijs_cents, 0);
        /* Met meer dan één stuk klapt de regel open: dan kun je ze ook los afboeken. */
        const perStuk = g.stuks.length > 1;
        const magKeuken = g.urgentie !== 'over';
        return (
            <Fragment key={sleutel}>
                <Rij
                    onClick={perStuk ? () => setOpen(open === sleutel ? null : sleutel) : undefined}
                    pijl={false}
                    titel={<span style={loopt}>{g.stuks.length} × {g.naam}</span>}
                    sub={<span style={loopt}>THT {datumKort(g.tht)} · {hoeveel} · {euro(waarde)}{g.afdeling ? ` · ${g.afdeling}` : ''}</span>}
                    rechts={
                        <span style={{ display: 'contents' }} onClick={(e) => e.stopPropagation()}>
                            {magKeuken && <Button variant="ghost" size="sm" icon={<ChefHat size={14} />} disabled={bezig} onClick={() => afboeken(ids, 'naar_keuken', g.naam)}>Naar de keuken</Button>}
                            <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} style={weg} disabled={bezig} onClick={() => afboeken(ids, 'afgeschreven', g.naam)}>Weggooien</Button>
                        </span>
                    }
                />
                {open === sleutel && perStuk && (
                    <div style={{ display: 'grid', gap: 4, padding: '2px 20px 12px' }}>
                        {g.stuks.map((s) => (
                            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--muted)' }}>
                                <span style={{ flex: 1, minWidth: 0 }}>{s.gewicht_g == null ? 'pakje' : `${formatNumber(s.gewicht_g)} g`} · {euro(s.prijs_cents)}</span>
                                {magKeuken && <Button variant="ghost" size="sm" disabled={bezig} onClick={() => afboeken([s.id], 'naar_keuken', g.naam)}>keuken</Button>}
                                <Button variant="ghost" size="sm" style={weg} disabled={bezig} onClick={() => afboeken([s.id], 'afgeschreven', g.naam)}>weg</Button>
                            </div>
                        ))}
                    </div>
                )}
            </Fragment>
        );
    };

    if (groepen.length === 0) {
        return <div className="wb-lijst"><Leeg icoon={<Package size={20} />} titel="Er ligt niets gestickerd in de winkel" /></div>;
    }

    return (
        <>
            {urgent.length === 0 ? (
                <Lijst>
                    <Rij voor={<CalendarCheck size={18} />} titel={<span style={loopt}>Niets gaat de komende twee dagen over de datum</span>} />
                </Lijst>
            ) : (
                (['over', 'vandaag', 'morgen', 'bijna'] as Urgentie[]).map((u) => {
                    const hier = urgent.filter((g) => g.urgentie === u);
                    if (!hier.length) return null;
                    const n = stuksIn(hier);
                    return (
                        <Lijst key={u} kop={LABEL[u]} rechts={<span style={{ ...gewoon, display: 'inline-flex', alignItems: 'center', gap: 8 }}><Label toon={TOON[u]}>{n} {n === 1 ? 'stuk' : 'stuks'}</Label>{u === 'over' && n >= OPRUIMEN_VANAF && <Button size="sm" onClick={() => setOpruimen(true)}>Schoon tellen</Button>}</span>}>
                            {hier.map(rij)}
                        </Lijst>
                    );
                })
            )}
            {later.length > 0 && (
                <div>
                    <Button variant="ghost" aria-expanded={toonLater} icon={<ChevronDown size={14} style={{ transform: toonLater ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }} />} onClick={() => setToonLater((x) => !x)}>
                        Later ({stuksIn(later)} stuks)
                    </Button>
                </div>
            )}
            {later.length > 0 && toonLater && <Lijst kop={LABEL.later}>{later.map(rij)}</Lijst>}
            {opruimen && <OpruimLade groepen={groepen} onClose={() => setOpruimen(false)} />}
        </>
    );
}
