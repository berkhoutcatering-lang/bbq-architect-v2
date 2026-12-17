import Link from 'next/link';
import { AlertTriangle, ChevronLeft, ChevronRight, Receipt } from 'lucide-react';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Cijfers, Cijfer, Werkbalk, Label, Leeg, Melding } from '@/components/werkblad/Werkblad';
import { cadeaubonVanRegels, dagTotalen, euro, geldigeDatum, vandaagAmsterdam, type BonRij } from '@/lib/toonbank/overzicht';
import ToonbankTabs from './_components/ToonbankTabs';
import { toonbankLid } from './_lib/lid';

export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Toonbank · Bonnen',
    description: 'De bonnen van de Toonbank per dag: omzet, btw, betalingen en wat er met de voorraad gebeurde.',
};

interface RegelRij {
    regelnr: number;
    soort: string;
    naam: string | null;
    aantal: number | null;
    stuk_cents: number | null;
    bedrag_cents: number;
    alcohol: boolean | null;
    voorraad_status: string | null;
    betaalmethode: string | null;
    order_id: number | null;
}

interface BonScherm extends BonRij {
    apparaat_id: string;
    bonnummer: string;
    reden: string | null;
    kanaal: string;
    event_label: string | null;
    medewerker_naam: string | null;
    leeftijd_vastgesteld: boolean | null;
    leeftijd_geweigerd: boolean;
    prijs_afwijking: boolean;
    gebeurd_at: string;
    toonbank_bon_regels: RegelRij[];
}

const VOORRAAD_LABEL: Record<string, string> = {
    geboekt: 'afgeboekt',
    tekort_gecorrigeerd: 'tekort gecorrigeerd',
    niet_bijgehouden: 'niet bijgehouden',
    /* Review M2 klein 3: vóór de laatste telling verkocht; zat al in de telling, niet afgeboekt. */
    voor_telling: 'al in de telling',
    nvt: '',
};

function dagErbij(datum: string, n: number): string {
    const d = new Date(`${datum}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

function tijd(iso: string): string {
    return new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
}

function dagTekst(datum: string, vandaag: string): string {
    if (datum === vandaag) return 'Vandaag';
    return new Date(`${datum}T12:00:00Z`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Amsterdam' });
}

const UITLEG = {
    intro: 'Wat de Toonbank verkocht, per dag.',
    punten: [
        { lead: 'Een bon verandert nooit meer.', text: 'Een correctie is een tegenbon.' },
        { lead: 'Klik op een bon', text: 'voor de regels en wat er met de voorraad gebeurde.' },
        { lead: 'Btw', text: 'is de som van de btw op de bonnen, nooit opnieuw afgerond.' },
    ],
};

/**
 * Verkoop → Toonbank → Bonnen (BA-9). Per dag (Europe/Amsterdam) alle bonnen
 * en tegenbonnen van de Toonbank, met de dagtotalen volgens de btw-regel
 * (som van de bon-btw, nooit opnieuw afronden). Alleen lezen, via RLS.
 */
export default async function ToonbankBonnenPagina({ searchParams }: { searchParams: Promise<{ datum?: string }> }) {
    const sp = await searchParams;
    const { supabase, orgId } = await toonbankLid();
    const vandaag = vandaagAmsterdam(new Date());
    const datum = geldigeDatum(sp.datum ?? null, vandaag);

    if (!orgId) {
        return (
            <Werkblad>
                <WerkbladKop titel="Toonbank" />
                <ToonbankTabs actief="bonnen" />
                <div className="wb-lijst"><Leeg titel="Je bent geen lid van een organisatie" /></div>
            </Werkblad>
        );
    }

    const [{ data: bonnen, error }, { data: apparaten }, { count: teControleren }] = await Promise.all([
        supabase.from('toonbank_bonnen')
            .select('id, apparaat_id, bonnummer, soort, status, reden, kanaal, event_label, medewerker_naam, leeftijd_vastgesteld, leeftijd_geweigerd, totaal_cents, afronding_cents, omzet_incl_cents, btw, statiegeld_cents, order_rest_cents, korting_cents, pin_cents, contant_cents, prijs_afwijking, gebeurd_at, toonbank_bon_regels(regelnr, soort, naam, aantal, stuk_cents, bedrag_cents, alcohol, voorraad_status, betaalmethode, order_id)')
            .eq('organization_id', orgId)
            .eq('bedrijfsdag', datum)
            .order('gebeurd_at', { ascending: false })
            .limit(1000),
        supabase.from('toonbank_apparaten').select('id, code, naam').eq('organization_id', orgId),
        supabase.from('toonbank_journaal').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).in('verwerk_status', ['fout', 'conflict']),
    ]);

    const lijst = ((bonnen ?? []) as unknown as BonScherm[]).map((b) => ({
        ...b,
        toonbank_bon_regels: [...(b.toonbank_bon_regels ?? [])].sort((x, y) => x.regelnr - y.regelnr),
        /* Contract 1.2: uit de regels, zodat deze pagina ook werkt voordat de kolom cadeaubon_cents bestaat. */
        cadeaubon_cents: cadeaubonVanRegels(b.toonbank_bon_regels ?? []),
    }));
    const code = new Map((apparaten ?? []).map((a) => [a.id as string, a.code as string]));
    const t = dagTotalen(lijst);

    /* Optellingen van wat er per regel onder staat; de losse bedragen komen uit dagTotalen. */
    const btwSamen = t.omzet.reduce((som, o) => som + o.btw_cents, 0);
    const betaaldSamen = t.pin_cents + t.contant_cents + t.cadeaubon_cents;

    return (
        <Werkblad>
            <WerkbladKop
                titel="Toonbank"
                zin={`${dagTekst(datum, vandaag)} · ${t.aantal_bonnen} ${t.aantal_bonnen === 1 ? 'bon' : 'bonnen'}, ${t.aantal_tegenbonnen} ${t.aantal_tegenbonnen === 1 ? 'tegenbon' : 'tegenbonnen'}, ${t.aantal_geannuleerd} geannuleerd`}
                uitleg={UITLEG}
            />
            <ToonbankTabs actief="bonnen" teControleren={teControleren} />

            {(teControleren ?? 0) > 0 && (
                <Melding icoon={<AlertTriangle size={15} />} actie={<Link href="/verkoop/toonbank/te-controleren" className="btn btn-ghost btn-sm">Bekijken</Link>}>
                    {teControleren} {teControleren === 1 ? 'melding' : 'meldingen'} van de Toonbank te controleren
                </Melding>
            )}
            {error && <Melding icoon={<AlertTriangle size={15} />}>De bonnen konden niet geladen worden: {error.message}</Melding>}

            <Cijfers>
                <Cijfer kop="Omzet (incl. btw)" waarde={euro(t.omzet_incl_cents)} sub={`${t.aantal_bonnen} ${t.aantal_bonnen === 1 ? 'bon' : 'bonnen'}`} />
                <Cijfer
                    kop="Btw (som van de bonnen)"
                    waarde={t.omzet.length === 0 ? null : euro(btwSamen)}
                    sub={t.omzet.length === 0 ? undefined : t.omzet.map((o) => (
                        <span key={o.pct} className="block tabular-nums">{o.pct}%: {euro(o.btw_cents)} over {euro(o.grondslag_cents)}</span>
                    ))}
                />
                <Cijfer
                    kop="Betaald"
                    waarde={euro(betaaldSamen)}
                    sub={<span className="tabular-nums">Pin {euro(t.pin_cents)} · contant {euro(t.contant_cents)}{t.cadeaubon_cents !== 0 ? ` · cadeaubon ${euro(t.cadeaubon_cents)}` : ''}</span>}
                />
                <Cijfer
                    kop="Geen omzet"
                    waarde={euro(t.statiegeld_cents + t.order_rest_cents)}
                    sub={<span className="tabular-nums">Statiegeld {euro(t.statiegeld_cents)} · rest webshoporders {euro(t.order_rest_cents)}</span>}
                />
            </Cijfers>

            <Werkbalk
                rechts={
                    <form method="get" className="flex items-center gap-2">
                        <Link href={`?datum=${dagErbij(datum, -1)}`} className="wb-rond" aria-label="Vorige dag"><ChevronLeft size={16} /></Link>
                        <input key={datum} type="date" name="datum" defaultValue={datum} max={vandaag} aria-label="Dag"
                            className="px-3 text-[14px] rounded-xl bg-[var(--card-solid)] border border-[var(--border)] text-[var(--text)]" style={{ minHeight: 40 }} />
                        <Button type="submit" variant="ghost" size="sm">Toon</Button>
                        {datum < vandaag && <Link href={`?datum=${dagErbij(datum, 1)}`} className="wb-rond" aria-label="Volgende dag"><ChevronRight size={16} /></Link>}
                    </form>
                }
            >
                <span className="text-[14px] font-semibold text-[var(--text)]">Bonnen van {dagTekst(datum, vandaag).toLowerCase()}</span>
            </Werkbalk>

            {lijst.length === 0 ? (
                <div className="wb-lijst"><Leeg icoon={<Receipt size={20} />} titel="Geen bonnen op deze dag" /></div>
            ) : (
                <div className="wb-lijst">
                    {lijst.map((b) => {
                        const tekort = b.toonbank_bon_regels.some((r) => r.voorraad_status === 'tekort_gecorrigeerd');
                        const nietBij = b.toonbank_bon_regels.some((r) => r.voorraad_status === 'niet_bijgehouden');
                        const betaling = [b.pin_cents ? 'pin' : null, b.contant_cents ? 'contant' : null, b.cadeaubon_cents ? 'cadeaubon' : null].filter(Boolean).join(' + ') || '—';
                        return (
                            <details key={b.id} className="border-t border-[var(--border)] first:border-t-0">
                                <summary className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 cursor-pointer text-[13px] text-[var(--text)]">
                                    <span className="tabular-nums text-[var(--muted)] w-12">{tijd(b.gebeurd_at)}</span>
                                    <span className="font-medium tabular-nums w-28">{b.bonnummer}</span>
                                    <span className="text-[var(--muted)] w-10">{code.get(b.apparaat_id) ?? '?'}</span>
                                    <span className="flex-1 min-w-[120px]">{b.medewerker_naam ?? '—'}{b.kanaal === 'event' ? ` · ${b.event_label ?? 'event'}` : ''}</span>
                                    <span className="text-[var(--muted)] w-24">{betaling}</span>
                                    <span className="tabular-nums font-medium w-24 text-right">{euro(b.totaal_cents)}</span>
                                    <span className="flex gap-1.5 flex-wrap">
                                        {b.soort === 'tegenbon' && <Label>tegenbon</Label>}
                                        {b.status === 'geannuleerd' && <Label>geannuleerd</Label>}
                                        {tekort && <Label toon="let">tekort gecorrigeerd</Label>}
                                        {nietBij && <Label>niet bijgehouden</Label>}
                                        {b.leeftijd_vastgesteld && <Label toon="goed">18+ gezien</Label>}
                                        {b.leeftijd_geweigerd && <Label toon="fout">18+ geweigerd</Label>}
                                        {b.prijs_afwijking && <Label>prijs week af</Label>}
                                    </span>
                                </summary>
                                <div className="px-5 pb-3">
                                    {b.reden && <p className="text-[12px] text-[var(--muted)] mb-2">Reden: {b.reden}</p>}
                                    <table className="w-full text-[12px]">
                                        <tbody>
                                            {b.toonbank_bon_regels.map((r) => (
                                                <tr key={r.regelnr} className="border-t border-[var(--border)]">
                                                    <td className="py-1 pr-2 text-[var(--muted)] w-8">{r.regelnr}</td>
                                                    <td className="py-1 pr-2 text-[var(--text)]">
                                                        {r.soort === 'verkoop' ? `${r.aantal ?? ''} × ${r.naam ?? ''}` : r.soort === 'statiegeld' ? `Statiegeld (${r.aantal ?? ''}×)` : r.soort === 'order_rest' ? `${r.naam ?? 'Restbetaling'} (order ${r.order_id ?? '?'})` : `Betaling ${r.betaalmethode ?? ''}`}
                                                        {r.alcohol ? ' · 18+' : ''}
                                                    </td>
                                                    <td className="py-1 pr-2 text-[var(--muted)]">{VOORRAAD_LABEL[r.voorraad_status ?? ''] ?? r.voorraad_status}</td>
                                                    <td className="py-1 text-right tabular-nums text-[var(--text)]">{euro(r.bedrag_cents)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </details>
                        );
                    })}
                </div>
            )}
        </Werkblad>
    );
}
