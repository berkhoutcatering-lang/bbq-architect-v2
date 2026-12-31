import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Werkblad, WerkbladKop, Blok, Label, Leeg, Lijst, Melding, Rij } from '@/components/werkblad/Werkblad';
import { controleLabel, meldingSamenvatting, minutenTerug, SOORT_LABEL } from '@/lib/toonbank/overzicht';
import { bundelMeldingen } from '@/lib/toonbank/meldingen';
import BundelActies from '../_components/BundelActies';
import MeldingActies from '../_components/MeldingActies';
import ToonbankTabs from '../_components/ToonbankTabs';
import { toonbankLid } from '../_lib/lid';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Toonbank · Te controleren',
    description: 'Meldingen van de Toonbank die BBQ Architect niet (helemaal) kon verwerken.',
};

/** Hoe lang een melding op "wacht" mag staan voor hij hier verschijnt. */
const WACHT_MINUTEN = 10;

/** Meldingen die nooit opnieuw verwerkt kunnen worden: die handel je met de hand af. */
const ALLEEN_MET_DE_HAND = new Set(['contract_verouderd', 'volgnummer_dubbel', 'soort_onbekend', 'moment_ongeldig']);

interface JournaalRij {
    id: number;
    apparaat_id: string;
    gebeurtenis_id: string;
    volgnummer: number | null;
    soort: string;
    payload: unknown;
    apparaat_tijd: string | null;
    ontvangen_at: string;
    gat_voor: boolean;
    verwerk_status: string;
    pogingen: number;
    fout_code: string | null;
    fout_melding: string | null;
    resultaat: { controles?: { code: string; melding: string }[]; orders_tekort?: { nummer: string; tekort: number }[] } | null;
    opgelost_reden: string | null;
    opgelost_at: string | null;
}

const KOLOMMEN = 'id, apparaat_id, gebeurtenis_id, volgnummer, soort, payload, apparaat_tijd, ontvangen_at, gat_voor, verwerk_status, pogingen, fout_code, fout_melding, resultaat, opgelost_reden, opgelost_at';

function wanneer(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
}

/**
 * Verkoop → Toonbank → Te controleren (BA-9). Alles wat de Toonbank meldde
 * en niet zonder meer verwerkt is: fout (niet te verwerken), conflict
 * (verwerkt, maar er klopt iets niet), en een melding die al langer dan 10
 * minuten wacht (bijvoorbeeld een tegenbon zonder zijn bon). De tablet heeft
 * nooit een weigering gekregen: de verkoop is al gebeurd. Een Admin verwerkt
 * opnieuw of handelt af met een reden.
 */
export default async function TeControlerenPagina() {
    const { supabase, orgId, isAdmin } = await toonbankLid();
    if (!orgId) {
        return (
            <Werkblad>
                <WerkbladKop titel="Toonbank" />
                <ToonbankTabs actief="controleren" />
                <div className="wb-lijst"><Leeg titel="Je bent geen lid van een organisatie" /></div>
            </Werkblad>
        );
    }

    const grens = minutenTerug(new Date(), WACHT_MINUTEN);
    const [{ data: open, error }, { data: klaar }, { data: apparaten }] = await Promise.all([
        supabase.from('toonbank_journaal').select(KOLOMMEN)
            .eq('organization_id', orgId)
            .or(`verwerk_status.in.(fout,conflict),and(verwerk_status.eq.wacht,ontvangen_at.lt.${grens})`)
            .order('ontvangen_at', { ascending: true })
            .limit(200),
        supabase.from('toonbank_journaal').select(KOLOMMEN)
            .eq('organization_id', orgId).eq('verwerk_status', 'opgelost')
            .order('opgelost_at', { ascending: false })
            .limit(20),
        supabase.from('toonbank_apparaten').select('id, code, naam').eq('organization_id', orgId),
    ]);
    const code = new Map((apparaten ?? []).map((a) => [a.id as string, a.code as string]));
    const rijen = (open ?? []) as unknown as JournaalRij[];

    const { bundel, los } = bundelMeldingen(rijen);
    const afgehandeld = (klaar ?? []) as unknown as JournaalRij[];

    return (
        <Werkblad>
            <WerkbladKop
                titel="Toonbank"
                zin={[
                    rijen.length > 0 ? `${rijen.length} ${rijen.length === 1 ? 'melding' : 'meldingen'} te controleren.` : null,
                    isAdmin ? null : 'Alleen een beheerder (Admin) kan meldingen afhandelen.',
                ].filter(Boolean).join(' ') || undefined}
                uitleg={{
                    intro: 'Wat de Toonbank meldde en BBQ Architect niet zonder meer kon verwerken. De verkoop is al gebeurd: niets is geweigerd.',
                    punten: [
                        { lead: 'Opnieuw verwerken', text: 'probeert de melding nog een keer, bijvoorbeeld als de bon er nu wel is.' },
                        { lead: 'Afgehandeld', text: 'sluit de melding met een reden die jij opgeeft.' },
                    ],
                }}
            />
            <ToonbankTabs actief="controleren" teControleren={rijen.length} />

            {error && <Melding icoon={<AlertTriangle size={15} />}>Het journaal kon niet geladen worden: {error.message}</Melding>}

            {rijen.length === 0 ? (
                <div className="wb-lijst">
                    <Leeg icoon={<CheckCircle2 size={20} />} titel="Niets te controleren" tekst="Alles van de Toonbank is verwerkt." />
                </div>
            ) : (
                <div className="vd-raster">
                    {bundel && (
                        <Blok breed={12}>
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1" style={{ flexBasis: 260 }}>
                                    <Label toon="let">{controleLabel('prijscode_niet_binnen')}</Label>
                                    <p className="text-[14.5px] font-semibold text-[var(--text)] mt-2">{bundel.ids.length} bonnen, samen {bundel.pakjes} {bundel.pakjes === 1 ? 'pakje' : 'pakjes'}</p>
                                    <p className="text-[13px] leading-relaxed text-[var(--muted)]">
                                        Deze pakjes zijn verkocht, maar bij de levering niet gescand. De verkoop klopt. Alleen de telling van de pakjes mist ze. Van {wanneer(bundel.van)} tot {wanneer(bundel.tot)}.
                                    </p>
                                    <details className="mt-2">
                                        <summary className="text-[13px] text-[var(--text)] cursor-pointer py-1.5">Welke producten ({bundel.producten.length})</summary>
                                        <ul className="mt-1 text-[13px] text-[var(--muted)] list-disc pl-5 sm:columns-2">
                                            {bundel.producten.map((p) => <li key={p.naam}>{p.naam}: {p.keer} keer</li>)}
                                        </ul>
                                    </details>
                                </div>
                                {isAdmin && <BundelActies ids={bundel.ids} />}
                            </div>
                        </Blok>
                    )}
                    {los.map((j) => {
                        const controles = j.resultaat?.controles ?? [];
                        return (
                            <Blok key={j.id} breed={12}>
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Label toon={j.verwerk_status === 'fout' ? 'fout' : 'let'}>
                                                {j.verwerk_status === 'fout' ? 'Niet verwerkt' : j.verwerk_status === 'conflict' ? 'Verwerkt, te controleren' : 'Wacht'}
                                            </Label>
                                            <span className="text-[12px] text-[var(--muted)]">{controleLabel(j.fout_code)}</span>
                                        </div>
                                        <p className="text-[14.5px] font-semibold text-[var(--text)] mt-2">
                                            {SOORT_LABEL[j.soort] ?? j.soort}: {meldingSamenvatting(j.soort, j.payload)}
                                        </p>
                                        <p className="text-[12.5px] text-[var(--muted)]">
                                            Tablet {code.get(j.apparaat_id) ?? '?'} · volgnummer {j.volgnummer ?? '—'}{j.gat_voor ? ' (vorige ontbreekt)' : ''} · op de tablet {wanneer(j.apparaat_tijd)} · ontvangen {wanneer(j.ontvangen_at)} · {j.pogingen} {j.pogingen === 1 ? 'poging' : 'pogingen'}
                                        </p>
                                        {controles.length > 0 ? (
                                            <ul className="mt-2 text-[13px] text-[var(--text)] list-disc pl-5">
                                                {controles.map((c, i) => <li key={i}>{c.melding}</li>)}
                                            </ul>
                                        ) : j.fout_melding && <p className="mt-2 text-[13px] text-[var(--text)]">{j.fout_melding}</p>}
                                        <details className="mt-2">
                                            <summary className="text-[12px] text-[var(--muted)] cursor-pointer">Melding zoals de tablet hem stuurde</summary>
                                            <pre className="mt-1 text-[11px] text-[var(--muted)] whitespace-pre-wrap break-all max-h-72 overflow-auto">{JSON.stringify(j.payload, null, 2)}</pre>
                                        </details>
                                    </div>
                                    {isAdmin && <MeldingActies journaalId={j.id} opnieuwKan={j.verwerk_status !== 'conflict' && !ALLEEN_MET_DE_HAND.has(j.fout_code ?? '')} />}
                                </div>
                            </Blok>
                        );
                    })}
                </div>
            )}

            {afgehandeld.length > 0 && (
                <div style={{ marginTop: 16 }}>
                    <Lijst kop="Laatst afgehandeld">
                        {afgehandeld.map((j) => (
                            <Rij
                                key={j.id}
                                titel={<span style={{ whiteSpace: 'normal' }}>{SOORT_LABEL[j.soort] ?? j.soort}: {meldingSamenvatting(j.soort, j.payload)}</span>}
                                sub={<span style={{ whiteSpace: 'normal' }}>{wanneer(j.opgelost_at)} · {controleLabel(j.fout_code)}{j.opgelost_reden ? ` · ${j.opgelost_reden}` : ''}</span>}
                            />
                        ))}
                    </Lijst>
                </div>
            )}
        </Werkblad>
    );
}
